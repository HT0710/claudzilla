import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import { read } from 'claude-code'
import { USAGE, applyPalette } from '../hooks/kit'
import { mergePalette } from '../hooks/palette'
import { barColour, draw, pickUsage, readUsage, usage, usageMenuPinned, usageUnpin } from '../hooks/tab-usage'
import type { UsageState } from '../hooks/tab-usage'

test('applyPalette fills the USAGE holder from the user palette', () => {
  applyPalette(mergePalette({ hud: { model: '#123456' }, margin: { usage: { skills: '#654321' } } }).palette)
  expect([USAGE.model, USAGE.skills]).toEqual(['#123456', '#654321'])
})
// The test body's `$` has no `state` (read/update would throw), and the harness exposes no store: a minimal `$.state`
// stands in. `read` and `update` run for real on it, so the atom default fills the unset value as in the engine.
test('pickUsage writes the change into the store', async () => {
  const held = new Map<string, unknown>()
  const runs: string[][] = []
  const $ = {
    // The read a span change starts: its process answers a tick late, after the assertions.
    env: { get: async () => '/home/me' },
    session: { id: async () => 'chat-1', usage: async () => undefined },
    clock: { now: async () => 1 },
    process: { run: (argv: string[]) => (runs.push(argv), new Promise(r => setTimeout(() => r({ exitCode: 1, stdout: '', stderr: '' }), 0))) },
    state: {
      get: async (a: { key: string }) => ({ value: held.get(a.key), version: 1 }),
      set: async (a: { key: string }, value: unknown) => (held.set(a.key, value), { isSet: true, version: 2 }),
    },
  } as any
  await pickUsage($, { span: 'week', split: 'agent' })
  expect(await read($, usage)).toEqual({ at: 0, span: 'week', split: 'agent', failed: false })
  await new Promise(r => setTimeout(r, 20))
  expect(runs[0]).toEqual(expect.arrayContaining(['--span', 'week']))
})

test("a read for a span the user left does not overwrite the new span's", async () => {
  const held = new Map<string, unknown>()
  let n = 0
  const json = (usd: number) => JSON.stringify({ span: 'session', causes: [], total: { usd, requests: 1, note: '' }, unpriced: 0, sessionRequests: 1, agentsRan: 0, splits: { model: [], agent: [], session: [], day: [] } })
  const $ = {
    env: { get: async () => '/home/me' },
    session: { id: async () => 'chat-1', usage: async () => undefined },
    // The first read starts at time 1 and is slow; the second, for another span, starts at 2 and is fast.
    clock: { now: async () => ++n },
    process: {
      run: (argv: string[]) => {
        const slow = n === 1
        return new Promise(r => setTimeout(() => r({ exitCode: 0, stdout: json(slow ? 1 : 2), stderr: '' }), slow ? 60 : 0))
      },
    },
    state: {
      get: async (a: { key: string }) => ({ value: held.get(a.key), version: 1 }),
      set: async (a: { key: string }, value: unknown) => (held.set(a.key, value), { isSet: true, version: 2 }),
    },
  } as any
  await Promise.all([
    readUsage($),
    new Promise(r => setTimeout(r, 10)).then(() => (held.set('usage', { at: 0, span: 'week', split: 'model', failed: false }), readUsage($))),
  ])
  expect((await read($, usage)).result!.total.usd).toBe(2)
})


// A `$` whose process.run is held open until `release`, with the store seeded from `held`.
const slowProcess = (span: string) => {
  const held = new Map<string, unknown>([['usage', { at: 0, span, split: 'model', failed: false }]])
  const runs: { argv: string[]; init: any }[] = []
  const $ = {
    env: { get: async () => '/home/me' },
    session: { id: async () => 'chat-1', usage: async () => undefined },
    clock: { now: async () => 1 },
    process: { run: (argv: string[], init: any) => (runs.push({ argv, init }), new Promise(r => setTimeout(() => r({ exitCode: 1, stdout: '', stderr: '' }), 40))) },
    state: {
      get: async (a: { key: string }) => ({ value: held.get(a.key), version: 1 }),
      set: async (a: { key: string }, value: unknown) => (held.set(a.key, value), { isSet: true, version: 2 }),
    },
  } as any
  return { $, held, runs }
}

