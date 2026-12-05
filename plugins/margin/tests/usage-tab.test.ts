import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import { read } from 'claude-code'
import { USAGE, applyPalette } from '../hooks/kit'
import { mergePalette } from '../hooks/palette'
import { barColour, pickUsage, usage } from '../hooks/tab-usage'
import type { UsageState } from '../hooks/tab-usage'

test('applyPalette fills the USAGE holder from the user palette', () => {
  applyPalette(mergePalette({ hud: { model: '#123456' }, margin: { usage: { skills: '#654321' } } }).palette)
  expect([USAGE.model, USAGE.skills]).toEqual(['#123456', '#654321'])
})
// The test body's `$` has no `state` (read/update would throw), and the harness exposes no store: a minimal `$.state`
// stands in. `read` and `update` run for real on it, so the atom default fills the unset value as in the engine.
test('pickUsage writes the change into the store', async () => {
  const held = new Map<string, unknown>()
  const $ = {
    state: {
      get: async (a: { key: string }) => ({ value: held.get(a.key), version: 1 }),
      set: async (a: { key: string }, value: unknown) => (held.set(a.key, value), { isSet: true, version: 2 }),
    },
  } as any
  await pickUsage($, { span: 'week', split: 'agent' })
  expect(await read($, usage)).toEqual({ at: 0, span: 'week', split: 'agent', failed: false })
})

// The test body's `$` has no `state`: the pane's reads of the `tab` and `usage` keys are answered here.
const seedUsage = (on: Parameters<TestBody>[1], state: UsageState) =>
  on('state.get', (_$, e, next) => (e.key === 'usage' ? { value: { value: state, version: 1 } } : e.key === 'tab' ? { value: { value: 'Usage', version: 1 } } : next(e)) as any)
const quiet = (on: Parameters<TestBody>[1]) => {
  on('clock.now', () => ({ value: 0 }))
  on('env.get', () => ({ value: '/home/me' }))
  on('session.id', () => ({ value: 'chat-1' }))
  on('fs.read', () => ({ value: '' }))
}
const props = { title: 'Panel', isFocused: false, bodyColumns: 71, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const mountUsage = async ($: Parameters<TestBody>[0]) => $.ui.mount({ plugin: 'margin', surface: 'terminal', component: 'Pane', props, requestId: 'margin' })
// Every Text in the drawn tree: its own string and colour, in order.
const texts = async (ui: { drawn: () => Promise<unknown> }) => {
  const out: { text: string; color?: string }[] = []
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const kids = [n.children, n.props?.children].flat().filter(x => x !== undefined && x !== null)
    if (n.type === 'Text') out.push({ text: kids.filter(x => typeof x === 'string').join(''), color: n.props?.color })
    walk(kids)
  }
  walk(await ui.drawn())
  return out
}
const row = (id: string, kind: string, tokens: number) => ({ id, name: id, kind, tokens, color: 'x', isDeferred: kind === 'deferred' }) as any
const breakdown = (extra: object = {}): any => ({
  categories: [
    row('system_tools', 'used', 18400),
    row('mcp_tools', 'used', 6000),
    row('system_prompt', 'used', 3100),
    row('memory_files', 'used', 9200),
    row('skills', 'used', 2000),
    row('messages', 'used', 50300),
    row('free_space', 'free', 81000),
    row('autocompact_buffer', 'buffer', 30000),
  ],
  totalTokens: 89000,
  rawMaxTokens: 200000,
  memoryFiles: Array(11).fill({}),
  mcpTools: Array(86).fill({}),
  agents: Array(5).fill({}),
  ...extra,
})
const state = (b: any, sessionRequests = 3): UsageState => ({ at: 1, span: 'session', split: 'model', failed: false, breakdown: b, result: { sessionRequests } as any })

test('the CONTEXT title counts come from the breakdown', async ($, on) => {
  quiet(on)
  seedUsage(on, state(breakdown({ skills: { totalSkills: 65 } })))
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('CONTEXT')
  expect(all).toContain('86 mcp  5 agents  11 mem  65 skills')
})

test('a breakdown with no skills draws no skills count', async ($, on) => {
  quiet(on)
  seedUsage(on, state(breakdown()))
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('86 mcp  5 agents  11 mem')
  expect(all).not.toContain('skills ')
})

test('the grid is 100 cells in each category colour and the legend lists tokens and percent', async ($, on) => {
  quiet(on)
  seedUsage(on, state(breakdown()))
  const t = await texts(await mountUsage($))
  const cells = t.filter(x => /^[■□▪] $/.test(x.text))
  // Each legend row repeats its category's glyph once, so every count is the grid's plus 1.
  expect(cells).toHaveLength(108)
  // The mounted plugin has its own palette holders, so cells are told apart by colour, not by a palette value.
  expect([...new Set(cells.map(x => x.color))]).toHaveLength(8)
  expect(cells.filter(x => x.color === cells.find(c => c.text === '□ ')!.color)).toHaveLength(41)
  expect(cells.filter(x => x.color === cells.find(c => c.text === '▪ ')!.color)).toHaveLength(16)
  expect(cells.filter(x => x.text === '□ ')).toHaveLength(41)
  expect(cells.filter(x => x.text === '▪ ')).toHaveLength(16)
  const all = t.map(x => x.text).join('')
  expect(all).toContain(' 18.4k    9%')
  expect(all).toContain('used of 200k')
  expect(all).toContain('   89k   45%')
})

