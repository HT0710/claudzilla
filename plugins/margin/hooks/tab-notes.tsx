import type { EngineInterface } from 'claude-code'
import { HUD, PAD } from './kit'
import type { TabCtx, TabDraw } from './kit'
import { NOTE_DIR, ensureExclude, listNotes, noteId, noteRoot, readNote, resetFallback, saveNote, statNote } from './notes-file'
import type { Stamp } from './notes-file'
import { cellsOf } from './explorer-layout'
import { seedOf } from './tab-file'

type State = {
  root?: string
  path?: string
  text: string
  stamp?: Stamp
  typed?: string
  remount: number
  gen: number
  excluded: boolean
  deleted: boolean
  lost: string
  trace: string[]
  saving?: boolean
  running?: Promise<void>
  again?: boolean
  // Shared by overlapping draws, so none seeds the field before the note is read.
  loading?: Promise<void>
}

const fresh = (): State => ({ text: '', remount: 0, gen: 0, excluded: false, deleted: false, lost: '', trace: [] })
// Module state outlives a mount; tests reset it through resetNotes.
let state = fresh()

export function resetNotes(): void {
  state = fresh()
  resetFallback()
}

// Typing over a deleted note drops its path, so the next save creates a new one.
function startOver(st: State): boolean {
  if (!st.deleted) return false
  st.deleted = false
  st.path = undefined
  st.stamp = undefined
  return true
}

function typeIn($: EngineInterface, v: string, from: number): void {
  const st = state
  // shortcut: keys typed in the few ms before a new field mounts (after Enter, reload, delete or restore) are dropped; upgrade if the engine keeps a field's text.
  if (from !== st.remount) return
  if (startOver(st)) $.ui.invalidate('ui.render')
  st.text = v
  st.typed = v
  const at = ++st.gen
  $.clock.after(1000, () => (st.gen === at ? void save($, st) : undefined))
}

export async function saveNow($: EngineInterface, typed?: string): Promise<void> {
  await save($, state, typed)
}

// The engine drops a redrawn value equal to the last one it had, so a new key remounts the field.
async function submit($: EngineInterface, v: string, from: number): Promise<void> {
  const st = state
  if (from !== st.remount) return
  startOver(st)
  st.text = v
  st.remount++
  $.ui.invalidate('ui.render')
  await save($, st, v)
}

async function save($: EngineInterface, st: State, typed?: string): Promise<void> {
  if (typed !== undefined) (startOver(st), st.text = typed, st.typed = typed)
  if (st.typed === undefined) return
  if (st.saving) return void (st.again = true, await st.running)
  st.saving = true
  st.running = (async () => {
    try {
      do {
        st.again = false
        if (st.typed !== undefined) await saveOnce($, st)
      } while (st.again)
    } finally {
      st.saving = false
    }
  })()
  await st.running
}

async function saveOnce($: EngineInterface, st: State): Promise<void> {
  const text = st.text
  try {
    const root = st.root ?? (st.root = await noteRoot($))
    if (!st.excluded) {
      await ensureExclude($, root).catch(() => undefined)
      st.excluded = true
    }
    const now = await $.clock.now()
    let done: Awaited<ReturnType<typeof saveNote>>
    if (st.path) done = await saveNote($, st.path, text, st.stamp ?? 0)
    else {
      done = 'miss'
      for (const at of [now, now + 1000]) {
        const path = `${root}/${NOTE_DIR}/${noteId(at)}.md`
        done = await saveNote($, path, text, 0)
        if (done !== 'miss') {
          st.path = path
          break
        }
      }
    }
    if (done === 'miss') return st.path ? await reloadFromDisk($, true) : undefined
    st.stamp = done.stamp
    if (st.text === text) {
      st.typed = undefined
      $.ui.invalidate('ui.render')
    }
    if (done.ignored) st.trace.push('notes: the engine ignored the write condition, using mtime and size')
  } catch {
    // The text stays in st.typed, so the next change saves it.
    $.ui.toast('Could not save the note.')
  }
}

async function reloadFromDisk($: EngineInterface, toast: boolean): Promise<void> {
  const st = state
  if (!st.path) return
  const read = await readNote($, st.path)
  if (!read) return await markDeleted($)
  if (!toast && st.typed !== undefined) return
  st.deleted = false
  st.text = read.text
  st.stamp = read.stamp
  st.typed = undefined
  st.remount++
  if (toast) $.ui.toast('Note changed on disk: reloaded, your unsaved typing was dropped.')
  $.ui.invalidate('ui.render')
}

async function markDeleted($: EngineInterface): Promise<void> {
  const st = state
  if (st.deleted) return
  st.lost = st.text
  st.text = ''
  st.typed = undefined
  st.stamp = undefined
  st.deleted = true
  st.remount++
  $.ui.invalidate('ui.render')
}