test('the cost-log subprocess may run ten minutes', async () => {
  const { $, runs } = slowProcess('month')
  await readUsage($)
  expect(runs[0].init).toEqual({ timeoutMs: 600000 })
})

test('overlapping reads of one span start one subprocess', async () => {
  const { $, runs } = slowProcess('week')
  await Promise.all([readUsage($), readUsage($), readUsage($)])
  expect(runs).toHaveLength(1)
  // The dropped calls leave exactly one trailing read, started after the first resolved.
  await new Promise(r => setTimeout(r, 100))
  expect(runs).toHaveLength(2)
})

test('a read with nothing dropped starts no trailing read', async () => {
  const { $, runs } = slowProcess('week')
  await readUsage($)
  await new Promise(r => setTimeout(r, 100))
  expect(runs).toHaveLength(1)
})

test('a read for another span starts while one runs', async () => {
  const { $, held, runs } = slowProcess('week')
  await Promise.all([readUsage($), new Promise(r => setTimeout(r, 10)).then(() => (held.set('usage', { at: 0, span: 'month', split: 'model', failed: false }), readUsage($)))])
  expect(runs.map(r => r.argv[r.argv.indexOf('--span') + 1])).toEqual(['week', 'month'])
})

test('readUsage stores the breakdown nested under the session usage context', async () => {
  const { $, held } = slowProcess('session')
  $.session.usage = async () => ({ startedAt: 0, context: { breakdown: breakdown() }, rateLimits: {}, cost: {} })
  $.process.run = async () => ({ exitCode: 0, stdout: JSON.stringify({ span: 'session', causes: [], total: { usd: 0, requests: 1, note: '' }, unpriced: 0, sessionRequests: 1, agentsRan: 0, splits: { model: [], agent: [], session: [], day: [] } }), stderr: '' })
  await readUsage($)
  const s = (await read($, usage)) as UsageState
  expect(s.breakdown!.categories).toHaveLength(8)
  const el = { Box: 'Box', Button: 'Button', Text: 'Text' } as any
  const body = (await draw($, { props: { ...props, bodyColumns: 67 }, signal: new AbortController().signal, el, pick: async () => {}, setModal: async () => {} } as any)).body
  expect(JSON.stringify(body)).toContain('   89k')
  expect(held.size).toBe(1)
})