test('before the first reply the title reads 0k / 200k and one faint row waits', async ($, on) => {
  quiet(on)
  seedUsage(on, state(breakdown(), 0))
  const t = await texts(await mountUsage($))
  const all = t.map(x => x.text).join('')
  expect(all).toContain('0k / 200k')
  expect(t.find(x => x.text === 'waiting for the first reply')).toBeDefined()
  expect(t.filter(x => /^[■□▪] $/.test(x.text))).toHaveLength(0)
})

test('until the first read lands, the pane draws only the CONTEXT and SPENT titles', async ($, on) => {
  quiet(on)
  seedUsage(on, { at: 0, span: 'session', split: 'model', failed: false })
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('CONTEXT')
  expect(all).toContain('SPENT')
  expect(all).not.toContain('used of')
  expect(all).not.toContain('nothing yet')
})

test('with a breakdown but no SPENT read yet, SPENT draws its title only', async ($, on) => {
  quiet(on)
  seedUsage(on, { at: 1, span: 'session', split: 'model', failed: false, breakdown: breakdown() })
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('SPENT')
  expect(all).not.toContain('nothing yet')
})

test('a breakdown with no categories array draws without throwing', async ($, on) => {
  quiet(on)
  seedUsage(on, state(breakdown({ categories: undefined })))
  expect((await texts(await mountUsage($))).map(t => t.text).join('')).toContain('CONTEXT')
})

const ramp = { rampLow: '#000000', rampHigh: '#ffffff', rampHot: '#ff0000' }
test('a zero share is the midpoint of rampLow and rampHigh', () => {
  expect(barColour(0, ramp)).toBe('#808080')
})
test('a full share is rampHot', () => {
  expect(barColour(100, ramp)).toBe('#ff0000')
})

const spent = (over: object = {}, sessionRequests = 3): UsageState => ({
  at: 1, span: 'session', split: 'model', failed: false, breakdown: breakdown(),
  result: {
    sessionRequests, unpriced: 0, agentsRan: 7, total: { usd: 7.42, requests: 9, note: '12 turns' },
    causes: [{ cause: 'chat', usd: 2.75 }, { cause: 'agents', usd: 4.1, note: '7 run' }, { cause: 'cacheReread', usd: 0.12, note: '2 missed' }],
    ...over,
  } as any,
})

test('SPENT rows sort by dollars with dollars, percent, notes and the total', async ($, on) => {
  quiet(on)
  seedUsage(on, spent())
  const t = await texts(await mountUsage($))
  const all = t.map(x => x.text).join('')
  expect(all.indexOf('agents  ')).toBeLessThan(all.indexOf('chat  '))
  expect(all.indexOf('chat  ')).toBeLessThan(all.indexOf('cache re-read'))
  // A row's own text, its bar, percent and note are separate Texts, drawn in that order.
  expect(all).toMatch(/agents +\$4\.10/)
  expect(t.map(x => x.text)).toContain('   55%')
  expect(all).toContain('7 run')
  expect(all).toContain('≈ $7.42')
  expect(all).toContain('12 turns')
  expect(all).toContain('for session ▾')
  const bars = t.filter(x => /^━+$/.test(x.text))
  expect(bars).toHaveLength(3)
  // The rule ends at the dollar column: name 15 + longest bar + dollar field 7 ("$7.42" + 2).
  expect(t.filter(x => /^─+$/.test(x.text)).at(-1)!.text).toHaveLength(15 + bars[0]!.text.length + 7)
})

test('the missed-cache note has its own colour, not the dim one', async ($, on) => {
  quiet(on)
  seedUsage(on, spent())
  const t = await texts(await mountUsage($))
  const miss = t.find(x => x.text.includes('2 missed'))!
  const run = t.find(x => x.text.includes('7 run'))!
  expect(miss.color).not.toBe(run.color)
})

test('unpriced responses join the total note', async ($, on) => {
  quiet(on)
  seedUsage(on, spent({ unpriced: 2 }))
  expect((await texts(await mountUsage($))).map(t => t.text).join('')).toContain('12 turns · 2 unpriced')
})

test('a span with a 0 total shows nothing yet and no rows', async ($, on) => {
  quiet(on)
  seedUsage(on, { ...spent({ causes: [{ cause: 'chat', usd: 0 }], total: { usd: 0, requests: 0, note: '0 sessions' } }), span: 'week' })
  const t = await texts(await mountUsage($))
  expect(t.find(x => x.text === 'nothing yet')).toBeDefined()
  expect(t.filter(x => /^━+$/.test(x.text))).toHaveLength(0)
})

test('before the first reply SPENT keeps its title and says nothing yet', async ($, on) => {
  quiet(on)
  seedUsage(on, spent({ causes: [], total: { usd: 0, requests: 0, note: '0 turns' } }, 0))
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('SPENT')
  expect(all).toContain('nothing yet')
})
