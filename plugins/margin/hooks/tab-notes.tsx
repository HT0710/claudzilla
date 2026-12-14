import { atom, read } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import type { Modal } from '../types'
import { CARD as MENU_BG, HUD, PAD, TABLE_LINE, basicGlyphs, emptyNote } from './kit'
import { contentFrame, modalFrame } from './modal'
import type { TabCtx, TabDraw } from './kit'
import { NOTE_DIR, cleanName, createDraft, createNamed, ensureExclude, isUnnamed, listNotes, noteRoot, readNote, removeNote, renameNote, resetFallback, saveNote, statNote, sweepTrash, trashNote, trashText } from './notes-file'
import type { NoteRow, Stamp } from './notes-file'
import { cellsOf } from './explorer-layout'
import { wrapLines } from './tab-overview'
import { ageText } from './explorer-recent'
import { OPEN_EDITOR_SH, SHOW_IN_FOLDER_SH } from './explorer-load'
import { fnv1a } from './git-data'
import { capWidth, copyText, escapeSent, fitField, paneBase, seedOf } from './tab-file'

const modal = atom({ plugin: 'margin', key: 'modal' } as const, null as Modal | null)

type State = {
  root?: string
  path?: string
  view: 'cards' | 'note'
  cards?: NoteRow[]
  menuPinned: boolean
  naming?: string
  nameN: number
  renaming?: boolean
  search: string
  searchN: number
  searching: boolean
  sortBy: 'time' | 'name'
  sortDesc: boolean
  top: number
  text: string
  // The text as last read or saved; a rename elsewhere is followed by matching it.
  saved?: string
  stamp?: Stamp
  confirm?: { path: string; name: string; last: Stamp; from: 'note' | 'card' }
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

const fresh = (): State => ({ view: 'note', menuPinned: false, nameN: 0, search: '', searchN: 0, searching: false, sortBy: 'time', sortDesc: true, top: 0, text: '', remount: 0, gen: 0, excluded: false, deleted: false, lost: '', trace: [] })
// Module state outlives a mount; tests reset it through resetNotes.
let state = fresh()

export function resetNotes(): void {
  state = fresh()
  taking = false
  resetFallback()
}

// At rest the search is a button: an autoFocus field would take every click on blank space, and a field takes no click itself.
// The press opens the field and asks for the keys, as Explorer's takeKeys does.
async function takeSearch($: EngineInterface): Promise<void> {
  state.searching = true
  taking = true
  $.ui.invalidate('ui.render')
  try {
    await $.ui.open({ ...paneBase, ...(escapeSent.value && { closeOnEscape: true as const }), focus: true }).catch(() => undefined)
    await $.ui.focus({ requestId: 'margin', key: `notes:search:${state.searchN}` }).catch(() => undefined)
  } finally {
    taking = false
  }
}
let taking = false

// The ring moving off the search closes the field into its button; it would not take a click back.
// Not while the field takes the keys: the pressed ‹ leaves the list, and the ring falling off it is no move.
export function leaveSearch(element: string | undefined): boolean {
  if (taking || state.view !== 'cards' || !state.searching || !element || element.startsWith('notes:search')) return false
  state.searching = false
  return true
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
    let done: Awaited<ReturnType<typeof saveNote>>
    if (st.path) done = await saveNote($, st.path, text, st.stamp ?? 0)
    else if (text.trim() === '') {
      if (st.text === text) st.typed = undefined
      return
    } else {
      const made = await createDraft($, root, text)
      if (!made) return void $.ui.toast('Could not save the note.')
      st.path = made.path
      done = made
    }
    if (done === 'miss') return st.path ? await reloadFromDisk($, true) : undefined
    st.stamp = done.stamp
    st.saved = text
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
  const path = st.path
  if (!path) return
  const read = await readNote($, path)
  if (st.path !== path) return
  if (!read) return (await followRename($, path)) || st.path !== path ? undefined : await markDeleted($)
  if (!toast && st.typed !== undefined) return
  st.deleted = false
  st.text = read.text
  st.saved = read.text
  st.stamp = read.stamp
  st.typed = undefined
  st.remount++
  if (toast) $.ui.toast('Note changed on disk: reloaded, your unsaved typing was dropped.')
  $.ui.invalidate('ui.render')
}

// A rename made in another session leaves one note with the text this session last read or saved.
async function followRename($: EngineInterface, path: string): Promise<boolean> {
  const st = state
  if (st.renaming || !st.saved) return false
  const saved = st.saved
  st.root ??= await noteRoot($)
  const rows = (await listNotes($, st.root, st.cards)).filter(r => r.text === saved)
  if (st.path !== path || st.renaming || rows.length !== 1) return false
  Object.assign(st, { path: rows[0]!.path, stamp: rows[0]!.stamp })
  // Typing pending stays in st.typed; re-arm its save, which now targets the followed file.
  if (st.typed !== undefined) {
    const at = ++st.gen
    $.clock.after(1000, () => (st.gen === at ? void save($, st) : undefined))
  }
  $.ui.invalidate('ui.render')
  return true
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

export async function goCards($: EngineInterface): Promise<void> {
  const st = state
  await saveNow($)
  if (st.path && st.stamp && !st.deleted && st.typed === undefined && st.text.trim() === '' && isUnnamed(nameOf(st))) {
    const gone = await removeNote($, st.path, st.stamp).catch(() => ($.ui.toast('Could not delete the note.'), 'miss'))
    if (gone === 'removed') Object.assign(st, { path: undefined, text: '', stamp: undefined })
  }
  st.root ??= await noteRoot($)
  if (st.path && st.deleted && st.lost.trim() !== '') {
    const kept = await trashText($, st.root, nameOf(st), st.lost, await $.clock.now()).catch(() => false)
    if (!kept) return $.ui.toast('Could not save the note.')
    Object.assign(st, { path: undefined, text: '', stamp: undefined, lost: '', deleted: false })
  }
  st.cards = await listNotes($, st.root, st.cards)
  st.view = 'cards'
  st.menuPinned = false
  st.naming = undefined
  st.search = ''
  st.searchN++
  st.searching = false
  st.top = 0
  $.ui.invalidate('ui.render')
}

export async function openNote($: EngineInterface, path: string): Promise<void> {
  const st = state
  const read = await readNote($, path)
  if (!read) return void (st.cards = undefined, $.ui.invalidate('ui.render'))
  Object.assign(st, { view: 'note', path, text: read.text, saved: read.text, stamp: read.stamp, typed: undefined, deleted: false, naming: undefined })
  st.remount++
  $.ui.invalidate('ui.render')
}

export async function newDraft($: EngineInterface): Promise<void> {
  const st = state
  Object.assign(st, { view: 'note', path: undefined, stamp: undefined, text: '', typed: undefined, deleted: false, naming: undefined })
  st.remount++
  $.ui.invalidate('ui.render')
}

export async function askDelete($: EngineInterface, ctx: TabCtx, row: NoteRow, from: 'note' | 'card'): Promise<void> {
  // The modal first: a draw that finds a confirm with no modal open drops it.
  await ctx.setModal(() => ({ key: 'notes-delete', top: 0 }))
  state.confirm = { path: row.path, name: row.name, last: row.stamp, from }
  $.ui.invalidate('ui.render')
}

async function cancelDelete(ctx: TabCtx): Promise<void> {
  state.confirm = undefined
  await ctx.setModal(() => null)
}

async function refreshCards($: EngineInterface): Promise<void> {
  const st = state
  st.root ??= await noteRoot($)
  st.cards = await listNotes($, st.root, st.cards)
  $.ui.invalidate('ui.render')
}

export async function deleteNow($: EngineInterface, ctx: TabCtx): Promise<void> {
  const st = state
  const c = st.confirm
  if (!c) return
  // Taken before the first await, so a second press finds none.
  st.confirm = undefined
  const open = st.path === c.path
  const mount = st.remount
  const before = st.stamp
  if (open) await saveNow($)
  // A save that reloaded or lost the note moved the stamp to what is on disk, not to what the user confirmed.
  const changed = open && st.remount !== mount
  const last = open && !changed && st.stamp !== before && st.stamp ? st.stamp : c.last
  let out: Awaited<ReturnType<typeof trashNote>> = 'miss'
  if (!changed) {
    try {
      out = await trashNote($, (st.root ??= await noteRoot($)), c.path, c.name, last, await $.clock.now())
    } catch {
      st.confirm = c
      return $.ui.toast('Could not delete the note.')
    }
  }
  await cancelDelete(ctx)
  if (out === 'miss') {
    $.ui.toast('Note changed on disk: not deleted.')
    if (c.from === 'note') await reloadFromDisk($, false)
    return await refreshCards($)
  }
  if (st.path === c.path) {
    Object.assign(st, { path: undefined, text: '', stamp: undefined, typed: undefined, deleted: false })
    st.remount++
  }
  if (c.from === 'note') return await goCards($)
  await refreshCards($)
}

export async function notesTick($: EngineInterface): Promise<string[]> {
  const st = state
  if (st.view === 'cards' && st.root && !st.saving) {
    st.cards = await listNotes($, st.root, st.cards)
    $.ui.invalidate('ui.render')
  }
  if (st.view === 'note' && st.path && !st.deleted && !st.saving && !st.renaming) {
    const now = await statNote($, st.path)
    const was = st.stamp
    const same = was && now && was.mtimeMs === now.mtimeMs && was.size === now.size
    if (!same && st.typed === undefined) await reloadFromDisk($, false)
  }
  return st.trace.splice(0)
}

export async function fillPath($: EngineInterface, path: string): Promise<void> {
  const cwd = await $.session.cwd()
  const ref = path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path
  const { isFilled } = await $.prompt.fill({ text: /\s/.test(ref) ? `@"${ref}"` : `@${ref}`, mode: 'append' })
  if (!isFilled) $.ui.toast('Could not fill the prompt box.')
}

export const notesWantsEscape = (): boolean => state.view === 'note' && (state.menuPinned || state.naming !== undefined)

// The name field stays: opening it takes the title away, which drops the ring into the note field.
export function unpinNoteMenu(): boolean {
  if (state.view !== 'note' || !state.menuPinned) return false
  state.menuPinned = false
  return true
}

export function notesEscape(): boolean {
  if (!notesWantsEscape()) return false
  state.menuPinned = false
  state.naming = undefined
  return true
}

async function renameTo($: EngineInterface, raw: string): Promise<void> {
  const st = state
  const name = cleanName(raw)
  if (!name || name === nameOf(st)) return void ((st.naming = undefined), $.ui.invalidate('ui.render'))
  let was: string | undefined
  let cut = false
  st.renaming = true
  try {
    const root = st.root ?? (st.root = await noteRoot($))
    // A draft save already running may give the note a path; only a draft still unsaved drops its pending save.
    await st.running
    if (!st.path) {
      was = st.typed
      cut = true
      st.gen++
      st.typed = undefined
    }
    let taken = false
    if (st.path) {
      await saveNow($)
      const to = await renameNote($, root, st.path, name)
      if (to === 'taken') taken = true
      else Object.assign(st, { path: to, stamp: (await statNote($, to)) ?? st.stamp })
    } else {
      const text = st.text
      const out = await createNamed($, root, name, text)
      if (out === 'taken') taken = true
      else Object.assign(st, { path: out.path, stamp: out.stamp, saved: text })
    }
    if (taken) {
      return $.ui.toast(`A note named "${name}" already exists.`)
    }
    st.naming = undefined
    $.ui.invalidate('ui.render')
  } catch {
    $.ui.toast('Could not rename the note.')
  } finally {
    st.renaming = false
    // A draft that stays unnamed gets its cut save back.
    if (cut && !st.path && was !== undefined && st.typed === undefined) {
      st.typed = was
      const at = ++st.gen
      $.clock.after(1000, () => (st.gen === at ? void save($, st) : undefined))
    }
  }
}

const LABEL = 18
const MENU_ROWS = 6
const CARD = 4

// `top`: the viewport's first row in the card list; `rows`: its height. `above` and `below` count cut cards too.
export function cardWindow(total: number, top: number, rows: number): { top: number; full: number; above: number; below: number } {
  const at = Math.max(0, Math.min(top, total * CARD - rows))
  const first = Math.ceil(at / CARD)
  const end = Math.max(first, Math.min(Math.floor((at + rows) / CARD), total))
  return { top: at, full: end - first, above: first, below: total - end }
}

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

export function matchPreview(row: NoteRow, query: string, width: number): string {
  const lines = row.text.split('\n')
  const q = query.toLowerCase()
  const hit = q ? lines.find(l => l.toLowerCase().includes(q)) : undefined
  if (hit === undefined) return cutLine(lines.find(l => l.trim()) ?? '', width)
  const at = hit.toLowerCase().indexOf(q)
  return cutLine(at + q.length >= width ? `…${hit.slice(Math.max(0, at - 12))}` : hit, width)
}

const DELETE_BODY = 'It moves to .claude/notes/.trash and is removed after 30 days.'
// Content cells of the delete card: the body breaks after `.trash` into two even rows.
const DELETE_W = 32

// `Delete <name>?` in rows of `width` cells, the name marked hot; past three rows the third is cut.
function titleRows(name: string, width: number): { ch: string; hot: boolean }[][] {
  const n = Array.from(name).length
  const chars = Array.from(`Delete ${name}?`).map((ch, i) => ({ ch, hot: i >= 7 && i < 7 + n }))
  const rows: typeof chars[] = [[]]
  let used = 0
  for (const c of chars) {
    if (used + cellsOf(c.ch) > width) (rows.push([]), (used = 0))
    rows.at(-1)!.push(c)
    used += cellsOf(c.ch)
  }
  if (rows.length <= 3) return rows
  const tail = rows.slice(2).flat()
  const cut = Array.from(cutLine(tail.map(c => c.ch).join(''), width))
  return [...rows.slice(0, 2), cut.map((ch, i) => ({ ch, hot: tail[Math.min(i, tail.length - 1)]!.hot }))]
}

const PLACEHOLDER = 'Write a note. Alt+Enter types a new line. It saves as you type and stays across sessions.'

export async function draw($: EngineInterface, ctx: TabCtx): Promise<TabDraw> {
  const { Box, Button, Input, Text } = ctx.el
  // A draw from an earlier mount must not write into a later state.
  const st = state
  st.loading ??= (async () => {
    st.root = await noteRoot($)
    await sweepTrash($, st.root, await $.clock.now())
    const list = await listNotes($, st.root)
    st.path = list[0]?.path
    // No notes: open on the empty card list, not a blank draft.
    if (!list.length) Object.assign(st, { view: 'cards', cards: list })
    const read = st.path ? await readNote($, st.path) : undefined
    if (read) {
      st.text = read.text
      st.saved = read.text
      st.stamp = read.stamp
    }
  })().catch(e => {
    st.loading = undefined
    throw e
  })
  await st.loading
  const rows = Math.max(0, ctx.props.scroll.bodyRows)
  const open = await read($, modal)
  const confirm = st.confirm && open?.key === 'notes-delete' ? st.confirm : undefined
  if (st.confirm && !confirm) st.confirm = undefined
  const basic = await basicGlyphs($)
  const W = ctx.props.bodyColumns - 2 * PAD
  const trash = basic ? 'x' : String.fromCharCode(0xea81)
  const rule = (
    <Box marginX={-PAD}>
      <Text color="promptBorder">{'─'.repeat(W + 2 * PAD)}</Text>
    </Box>
  )
  // Under the header and its rule, so the frame centres on the body rows below them.
  const sheet = (() => {
    if (!confirm) return undefined
    const avail = modalFrame(ctx.props.bodyColumns, Math.max(0, rows - 2), 0).width - 4
    const inner = Math.max(1, Math.min(avail, DELETE_W))
    const head = titleRows(confirm.name, inner)
    const lines = wrapLines(DELETE_BODY, inner)
    const label = `${trash} delete`
    // Both labels, the row's 2-cell insets and a 2-cell gap; narrower, cancel goes under delete.
    const stack = inner < cellsOf(label) + cellsOf('cancel') + 6
    const frame = contentFrame(modalFrame(ctx.props.bodyColumns, Math.max(0, rows - 2), (stack ? 6 : 5) + head.length + lines.length), inner)
    const box = (
      <Box key="modal" position="absolute" top={frame.top + 2} left={frame.left - PAD} width={frame.width} height={frame.height} flexDirection="column" borderStyle="round" borderColor="promptBorder" backgroundColor={MENU_BG} paddingX={1}>
        <Box key="notes:delete-title" flexDirection="column" flexShrink={0}>
          {head.map((row, i) => (
            <Text key={`t${i}`}>
              {row.map((c, j) => (
                <Text key={`c${j}`} bold color={c.hot ? 'error' : 'text'}>{c.ch}</Text>
              ))}
            </Text>
          ))}
        </Box>
        <Text> </Text>
        {lines.map((line, i) => (
          <Text key={`b${i}`} color={HUD.faint}>{line}</Text>
        ))}
        <Text> </Text>
        <Box key="notes:delete-buttons" flexDirection={stack ? 'column' : 'row'} justifyContent="space-between" paddingX={2}>
          <Button plain key="m:notes:delete" onPress={() => void deleteNow($, ctx)}>
            <Text color="error">{label}</Text>
          </Button>
          <Button plain key="m:notes:cancel" onPress={() => void cancelDelete(ctx)}>
            <Text>cancel</Text>
          </Button>
        </Box>
      </Box>
    )
    const zone = { tab: 'Notes' as const, kind: 'modal' as const, from: frame.top + 2, to: frame.top + 2 + frame.height, offset: 0, columns: [frame.left, frame.left + frame.width] as [number, number], wheel: async () => undefined }
    return { box, zone }
  })()
  const fade = sheet ? { fade: { keep: new Set(['modal']) } } : {}
  if (st.view === 'cards') {
    st.cards ??= await listNotes($, st.root!)
    const now = await $.clock.now()
    // One blank cell, the frame and one pad space on each side: the tab's columns minus 6.
    const inner = Math.max(1, ctx.props.bodyColumns - 6)
    const side = (text: any) => (
      <Text>
        <Text color="promptBorder">│ </Text>
        {text}
        <Text color="promptBorder"> │</Text>
      </Text>
    )
    const q = st.search.toLowerCase()
    const order = (a: NoteRow, b: NoteRow) => (st.sortBy === 'time' ? a.stamp.mtimeMs - b.stamp.mtimeMs : a.name.localeCompare(b.name))
    const shown = st.cards.filter(c => c.name.toLowerCase().includes(q) || c.text.toLowerCase().includes(q)).sort((a, b) => (st.sortDesc ? order(b, a) : order(a, b)))
    // The arrow flips the order; the key switches time and name, each starting in its natural order: newest first, A to Z.
    const sortBy = (key: 'time' | 'name', desc: boolean) => {
      Object.assign(st, { sortBy: key, sortDesc: desc, top: 0 })
      $.ui.invalidate('ui.render')
    }
    // No notes to find: the search row hides and the list area takes its row.
    const bare = st.cards.length === 0
    const room = Math.max(0, rows - (bare ? 4 : 5))
    const win = cardWindow(shown.length, st.top, room)
    st.top = win.top
    const setTop = (to: number) => {
      st.top = Math.max(0, Math.min(to, shown.length * CARD - room))
      $.ui.invalidate('ui.render')
    }
    // The rule runs over both margins to the rail; left out of `rules`, so the rail does not join it.
    const cue = (key: string, arrow: string, n: number, press: () => void) => {
      const mid = ` ${n} more `
      const fill = Math.max(0, W + 2 * PAD - 2 - mid.length)
      return (
        <Box key={`${key}-row`} flexShrink={0} marginX={-PAD}>
          <Text color={TABLE_LINE}>{'╌'.repeat(Math.floor(fill / 2))}</Text>
          {/* The press covers the label. A Box makes it a card Button, which keeps a column for its pointer bar: that column is
              the label's leading space, under a cover. */}
          <Box flexShrink={0}>
            <Button plain key={key} onPress={press}>
              <Box key={`${key}:label`}>
                <Text hover={{ color: 'claude', bold: true }}>{arrow}</Text>
                <Text> </Text>
                <Text color="claude" hover={{ bold: true }}>{String(n)}</Text>
                <Text hover={{ color: 'claude', bold: true }}>{' more '}</Text>
              </Box>
            </Button>
            <Box key={`${key}:cover`} position="absolute" top={0} left={0} width={1}>
              <Text> </Text>
            </Box>
          </Box>
          <Text color={TABLE_LINE}>{'╌'.repeat(Math.ceil(fill / 2))}</Text>
        </Box>
      )
    }
    const blank = (key: string) => (
      <Box key={`${key}-row`} flexShrink={0}>
        <Text> </Text>
      </Box>
    )
    const searchKey = `notes:search:${st.searchN}`
    // Off the keys the field closes into its button, which takes a click; not mid-take, while the keys are on their way to it.
    if (st.searching && !ctx.props.isFocused && !taking) st.searching = false
    const typing = st.searching && ctx.props.isFocused
    const lead = `${basic ? '/' : String.fromCharCode(0xea6d)} `
    const across = W - cellsOf(lead)
    const label = !st.search ? 'type to find ' : cellsOf(st.search) > across - cellsOf('notes with ') - 9 ? '' : 'notes with '
    const head = lead + label
    // Typing, the caret marks mid-row while the field is empty, then the middle of the typed text does; the row stops at the right edge.
    // At rest no caret or Enter hint draws, so the text centres alone.
    const rest = Math.floor((W - cellsOf((head + st.search).trimEnd())) / 2)
    const typed = cellsOf(st.search)
    const anchored = Math.min(Math.floor(W / 2) - cellsOf(head) - Math.floor(Math.max(0, typed - 1) / 2), W - (cellsOf(head) + typed + 5 + 'open'.length))
    const edge = (l: string, r: string) => <Text color="promptBorder">{`${l}${'─'.repeat(inner + 2)}${r}`}</Text>
    return {
      body: (
        <Box flexDirection="column" height={rows} flexShrink={0}>
          <Box height={1} flexShrink={0}>
            <Box key="notes:title" width={W} justifyContent="center">
              <Text bold color={HUD.label}>Notes</Text>
            </Box>
            {/* The note view's back button, empty and inert: the focus ring its press leaves stays here, not on + new. */}
            <Box position="absolute" top={0} left={0}>
              <Button plain key="notes:back" onPress={() => undefined}><Text>{''}</Text></Button>
            </Box>
            <Box position="absolute" top={0} right={0}>
              <Button plain key="notes:new" onPress={() => void newDraft($)}>
                <Text color={HUD.action}>+ new</Text>
              </Button>
            </Box>
          </Box>
          {rule}
          {!bare && (
            <Box key="notes:search" justifyContent="flex-start" flexShrink={0}>
              {st.searching && <Text>{' '.repeat(Math.max(0, typing ? anchored : rest))}</Text>}
              {st.searching && <Text>{lead}</Text>}
              {st.searching && <Text color={HUD.faint}>{label}</Text>}
              {st.searching && (
                <Box width={capWidth(st.search, 'open', across - (st.search ? cellsOf(label) : 0))} flexShrink={0}>
                  <Input key={searchKey} value={seedOf(searchKey, st.search)} submitLabel="open" autoFocus onInput={v => ((st.search = fitField($, v, across - 9, st.search, () => st.searchN++)), (st.top = 0), $.ui.invalidate('ui.render'))} onSubmit={() => (shown[0] ? void openNote($, shown[0].path) : undefined)} />
                </Box>
              )}
              {!st.searching && (
                // The whole row presses. Out into the left pad, as a card: the Box makes it a card Button, which keeps the pad's
                // column for its pointer bar; the cover hides the bar.
                <Box marginLeft={-PAD} flexShrink={0}>
                  <Button plain key="notes:search-open" onPress={() => void takeSearch($)}>
                    <Box key="notes:search-open:row" width={W}>
                      <Text>{' '.repeat(Math.max(0, rest))}</Text>
                      {/* Each piece lights in one accent while the row is hovered, as kit's press rows do. */}
                      <Text hover={{ color: 'claude', bold: true }}>{lead}</Text>
                      <Text color={HUD.faint} hover={{ color: 'claude', bold: true }}>{label}</Text>
                      <Text hover={{ color: 'claude', bold: true }}>{st.search}</Text>
                      {/* A press lands only on drawn cells, so blanks fill the rest of the row. */}
                      <Text>{' '.repeat(Math.max(0, W - Math.max(0, rest) - cellsOf(head + st.search)))}</Text>
                    </Box>
                  </Button>
                  <Box key="notes:search-open:cover" position="absolute" top={0} left={0} width={1}>
                    <Text> </Text>
                  </Box>
                </Box>
              )}
            </Box>
          )}
          {win.above > 0 ? (
            cue('notes:up', '↑', win.above, () => setTop(0))
          ) : shown.length > 0 ? (
            <Box key="notes:up-row" flexShrink={0} justifyContent="space-between">
              <Box>
                {/* Each goes bold on its own hover. */}
                <Button plain key="notes:sort-dir" hover={{ scope: 'notes:sort-dir' }} onPress={() => sortBy(st.sortBy, !st.sortDesc)}>
                  <Text color="claude" hover={{ scope: 'notes:sort-dir', bold: true }}>{st.sortDesc ? '↓' : '↑'}</Text>
                </Button>
                <Text> </Text>
                <Button plain key="notes:sort-key" hover={{ scope: 'notes:sort-key' }} onPress={() => (st.sortBy === 'time' ? sortBy('name', false) : sortBy('time', true))}>
                  <Text color="claude" hover={{ scope: 'notes:sort-key', bold: true }}>{st.sortBy}</Text>
                </Button>
              </Box>
              {/* A query lights the count: the number in claude, the word in the text colour. */}
              {st.search ? (
                <Box>
                  <Text color="claude">{String(shown.length)}</Text>
                  <Text>{' total'}</Text>
                </Box>
              ) : (
                <Text color={HUD.faint}>{`${shown.length} total`}</Text>
              )}
            </Box>
          ) : (
            blank('notes:up')
          )}
          {/* Out into the left pad: a card Button keeps its bar column there. */}
          <Box marginLeft={-PAD} height={room} flexShrink={0} flexDirection="column" overflow="hidden">
            {shown.length === 0 && (
              // The card centres on the whole body, as History's does: up past the title, rule and blank row above the list.
              <Box key="notes:empty" paddingLeft={PAD} flexDirection="column" flexShrink={0} marginTop={bare ? -3 : 0}>
                {bare ? (
                  emptyNote(
                    ctx.el,
                    rows,
                    'No notes yet',
                    <Text color={HUD.faint}>Your own notes for this project.</Text>,
                    <Text color={HUD.faint}>+ new to start one.</Text>,
                  )
                ) : (
                  <Text color={HUD.faint}>{`No note matches "${st.search}".`}</Text>
                )}
              </Box>
            )}
            {/* Scrolled by rows: the list starts at the top card and moves up by the rows cut off it. */}
            <Box key="notes:rows" marginTop={-(win.top % CARD)} flexShrink={0} flexDirection="column">
            {shown.slice(Math.floor(win.top / CARD), Math.ceil((win.top + room) / CARD)).map((card, i) => {
              const age = ageText(card.stamp.mtimeMs, now)
              const name = cutLine(card.name, Math.max(1, inner - cellsOf(age) - 1))
              const first = matchPreview(card, st.search, inner)
              const scope = `notes:hover:${fnv1a(card.name)}`
              return (
                <Box key={`notes:clip:${card.name}`} flexDirection="column" height={Math.min(CARD, room + (win.top % CARD) - i * CARD)} flexShrink={0} overflow="hidden" hover={{ scope }}>
                  {/* A Box inside makes it a card Button: the pointer bars its left column, which the cover hides, instead of inverting it. */}
                  <Button plain key={`notes:card:${card.name}`} onPress={() => void openNote($, card.path)}>
                    <Box>
                      <Text>
                        {edge('╭', '╮')}
                        {'\n'}
                        {side(
                          <Text>
                            <Text bold>{name}</Text>
                            <Text>{' '.repeat(Math.max(1, inner - cellsOf(name) - cellsOf(age)))}</Text>
                            <Text color={HUD.faint}>{age}</Text>
                          </Text>,
                        )}
                        {'\n'}
                        {side(
                          <Text>
                            <Text color={HUD.faint}>{first}</Text>
                            <Text>{' '.repeat(Math.max(0, inner - cellsOf(first)))}</Text>
                          </Text>,
                        )}
                      </Text>
                    </Box>
                  </Button>
                  <Box flexShrink={0}>
                    <Box width={1} flexGrow={1} height={1} overflow="hidden">
                      <Button plain key={`notes:card:${card.name}:fill`} onPress={() => void openNote($, card.path)}>
                        <Box>
                          <Text color="promptBorder">{`╰${'─'.repeat(inner + 1)}`}</Text>
                        </Box>
                      </Button>
                    </Box>
                    <Box key={`notes:card:${card.name}:edge`} display="none" hover={{ scope, display: 'flex' }}>
                      <Text> </Text>
                      <Button plain key={`notes:card:${card.name}:at`} onPress={() => void fillPath($, card.path)}>
                        <Text color={HUD.action}>@</Text>
                      </Button>
                      <Text color="promptBorder">{' │'}</Text>
                      <Text> </Text>
                      <Button plain key={`notes:card:${card.name}:trash`} onPress={() => void askDelete($, ctx, card, 'card')}>
                        <Text color="error">{trash}</Text>
                      </Button>
                      <Text> </Text>
                    </Box>
                    <Text color="promptBorder">─╯</Text>
                  </Box>
                  <Box key={`notes:card:${card.name}:cover`} position="absolute" top={0} left={0} width={1} height={CARD}>
                    <Text>{Array(CARD).fill(' ').join('\n')}</Text>
                  </Box>
                </Box>
              )
            })}
            </Box>
          </Box>
          {win.below > 0 ? cue('notes:down', '↓', win.below, () => setTop(win.top + Math.max(1, win.full) * CARD)) : blank('notes:down')}
          {sheet?.box}
        </Box>
      ),
      zones: sheet ? [sheet.zone] : open ? [] : [{ tab: 'Notes', kind: 'list', from: 4, to: 4 + room, offset: ctx.props.scroll.offset, wheel: async by => setTop(win.top + by) }],
      trace: { tab: 'Notes' },
      rules: [1],
      ...fade,
    }
  }
  const mount = st.remount
  const key = `notes:field:${mount}`
  const backGlyph = basic ? '‹' : String.fromCharCode(0xea9b)
  const menuGlyph = basic ? '≡' : String.fromCharCode(0xeb94)
  // Room beside the wider edge button and a 2-cell gap, on both sides, so the title stays centred.
  const edge = Math.max(cellsOf(backGlyph), cellsOf(`@ mention  ${menuGlyph}`)) + 2
  const title = cutLine(nameOf(st), Math.max(1, W - 2 * edge))
  const name = nameOf(st)
  const nameKey = `notes:name:${st.nameN}`
  const live = !!st.path
  // The card is 8 rows at top 1; a shorter body lifts it beside the menu button and drops the divider.
  const short = rows < 10
  const unpin = () => {
    st.menuPinned = false
    $.ui.invalidate('ui.render')
  }
  const item = (id: string, label: string, act: (path: string) => unknown, color?: string) => (
    <Button
      plain
      key={`notes:menu:${id}`}
      onPress={async () => {
        unpin()
        if (st.path) await act(st.path)
      }}
    >
      <Text color={color ?? (live ? undefined : HUD.faint)}>{label.padEnd(LABEL)}</Text>
    </Button>
  )
  const divider = (id: string) => (
    <Box key={`notes:menu-rule:${id}`} marginLeft={-1}>
      <Text color="promptBorder">{'─'.repeat(LABEL + 1)}</Text>
    </Box>
  )
  // The divider's last cell sits on the covered border column, so it is drawn over the cover.
  const cover = (row: number) => (
    <Box key={`notes:menu-cover:${row}`} position="absolute" top={row} right={0}>
      <Text color="promptBorder">─</Text>
    </Box>
  )
  const menu = (
    <Box
      key="notes:menu-card"
      position="absolute"
      top={short ? 0 : 1}
      right={short ? 2 : -PAD}
      display={st.menuPinned ? 'flex' : 'none'}
      hover={st.menuPinned ? undefined : { scope: 'notes:menu', display: 'flex' }}
    >
      <Box flexDirection="column" borderStyle="round" borderColor="promptBorder" backgroundColor={MENU_BG} paddingLeft={1}>
        {item('copy-path', 'Copy path', async () => {
          const rel = `${NOTE_DIR}/${name}.md`
          if (await copyText($, rel)) $.ui.toast(`copied ${rel}`)
        })}
        {item('copy-abs', 'Copy absolute path', async p => {
          if (await copyText($, p)) $.ui.toast(`copied ${p}`)
        })}
        {item('open-editor', 'Open in editor', async p => {
          const launched = await $.process.run(['sh', '-c', OPEN_EDITOR_SH, 'sh', p]).catch(() => undefined)
          $.ui.toast(launched?.exitCode === 0 ? `opened ${name}` : `failed to open ${name}`)
        })}
        {item('show-folder', 'Show in folder', async p => {
          const uri = `file://${p.split('/').map(encodeURIComponent).join('/')}`
          const launched = await $.process.run(['sh', '-c', SHOW_IN_FOLDER_SH, 'sh', p, uri]).catch(() => undefined)
          $.ui.toast(launched?.exitCode === 0 ? `opened ${name}` : `failed to open ${name}`)
        })}
        {!short && divider('2')}
        {item('delete', 'Delete', () => (st.stamp ? askDelete($, ctx, { path: st.path!, name, text: st.text, stamp: st.stamp }, 'note') : undefined), live ? 'error' : undefined)}
      </Box>
      {!short && (
        <Box position="absolute" top={0} left={0}>
          <Text color="promptBorder">┬</Text>
        </Box>
      )}
      {!short && cover(0)}
      {!short && <Box position="absolute" top={1} bottom={1} right={0} width={1} backgroundColor={MENU_BG} />}
      {!short && cover(MENU_ROWS - 1)}
      {!short && cover(MENU_ROWS + 1)}
    </Box>
  )
  const body = (
    <Box flexDirection="column" height={rows} flexShrink={0}>
      <Box height={1} flexShrink={0}>
        <Box width={W} justifyContent="center">
          {st.naming === undefined ? (
            <Button
              plain
              key="notes:title"
              onPress={async () => {
                st.naming = name
                st.nameN++
                $.ui.invalidate('ui.render')
                // With the caret in the prompt the pane holds no keys, and the field does not draw until it does; take them, as takeSearch does.
                escapeSent.value = true
                await $.ui.open({ ...paneBase, closeOnEscape: true, focus: true }).catch(() => undefined)
                await $.ui.focus({ requestId: 'margin', key: `notes:name:${st.nameN}` }).catch(() => undefined)
              }}
            >
              <Text bold color={HUD.label}>{title}</Text>
            </Button>
          ) : (
            <Box width={capWidth(st.naming, 'rename', W - 2 * edge)} flexShrink={0}>
              <Input key={nameKey} value={seedOf(nameKey, st.naming)} submitLabel="rename" autoFocus onInput={v => ((st.naming = fitField($, v, W - 2 * edge - 5 - 'rename'.length, st.naming ?? '', () => st.nameN++)), $.ui.invalidate('ui.render'))} onSubmit={v => void renameTo($, v)} />
            </Box>
          )}
        </Box>
        <Box position="absolute" top={0} left={0}>
          <Button plain key="notes:back" onPress={() => void goCards($)}>
            <Text color="claude">{backGlyph}</Text>
          </Button>
        </Box>
        <Box position="absolute" top={0} right={0}>
          <Button plain key="notes:mention" onPress={() => void (st.path && fillPath($, st.path))}>
            <Text color={live ? HUD.action : HUD.faint}>@ mention</Text>
          </Button>
          <Text>  </Text>
          <Button
            plain
            key="notes:menu"
            hover={st.menuPinned ? undefined : { scope: 'notes:menu' }}
            onPress={() => {
              st.menuPinned = !st.menuPinned
              $.ui.invalidate('ui.render')
            }}
          >
            <Text color="claude" inverse={st.menuPinned}>{menuGlyph}</Text>
          </Button>
        </Box>
      </Box>
      {rule}
      <Input key={key} value={seedOf(key, st.text)} placeholder={ctx.props.isFocused ? undefined : PLACEHOLDER} submitLabel="save" autoFocus onInput={v => typeIn($, v, mount)} onSubmit={v => void submit($, v, mount)} rows={Math.max(2, rows - 2 - (st.deleted ? 1 : 0))} />
      {st.deleted && (
        <Box key="notes:bar">
          <Text color={HUD.dirty}>Note file was deleted. </Text>
          <Button plain key="notes:restore" onPress={() => void restoreNote($)}>
            <Text color={HUD.action}>[restore]</Text>
          </Button>
        </Box>
      )}
      {menu}
      {sheet?.box}
    </Box>
  )
  return {
    body,
    zones: sheet ? [sheet.zone] : [],
    ...fade,
    trace: { tab: 'Notes' },
    rules: [1, ...(!short && st.menuPinned ? [MENU_ROWS + 2] : [])],
    tees: short || st.menuPinned ? [] : [{ row: MENU_ROWS + 2, scope: 'notes:menu' }],
  }
}