test('both menu cards are the last children of the pane root, in tab-body rows under their chips', async () => {
  const held = new Map<string, unknown>([['usage', withSplit('session', 2)]])
  const $ = { state: { get: async (a: { key: string }) => ({ value: held.get(a.key), version: 1 }), set: async () => ({ isSet: true, version: 2 }) } } as any
  const el = { Box: 'Box', Button: 'Button', Text: 'Text' } as any
  const { body } = await draw($, { props: { ...props, bodyColumns: 67 }, signal: new AbortController().signal, el, pick: async () => {}, setModal: async () => {} } as any)
  const kids = (body as any).children
  expect(kids.slice(-2).map((c: any) => c.props.key)).toEqual(['usage:span-card', 'usage:split-card'])
  expect(kids.slice(-2).map((c: any) => c.props.position)).toEqual(['absolute', 'absolute'])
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

test('each grid row keeps its width: the glyph Text sits in a Box with flexShrink 0', async ($, on) => {
  quiet(on)
  seedUsage(on, state(breakdown()))
  const ui = await $.ui.mount({ plugin: 'margin', surface: 'terminal', component: 'Pane', props: { ...props, bodyColumns: 60 }, requestId: 'margin' })
  const grids: any[] = []
  const walk = (n: any, parent?: any) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(c => walk(c, parent))
    const kids = [n.children, n.props?.children].flat().filter(x => x !== undefined && x !== null)
    if (n.type === 'Text' && kids.filter((k: any) => k?.type === 'Text').length === 10) grids.push(parent)
    walk(kids, n)
  }
  walk(await ui.drawn())
  expect(grids).toHaveLength(10)
  expect(grids.map(g => g?.props?.flexShrink)).toEqual(Array(10).fill(0))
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

test('a span pick with the old span result draws no figures until the new read lands', async ($, on) => {
  quiet(on)
  seedUsage(on, { ...spent(), span: 'month' })
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('for month')
  expect(all).not.toContain('≈ $')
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
    span: 'session', sessionRequests, unpriced: 0, agentsRan: 7, total: { usd: 7.42, requests: 9, note: '12 turns' },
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
  seedUsage(on, { ...spent({ span: 'week', causes: [{ cause: 'chat', usd: 0 }], total: { usd: 0, requests: 0, note: '0 sessions' } }), span: 'week' })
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

const rows = (...r: [string, number][]) => r.map(([label, usd]) => ({ key: label, label, usd, note: `${label} note` }))
const withSplit = (span: UsageState['span'], agentsRan: number, model = rows(['opus', 5], ['sonnet', 2.42])): UsageState => {
  const base = spent({ agentsRan }, 3)
  return { ...base, span, result: { ...base.result!, span, splits: { model, agent: rows(['a1', 1]), session: rows(['s1', 1]), day: rows(['2026-12-03', 1]) } } as any }
}
// A press redraws through a store write and asks for Escape on the next tick: both answered here.
const pressable = (on: Parameters<TestBody>[1], sink?: UsageState[]) => {
  on('clock.after', () => ({ value: 0 }) as any)
  on('state.set', (_$, e) => (e.key === 'usage' ? sink?.push(e.value as UsageState) : 0, { value: { isSet: true, version: 2 } }) as any)
}
const card = async (ui: any, key: string) => ui.find({ key })

test('a one-item split chip reads by model with no arrow and opens no menu', async ($, on) => {
  quiet(on)
  seedUsage(on, withSplit('session', 1))
  const ui = await mountUsage($)
  const t = await texts(ui)
  expect(t.map(x => x.text).join('')).toContain('by model')
  expect(t.filter(x => x.text.includes('▾'))).toHaveLength(1)
  expect(await ui.find({ key: 'usage:split-card' })).toBeUndefined()
})

test('Breakdown sits on the row under a dashed rule, in label colour and not bold', async ($, on) => {
  quiet(on)
  seedUsage(on, withSplit('session', 1))
  const ui = await mountUsage($)
  const all = await ui.findAll({ type: 'Text' })
  const label = all.find(x => x.text === 'Breakdown')!
  const spentHead = all.find(x => x.text === 'SPENT')!
  expect(label.props.color).toBe(spentHead.props.color)
  expect(label.props.bold).toBeFalsy()
  const t = await texts(ui)
  const i = t.findIndex(x => x.text === 'Breakdown')
  const before = t.slice(0, i).filter(x => x.text).at(-1)!
  expect(before.text).toMatch(/^╌+$/)
  expect(before.color).toBe(t.find(x => /^─+$/.test(x.text))!.color)
})

test('breakdown labels draw without control bytes', async ($, on) => {
  quiet(on)
  seedUsage(on, withSplit('session', 1, [{ key: 'k', label: 'a\x1b[31mb', usd: 5, note: 'n' }]))
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('a [31mb')
  expect(all).not.toContain('\x1b')
})

test('breakdown rows follow the split and fold past 3', async ($, on) => {
  quiet(on)
  seedUsage(on, withSplit('session', 1, rows(['opus', 5], ['sonnet', 3], ['haiku', 2], ['x', 1])))
  const all = (await texts(await mountUsage($))).map(t => t.text).join('')
  expect(all).toContain('opus')
  expect(all).toContain('+2 more')
  expect(all).not.toContain('haiku ')
})

test('the span chip hover menu lists four items, the current one marked', async ($, on) => {
  quiet(on)
  seedUsage(on, withSplit('week', 1))
  const ui = await mountUsage($)
  expect((await card(ui, 'usage:span-card')).props.display).toBe('none')
  expect((await texts(ui)).map(t => t.text).join('')).toContain('  session  today  ● week     month')
})

test('a click on the span chip pins the menu; an item picks, unpins and closes it', async ($, on) => {
  quiet(on)
  const held: UsageState[] = []
  pressable(on, held)
  // The store answers with its latest write, as the engine's does.
  on('state.get', (_$, e, next) => (e.key === 'usage' ? { value: { value: held.at(-1) ?? withSplit('session', 1), version: 1 } } : e.key === 'tab' ? { value: { value: 'Usage', version: 1 } } : next(e)) as any)
  const ui = await mountUsage($)
  await ui.press({ key: 'usage:span' })
  await ui.redraw()
  expect((await card(ui, 'usage:span-card')).props.display).toBe('flex')
  await ui.press({ key: 'usage:span:today' })
  await ui.redraw()
  expect(held.at(-1)!.span).toBe('today')
  expect((await card(ui, 'usage:span-card')).props.display).toBe('none')
})

test('a pinned menu makes the pane take Escape; an item gives it back', async ($, on) => {
  on('env.get', () => ({ value: '/home/me' }))
  on('session.id', () => ({ value: 'chat-1' }))
  on('fs.read', () => ({ value: '' }))
  const opens: unknown[] = []
  const clock = mock.clock(on, { now: 0 })
  on('state.set', () => ({ value: { isSet: true, version: 2 } }) as any)
  on('ui.open', (_$, e) => (opens.push((e as any).closeOnEscape), { value: { isPlaced: true } }) as any)
  on('ui.panes', () => ({ value: [{ id: 'margin', isPlaced: true }] }) as any)
  seedUsage(on, withSplit('session', 1))
  const ui = await mountUsage($)
  await ui.press({ key: 'usage:span' })
  await ui.redraw()
  await clock.advance(0)
  expect(opens.at(-1)).toBe(true)
  await ui.press({ key: 'usage:span:today' })
  await ui.redraw()
  await clock.advance(0)
  expect(opens.at(-1)).toBeUndefined()
})

// The test engine cannot send a person close, so register's ui.close branch is not reached: the function it awaits is driven
// through a draw of this module's own copy, with a stub store and stub elements.
test('usageUnpin clears the pin, redraws the card closed, and answers false when nothing is pinned', async () => {
  const held = new Map<string, unknown>([['usage', withSplit('session', 1)]])
  let writes = 0
  const $ = {
    state: {
      get: async (a: { key: string }) => ({ value: held.get(a.key), version: 1 }),
      set: async (a: { key: string }, value: unknown) => (held.set(a.key, value), writes++, { isSet: true, version: 2 }),
    },
  } as any
  const el = { Box: 'Box', Button: 'Button', Text: 'Text' } as any
  const drawn = async () => (await draw($, { props: { ...props, bodyColumns: 67 }, signal: new AbortController().signal, el, pick: async () => {}, setModal: async () => {} } as any)).body
  const find = (n: any, key: string): any => {
    if (!n || typeof n !== 'object') return undefined
    if (n.key === key || n.props?.key === key) return n
    return [n.children].flat(Infinity).map(c => find(c, key)).find(Boolean)
  }
  expect(await usageUnpin($)).toBe(false)
  await find(await drawn(), 'usage:span').onPress()
  expect(usageMenuPinned()).toBe(true)
  expect(find(await drawn(), 'usage:span-card').props.display).toBe('flex')
  // The redraw is a store write, as the Explorer's unpin: a pane only redraws on one.
  const before = writes
  expect(await usageUnpin($)).toBe(true)
  expect(writes).toBe(before + 1)
  expect(usageMenuPinned()).toBe(false)
  expect(find(await drawn(), 'usage:span-card').props.display).toBe('none')
  expect(await usageUnpin($)).toBe(false)
  expect(writes).toBe(before + 1)
})

// A process.run result with `stdout`.
const ran = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
const mountTab = async ($: Parameters<TestBody>[0], tab: 'Overview' | 'Git' | 'Usage') => {
  const ui = await $.ui.mount({ plugin: 'margin', surface: 'terminal', component: 'Pane', props, requestId: 'margin' })
  await ui.press({ key: tab })
  return ui
}
const shows = async (ui: Awaited<ReturnType<typeof mountTab>>, text: string) => (await ui.findAll({ type: 'Text', text: new RegExp(text.replace(/[$.]/g, '\\$&')) })).length > 0
const runsOf = (runs: string[][]) => runs.filter(argv => argv.some(a => a.endsWith('cost-trace.mjs')))
const USAGE_JSON = JSON.stringify({
  span: 'session', causes: [{ cause: 'chat', usd: 2.1 }, { cause: 'agents', usd: 0.5, note: '1 run' }],
  total: { usd: 2.6, requests: 3, note: '3 turns' }, unpriced: 0, sessionRequests: 3, agentsRan: 2,
  splits: { model: [], agent: [], session: [], day: [] },
})
const answer = (argv: readonly string[]) => ran(argv.some(a => a.endsWith('cost-trace.mjs')) ? USAGE_JSON : '')
const turnEnd = ($: Parameters<TestBody>[0], agentId?: string) =>
  $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer', category: null, explanation: null, agentId } as any)
const wire = (on: Parameters<TestBody>[1], runs: string[][], fail = false, placed = true) => {
  // `at` 0 reads as no read yet, so the clock is not 0.
  on('clock.now', () => ({ value: 1 }))
  on('env.get', () => ({ value: '/home/me' }))
  on('session.id', () => ({ value: 'chat-1' }))
  on('fs.read', () => ({ value: '' }))
  on('ui.panes', () => ({ value: placed ? [{ id: 'margin', isPlaced: true }] : [] }))
  on('session.usage', () => ({ value: { context: { breakdown: breakdown() } } }) as any)
  on('turn.complete', (_, e) => ({ text: e.answer }) as any)
  on('process.run', (_, e) => (runs.push(e.argv), fail && e.argv.some(a => a.endsWith('cost-trace.mjs')) ? ran('', 1) : answer(e.argv)))
}

// ui.drawn() resolves before the redraw a background read causes, so tests poll for what that redraw adds.
const settled = () => new Promise(r => setTimeout(r, 150))
const ready = async (ui: Awaited<ReturnType<typeof mountTab>>, text = '$2.10') => {
  for (let i = 0; i < 40; i++) {
    if (await shows(ui, text)) return
    await new Promise(r => setTimeout(r, 25))
  }
  throw new Error(`never drew: ${text}`)
}
test('a draw never starts the subprocess', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs)
  const ui = await mountTab($, 'Usage')
  await ready(ui)
  const before = runsOf(runs).length
  await ui.redraw()
  await settled()
  expect(runsOf(runs)).toHaveLength(before)
})

test('opening the Usage tab reads once, with the span in argv', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs)
  const ui = await mountTab($, 'Usage')
  await ready(ui)
  expect(runsOf(runs)).toHaveLength(1)
  expect(runsOf(runs)[0]).toEqual(expect.arrayContaining(['--span', 'session']))
})

test('a span pick runs the subprocess once, with the new span', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs)
  const ui = await mountTab($, 'Usage')
  await ready(ui)
  runs.length = 0
  await ui.press({ key: 'usage:span' })
  await ui.press({ key: 'usage:span:week' })
  await settled()
  expect(runsOf(runs)).toHaveLength(1)
  expect(runsOf(runs)[0]).toEqual(expect.arrayContaining(['--span', 'week']))
})