export async function restoreNote($: EngineInterface): Promise<void> {
  const st = state
  if (!st.path || !st.deleted) return
  const done = await saveNote($, st.path, st.lost, 0).catch(() => undefined)
  if (!st.deleted) return
  if (!done) return $.ui.toast('Could not restore the note.')
  if (done === 'miss') return await reloadFromDisk($, true)
  st.text = st.lost
  st.stamp = done.stamp
  st.deleted = false
  st.typed = undefined
  st.remount++
  $.ui.invalidate('ui.render')
}

export async function beforeEdit($: EngineInterface, call: { tool: string } & Record<string, unknown>): Promise<void> {
  const at = call.file_path
  if (!['Edit', 'Write'].includes(call.tool) || typeof at !== 'string' || state.path === undefined || state.typed === undefined) return
  const real = async (p: string) => (await $.fs.stat(p, { resolve: true }).catch(() => undefined))?.realPath ?? p
  if ((await real(at)) === (await real(state.path))) await saveNow($)
}

export async function notesTick($: EngineInterface): Promise<string[]> {
  const st = state
  if (st.path && !st.deleted && !st.saving) {
    const now = await statNote($, st.path)
    const was = st.stamp
    const same = was && now && was.mtimeMs === now.mtimeMs && was.size === now.size
    if (!same && st.typed === undefined) await reloadFromDisk($, false)
  }
  return st.trace.splice(0)
}

export async function fillPath($: EngineInterface): Promise<void> {
  const path = state.path
  if (!path) return
  const cwd = await $.session.cwd()
  const ref = path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path
  const { isFilled } = await $.prompt.fill({ text: /\s/.test(ref) ? `@"${ref}" ` : `@${ref} `, mode: 'insert' })
  if (!isFilled) $.ui.toast('Could not fill the prompt box.')
}

const EDGE = 4

const nameOf = (st: State): string => st.path?.slice(st.path.lastIndexOf('/') + 1).replace(/\.md$/, '') ?? 'Untitled'

export function cutLine(text: string, width: number): string {
  if (cellsOf(text) <= width) return text
  let head = ''
  for (const ch of text) {
    if (cellsOf(head + ch) > width - 1) break
    head += ch
  }
  return `${head}…`
}

const PLACEHOLDER = 'Write a note. It saves as you type and stays across sessions.'

export async function draw($: EngineInterface, ctx: TabCtx): Promise<TabDraw> {
  const { Box, Button, Input, Text } = ctx.el
  // A draw from an earlier mount must not write into a later state.
  const st = state
  st.loading ??= (async () => {
    st.root = await noteRoot($)
    st.path = (await listNotes($, st.root))[0]?.path
    const read = st.path ? await readNote($, st.path) : undefined
    if (read) {
      st.text = read.text
      st.stamp = read.stamp
    }
  })().catch(e => {
    st.loading = undefined
    throw e
  })
  await st.loading
  const rows = Math.max(0, ctx.props.scroll.bodyRows)
  const mount = st.remount
  const key = `notes:field:${mount}`
  const W = ctx.props.bodyColumns - 2 * PAD
  // Room beside the edge buttons on both sides, so the title stays centred.
  const title = cutLine(nameOf(st), Math.max(1, W - 2 * EDGE))
  const body = (
    <Box flexDirection="column" height={rows} flexShrink={0}>
      <Box height={1} flexShrink={0}>
        <Box key="notes:title" width={W} justifyContent="center">
          <Text bold color={HUD.label}>{title}</Text>
        </Box>
        <Box position="absolute" top={0} right={0}>
          <Button plain key="notes:at" onPress={() => (st.stamp ? void fillPath($) : undefined)}>
            <Text color={st.stamp ? HUD.action : HUD.faint}>@</Text>
          </Button>
        </Box>
      </Box>
      <Box marginX={-PAD}>
        <Text color="promptBorder">{'─'.repeat(W + 2 * PAD)}</Text>
      </Box>
      <Input key={key} value={seedOf(key, st.text)} placeholder={PLACEHOLDER} submitLabel="save" autoFocus onInput={v => typeIn($, v, mount)} onSubmit={v => void submit($, v, mount)} rows={Math.max(2, rows - 2 - (st.deleted ? 1 : 0))} />
      {st.deleted && (
        <Box key="notes:bar">
          <Text color={HUD.dirty}>Note file was deleted. </Text>
          <Button plain key="notes:restore" onPress={() => void restoreNote($)}>
            <Text color={HUD.action}>[restore]</Text>
          </Button>
        </Box>
      )}
    </Box>
  )
  return { body, zones: [], trace: { tab: 'Notes' }, rules: [1] }
}
