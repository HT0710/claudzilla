import type { EngineInterface } from 'claude-code'
import { HUD, clock, line } from './kit'
import type { TabCtx, TabDraw } from './kit'
import { latestNote, noteRoot, readNote, resetFallback } from './notes-file'
import type { Stamp } from './notes-file'
import { seedOf } from './tab-file'

type State = {
  root?: string
  path?: string
  text: string
  stamp?: Stamp
  typed?: string
  remount: number
  status: string
  savedAt?: number
  gen: number
  excluded: boolean
  deleted: boolean
  lost: boolean
  trace: string[]
  // Shared by overlapping draws, so none seeds the field before the note is read.
  loading?: Promise<void>
}

const fresh = (): State => ({ text: '', remount: 0, status: '', gen: 0, excluded: false, deleted: false, lost: false, trace: [] })
// Module state outlives a mount; tests reset it through resetNotes.
let state = fresh()

export function resetNotes(): void {
  state = fresh()
  resetFallback()
}

const PLACEHOLDER = 'Write a note. It saves as you type and stays across sessions.'

export async function draw($: EngineInterface, ctx: TabCtx): Promise<TabDraw> {
  const { Box, Button, Input, Text } = ctx.el
  // A draw from an earlier mount must not write into a later state.
  const st = state
  st.loading ??= (async () => {
    st.root = await noteRoot($)
    st.path = await latestNote($, st.root)
    const read = st.path ? await readNote($, st.path) : undefined
    if (read) {
      st.text = read.text
      st.stamp = read.stamp
      st.status = `saved ${clock(read.stamp.mtimeMs)}`
    }
  })().catch(e => {
    st.loading = undefined
    throw e
  })
  await st.loading
  const rows = Math.max(0, ctx.props.scroll.bodyRows)
  const key = `notes:field:${st.remount}`
  const file = st.path?.slice(st.path.lastIndexOf('/') + 1) ?? ''
  const body = (
    <Box flexDirection="column" height={rows} flexShrink={0}>
      <Box>
        <Box key="notes:title" flexGrow={1} justifyContent="center">
          <Text bold color={HUD.label}>Notes</Text>
        </Box>
        {st.stamp && (
          <Button plain key="notes:at" onPress={() => undefined}>
            <Text color={HUD.action}>@</Text>
          </Button>
        )}
      </Box>
      <Input key={key} value={seedOf(key, st.text)} placeholder={PLACEHOLDER} submitLabel="save" onSubmit={() => undefined} rows={Math.max(2, rows - 2 - (st.deleted ? 1 : 0))} />
      <Box key="notes:status">{line(ctx.el, <Text color={HUD.faint}>{st.status}</Text>, <Text color={HUD.faint}>{file}</Text>)}</Box>
    </Box>
  )
  return { body, zones: [], trace: { tab: 'Notes' } }
}