test('a split pick runs no subprocess', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs)
  const ui = await mountTab($, 'Usage')
  await ready(ui)
  runs.length = 0
  await ui.press({ key: 'usage:split' })
  await ui.press({ key: 'usage:split:agent' })
  await settled()
  expect(runsOf(runs)).toHaveLength(0)
})

test('a main-chat turn end reads again while Usage shows', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs)
  const ui = await mountTab($, 'Usage')
  await ready(ui)
  runs.length = 0
  await turnEnd($)
  await settled()
  expect(runsOf(runs)).toHaveLength(1)
})

test('an agent turn end does not read', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs)
  const ui = await mountTab($, 'Usage')
  await ready(ui)
  runs.length = 0
  await turnEnd($, 'a1')
  await settled()
  expect(runsOf(runs)).toHaveLength(0)
})

test('a turn end while another tab shows does not read', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs)
  const ui = await mountTab($, 'Git')
  await settled()
  runs.length = 0
  await turnEnd($)
  await settled()
  expect(runsOf(runs)).toHaveLength(0)
})

test('a turn end while the pane is not placed does not read', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs, false, false)
  pressable(on)
  seedUsage(on, { at: 1, span: 'session', split: 'model', failed: false })
  await turnEnd($)
  await settled()
  expect(runsOf(runs)).toHaveLength(0)
})

