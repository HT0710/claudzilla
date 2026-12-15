import type { EngineInterface } from 'claude-code'
import type { TabCtx, TabDraw } from './kit'
import { cardList, leaveSearch } from './card-list'
import type { ListState } from './card-list'
import { listMemories, memoryFolder } from './memory-files'
import type { MemoryRow } from './memory-files'
import { noteRoot } from './notes-file'
import { fillPath } from './tab-notes'

type State = ListState & { view: 'cards' | 'reader'; root?: string; folder?: string; cards?: MemoryRow[]; loading?: Promise<void> }

const fresh = (): State => ({ view: 'cards', search: '', searchN: 0, searching: false, sortBy: 'time', sortDesc: true, top: 0, taking: false })
// Module state outlives a mount; tests reset it through resetMemory.
let state = fresh()

export function resetMemory(): void {
  state = fresh()
}

export function leaveMemorySearch(element: string | undefined): boolean {
  return state.view === 'cards' && leaveSearch(state, 'memory', element)
}

export async function memoryTick($: EngineInterface): Promise<void> {
  const st = state
  if (!st.folder) return
  st.cards = await listMemories($, st.folder, st.cards ?? [])
  $.ui.invalidate('ui.render')
}

export async function draw($: EngineInterface, ctx: TabCtx): Promise<TabDraw> {
  const { Box } = ctx.el
  const st = state
  st.loading ??= (async () => {
    st.root = await noteRoot($)
    st.folder = await memoryFolder($, st.root)
    st.cards = await listMemories($, st.folder)
  })().catch(e => {
    st.loading = undefined
    throw e
  })
  await st.loading
  const rows = Math.max(0, ctx.props.scroll.bodyRows)
  const list = await cardList($, ctx, st, {
    prefix: 'memory',
    title: 'Memory',
    cards: (st.cards ?? []).map(m => ({ ...m, id: m.file, hay: [m.name, m.description, m.type ?? '', m.text], desc: m.description, tag: m.type })),
    empty: { title: 'No memories yet', lines: ['Claude saves what it learns here.'] },
    noMatch: query => `No memory matches "${query}".`,
    onOpen: () => undefined,
    onFill: path => fillPath($, path),
  })
  return {
    body: (
      <Box flexDirection="column" height={rows} flexShrink={0}>
        {list.body}
      </Box>
    ),
    zones: [{ tab: 'Memory', kind: 'list', from: 4, to: 4 + list.room, offset: ctx.props.scroll.offset, wheel: async by => list.wheel(by) }],
    trace: { tab: 'Memory' },
    rules: [1],
  }
}