test('opening the pane on the Usage tab starts a read', async ($, on) => {
  const runs: string[][] = []
  wire(on, runs, false, false)
  on('ui.open', () => ({ value: { isPlaced: true } }) as any)
  pressable(on)
  seedUsage(on, { at: 0, span: 'session', split: 'model', failed: false })
  await $.command.run({ command: 'margin', args: '', origin: { kind: 'composer' } } as any)
  await settled()
  expect(runsOf(runs)).toHaveLength(1)
})

test('a failed subprocess shows the cost log note', async ($, on) => {
  wire(on, [], true)
  const ui = await mountTab($, 'Usage')
  await ready(ui, 'Could not read the cost log.')
  expect(await shows(ui, 'Could not read the cost log.')).toBe(true)
})

test('the SPENT rows come from the subprocess JSON', async ($, on) => {
  wire(on, [])
  const ui = await mountTab($, 'Usage')
  await ready(ui)
  expect([await shows(ui, '$2.10'), await shows(ui, '$0.50')]).toEqual([true, true])
})

const mountAt = ($: Parameters<TestBody>[0], bodyColumns: number) => $.ui.mount({ plugin: 'margin', surface: 'terminal', component: 'Pane', props: { ...props, bodyColumns }, requestId: 'margin' })
const gridRuns = (t: { text: string }[]) => t.filter(x => /^[■□▪] $/.test(x.text)).length

test('at 36 columns there is no grid, every legend name shows, and the title keeps only the tokens', async ($, on) => {
  quiet(on)
  seedUsage(on, spent())
  const t = await texts(await mountAt($, 36))
  const all = t.map(x => x.text).join('')
  // Each legend row keeps its own glyph: 8 categories, no grid cells.
  expect(gridRuns(t)).toBe(8)
  for (const name of ['system tools', 'MCP tools', 'system prompt', 'memory files', 'skills', 'messages', 'free', 'autocompact buffer']) expect(all).toContain(name)
  expect(all).toContain('89k / 200k')
  expect(all).not.toContain('86 mcp')
  expect(all).toContain('used of 200k')
})

test('at 36 columns SPENT drops the note column in the causes and the total', async ($, on) => {
  quiet(on)
  seedUsage(on, spent())
  const all = (await texts(await mountAt($, 36))).map(x => x.text).join('')
  expect(all).not.toContain('2 missed')
  expect(all).not.toContain('7 run')
  expect(all).not.toContain('12 turns')
  expect(all).toContain('≈ $7.42')
})

test('the grid shows from a content width of 47: 46 is narrow (the pane takes 4 off the prop)', async ($, on) => {
  quiet(on)
  seedUsage(on, state(breakdown()))
  const narrow = await mountAt($, 56)
  expect(gridRuns(await texts(narrow))).toBe(8)
  await narrow.unmount()
  expect(gridRuns(await texts(await mountAt($, 57)))).toBe(108)
})

test('at 57 columns the wide draw keeps its notes', async ($, on) => {
  quiet(on)
  seedUsage(on, spent())
  const all = (await texts(await mountAt($, 57))).map(x => x.text).join('')
  expect(all).toContain('2 missed')
  expect(all).toContain('12 turns')
})

test('at 36 columns every SPENT row fits the content width, with $100 and $1000 values', async ($, on) => {
  quiet(on)
  const row = (key: string, usd: number) => ({ key, label: key, usd, note: 'n' })
  seedUsage(on, spent({
    total: { usd: 1234.5, requests: 9, note: '12 turns' },
    causes: [{ cause: 'chat', usd: 1100, note: 'x' }, { cause: 'agents', usd: 100.5 }, { cause: 'cacheReread', usd: 0.12, note: '2 missed' }],
    splits: { model: [row('haiku', 1000.25), row('a-very-long-model-name', 200), row('b', 1.5)], agent: [], session: [], day: [] },
  }))
  const t = (await texts(await mountAt($, 36))).map(x => x.text)
  const from = t.indexOf('SPENT')
  // A row's Texts end at its percent; blank rows, chips and rules restart the count.
  const rows: number[] = []
  let w = 0
  for (const x of t.slice(from + 1)) {
    w = x === ' ▾' || x === ' ' || /^─+$/.test(x) ? 0 : w + x.length
    if (/^ *\d+%$/.test(x)) (rows.push(w), (w = 0))
  }
  expect(rows.length).toBeGreaterThanOrEqual(7)
  for (const n of rows) expect(n).toBeLessThanOrEqual(26)
})
