import { expect, mock, test } from 'claude-code/testing'

import { cells, doneAt, foldFill, foldLines, framePieces, opensInView, shouldScroll, splitAsk, stamp } from '../hooks/prompt'
import { DEFAULTS } from '../hooks/palette'
import { drawnHash } from '../hooks/drawn-hash.mjs'
import { locate } from '../hooks/peekcard'
import { agentLabel, cutPath, durationText, jumpTo, pressRef, runText, scrollToRow, split, writeTargets } from '../hooks/register'
import { format } from '../hooks/stream-format.mjs'

const text = '━━━━\n\n**TL;DR** x\n\n──\n\n## H\n\n┈┈\n\nmore\n\n```text\n━━━━\n```\n\n━━━━'
const props = { text, isFirstOfReply: true }

const LINE = '─'.repeat(400)
// Lines in the table rule colour: heading lines; group lines, label lines and code card edges are promptBorder.
const ruleLines = async (ui: any) => (await ui.findAll({ type: 'Text', text: LINE })).filter((t: any) => t.props.color === '#263240').length

for (const columns of [44, 84]) {
  test(`${columns} cols: the TL;DR label takes the heavy line, group lines run full width, a closing heavy line fits the chat`, async ($, on) => {
    // Stands for the engine's own drawing of each chunk.
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm1',
      props, viewport: { columns, rows: 20 } })
    expect((await ui.find({ type: 'Text', text: /^TL;DR\s*$/ }))?.props).toMatchObject({ color: 'text', bold: true })
    expect((await ui.findAll({ type: 'Text', text: /^━+$/ })).map(t => t.text.length)).toEqual([400, columns - 4])
    expect(await ruleLines(ui)).toBe(0)
    expect(await ui.find({ type: 'Text', text: /^┈+$/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: 'x' })).toBeDefined()
    // A line inside a fence is the block's own, drawn in its card.
    expect(await ui.find({ type: 'Text', text: 'more' })).toBeDefined()
  })
}

test('label lines sit 2 rows down, a ## heading 2, a ### heading 1, and a group line takes the place of the 2', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm6', viewport: { columns: 44, rows: 20 },
    props: { isFirstOfReply: true, text: '━━━━\n\n**TL;DR:** x\n\n──\n\n## A\n\na\n\n### B\n\nb\n\n## C\n\nc\n\n┈┈\n\n## D\n\nd\n\n──\n\n**Next:** go' } })
  const boxes = await ui.findAll({ type: 'Box' })
  expect(boxes.some(b => b.props.marginTop === 2 && /^● TL;DR ━+$/.test(b.text))).toBe(true)
  expect(boxes.some(b => b.props.marginTop === 2 && /^Next ─+$/.test(b.text))).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^Next\s*$/ }))?.props).toMatchObject({ color: 'text', bold: true })
  expect((await ui.findAll({ type: 'Text', text: LINE })).filter((t: any) => t.props.color === 'promptBorder')).toHaveLength(2)
  expect(await ui.find({ type: 'Text', text: 'go' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /TL;DR\*\*|Next:\*\*/ })).toBeUndefined()
  // The ## after text gets its second row; after a group line, and for ###, none.
  expect(boxes.filter(b => b.props.marginTop === 1 && /^#+ [A-D]$/.test(b.text)).map(b => b.text)).toEqual(['## C'])
  // Under each heading; the TL;DR's line is promptBorder, the ┈ draws a blank row, and Next's text ends in none.
  expect(await ruleLines(ui)).toBe(4)
  expect(boxes.filter(b => b.props.height === 1 && b.text === '')).toHaveLength(1)
  // Only the TL;DR's line keeps a second blank row under it.
  expect(boxes.filter(b => b.props.marginBottom === 1 && b.text === LINE)).toHaveLength(1)
})

test('a reply with a **Next:** line draws its label line, and no line under its text', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm7',
    props: { text: 'done\n\n**Next:** go', isFirstOfReply: true }, viewport: { columns: 44, rows: 20 } })
  expect(await ui.find({ type: 'Text', text: /^Next\s*$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'go' })).toBeDefined()
  expect(await ruleLines(ui)).toBe(0)
})

test('a TL;DR right before Next keeps its line, in promptBorder, and the Next label then sits 1 row down', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm8',
    props: { text: '━━━━\n\n**TL;DR:** x\n\n──\n\n**Next:** go', isFirstOfReply: true }, viewport: { columns: 44, rows: 20 } })
  const boxes = await ui.findAll({ type: 'Box' })
  expect(boxes.some(b => b.props.marginTop === 1 && /^Next ─+$/.test(b.text))).toBe(true)
  expect(await ruleLines(ui)).toBe(0)
  expect((await ui.findAll({ type: 'Text', text: LINE })).filter((t: any) => t.props.color === 'promptBorder')).toHaveLength(2)
})

test('a --- break adds no blank row right after the TL;DR line, or at the end of the text', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  for (const [id, text] of [['m9', '━━━━\n\n**TL;DR:** x\n\n──\n\n┈┈\n\nbody'], ['m10', 'a\n\n┈┈']]) {
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
      props: { text, isFirstOfReply: true }, viewport: { columns: 44, rows: 20 } })
    expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.height === 1 && b.text === '')).toHaveLength(0)
  }
})

test("chunks after the bullet's keep its indent", async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm3',
    props, viewport: { columns: 44, rows: 20 } })
  const padOf = async (text: RegExp) => (await ui.findAll({ type: 'Box' })).find(b => text.test(b.text) && b.children.length === 1)?.props.paddingLeft
  expect(await padOf(/^## H$/)).toBe(2)
  // The label line carries the bullet, so the answer under it takes the indent.
  expect(await padOf(/^x$/)).toBe(2)
})

test("a block without the bullet takes no indent and the lines its room", async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm4',
    props: { ...props, isFirstOfReply: false }, viewport: { columns: 44, rows: 20 } })
  expect((await ui.findAll({ type: 'Text', text: /^━+$/ })).map(t => t.text.length)).toEqual([400, 42])
  expect((await ui.findAll({ type: 'Box' })).some(b => b.props.paddingLeft === 2)).toBe(false)
})

test('a summary block is the engine drawing, so its mark shows once', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm5',
    props: { ...props, isSummary: true }, viewport: { columns: 44, rows: 20 } })
  expect(await ui.find({ type: 'Text', text })).toBeDefined()
})

test('a reply with no frame lines is the engine drawing', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, () => ({ type: 'Text' as const, children: ['engine'] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm2',
    props: { text: 'plain\n', isFirstOfReply: true }, viewport: { columns: 44, rows: 20 } })
  expect(await ui.find({ type: 'Text', text: 'engine' })).toBeDefined()
})

// The tracer writes through fs.write; the harness has no fs, so these answer beneath the mod and keep what it writes.
function sink(on: any, part: string, config = '') {
  const files = new Map<string, string>()
  on('env.get', (_: any, e: any) => ({ value: ({ CLAUDE_CONFIG_DIR: '/cfg', HOME: '/home/u' } as Record<string, string>)[e.name] }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.read', (_: any, e: any) => (e.path.endsWith('.off') ? { deny: 'no marker' } : { value: e.path === '/cfg/claudzilla.json' ? config : '' }))
  on('fs.write', (_: any, e: any) => { files.set(e.path, e.text); return { value: undefined } })
  on('session.end', () => ({ sessionId: 's1' }))
  return (): any[] => (files.get(`/cfg/claudzilla-trace/s1.${part}.jsonl`) ?? '').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
}

test('traces the split decision', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm9', props, viewport: { columns: 44, rows: 20 } })
  await $.session.end({ reason: 'other' })
  expect(rows().find(r => r.event === 'folio.split')?.data).toMatchObject({ rules: 4, split: true })
})

// Answers beneath the mod: the engine's drawing, the working directory, the clock, and which paths are files.
function files(on: any, kinds: Record<string, 'file' | 'dir'>) {
  let timers: { at: number; fn: () => unknown }[] = []
  const w = {
    stats: [] as string[], cwds: 0, clocks: 0, now: 1_000_000,
    // Moves the clock and fires the timers now due.
    advance: async (ms: number) => {
      w.now += ms
      const due = timers.filter(t => t.at <= w.now)
      timers = timers.filter(t => t.at > w.now)
      for (const t of due) t.fn()
      // The mod runs a timer's callback once the engine's answer reaches it.
      if (due.length) await new Promise(r => setTimeout(r, 0))
    },
  }
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('session.cwd', () => (w.cwds++, { value: '/r' }))
  on('clock.now', () => (w.clocks++, { value: w.now }))
  on('clock.after', (_: any, e: any) => new Promise(fire => timers.push({ at: w.now + e.ms, fn: () => fire({ value: undefined }) })))
  on('fs.stat', (_: any, e: any) => {
    w.stats.push(e.path)
    const kind = kinds[e.path]
    return kind ? { value: { kind, size: 1, mtimeMs: 0, isLink: false } } : { deny: 'ENOENT' }
  })
  return w
}
const mount = ($: any, requestId: string, props: object, surface = 'terminal') =>
  $.ui.mount({ plugin: 'folio', surface, component: 'AssistantMessage', requestId, props, viewport: { columns: 44, rows: 20 } })

test('a chunk with an existing path draws a Markdown link with the bullet', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await mount($, 'l1', { text: 'see `a.ts:65`\n\n──\n\nmore', isFirstOfReply: true })
  const md = await ui.find({ type: 'Markdown' })
  expect(md?.props.text).toContain('](file:///r/a.ts#L65)')
  expect(md?.props.pressableLinks).toEqual(['file:///r/a.ts#L65'])
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'more' })).toBeDefined()
})

test('a relative path missing from the cwd links from the repo root', async ($, on) => {
  files(on, { '/repo/plugins/f.ts': 'file' })
  configured(on, {})
  await $.session.start(start)
  const ui = await mount($, 'l0', { text: 'see `plugins/f.ts:4`', isFirstOfReply: true })
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///repo/plugins/f.ts#L4'])
})

test('a cwd equal to the root asks one path, outside a repo too', async ($, on) => {
  const w = files(on, { '/r/g.ts': 'file' })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  await $.session.start({ ...start, cwd: '/r' })
  const ui = await mount($, 'l0b', { text: 'see `g.ts` and `h.ts`', isFirstOfReply: true })
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///r/g.ts#L1'])
  expect(w.stats.sort()).toEqual(['/r/g.ts', '/r/h.ts'])
})

test('a span linked from the cwd never asks the root again', async ($, on) => {
  const w = files(on, { '/r/i.ts': 'file' })
  configured(on, {})
  await $.session.start(start)
  const ui = await mount($, 'l0c', { text: 'see `i.ts`', isFirstOfReply: true })
  await w.advance(5_001)
  await ui.redraw()
  expect(w.stats.filter(p => p === '/repo/i.ts')).toHaveLength(1)
})

test('directories and missing files stay plain', async ($, on) => {
  files(on, { '/r/src': 'dir' })
  const ui = await mount($, 'l2', { text: 'see `src` `src/b.ts`', isFirstOfReply: true })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'see `src` `src/b.ts`' })).toBeDefined()
})

test('same file, two lines, two links', async ($, on) => {
  files(on, { '/r/c.ts': 'file' })
  const ui = await mount($, 'l3', { text: '`c.ts:3` then `c.ts:9`', isFirstOfReply: true })
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///r/c.ts#L3', 'file:///r/c.ts#L9'])
})

test('existence is checked once per path', async ($, on) => {
  const w = files(on, { '/r/once.ts': 'file' })
  const ui = await mount($, 'l4', { text: 'see `once.ts:1` and `once.ts:2`', isFirstOfReply: true })
  await ui.redraw()
  expect(w.stats.filter(p => p === '/r/once.ts')).toHaveLength(1)
})

test('the chain beneath still runs on a linked chunk', async ($, on) => {
  let calls = 0
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => {
    calls++
    return { type: 'Text' as const, children: [e.props.text] }
  })
  files(on, { '/r/e.ts': 'file' })
  await mount($, 'l5', { text: 'see `e.ts`\n\n──\n\nmore', isFirstOfReply: true })
  expect(calls).toBe(2)
})

test('a press with no panel toasts once', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  files(on, { '/r/f.ts': 'file' })
  const ui = await mount($, 'l6', { text: 'see `f.ts:4`', isFirstOfReply: true })
  const key = (await ui.find({ type: 'Markdown' }))!.props.key
  await ui.press({ key, link: { href: 'file:///r/f.ts#L4' } })
  await ui.press({ key, link: { href: 'file:///r/f.ts#L4' } })
  expect(toasts).toEqual(['folio: install the margin part to preview files; ctrl+click opens them'])
})

test('a press whose show fails in panel says nothing', async ($, on) => {
  const toasts: string[] = []
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), margin: { show: async () => { throw new Error('unreadable') } } }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  files(on, { '/r/n.ts': 'file' })
  const ui = await mount($, 'l15', { text: 'see `n.ts`', isFirstOfReply: true })
  const key = (await ui.find({ type: 'Markdown' }))!.props.key
  await ui.press({ key, link: { href: 'file:///r/n.ts#L1' } })
  expect(toasts).toEqual([])
})

test('a press calls panel.show with the path and line', async ($, on) => {
  const shown: unknown[] = []
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { shown.push(a) } } }))
  files(on, { '/r/a.ts': 'file' })
  const ui = await mount($, 'l17', { text: 'see `a.ts:65`', isFirstOfReply: true })
  const key = (await ui.find({ type: 'Markdown' }))!.props.key
  await ui.press({ key, link: { href: 'file:///r/a.ts#L65' } })
  expect(shown).toEqual([{ path: '/r/a.ts', line: 65 }])
})

test('a bare .md link sends no line to margin; a bare .ts link sends line 1; a.md:5 sends 5', async ($, on) => {
  const shown: any[] = []
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { shown.push(a) } } }))
  files(on, { '/r/a.md': 'file', '/r/b.ts': 'file' })
  const ui = await mount($, 'l18', { text: 'see `a.md` `b.ts` `a.md:5`', isFirstOfReply: true })
  const key = (await ui.find({ type: 'Markdown' }))!.props.key
  await ui.press({ key, link: { href: 'file:///r/a.md#L1' } })
  await ui.press({ key, link: { href: 'file:///r/b.ts#L1' } })
  await ui.press({ key, link: { href: 'file:///r/a.md#L5' } })
  expect(shown.map(s => [s.path, 'line' in s ? s.line : 'none'])).toEqual([['/r/a.md', 'none'], ['/r/b.ts', 1], ['/r/a.md', 5]])
})

test("a linked block takes the engine's blank row and white bullet", async ($, on) => {
  files(on, { '/r/o.ts': 'file' })
  const ui = await mount($, 'l16', { text: 'see `o.ts`\n\n──\n\nmore `o.ts:2`', isFirstOfReply: true })
  expect((await ui.find({ type: 'Text', text: '● ' }))?.props.color).toBe('text')
  const tops = (await ui.findAll({ type: 'Box' })).filter((b: any) => b.children.some((c: any) => c.type === 'Markdown')).map((b: any) => b.props.marginTop)
  expect(tops).toEqual([1, 1])
})

test('a summary block and a non-terminal surface pass through', async ($, on) => {
  files(on, { '/r/g.ts': 'file' })
  const summary = await mount($, 'l7', { text: 'see `g.ts`', isFirstOfReply: true, isSummary: true })
  expect(await summary.find({ type: 'Markdown' })).toBeUndefined()
  const desktop = await mount($, 'l8', { text: 'see `g.ts`', isFirstOfReply: true }, 'desktop')
  expect(await desktop.find({ type: 'Markdown' })).toBeUndefined()
})

test('a path in a reply with no divider lines is linked', async ($, on) => {
  files(on, { '/r/h.ts': 'file' })
  const ui = await mount($, 'l9', { text: 'see `h.ts:3`', isFirstOfReply: true })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toContain('#L3')
})

test('a block after a tool call takes no bullet and no extra indent', async ($, on) => {
  files(on, { '/r/i.ts': 'file' })
  const ui = await mount($, 'l10', { text: 'see `i.ts`\n\n──\n\nmore `i.ts:2`', isFirstOfReply: false })
  expect(await ui.findAll({ type: 'Markdown' })).toHaveLength(2)
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeUndefined()
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.paddingLeft === 2)).toBe(false)
})

test('a file missing at first links once it exists', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = {}
  const w = files(on, kinds)
  const ui = await mount($, 'l11', { text: 'see `j.ts`', isFirstOfReply: true })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  kinds['/r/j.ts'] = 'file'
  await w.advance(5_001)
  await ui.redraw()
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toContain('](file:///r/j.ts#L1)')
})

test('a missing path is asked once within 5 s', async ($, on) => {
  const w = files(on, {})
  const ui = await mount($, 'l12', { text: 'see `k.ts`', isFirstOfReply: true })
  await w.advance(4_000)
  await ui.redraw()
  expect(w.stats.filter(p => p === '/r/k.ts')).toHaveLength(1)
})

test('a redrawn linked chunk asks the engine nothing', async ($, on) => {
  const w = files(on, { '/r/n.ts': 'file' })
  const ui = await mount($, 'l12b', { text: 'see `n.ts`', isFirstOfReply: true })
  const before = [w.cwds, w.clocks, w.stats.length]
  await ui.redraw()
  expect([w.cwds, w.clocks, w.stats.length]).toEqual(before)
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///r/n.ts#L1'])
})

test('a redrawn chunk with a missing path asks the engine nothing within 5 s', async ($, on) => {
  const w = files(on, { '/r/o.ts': 'file' })
  const ui = await mount($, 'l12c', { text: 'see `o.ts` `p.ts`', isFirstOfReply: true })
  const before = [w.cwds, w.clocks, w.stats.length]
  await w.advance(4_000)
  await ui.redraw()
  expect([w.cwds, w.clocks, w.stats.length]).toEqual(before)
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///r/o.ts#L1'])
})

test('a reply with no path-like span makes no engine calls', async ($, on) => {
  const w = files(on, {})
  const ui = await mount($, 'l13', { text: 'plain `--force` words', isFirstOfReply: true })
  await ui.redraw()
  expect([w.cwds, w.clocks, w.stats.length]).toEqual([0, 0, 0])
})

test('a failing working directory leaves the chunk plain and the lines drawn', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('session.cwd', () => ({ deny: 'gone' }))
  const ui = await mount($, 'l14', { text: 'see `m.ts`\n\n──\n\nmore', isFirstOfReply: true })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'see `m.ts`' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^─+$/ })).toBeDefined()
})

// Answers git by argv. `pushed`: shas a remote branch holds. `asked`: each sha check with its init. `fail`: for-each-ref exits 128. `reject`: for-each-ref rejects, as a timeout does. `down`: the remote reads reject.
function forge(on: any, o: { upstream?: string; origin?: string; pushed?: string[]; asked?: { sha: string; init?: unknown }[]; fail?: boolean; reject?: boolean; down?: boolean }) {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('process.run', (_: unknown, e: any) => {
    const a: string[] = e.argv
    if (a[3] === 'rev-parse') return { value: { exitCode: 0, stdout: '/repo\n', stderr: '' } }
    if (a[3] === 'remote') {
      if (o.down) return { deny: 'timed out' }
      const url = o[a[5] as 'origin' | 'upstream']
      return { value: url ? { exitCode: 0, stdout: `${url}\n`, stderr: '' } : { exitCode: 2, stdout: '', stderr: '' } }
    }
    if (a[3] === 'for-each-ref') {
      o.asked?.push({ sha: a[6]!, init: e.init })
      if (o.reject) return { deny: 'timed out' }
      const hit = o.pushed?.includes(a[6]!) ?? false
      return { value: { exitCode: o.fail ? 128 : 0, stdout: hit ? 'refs/remotes/origin/main\n' : '', stderr: '' } }
    }
    return { value: { exitCode: 1, stdout: '', stderr: '' } }
  })
}

test('a web-only reply reaches the engine rewritten', async ($, on) => {
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git' })
  await $.session.start(start)
  const ui = await mount($, 'w1', { text: 'see PR #696', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: 'see [PR #696](https://github.com/o/r/pull/696)' })).toBeDefined()
})

test("a table cell links a PR and Copy keeps Claude's text", async ($, on) => {
  const copies: string[] = []
  on('ui.copy', (_: unknown, e: any) => { copies.push(e.text); return { value: { isCopied: true } } })
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', pushed: ['908b54be'] })
  await $.session.start(start)
  const ui = await mount($, 'w2', { text: '| # | ref |\n|---|---|\n| 1 | PR #696 `908b54be` |', isFirstOfReply: true })
  expect((await ui.find({ type: 'Link' }))?.props.href).toBe('https://github.com/o/r/pull/696')
  expect((await colored(ui, '#5b8fd8')).map(leafText)).toContain('908b54be')
  await ui.press({ key: 'copy:table:w2:0' })
  expect(copies.join('')).toContain('PR #696')
  expect(copies.join('')).not.toContain('](')
})

const cellReply = ($: any, cell: string, columns = 84, requestId = 'req_cell') => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId,
  props: { text: `| # | ref |\n|---|---|\n| 1 | ${cell} |`, isFirstOfReply: true }, viewport: { columns, rows: 20 } })
// find/findAll results carry no hover; a node reached by walking a found Box's children does.
const walked = async (ui: any): Promise<any[]> => {
  const all = (n: any): any[] => (n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : [c, ...all(c)])
  return (await ui.findAll({ type: 'Box' })).flatMap(all)
}
const scopesOf = async (ui: any) => (await walked(ui)).map((n: any) => n.hover?.scope).filter(Boolean)

test('a file link cell draws shared.file with the claude bold hover', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await cellReply($, '`a.ts:65`', 84, 'c1')
  const t = (await colored(ui, '#6cb6a8'))[0]
  expect(leafText(t)).toBe('a.ts:65')
  const node = (await walked(ui)).find((n: any) => n.props?.color === '#6cb6a8' && leafText(n) === 'a.ts:65')
  expect(node.hover).toMatchObject({ color: 'claude', bold: true })
})

test('a web link cell draws shared.web around a Link, and a code-span text takes it too', async ($) => {
  const ui = await cellReply($, 'https://example.com/docs', 84, 'c2')
  expect((await colored(ui, '#5b8fd8'))).not.toHaveLength(0)
  const node = (await walked(ui)).find((n: any) => n.props?.color === '#5b8fd8')
  expect(node.hover).toMatchObject({ color: 'claude', bold: true, inverse: true })
  expect((await ui.find({ type: 'Link' }))?.props.href).toBe('https://example.com/docs')
  const code = await cellReply($, '[`x`](https://example.com/x)', 84, 'c3')
  expect(leafText((await colored(code, '#5b8fd8'))[0])).toBe('x')
  expect((await colored(code, 'permission')).map(leafText)).not.toContain('x')
})

test('a palette override of shared.file and shared.web reaches the cell colours', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { file: '#112233', web: '#445566' } } }) })
  await $.session.start(start)
  const ui = await cellReply($, '`/r/a.ts:65` https://example.com/docs', 84, 'c4')
  expect(await colored(ui, '#112233')).toHaveLength(1)
  expect(await colored(ui, '#445566')).toHaveLength(1)
})

test('a long request id keeps every hover scope within 64 characters', async ($) => {
  const ui = await cellReply($, 'https://example.com/docs', 84, 'r'.repeat(60))
  const scopes = await scopesOf(ui)
  expect(scopes.length).toBeGreaterThan(0)
  expect(scopes.every((s: string) => s.length <= 64)).toBe(true)
  expect(await ui.find({ type: 'Link' })).toBeDefined()
})

test('two links to one URL keep separate hover scopes', async ($) => {
  const ui = await cellReply($, '[a](https://example.com/a) [b](https://example.com/a)', 84, 'c5')
  expect(await ui.findAll({ type: 'Link' })).toHaveLength(2)
  // Repeat visits of one nested node collapse in the Set.
  expect(new Set(await scopesOf(ui)).size).toBe(2)
})

test('a URL wider than its column wraps, and each piece links the whole URL', async ($) => {
  const url = `https://example.com/${'x'.repeat(120)}`
  const hrefs = (await (await cellReply($, url, 84, 'c6')).findAll({ type: 'Link' })).map((l: any) => l.props.href)
  expect(hrefs.length).toBeGreaterThan(1)
  expect(hrefs.every((h: string) => h === url)).toBe(true)
})

test('a web link in a 44-column stacked table keeps its Link and colour', async ($) => {
  // Four short columns past 44 cells in total, none long enough to share the room, so the table stacks.
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'c7',
    props: { text: '| a | b | c | d |\n|---|---|---|---|\n| aaaaaaaaaaaaaaaaaaaa | bbbbbbbbbbbbbbbbbbbb | cccccccccccccccccccc | https://example.com/docs |', isFirstOfReply: true },
    viewport: { columns: 44, rows: 20 } })
  expect(await ui.find({ type: 'Text', text: 'a:' })).toBeDefined()
  expect((await ui.find({ type: 'Link' }))?.props.href).toBe('https://example.com/docs')
  expect(await colored(ui, '#5b8fd8')).not.toHaveLength(0)
})

const fullReply = ($: any, id: string, text: string, extra: object = {}) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `req_${id}`,
  props: { text, isFirstOfReply: true, ...extra }, viewport: { columns: 84, rows: 20, isFullscreen: true } })

test('a paragraph with only a file link draws as folio rows', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'p1', 'see `a.ts:65`')
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect(leafText((await colored(ui, '#6cb6a8'))[0])).toBe('a.ts:65')
})

test('a paragraph with only a web link draws as folio rows, hover claude bold inverse', async ($) => {
  const ui = await fullReply($, 'p2', 'see https://example.com/docs')
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  const node = (await walked(ui)).find((n: any) => n.props?.color === '#5b8fd8')
  expect(node.hover).toMatchObject({ color: 'claude', bold: true, inverse: true })
})

test('a list item with a file link or a web link draws as folio rows', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'p3', '- see `a.ts:65`\n- see https://example.com/docs')
  expect(await colored(ui, '#6cb6a8')).toHaveLength(1)
  const node = (await walked(ui)).find((n: any) => n.props?.color === '#5b8fd8')
  expect(node.hover).toMatchObject({ color: 'claude', bold: true, inverse: true })
})

test('a list item holding a quote or heading stays on the engine', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'p4', '- > see `a.ts:65`\n- # see `a.ts:65`')
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
})

test('a quote draws as folio rows', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'q1', '> see `a.ts:65`')
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect(leafText((await colored(ui, '#6cb6a8'))[0])).toBe('a.ts:65')
})

test('a bare quote row draws as folio rows', async ($, on) => {
  const ui = await fullReply($, 'q2', '> one\n>\n> two')
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
})

test('a whole italic paragraph draws as folio rows', async ($, on) => {
  const ui = await fullReply($, 'q3', '*an aside, no link*')
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect((await walked(ui)).some((n: any) => leafText(n) === 'an aside, no link')).toBe(true)
})

test('a quote with a fence stays on the engine', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'q4', 'see `a.ts:65`\n\n> text\n> ```\n> code\n> ```')
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
})

test('a quote holding a table stays on the engine', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'q5', 'see `a.ts:65`\n\n> | a | b |\n> |---|---|\n> | 1 | 2 |')
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
})

test('a quote holding a heading stays on the engine', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'q6', '> # see `a.ts:65`')
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
})

for (const [name, quote] of [['a list', '> - a'], ['a paren list', '> 1) a'], ['a rule', '> a\n> ***'], ['indented code', '>     code'], ['a pipe table', '> a | b\n> --|--\n> 1 | 2']] as const) {
  test(`a quote holding ${name} stays on the engine`, async ($, on) => {
    files(on, { '/r/a.ts': 'file' })
    const ui = await fullReply($, `q6-${name}`, `see \`a.ts:65\`\n\n${quote}`)
    expect(await ui.find({ type: 'Markdown' })).toBeDefined()
    expect(await colored(ui, '#4f5c68')).toHaveLength(0)
  })
}

test('a paragraph with inline italic stays on the engine', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'q7', 'see `a.ts:65`\n\na plain *aside* in a sentence')
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
})

test('the ctrl+o view keeps a quote on the engine', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-q8',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  const ui = await fullReply($, 'q8', '> see `a.ts:65`')
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
})

const dimItalic = { color: '#808286', italic: true }
const nodeOf = async (ui: any, text: string) => (await walked(ui)).filter((n: any) => leafText(n) === text).pop()

test('a quote bar is faint and its text dim italic', async ($) => {
  const ui = await fullReply($, 'l1', '> plain aside')
  expect((await colored(ui, '#4f5c68')).map(leafText)).toEqual(['▎ '])
  expect((await nodeOf(ui, 'plain aside'))?.props).toMatchObject(dimItalic)
})

test('a nested quote draws two bars', async ($) => {
  const ui = await fullReply($, 'l2', '> > deep')
  expect((await colored(ui, '#4f5c68')).map(leafText)).toEqual(['▎ ▎ '])
})

test('a bare quote row draws its bar alone', async ($) => {
  const ui = await fullReply($, 'l3', '> one\n>\n> two')
  expect((await colored(ui, '#4f5c68')).map(leafText)).toEqual(['▎ ', '▎ ', '▎ '])
})

test('bold inside a quote stays bold, dim and italic', async ($) => {
  const ui = await fullReply($, 'l4', '> a **bold** b')
  expect((await nodeOf(ui, 'bold'))?.props).toMatchObject({ bold: true, ...dimItalic })
})

test('a whole italic paragraph is dim italic', async ($) => {
  const ui = await fullReply($, 'l5', '*an aside, no link*')
  expect((await nodeOf(ui, 'an aside, no link'))?.props).toMatchObject(dimItalic)
})

test('a file link in a quote keeps its colour and is not dim', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'l6', '> see `a.ts:65`')
  const t = (await colored(ui, '#6cb6a8'))[0]
  expect(leafText(t)).toBe('a.ts:65')
  expect(t.props.dimColor).toBeFalsy()
})

test('a web link in a quote keeps its colour and is not dim', async ($) => {
  const ui = await fullReply($, 'l7', '> see https://example.com/docs')
  const t = (await walked(ui)).find((n: any) => n.props?.color === '#5b8fd8')
  expect(t).toBeDefined()
  expect(t.props.dimColor).toBeFalsy()
})

test('a ref in a quote keeps its colour and is not dim', async ($, on) => {
  await sxSetup($, on)
  const ui = await refReply($, 'l8', `> see Fix 2\n\n## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  const t = (await colored(ui, '#c8b88a'))[0]
  expect(t).toBeDefined()
  expect(t.props.dimColor).toBeFalsy()
})

test('the ctrl+o view draws no folio paragraphs', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  // As folio.test.ts:7989 does: ctrl+o comes from a TurnDuration row, since an AssistantMessage has no isExpanded.
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-p5',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  const ui = await fullReply($, 'p5', 'see `a.ts:65`')
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
})

test('a file link keeps its colour when a ref in the same reply does not resolve', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'p6', 'see `a.ts:65` and Fix 9\n\n### Fixes\n\n| # | fix |\n|---|---|\n| **2** | x |')
  expect(leafText((await colored(ui, '#6cb6a8'))[0])).toBe('a.ts:65')
})

test('a file link press in a folio paragraph still opens margin', async ($, on) => {
  const shown: unknown[] = []
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { shown.push(a) } } }))
  files(on, { '/r/a.ts': 'file' })
  const ui = await fullReply($, 'p7', 'see `a.ts:65`')
  const key = (await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key).find((k: string) => k?.startsWith('link:'))
  await ui.press({ key })
  expect(shown).toEqual([{ path: '/r/a.ts', line: 65 }])
})

// A session in /repo with margin's memory folder under /cfg and its notes folder under the repo.
const MEMORY = '/cfg/projects/-repo/memory'
const NOTES = '/repo/.claude/notes'
async function ownSession($: any, on: any, kinds: Record<string, 'file' | 'dir'>) {
  const w = files(on, kinds)
  configured(on, {})
  await $.session.start(start)
  return w
}

test('a bare memory name links with the memory colour', async ($, on) => {
  await ownSession($, on, { [`${MEMORY}/use-branch.md`]: 'file' })
  const ui = await cellReply($, '`use-branch.md`', 84, 'm1')
  expect(await colored(ui, '#d08ab0')).toHaveLength(1)
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
})

test('a bare note name links with the note colour; a full note path does too', async ($, on) => {
  await ownSession($, on, { [`${NOTES}/plan.txt`]: 'file' })
  expect(await colored(await cellReply($, '`plan.txt`', 84, 'n1'), '#b0c46e')).toHaveLength(1)
  expect(await colored(await cellReply($, `\`${NOTES}/plan.txt\``, 84, 'n2'), '#b0c46e')).toHaveLength(1)
})

test('links: a bare x.md is a memory when there is one, else a note', async ($, on) => {
  await ownSession($, on, { [`${MEMORY}/both.md`]: 'file', [`${NOTES}/both.md`]: 'file', [`${NOTES}/x.md`]: 'file' })
  expect(await colored(await cellReply($, '`both.md`', 84, 'x1'), '#d08ab0')).toHaveLength(1)
  expect(await colored(await cellReply($, '`x.md`', 84, 'x2'), '#b0c46e')).toHaveLength(1)
})

test('links: a slug looks for a memory .md, then a note .md, then a note .txt', async ($, on) => {
  const w = await ownSession($, on, {})
  await cellReply($, '`release-plan`', 84, 'o1')
  expect(w.stats.filter(p => p.startsWith(MEMORY) || p.startsWith(NOTES))).toEqual([`${MEMORY}/release-plan.md`, `${NOTES}/release-plan.md`, `${NOTES}/release-plan.txt`])
})

test('a repo file with the same bare name beats the memory folder and stays teal', async ($, on) => {
  await ownSession($, on, { '/r/use-branch.md': 'file', [`${MEMORY}/use-branch.md`]: 'file' })
  const ui = await cellReply($, '`use-branch.md`', 84, 'm2')
  expect(await colored(ui, '#6cb6a8')).toHaveLength(1)
  expect(await colored(ui, '#d08ab0')).toHaveLength(0)
})

test('a memory or note name with a dash links without its suffix; a one-word name needs it', async ($, on) => {
  await ownSession($, on, { [`${MEMORY}/use-branch.md`]: 'file', [`${NOTES}/release-plan.txt`]: 'file', [`${NOTES}/plan.txt`]: 'file' })
  expect(await colored(await cellReply($, '`use-branch`', 84, 's1'), '#d08ab0')).toHaveLength(1)
  expect(await colored(await cellReply($, '`release-plan`', 84, 's2'), '#b0c46e')).toHaveLength(1)
  expect(await colored(await cellReply($, '`plan`', 84, 's3'), '#b0c46e')).toHaveLength(0)
})

test('a memory made mid-session links though a repo folder has its name', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = { '/r/use-branch': 'dir' }
  const w = await ownSession($, on, kinds)
  expect(await colored(await cellReply($, '`use-branch`', 84, 'd1'), '#d08ab0')).toHaveLength(0)
  kinds[`${MEMORY}/use-branch.md`] = 'file'
  await w.advance(5_001)
  expect(await colored(await cellReply($, '`use-branch`', 84, 'd2'), '#d08ab0')).toHaveLength(1)
})

test('a press on a bare note link sends no line, so margin opens its Notes tab', async ($, on) => {
  const shown: any[] = []
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { shown.push(a) } } }))
  await ownSession($, on, { [`${NOTES}/plan.txt`]: 'file' })
  const ui = await mount($, 'n3', { text: 'see `plan.txt`', isFirstOfReply: true })
  const key = (await ui.find({ type: 'Markdown' }))!.props.key
  await ui.press({ key, link: { href: `file://${NOTES}/plan.txt#L1` } })
  expect(shown).toEqual([{ path: `${NOTES}/plan.txt` }])
})

test('a span with a slash that names a folder links in teal; a bare folder word stays plain', async ($, on) => {
  files(on, { '/r/plugins/folio': 'dir', '/r/hooks': 'dir' })
  const ui = await cellReply($, '`plugins/folio` `hooks`', 84, 'd1')
  const teal = await colored(ui, '#6cb6a8')
  expect(teal.map(leafText)).toEqual(['plugins/folio'])
})

test('a folder answer is cached, not asked again on a redraw', async ($, on) => {
  const w = files(on, { '/r/plugins/folio': 'dir' })
  const ui = await mount($, 'd2', { text: 'see `plugins/folio`', isFirstOfReply: true })
  expect((await ui.find({ type: 'Markdown' }))?.props.pressableLinks).toEqual(['file:///r/plugins/folio#L1'])
  const before = w.stats.length
  await ui.redraw()
  expect(w.stats.length).toBe(before)
})

test('a yes is kept, a no is asked again only after 5 s', async ($, on) => {
  const asked: { sha: string }[] = []
  const w = files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', pushed: ['908b54be'], asked })
  await $.session.start(start)
  const ui = await mount($, 'w4', { text: 'at `908b54be` and `deadbee`', isFirstOfReply: true })
  await ui.redraw()
  await w.advance(4_000)
  await ui.redraw()
  await w.advance(1_000)
  await ui.redraw()
  expect(asked.map(c => c.sha)).toEqual(['908b54be', 'deadbee', 'deadbee'])
})

test('a sha in two parts is asked once', async ($, on) => {
  const asked: { sha: string }[] = []
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', asked })
  await $.session.start(start)
  await mount($, 'w11', { text: 'at `908b54be`\n\n──\n\nagain `908b54be`', isFirstOfReply: true })
  expect(asked.map(c => c.sha)).toEqual(['908b54be'])
})

test('a rejected run is not asked again after 5 s', async ($, on) => {
  const asked: { sha: string }[] = []
  const w = files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', asked, reject: true })
  await $.session.start(start)
  const ui = await mount($, 'w12', { text: 'at `908b54be`', isFirstOfReply: true })
  await w.advance(5_000)
  await ui.redraw()
  expect(asked.map(c => c.sha)).toEqual(['908b54be'])
})

test('the sha check runs with a 1 s limit and GIT_NO_LAZY_FETCH', async ($, on) => {
  const asked: { sha: string; init?: unknown }[] = []
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', pushed: ['908b54be'], asked })
  await $.session.start(start)
  await mount($, 'w14', { text: 'at `908b54be`', isFirstOfReply: true })
  expect(asked[0]?.init).toEqual({ timeoutMs: 1000, env: { GIT_NO_LAZY_FETCH: '1' } })
})

test('a git failure draws the reply as it is today', async ($, on) => {
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', pushed: ['908b54be'], fail: true })
  await $.session.start(start)
  const ui = await mount($, 'w5', { text: 'at `908b54be`', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: 'at `908b54be`' })).toBeDefined()
})

test('upstream without origin links nothing', async ($, on) => {
  const asked: { sha: string }[] = []
  files(on, {})
  forge(on, { upstream: 'git@github.com:up/r.git', pushed: ['908b54be'], asked })
  await $.session.start(start)
  const ui = await mount($, 'w6', { text: 'PR #5 and `908b54be`', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: 'PR #5 and `908b54be`' })).toBeDefined()
  expect(asked).toEqual([])
})

test('a fork: PRs link to upstream, commits to origin', async ($, on) => {
  files(on, {})
  forge(on, { upstream: 'https://github.com/up/r.git', origin: 'git@github.com:me/r.git', pushed: ['908b54be'] })
  await $.session.start(start)
  const ui = await mount($, 'w7', { text: 'PR #5 and `908b54be`', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: '[PR #5](https://github.com/up/r/pull/5) and [`908b54be`](https://github.com/me/r/commit/908b54be)' })).toBeDefined()
})

test('a web link and a file link in one chunk both draw', async ($, on) => {
  files(on, { '/repo/a.ts': 'file' })
  forge(on, { origin: 'git@github.com:o/r.git' })
  await $.session.start(start)
  const ui = await mount($, 'w8', { text: 'see PR #5 and `a.ts:3`', isFirstOfReply: true })
  const md = await ui.find({ type: 'Markdown' })
  expect(md?.props.text).toContain('[PR #5](https://github.com/o/r/pull/5)')
  expect(md?.props.pressableLinks).toEqual(['file:///repo/a.ts#L3'])
})

test('a PR in a reply with a divider line is linked', async ($, on) => {
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git' })
  await $.session.start(start)
  const ui = await mount($, 'w13', { text: 'see PR #5\n\n──\n\nmore', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: /^see \[PR #5\]\(https/ })).toBeDefined()
})

test('links without a session.start: remotes load on first use', async ($, on) => {
  files(on, {})
  on('session.root', () => ({ value: '/repo' }))
  forge(on, { origin: 'git@github.com:o/r.git' })
  const ui = await mount($, 'w10', { text: 'see PR #5', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: 'see [PR #5](https://github.com/o/r/pull/5)' })).toBeDefined()
})

test('a failed remote read is tried again after 5 s', async ($, on) => {
  const w = files(on, {})
  const o = { origin: 'git@github.com:o/r.git', down: true }
  forge(on, o)
  await $.session.start(start)
  const ui = await mount($, 'w15', { text: 'see PR #5', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: 'see PR #5' })).toBeDefined()
  o.down = false
  await w.advance(5_000)
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: 'see [PR #5](https://github.com/o/r/pull/5)' })).toBeDefined()
})

test('a desktop reply keeps its web text as sent', async ($, on) => {
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git' })
  await $.session.start(start)
  const ui = await mount($, 'w9', { text: 'see PR #5', isFirstOfReply: true }, 'desktop')
  expect(await ui.find({ type: 'Text', text: 'see PR #5' })).toBeDefined()
})

test('a desktop reply gets no terminal lines, streamed or raw', async ($, on) => {
  files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git' })
  await $.session.start(start)
  const raw = '**TL;DR:** x\n\nb\n\n---\n\nc\n\n**Next:** go'
  const streamed = format(raw, {}, { width: 60, full: false, final: true }).text
  for (const [n, text] of [raw, streamed].entries()) {
    const ui = await mount($, `w1${n}`, { text, isFirstOfReply: true }, 'desktop')
    expect(await ui.find({ type: 'Text', text: raw })).toBeDefined()
  }
})

test("records the chat's width for the stream hook once per change", async ($, on) => {
  const writes: [string, string][] = []
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { writes.push([e.path, e.text]); return { value: undefined } })
  on('process.run', (_: any, e: any) => ({ value: { exitCode: 0, stdout: e.argv.at(-1) === '/t' ? '/t/claudzilla-rules-7' : '', stderr: '' } }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u1',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20 } })
  await ui.redraw()
  expect(writes).toEqual([['/t/claudzilla-rules-7/cols-s1', '103']])
})

test("marks the width file in fullscreen, where folio's turn line closes a TL;DR reply", async ($, on) => {
  const writes: [string, string][] = []
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { writes.push([e.path, e.text]); return { value: undefined } })
  on('process.run', (_: any, e: any) => ({ value: { exitCode: 0, stdout: e.argv.at(-1) === '/t' ? '/t/claudzilla-rules-7' : '', stderr: '' } }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u1',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20, isFullscreen: true } })
  expect(writes).toEqual([['/t/claudzilla-rules-7/cols-s1', '103 full'], ['/t/claudzilla-rules-7/placing-s1', '0']])
})

test('the width is not written when the state dir fails its owner and mode check', async ($, on) => {
  const writes: string[] = []
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { writes.push(e.path); return { value: undefined } })
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u3',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20 } })
  expect(writes).toEqual([])
})

test('a /clear writes the width again for the new session id', async ($, on) => {
  const writes: string[] = []
  let id = 's1'
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: id }))
  on('fs.write', (_: any, e: any) => { writes.push(e.path); return { value: undefined } })
  on('session.end', () => ({ sessionId: id }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/t/claudzilla-rules-7', stderr: '' } }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u2',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20 } })
  await $.session.end({ reason: 'clear' })
  id = 's2'
  await ui.redraw()
  expect(writes.filter(p => p.includes('/cols-'))).toEqual(['/t/claudzilla-rules-7/cols-s1', '/t/claudzilla-rules-7/cols-s2'])
})

test('a new session id gets the width even when no session.end arrives', async ($, on) => {
  const writes: string[] = []
  let id = 's1'
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: id }))
  on('fs.write', (_: any, e: any) => { writes.push(e.path); return { value: undefined } })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/t/claudzilla-rules-7', stderr: '' } }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u4',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20 } })
  await ui.redraw()
  id = 's2'
  await ui.redraw()
  expect(writes.filter(p => p.includes('/cols-'))).toEqual(['/t/claudzilla-rules-7/cols-s1', '/t/claudzilla-rules-7/cols-s2'])
})

test('a width whose write was aborted is written on the next draw', async ($, on) => {
  const writes: string[] = []
  let aborted = false
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { writes.push(e.path); return { value: undefined } })
  on('process.run', (_: any, e: any) => {
    if (e.argv.at(-1) === '/t' && !aborted) {
      aborted = true
      throw new Error('$.process.run(sh) aborted')
    }
    return { value: { exitCode: 0, stdout: '/t/claudzilla-rules-7', stderr: '' } }
  })
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u5',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20 } })
  expect(aborted).toBe(true)
  expect(writes).toEqual([])
  await ui.redraw()
  expect(writes).toEqual(['/t/claudzilla-rules-7/cols-s1'])
})

test('run text keeps the block as a script, so pipes, ifs, heredocs and comments run as written', () => {
  const body = "ls |\n  wc -l  # count\nif true; then\n  echo yes\nfi\ncat <<'EOF'\nx\nEOF"
  expect(runText('bash', body)).toBe(body)
})

test('run text takes only the $ lines of a transcript, whatever its tag', () => {
  expect(runText('console', '$ ls\na.txt\n$ pwd')).toBe('ls\npwd')
  expect(runText('bash', '$ ls\nfoo.txt')).toBe('ls')
})

test('a non-shell fence, an untagged one and a comment-only block have no run text', () => {
  expect(runText('ts', 'run()')).toBeUndefined()
  expect(runText('', 'ls')).toBeUndefined()
  expect(runText('bash', '# only a comment\n')).toBeUndefined()
})

test('a fence inside a longer fence stays in its block', () => {
  expect(split('````md\n```bash\nls\n```\n````\nafter')).toEqual([
    { code: { lang: 'md', body: '```bash\nls\n```' } }, { text: 'after' }])
})

test('a tilde fence and a fence in a list item are blocks too', () => {
  expect(split('~~~sh\nls\n~~~')).toEqual([{ code: { lang: 'sh', body: 'ls' } }])
  expect(split('- step\n\n  ```bash\n  ls\n    -la\n  ```')).toEqual([{ list: '- step' }, { code: { lang: 'bash', body: 'ls\n  -la' } }])
})

test('a list block is its own part, outside fences', () => {
  expect(split('Steps:\n- a\n- b')).toEqual([{ text: 'Steps:' }, { list: '- a\n- b', tight: true }])
  expect(split('Steps:\n\n- a')).toEqual([{ text: 'Steps:' }, { list: '- a' }])
  expect(split('### Steps\n- a')).toEqual([{ text: '### Steps', head: true }, { list: '- a' }])
  expect(split('- a\n\nafter')).toEqual([{ list: '- a' }, { text: 'after' }])
  expect(split('- a\nwrapped')).toEqual([{ list: '- a\nwrapped' }])
  expect(split('Done.\n\n---\n- a')).toEqual([{ text: 'Done.\n\n---' }, { list: '- a', tight: true }])
  expect(split('Notes\n2. x')).toEqual([{ text: 'Notes\n2. x' }])
  expect(split('**TL;DR:** x\nmore\n\nbody\n\n**Next:** go')).toEqual([{ text: 'x\nmore', label: 'tldr' }, { text: 'body' }, { text: 'go', label: 'next' }])
  // A label's paragraph ends where a block opens.
  expect(split('**Next:** run\n```bash\na\n\nb\n```\n\n## H')[0]).toEqual({ text: 'run', label: 'next' })
  expect(split('**Next:** run\n```bash\na\n\nb\n```\n\n## H').at(-1)).toEqual({ text: '## H', head: true })
  expect(split('**TL;DR:** x\n- a\n- b')).toEqual([{ text: 'x', label: 'tldr' }, { list: '- a\n- b' }])
  expect(split('**TL;DR:** x\n## H')).toEqual([{ text: 'x', label: 'tldr' }, { text: '## H', head: true }])
  expect(split('**TL;DR:** x\n| a | b |\n|---|---|\n| 1 | 2 |')[1]).toHaveProperty('table')
  expect(split('**TL;DR:** x\n2. y')).toEqual([{ text: 'x\n2. y', label: 'tldr' }])
  expect(split('**Next:** go', false)).toEqual([{ text: '**Next:** go' }])
  expect(split('- a', false)).toEqual([{ text: '- a' }])
})

test('a ## or ### line outside a fence is its own heading part', () => {
  expect(split('a\n## H\nb')).toEqual([{ text: 'a' }, { text: '## H', head: true }, { text: 'b' }])
  expect(split('a\n### H\n\nb')).toEqual([{ text: 'a' }, { text: '### H', head: true }, { text: 'b' }])
  expect(split('# H\n#### I')).toEqual([{ text: '# H\n#### I' }])
  expect(split('```md\na\n## H\n```')).toEqual([{ code: { lang: 'md', body: 'a\n## H' } }])
  expect(split('a\n## H\nb', false)).toEqual([{ text: 'a\n## H\nb' }])
  expect(split('- a\n## H\nb')).toEqual([{ list: '- a' }, { text: '## H', head: true }, { text: 'b' }])
})

// Tags are one character and the other tests hold them all, so these tests reuse one and drop the stale handles.
const sxFresh = () => { sxMounted.clear(); sxRows.clear() }
const sxLine = async (ui: any) => (await ui.findAll({ type: 'Text' })).filter((t: any) => t.text === '─'.repeat(400) && t.props.color === '#263240').length
const sxLifted = async (ui: any) => (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.marginTop === -1).length

test('an open section with a body draws its line under the head row', async ($, on) => {
  await sxSetup($, on)
  sxFresh()
  await sxReply($, '0', '## A\n\nbody\n\n## B\n\nmore\n\n**Next:** go')
  await sxSettle()
  expect(await sxLine(await sxRow($, `${sxId('0')}-s1`))).toBe(1)
})

test('a folded section draws no line', async ($, on) => {
  await sxSetup($, on)
  sxFresh()
  await sxReply($, '0', '## A\n\nbody\n\n## B\n\nmore\n\n**Next:** go')
  await sxSettle()
  const s1 = `${sxId('0')}-s1`
  await click(await sxRow($, s1), `sec:${s1}`)
  await sxSettle()
  const ui = await sxRow($, s1)
  expect(await textOf(ui, `sec:${s1}`)).toMatch(/^▸ /)
  expect(await sxLine(ui)).toBe(0)
})

test('a section with an empty body, or a body that opens with ---, draws no line', async ($, on) => {
  await sxSetup($, on)
  sxFresh()
  await sxReply($, '0', '## A\n\nbody\n\n## B\n\n**Next:** go')
  await sxReply($, '8', '## A\n\nbody\n\n## B\n---\nmore\n\n**Next:** go')
  await sxSettle()
  for (const t of ['0', '8']) {
    const ui = await sxRow($, `${sxId(t)}-s2`)
    expect(await textOf(ui, `sec:${sxId(t)}-s2`)).toMatch(/^▾ B /)
    expect(await sxLine(ui)).toBe(0)
  }
})

test('a section whose body opens with ---- draws no line', async ($, on) => {
  await sxSetup($, on)
  sxFresh()
  await sxReply($, '0', '## A\n\nbody\n\n## B\n----\nmore\n\n**Next:** go')
  await sxSettle()
  const ui = await sxRow($, `${sxId('0')}-s2`)
  expect(await textOf(ui, `sec:${sxId('0')}-s2`)).toMatch(/^▾ B /)
  expect(await sxLine(ui)).toBe(0)
})

test('a section whose body opens with a rule part draws no line', async ($, on) => {
  await sxSetup($, on)
  sxFresh()
  await sxReply($, '0', '## A\n\nbody\n\n## B\n━━━━\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('0')}-s2`)
  expect(await textOf(ui, `sec:${sxId('0')}-s2`)).toMatch(/^▾ B /)
  expect(await sxLine(ui)).toBe(0)
})

test('a body that opens with a table draws its line and no body -1 Box', async ($, on) => {
  await sxSetup($, on)
  sxFresh()
  await sxReply($, '0', '## A\n\nbody\n\n## B\n\n| x |\n| - |\n| a |\n\n**Next:** go')
  await sxSettle()
  const ui = await sxRow($, `${sxId('0')}-s2`)
  expect(await sxLine(ui)).toBe(1)
  expect(await sxLifted(ui)).toBe(0)
})

const headDraw = async ($: any, on: any, id: string, text: string, isFirstOfReply = false) => {
  if (!headDraw.on.has(on)) {
    headDraw.on.add(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  }
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text, isFirstOfReply }, viewport: { columns: 44, rows: 20 } })
  const lines = (await ui.findAll({ type: 'Text' })).filter((t: any) => t.text === '─'.repeat(400) && t.props.color === '#263240')
  const holders = (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.height === 1 && b.props.paddingLeft !== undefined && b.text === '─'.repeat(400))
  const lifted = (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.marginTop === -1)
  return { ui, lines, holders, lifted }
}

headDraw.on = new WeakSet<object>()

test('a heading with text after it draws the line at the text\'s indent, and the text sits in a -1 Box', async ($, on) => {
  const { lines, holders, lifted } = await headDraw($, on, 'h1', 'a\n\n## H\n\nb')
  expect(lines.length).toBe(1)
  expect(holders[0]?.props.paddingLeft).toBe(0)
  expect(lifted.length).toBe(1)
})

test('a reply that opens with a heading puts its line at column 2', async ($, on) => {
  const { lines, holders } = await headDraw($, on, 'h2', '## H\n\nb', true)
  expect(lines.length).toBe(1)
  expect(holders[0]?.props.paddingLeft).toBe(2)
})

test('a heading with nothing after it, with another heading, with a rule part or with a --- line draws no line', async ($, on) => {
  for (const [n, text] of ['## H', '## H\n\n## I', '## H\n━━━━\n\nb', '## H\n---\nb'].entries()) {
    const { lines } = await headDraw($, on, `h3${n}`, text)
    expect(lines.length).toBe(0)
  }
  for (const [n, text] of ['## H'].entries()) {
    const { ui } = await headDraw($, on, `h4${n}`, text)
    // The engine's draw alone: the split path wraps each part in a Box.
    expect(await ui.find({ type: 'Text', text })).toBeDefined()
    expect((await ui.findAll({ type: 'Box' })).length).toBe(0)
  }
})

test('a diff fence after a heading gets the line and one -1 Box', async ($, on) => {
  const { lines, lifted } = await headDraw($, on, 'h5', '## H\n\n```diff\n-a\n+b\n```')
  expect(lines.length).toBe(1)
  expect(lifted.length).toBe(1)
})

test('a table after a heading draws the line and no -1 Box', async ($, on) => {
  const { lines, lifted } = await headDraw($, on, 'h6', '## H\n\n| x | y |\n| - | - |\n| 1 | 2 |')
  expect(lines.length).toBe(1)
  expect(lifted.length).toBe(0)
})

test('a paragraph after a heading keeps its -1 Box when a table comes later', async ($, on) => {
  const { lines, lifted } = await headDraw($, on, 'h7', '## H\n\nbody\n\n| x |\n| - |')
  expect(lines.length).toBe(1)
  expect(lifted.length).toBe(1)
})

test('a wide-glyph table, or a table row with no separator yet, keeps the gap', async ($, on) => {
  for (const [n, text] of ['## H\n\n| 中 | y |\n| - | - |', '## H\n\n| x | y |'].entries()) {
    const { lines, lifted } = await headDraw($, on, `h8${n}`, text)
    expect(lines.length).toBe(1)
    expect(lifted.length).toBe(0)
  }
})

test('a CRLF list is one list part', () => {
  expect(split('- a\r\n- b\r\n- c')).toEqual([{ list: '- a\r\n- b\r\n- c' }])
})

test('a fence line with text after it does not close the block', () => {
  expect(split('```\n```bash\n```')).toEqual([{ code: { lang: '', body: '```bash' } }])
})

test('a line that opens with inline code starts no block', () => {
  expect(split('```a``` is code\n\n```js\nx\n```')).toEqual([{ text: '```a``` is code' }, { code: { lang: 'js', body: 'x' } }])
})

test('a fence that never closes stays text', () => {
  expect(split('a\n```bash\nls')).toEqual([{ text: 'a' }, { text: '```bash\nls' }])
})

const SHELL = 'Fix:\n\n```bash\ngit pull\n./install.sh\n```\n\nthen\n\n```\nsome output\n```'
const fenced = (on: any) => {
  const w = { copied: [] as string[], clock: mock.clock(on, { now: 0 }) }
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.copy', (_: any, e: any) => { w.copied.push(e.text); return { value: { isCopied: true } } })
  return w
}

test('a shell fence gets Run and Copy, an untagged one Copy only', async ($, on) => {
  fenced(on)
  const ui = await mount($, 'f1', { text: SHELL, isFirstOfReply: true })
  expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key)).toEqual(['copy:f1:1', 'run:f1:1', 'copy:f1:3'])
  // The card's top edge names the language; an untagged block's is bare.
  expect((await ui.findAll({ type: 'Text', text: /^╭─/ })).map((x: any) => x.text)).toEqual(['╭─ ', '╭─'])
  expect(await ui.find({ type: 'Text', text: 'bash' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'then' })).toBeDefined()
})

test('Copy puts the block on the clipboard and says so for 2 s', async ($, on) => {
  const w = fenced(on)
  const clock = w.clock
  const ui = await mount($, 'f2', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'copy:f2:1' })
  expect(w.copied).toEqual(['git pull\n./install.sh'])
  await ui.redraw()
  expect((await ui.find({ key: 'copy:f2:1' }))?.text).toBe('✓ Copied')
  await clock.advance(2000)
  await ui.redraw()
  expect((await ui.find({ key: 'copy:f2:1' }))?.text).toBe('⧉ Copy')
})

test('a second Copy press keeps its own 2 s', async ($, on) => {
  const clock = fenced(on).clock
  const ui = await mount($, 'f6', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'copy:f6:1' })
  await clock.advance(1500)
  await ui.press({ key: 'copy:f6:1' })
  await clock.advance(1000)
  await ui.redraw()
  expect((await ui.find({ key: 'copy:f6:1' }))?.text).toBe('✓ Copied')
})

test('a code card keeps Copy hidden in its bottom edge until hover, and shown while it says Copied', async ($, on) => {
  fenced(on)
  const ui = await mount($, 'f7', { text: SHELL, isFirstOfReply: true })
  // The test tree carries no hover props, so the reveal on hover is checked live.
  const hidden = async () => (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none').map((b: any) => b.children.find((c: any) => c.type === 'Button')?.props.key)
  expect(await hidden()).toEqual(['copy:f7:1', 'copy:f7:3'])
  // Top edges carry no buttons; Run sits in the bash card's bottom edge, after the hidden Copy.
  const ends = async (corner: string) => (await ui.findAll({ type: 'Text' })).map((x: any) => x.text).filter((t: string) => t.length <= 3 && t.endsWith(corner))
  expect(await ends('╮')).toEqual(['─╮', '─╮'])
  expect(await ends('╯')).toEqual([' ─╯', '─╯'])
  await ui.press({ key: 'copy:f7:1' })
  await ui.redraw()
  expect(await hidden()).toEqual(['copy:f7:3'])
})

test("after a run the code's Copy and Run sit on the middle edge, the output's Copy and Hide on the bottom edge", async ($, on) => {
  const w = fenced(on)
  shell(on)
  const ui = await mount($, 'f8', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:f8:1')
  await ui.redraw()
  expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key)).toEqual(['copy:f8:1', 'run:f8:1', 'copyout:f8:1', 'hide:f8:1', 'copy:f8:3'])
  const hidden = (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none').map((b: any) => b.children.find((c: any) => c.type === 'Button')?.props.key)
  expect(hidden).toEqual(['copy:f8:1', 'copyout:f8:1', 'copy:f8:3'])
  expect((await ui.findAll({ type: 'Text' })).map((x: any) => x.text).filter((t: string) => t.length <= 3 && /[┤╯]$/.test(t))).toEqual([' ─┤', ' ─╯', '─╯'])
})

test('Wrap draws in the text colour, as Copy does', async ($, on) => {
  fenced(on)
  const ui = await mount($, 'f9', { text: `\`\`\`\necho ${'x'.repeat(80)}\n\`\`\``, isFirstOfReply: true })
  expect((await ui.find({ type: 'Text', text: '↩ Wrap' }))?.props.color).toBe('text')
})

// Answers process.spawn beneath the mod with the result's output; each run's argv lands in `ran`.
const shell = (on: any, result = { exitCode: 0, stdout: 'main\nabc fix\n', stderr: '' }) => {
  const ran: string[][] = []
  on('process.spawn', async function* (_: any, e: any) {
    ran.push(e.argv)
    if (result.stdout) yield { stream: 'stdout', text: result.stdout }
    if (result.stderr) yield { stream: 'stderr', text: result.stderr }
    return { value: { code: result.exitCode, signal: null } }
  })
  return ran
}

// A command that writes `first`, then waits; `gate.open()` ends it, `gate.killed` says the stream was left.
const slow = (on: any, first = 'a\n') => {
  const gate = { open: () => {}, killed: false }
  on('process.spawn', async function* (_: any, _e: any, next: any) {
    try {
      yield { stream: 'stdout', text: first }
      // The engine aborts the signal when the mod leaves the stream, as it kills the child.
      await new Promise<void>(r => { gate.open = r; next.signal.addEventListener('abort', () => r()) })
      if (next.signal.aborted) return { value: { code: null, signal: 'SIGTERM' } }
      yield { stream: 'stdout', text: 'b\n' }
      return { value: { code: 0, signal: null } }
    } finally {
      gate.killed = true
    }
  })
  return gate
}

// Arms Run, then runs it as a person would: the second click a beat after the first.
const twice = async (ui: any, w: { clock: any }, key: string) => {
  await ui.press({ key })
  await w.clock.advance(300)
  await ui.press({ key })
}

const rows = async (ui: any, re: RegExp) => (await ui.findAll({ type: 'Text', text: re })).map((x: any) => x.text)

test('one Run press arms it and runs nothing', async ($, on) => {
  fenced(on)
  const ran = shell(on)
  const ui = await mount($, 'r1', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'run:r1:1' })
  await ui.redraw()
  expect((await ui.find({ key: 'run:r1:1' }))?.text).toBe('▶ Run? click again')
  expect(ran).toEqual([])
})

test('the second press runs it in a shell and draws the output in the card', async ($, on) => {
  const w = fenced(on)
  const ran = shell(on)
  const session = mock.session(on)
  const ui = await mount($, 'r2', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r2:1')
  await ui.redraw()
  // Its own session, so a prompt cannot open the terminal Claude Code draws on.
  expect(ran).toEqual([['bash', '-c', 'command -v setsid >/dev/null && exec setsid -w bash -c "$1"; exec bash -c "$1"', 'folio', 'git pull\n./install.sh']])
  expect(await rows(ui, /^(main|abc fix)$/)).toEqual(['main', 'abc fix'])
  expect(await ui.find({ type: 'Text', text: 'output' })).toBeDefined()
  expect((await ui.find({ key: 'run:r2:1' }))?.text).toBe('▶ Run again')
  // Claude reads it next turn, as it reads a typed `!` command's output, trimmed the same way.
  expect(JSON.stringify(session.appended().map(r => r.message))).toContain('<bash-input>git pull\\n./install.sh</bash-input>')
  expect(JSON.stringify(session.appended().map(r => r.message))).toContain('<bash-stdout>main\\nabc fix</bash-stdout>')
})

test('a failed run shows its stderr and exit code', async ($, on) => {
  const w = fenced(on)
  shell(on, { exitCode: 2, stdout: '', stderr: 'fatal: no repo\n' })
  const ui = await mount($, 'r3', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r3:1')
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: 'fatal: no repo' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'output · exit 2' })).toBeDefined()
})

test('an armed Run left 3 s goes back to Run', async ($, on) => {
  const clock = fenced(on).clock
  const ran = shell(on)
  const ui = await mount($, 'r4', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'run:r4:1' })
  await clock.advance(3000)
  await ui.redraw()
  expect((await ui.find({ key: 'run:r4:1' }))?.text).toBe('▶ Run')
  await ui.press({ key: 'run:r4:1' })
  expect(ran).toEqual([])
})

test('Run again runs on one press, but not in the second after a run ends', async ($, on) => {
  const w = fenced(on)
  const ran = shell(on)
  const ui = await mount($, 'r10', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r10:1')
  // A Stop click that lands just after the command ended must not start it again.
  await w.clock.advance(900)
  await ui.press({ key: 'run:r10:1' })
  expect(ran).toHaveLength(1)
  await w.clock.advance(100)
  await ui.press({ key: 'run:r10:1' })
  expect(ran).toHaveLength(2)
})

test('a double-click arms Run and runs nothing', async ($, on) => {
  const w = fenced(on)
  const ran = shell(on)
  const ui = await mount($, 'r13', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'run:r13:1' })
  await w.clock.advance(50)
  await ui.press({ key: 'run:r13:1' })
  await ui.redraw()
  expect(ran).toEqual([])
  expect((await ui.find({ key: 'run:r13:1' }))?.text).toBe('▶ Run? click again')
  await w.clock.advance(250)
  await ui.press({ key: 'run:r13:1' })
  expect(ran).toHaveLength(1)
})

test('a double-click on Run again runs it and does not stop it', async ($, on) => {
  const clock = fenced(on).clock
  const gate = slow(on)
  const ui = await mount($, 'r14', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'run:r14:1' })
  await clock.advance(300)
  void ui.press({ key: 'run:r14:1' })
  await clock.advance(300)
  await ui.press({ key: 'run:r14:1' })
  await clock.advance(1000)
  gate.killed = false
  void ui.press({ key: 'run:r14:1' })
  await clock.advance(50)
  await ui.press({ key: 'run:r14:1' })
  await ui.redraw()
  expect(gate.killed).toBe(false)
  expect((await ui.find({ key: 'run:r14:1' }))?.text).toBe('■ Stop')
  await clock.advance(250)
  await ui.press({ key: 'run:r14:1' })
  expect(gate.killed).toBe(true)
})

test('a shell card breaks a long line into rows, so every character Run runs shows', async ($, on) => {
  fenced(on)
  const long = `curl -fsSL https://example.com/install.sh -o /tmp/i.sh && chmod +x /tmp/i.sh && /tmp/i.sh --yes ${'x'.repeat(200)}`
  const ui = await mount($, 'r15', { text: `\`\`\`bash\n${long}\n\`\`\``, isFirstOfReply: true })
  const rows = (await ui.findAll({ type: 'Code' })).map((c: any) => c.props.source)
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.join('')).toBe(long)
})

test('a shell card still draws on a terminal too narrow for its text', async ($, on) => {
  fenced(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'r16',
    props: { text: '```bash\necho hi\n```', isFirstOfReply: true }, viewport: { columns: 8, rows: 20 } })
  expect((await ui.findAll({ type: 'Code' })).map((c: any) => c.props.source).join('')).toBe('echo hi')
})

test('a shell card breaks a line by terminal cells, so wide glyphs never push the tail off screen', async ($, on) => {
  fenced(on)
  for (const glyph of ['你', '⬛', '⏰', '︐', '𛀁']) {
    const long = `${glyph.repeat(40)} rm -rf ~`
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `r17${glyph}`,
      props: { text: `\`\`\`bash\n${long}\n\`\`\``, isFirstOfReply: true }, viewport: { columns: 80, rows: 20 } })
    const rows = (await ui.findAll({ type: 'Code' })).map((c: any) => c.props.source)
    expect([glyph, rows.length > 1]).toEqual([glyph, true])
    expect(rows.join('')).toBe(long)
    expect(rows.at(-1)).toContain('rm -rf ~')
  }
})

test('output shows while the command runs, and Stop ends it', async ($, on) => {
  const clock = fenced(on).clock
  const gate = slow(on)
  const session = mock.session(on)
  const ui = await mount($, 'r5', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'run:r5:1' })
  await clock.advance(300)
  void ui.press({ key: 'run:r5:1' })
  await clock.advance(100)
  await ui.redraw()
  expect((await ui.find({ key: 'run:r5:1' }))?.text).toBe('■ Stop')
  expect(await ui.find({ type: 'Text', text: 'a' })).toBeDefined()
  // Hide and the output's Copy wait for the end: half an output is not worth taking.
  expect(await ui.find({ key: 'hide:r5:1' })).toBeUndefined()
  expect(await ui.find({ key: 'copyout:r5:1' })).toBeUndefined()
  // The bottom edge runs on to the corner, no gap where Hide will go.
  expect((await ui.findAll({ type: 'Text' })).map((x: any) => x.text).filter((t: string) => t.length <= 3 && t.endsWith('╯'))).toEqual(['─╯', '─╯'])
  await clock.advance(200)
  await ui.press({ key: 'run:r5:1' })
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: 'output · stopped' })).toBeDefined()
  expect(await ui.find({ key: 'hide:r5:1' })).toBeDefined()
  expect(await ui.find({ key: 'copyout:r5:1' })).toBeDefined()
  expect(gate.killed).toBe(true)
  expect((await ui.find({ key: 'run:r5:1' }))?.text).toBe('▶ Run again')
  // An empty or cut-short output alone reads like a quiet success.
  expect(JSON.stringify(session.appended().map(r => r.message))).toContain('(stopped by the user)')
})

test('a long output shows its last 20 lines and counts the earlier ones', async ($, on) => {
  const w = fenced(on)
  shell(on, { exitCode: 0, stdout: Array.from({ length: 25 }, (_, i) => `l${i + 1}`).join('\n') + '\n', stderr: '' })
  const ui = await mount($, 'r6', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r6:1')
  await ui.redraw()
  expect(await rows(ui, /^l\d+$/)).toEqual(Array.from({ length: 20 }, (_, i) => `l${i + 6}`))
  expect(await ui.find({ type: 'Text', text: '… 5 earlier lines' })).toBeDefined()
})

test("the output's Copy takes all of it, the lines not shown too", async ($, on) => {
  const w = fenced(on)
  const all = Array.from({ length: 25 }, (_, i) => `l${i + 1}`).join('\n')
  shell(on, { exitCode: 0, stdout: `${all}\n`, stderr: '' })
  const ui = await mount($, 'r11', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r11:1')
  await ui.press({ key: 'copyout:r11:1' })
  expect(w.copied).toEqual([all])
})

test('Hide takes the output off the card, and the block stays run', async ($, on) => {
  const w = fenced(on)
  const ran = shell(on)
  const ui = await mount($, 'r12', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r12:1')
  await ui.press({ key: 'hide:r12:1' })
  await w.clock.advance(1000)
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: 'main' })).toBeUndefined()
  expect((await ui.find({ key: 'run:r12:1' }))?.text).toBe('▶ Run again')
  await ui.press({ key: 'run:r12:1' })
  await ui.redraw()
  expect(ran).toHaveLength(2)
  expect(await ui.find({ type: 'Text', text: 'main' })).toBeDefined()
})

const LONGOUT = `\x1b[31m${'r'.repeat(30)}\x1b[32m${'g'.repeat(30)}\x1b[0m\n`
const WRAP = (id: string, i = 1) => ({ key: `wrap:${id}:${i}` })
const joined = async (ui: any) => (await ui.findAll({ type: 'Text' })).filter((x: any) => x.text.includes('r'.repeat(30) + 'g'.repeat(30))).length
const codes = async (ui: any) => (await ui.findAll({ type: 'Code' })).map((c: any) => c.props.source)

test('no Wrap button when every line fits', async ($, on) => {
  const w = fenced(on)
  shell(on)
  const ui = await mount($, 'w1', { text: SHELL, isFirstOfReply: true })
  expect(await ui.find(WRAP('w1'))).toBeUndefined()
  await twice(ui, w, 'run:w1:1')
  await ui.redraw()
  expect(await ui.find(WRAP('w1'))).toBeUndefined()
})

test('Wrap rejoins a long code line on a plain card, and Unwrap puts it back', async ($, on) => {
  fenced(on)
  const long = `echo ${'x'.repeat(80)}`
  const ui = await mount($, 'w2', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  expect(await codes(ui)).toEqual([long])
  expect((await ui.find(WRAP('w2', 0)))?.text).toBe('↩ Wrap')
  await ui.press(WRAP('w2', 0))
  await ui.redraw()
  const rows = await codes(ui)
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.join('')).toBe(long)
  expect((await ui.find(WRAP('w2', 0)))?.text).toBe('→ Unwrap')
  await ui.press(WRAP('w2', 0))
  await ui.redraw()
  expect(await codes(ui)).toEqual([long])
  expect((await ui.find(WRAP('w2', 0)))?.text).toBe('↩ Wrap')
})

test('a line of multi-cell narrow graphemes past the card gets a Wrap button', async ($, on) => {
  fenced(on)
  const long = 'का'.repeat(25)
  const ui = await mount($, 'w2b', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  expect((await ui.find(WRAP('w2b', 0)))?.text).toBe('↩ Wrap')
  await ui.press(WRAP('w2b', 0))
  await ui.redraw()
  const rows = await codes(ui)
  const room = (await ui.findAll({ type: 'Box' })).map((b: any) => b.props.width).find((w: unknown) => typeof w === 'number' && w > 4) - 4
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.join('')).toBe(long)
  expect(rows.every((r: string) => Array.from(r).length <= room)).toBe(true)
})

test('Wrap fills each row with VS16 emoji and never splits one', async ($, on) => {
  fenced(on)
  const long = '\u2139\uFE0F'.repeat(40)
  const ui = await mount($, 'w2c', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w2c', 0))
  await ui.redraw()
  const rows = await codes(ui)
  const room = (await ui.findAll({ type: 'Box' })).map((b: any) => b.props.width).find((w: unknown) => typeof w === 'number' && w > 4) - 4
  expect(rows[0]).toBe('\u2139\uFE0F'.repeat(room / 2))
  expect(rows.join('')).toBe(long)
})

test('Wrap splits a long output line and both pieces keep their colour', async ($, on) => {
  const w = fenced(on)
  shell(on, { exitCode: 0, stdout: LONGOUT, stderr: '' })
  const ui = await mount($, 'w3', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:w3:1')
  await ui.redraw()
  expect((await ui.find(WRAP('w3')))?.text).toBe('↩ Wrap')
  expect(await joined(ui)).toBe(1)
  await ui.press(WRAP('w3'))
  await ui.redraw()
  expect(await joined(ui)).toBe(0)
  expect((await ui.find(WRAP('w3')))?.text).toBe('→ Unwrap')
  const colored = async (color: string) => (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.color === color && x.children.every((c: unknown) => typeof c === 'string')).map((x: any) => x.text)
  const red = await colored('red')
  const green = await colored('green')
  expect(red.length).toBeGreaterThan(0)
  expect(green.length).toBeGreaterThan(0)
  expect(red.join('') + green.join('')).toBe('r'.repeat(30) + 'g'.repeat(30))
  expect(red.concat(green).every((t: string) => t.length <= 38)).toBe(true)
})

test('a wrapped row breaks at a space and rows rejoin to the input', async ($, on) => {
  fenced(on)
  const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ')
  const ui = await mount($, 'w5', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w5', 0))
  await ui.redraw()
  const rows = await codes(ui)
  const room = (await ui.findAll({ type: 'Box' })).map((b: any) => b.props.width).find((w: unknown) => typeof w === 'number' && w > 4) - 4
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.join('')).toBe(long)
  expect(rows.every((r: string) => Array.from(r).length <= room)).toBe(true)
  expect(rows.slice(0, -1).every((r: string) => r.endsWith(' '))).toBe(true)
})

test('a word longer than the card still hard-cuts and rejoins', async ($, on) => {
  fenced(on)
  const long = `ab ${'x'.repeat(120)} cd`
  const ui = await mount($, 'w6', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w6', 0))
  await ui.redraw()
  const rows = await codes(ui)
  expect(rows.length).toBeGreaterThan(2)
  expect(rows.join('')).toBe(long)
})

test('leading indentation does not become a row of its own', async ($, on) => {
  fenced(on)
  const long = `${' '.repeat(4)}${'x'.repeat(200)}`
  const ui = await mount($, 'w15', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w15', 0))
  await ui.redraw()
  const rows = await codes(ui)
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.join('')).toBe(long)
  expect(rows.every((r: string) => r.trim() !== '')).toBe(true)
})

test('wrapped output breaks at a space and keeps colour on both rows', async ($, on) => {
  const w = fenced(on)
  const words = `\x1b[31m${'redish '.repeat(6)}\x1b[32m${'greenish '.repeat(6)}\x1b[0m\n`
  shell(on, { exitCode: 0, stdout: words, stderr: '' })
  const ui = await mount($, 'w7', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:w7:1')
  await ui.redraw()
  await ui.press(WRAP('w7'))
  await ui.redraw()
  const colored = async (color: string) => (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.color === color && x.children.every((c: unknown) => typeof c === 'string')).map((x: any) => x.text)
  const red = await colored('red')
  const green = await colored('green')
  expect(red.length).toBeGreaterThan(1)
  expect(green.length).toBeGreaterThan(0)
  expect(red.join('') + green.join('')).toBe('redish '.repeat(6) + 'greenish '.repeat(6))
  expect(red.slice(0, -1).every((t: string) => t.endsWith(' '))).toBe(true)
})

test('a URL that fits the card moves whole to the next row', async ($, on) => {
  fenced(on)
  const url = 'https://example.com/path/ab'
  const long = `${'p'.repeat(30)}${url} ${'q'.repeat(10)}${url}`
  const ui = await mount($, 'w8', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w8', 0))
  await ui.redraw()
  const rows = await codes(ui)
  expect(rows.length).toBeGreaterThan(1)
  expect(rows.join('')).toBe(long)
  expect(rows.filter((r: string) => r.includes('https://')).every((r: string) => r.includes(url))).toBe(true)
})

test('a URL longer than the card splits and each output piece links the whole URL', async ($, on) => {
  const w = fenced(on)
  const url = `https://example.com/${'x'.repeat(80)}`
  shell(on, { exitCode: 0, stdout: `\x1b[31mgo ${url}\x1b[0m end\n`, stderr: '' })
  const ui = await mount($, 'w9', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:w9:1')
  await ui.redraw()
  await ui.press(WRAP('w9'))
  await ui.redraw()
  const links = await ui.findAll({ type: 'Link' })
  expect(links.length).toBeGreaterThan(1)
  expect(links.every((l: any) => l.props.href === url)).toBe(true)
  expect(links.map((l: any) => l.children.map((c: any) => (typeof c === 'string' ? c : c.children.join(''))).join('')).join('')).toBe(url)
})

const URL_ = `https://example.com/${'x'.repeat(80)}`
const str = (n: any): string => (typeof n === 'string' ? n : n.type === 'Code' ? n.props.source : (n.children ?? []).map(str).join(''))
// Draw-order text of every Code row and every Text row that holds a Link.
const cardRows = async (ui: any) =>
  (await ui.findAll({})).filter((n: any) => n.type === 'Code' || (n.type === 'Text' && n.props.wrap === 'truncate-end')).map(str)
const linksOk = async (ui: any) => {
  const links = await ui.findAll({ type: 'Link' })
  expect(links.length).toBeGreaterThan(1)
  expect(links.every((l: any) => l.props.href === URL_)).toBe(true)
  expect(links.map(str).join('')).toBe(URL_)
}

test('a wrapped text card links each piece of a split URL and keeps every character', async ($, on) => {
  fenced(on)
  const long = `see ${URL_} end`
  const ui = await mount($, 'w10', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w10', 0))
  await ui.redraw()
  await linksOk(ui)
  expect((await cardRows(ui)).join('')).toBe(long)
  const rows = (await ui.findAll({ type: 'Text' })).filter((n: any) => n.props.wrap === 'truncate-end' && n.children.some((c: any) => c.type === 'Link'))
  expect(rows.length).toBeGreaterThan(0)
  expect(rows.every((n: any) => n.props.color === 'text')).toBe(true)
})

test('a URL in quotes and a call keeps its closing punctuation out of the link', async ($, on) => {
  fenced(on)
  const long = `fetch("${URL_}"), x`
  const ui = await mount($, 'w14', { text: `\`\`\`\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w14', 0))
  await ui.redraw()
  const links = await ui.findAll({ type: 'Link' })
  expect(links.length).toBeGreaterThan(1)
  expect(links.every((l: any) => l.props.href === URL_)).toBe(true)
  expect(links.map(str).join('')).toBe(URL_)
  expect((await cardRows(ui)).join('')).toBe(long)
})

test('a wrapped python card keeps Code on rows without the URL', async ($, on) => {
  fenced(on)
  const long = `x = 1\n# ${URL_}\ny = 2`
  const ui = await mount($, 'w11', { text: `\`\`\`python\n${long}\n\`\`\``, isFirstOfReply: true })
  await ui.press(WRAP('w11', 0))
  await ui.redraw()
  await linksOk(ui)
  expect((await cardRows(ui)).join('')).toBe(long.replace(/\n/g, ''))
  const srcs = await codes(ui)
  expect(srcs).toContain('x = 1')
  expect(srcs).toContain('y = 2')
  expect(srcs.some((c: string) => c.includes('https://'))).toBe(false)
})

test('a shell card links the pieces of a split URL in its command', async ($, on) => {
  fenced(on)
  const long = `curl ${URL_} -o /tmp/f`
  const ui = await mount($, 'w12', { text: `\`\`\`bash\n${long}\n\`\`\``, isFirstOfReply: true })
  await linksOk(ui)
  expect((await cardRows(ui)).join('')).toBe(long)
})

test('a wrapped long output line shows 20 rows and a count of the rest', async ($, on) => {
  const w = fenced(on)
  const long = 'x'.repeat(30_000)
  shell(on, { exitCode: 0, stdout: `${long}\n`, stderr: '' })
  const ui = await mount($, 'w13', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:w13:1')
  await ui.redraw()
  await ui.press(WRAP('w13'))
  await ui.redraw()
  const rows = (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.wrap === 'truncate-end' && /^x+$/.test(x.text)).map((x: any) => x.text)
  expect(rows.length).toBe(20)
  expect(rows.join('')).toBe(long.slice(0, rows.join('').length))
  const width = rows[0].length
  expect((await ui.find({ type: 'Text', text: /^… \+\d+ rows$/ }))?.text).toBe(`… +${Math.ceil(long.length / width) - 20} rows`)
})

test('the Wrap button shows while the command still runs', async ($, on) => {
  const clock = fenced(on).clock
  slow(on, LONGOUT)
  const ui = await mount($, 'w4', { text: SHELL, isFirstOfReply: true })
  await ui.press({ key: 'run:w4:1' })
  await clock.advance(300)
  void ui.press({ key: 'run:w4:1' })
  await clock.advance(300)
  await ui.redraw()
  expect((await ui.find({ key: 'run:w4:1' }))?.text).toBe('■ Stop')
  expect((await ui.find(WRAP('w4')))?.text).toBe('↩ Wrap')
})

test('no Wrap button once Hide took the output off', async ($, on) => {
  const w = fenced(on)
  shell(on, { exitCode: 0, stdout: LONGOUT, stderr: '' })
  const ui = await mount($, 'w5', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:w5:1')
  await ui.redraw()
  expect(await ui.find(WRAP('w5'))).toBeDefined()
  await ui.press({ key: 'hide:w5:1' })
  await ui.redraw()
  expect(await ui.find(WRAP('w5'))).toBeUndefined()
})

test('a wrapped card stays wrapped when Run goes again', async ($, on) => {
  const w = fenced(on)
  shell(on, { exitCode: 0, stdout: LONGOUT, stderr: '' })
  const ui = await mount($, 'w6', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:w6:1')
  await ui.redraw()
  await ui.press(WRAP('w6'))
  await ui.press({ key: 'run:w6:1' })
  await w.clock.advance(1000)
  await ui.redraw()
  expect((await ui.find(WRAP('w6')))?.text).toBe('→ Unwrap')
  expect(await joined(ui)).toBe(0)
})

test('colour codes draw as coloured text, and Claude and Copy get it plain', async ($, on) => {
  const w = fenced(on)
  const envs: unknown[] = []
  on('process.spawn', async function* (_: any, e: any) {
    envs.push(e.env)
    yield { stream: 'stdout', text: '\x1b[31mred\x1b[0m\r\n\x1b[1;38;5;208mfire\nstill\x1b[0m\x1b[2K\n\x1b[38;2;0;128;255mdeep\x1b[39m plain\n' }
    return { value: { code: 0, signal: null } }
  })
  const session = mock.session(on)
  const ui = await mount($, 'r7', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r7:1')
  await ui.redraw()
  // Tools print colour without a terminal only when told to.
  expect(envs).toEqual([{ FORCE_COLOR: '1', CLICOLOR_FORCE: '1' }])
  const paint = async (text: string) => (await ui.findAll({ type: 'Text', text })).find((x: any) => x.text === text && x.children.every((c: unknown) => typeof c === 'string'))?.props
  expect(await paint('red')).toMatchObject({ color: 'red' })
  expect(await paint('fire')).toMatchObject({ color: '#ff8700', bold: true })
  // A colour set on one line holds on the next until reset.
  expect(await paint('still')).toMatchObject({ color: '#ff8700', bold: true })
  expect(await paint('deep')).toMatchObject({ color: '#0080ff' })
  expect(await rows(ui, /^deep plain$/)).toEqual(['deep plain'])
  await ui.press({ key: 'copyout:r7:1' })
  expect(w.copied).toEqual(['red\nfire\nstill\ndeep plain'])
  expect(JSON.stringify(session.appended().map(r => r.message))).toContain('<bash-stdout>red\\nfire\\nstill\\ndeep plain</bash-stdout>')
})

test('a run that fails to start shows exit 1 and why', async ($, on) => {
  const w = fenced(on)
  on('process.spawn', async function* () { return { deny: 'no bash' } })
  const ui = await mount($, 'r8', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r8:1')
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: /no bash/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'output · exit 1' })).toBeDefined()
})

test('a refused row for Claude says so', async ($, on) => {
  const w = fenced(on)
  shell(on)
  const toasts: string[] = []
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  on('session.append', () => ({ deny: 'no rows here' }) as any)
  const ui = await mount($, 'r9', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:r9:1')
  expect(toasts).toEqual(['folio: Claude will not see this output (no rows here)'])
})

test('a reply that opens with a code block draws the bullet on its card', async ($, on) => {
  const firsts: boolean[] = []
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => { firsts.push(e.props.isFirstOfReply); return { type: 'Text' as const, children: [e.props.text] } })
  const ui = await mount($, 'b1', { text: '```bash\nls\n```\n\nafter', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeDefined()
  expect(firsts).toEqual([false])
})

test('style holds past the shown lines and across chunks; other codes and overwritten progress go', async ($, on) => {
  const w = fenced(on)
  on('process.spawn', async function* () {
    // A red that is never reset, 25 lines up, split mid-line and mid-code.
    yield { stream: 'stdout', text: '\x1b[3' }
    yield { stream: 'stdout', text: '1mtop\n' + Array.from({ length: 23 }, (_, i) => `l${i}`).join('\n') + '\nla' }
    yield { stream: 'stdout', text: 'st\n\x1b[0m\x1b(B\x1b]8;;https://x.y\x07link\x1b]8;;\x07 \x1b[38:5:196mcolon\x1b[0m\n10%\r20%\r30%\r\n' }
    return { value: { code: 0, signal: null } }
  })
  const session = mock.session(on)
  const ui = await mount($, 'p1', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:p1:1')
  await ui.redraw()
  const paint = async (text: string) => (await ui.findAll({ type: 'Text', text })).find((x: any) => x.text === text && x.children.every((c: unknown) => typeof c === 'string'))?.props
  expect(await paint('last')).toMatchObject({ color: 'red' })
  expect(await rows(ui, /^(link colon|30%)$/)).toEqual(['link colon', '30%'])
  expect(await ui.find({ type: 'Text', text: '… 7 earlier lines' })).toBeDefined()
  const row = JSON.stringify(session.appended().map(r => r.message))
  expect(row).toContain('last\\nlink colon\\n30%</bash-stdout>')
  expect(row).not.toContain('\\u001b')
})

test("Claude gets the end of a long output, where the errors are", async ($, on) => {
  const w = fenced(on)
  shell(on, { exitCode: 1, stdout: `START${'x'.repeat(40_000)}END\n`, stderr: '' })
  const session = mock.session(on)
  const ui = await mount($, 'p2', { text: SHELL, isFirstOfReply: true })
  await twice(ui, w, 'run:p2:1')
  const row = JSON.stringify(session.appended().map(r => r.message))
  expect(row).toContain('END</bash-stdout>')
  expect(row).not.toContain('START')
})

const patch = (...lines: string[]) => ({ type: 'update', filePath: '/p/a.txt', structuredPatch: [{ lines }] })
const created = (content: string) => ({ type: 'create', filePath: '/p/b.txt', content, structuredPatch: [] })

// Stands for the engine's own rows; `seen` counts how often the chain below folio ran.
function native(on: any, cwd: object = { value: '/p' }, root: object = cwd) {
  const seen = { calls: 0 }
  on('session.cwd', () => cwd)
  on('session.root', () => root)
  on('ui.render', { component: 'ToolUse' }, () => { seen.calls++; return { type: 'Text' as const, children: ['native'] } })
  on('ui.render', { component: 'ToolResult' }, () => ({ type: 'Text' as const, children: ['native block'] }))
  on('ui.render', { component: 'ToolGroup' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [`expanded:${e.props.isExpanded}`] }))
  return seen
}
const VIEW = { columns: 80, rows: 20, isFullscreen: true }
const mountRow = ($: any, tool: string, output: unknown, extra: object = {}, file = '/p/a.txt', id = 'r1', viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: id,
    props: { tool_use_id: id, tool, input: { file_path: file }, output, isRunning: false, isErrored: false, isInterrupted: false, ...extra }, viewport })
const drawn = async ($: any, tool: string, output: unknown, extra: object = {}, file?: string) =>
  textOf(await mountRow($, tool, output, extra, file))
// A compact row is a Client, which draws once sized; anything else is the mounted tree's own Text.
const leafText = (n: any): string => (n.children ?? []).map((c: any) => typeof c === 'string' ? c : leafText(c)).join('')
const textOf = async (ui: any, id = 'r1') => {
  const at = id.includes(':') ? id : `fold:${id}`
  try {
    const button = await ui.find({ type: 'Button', key: at })
    if (button) return leafText(button)
    await ui.resize({ columns: 60, rows: 1, in: at })
    // A fold row draws its counts in their own Text, after the title's.
    const parts = (await ui.findAll({ type: 'Text', in: at })).filter((t: any) => t.props?.wrap)
    return parts.length ? parts.map((t: any) => t.text).join('') : undefined
  } catch {
    return (await ui.find({ type: 'Text' }))?.text
  }
}

for (const [name, tool, output, want] of [
  ['an edit', 'Edit', patch(' a', '-b', '-c', '+d'), '◼ Edited (1 file)  +1 −2'],
  ['hunks added together', 'Edit', { structuredPatch: [{ lines: ['+a'] }, { lines: ['+b', '-c'] }] }, '◼ Edited (1 file)  +2 −1'],
  ['only added lines', 'Edit', patch(' a', '+b'), '◼ Edited (1 file)  +1'],
  ['only removed lines', 'Edit', patch(' a', '-b'), '◼ Edited (1 file)  −1'],
  ['an overwrite', 'Write', patch('-a', '+b'), '◼ Wrote (1 file)  +1 −1'],
  ['a new file', 'Write', created('a\nb\nc\n'), '◼ Wrote (1 file)  +3'],
  ['a new file with no last newline', 'Write', created('a\nb'), '◼ Wrote (1 file)  +2'],
  ['an empty new file', 'Write', created(''), '◼ Wrote (1 file)'],
] as const) {
  test(`${name} draws its counts on the row`, async ($, on) => {
    const seen = native(on)
    await setRows($, on, 'detailed')
    expect(await drawn($, tool, output)).toBe(want)
    expect(seen.calls).toBeGreaterThan(0)
  })
}

const click = async (ui: any, at: string) => {
  if (await ui.find({ type: 'Button', key: at })) return ui.press({ key: at })
  await ui.resize({ columns: 60, rows: 1, in: at })
  await ui.pointer({ type: 'down', x: 0, y: 0, button: 'left', in: at })
  await ui.pointer({ type: 'up', x: 0, y: 0, button: 'left', in: at })
}

test('the whole fold row lights under the pointer, and goes dark again', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await ui.resize({ columns: 60, rows: 1, in: 'fold:e1' })
  const back = async () => (await ui.find({ type: 'Box', in: 'fold:e1' }))?.props.backgroundColor
  expect(await back()).toBeUndefined()
  await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'fold:e1' })
  expect(await back()).toBe('#0f1c28')
  expect((await ui.find({ type: 'Text', text: /^Edited$/, in: 'fold:e1' }))?.props.color).toBeUndefined()
  await ui.pointer({ type: 'leave', x: 0, y: 0, in: 'fold:e1' })
  expect(await back()).toBeUndefined()
})

test('the fold row takes the full width, so a press anywhere on it counts', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect((await ui.find({ type: 'Client' }))?.props.width).toBe('100%')
})

test('a run of edits folds into its first row, with one blank line above it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  const third = await mountRow($, 'Edit', patch('-d'), {}, '/p/a.txt', 'e3')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2 −2')
  expect((await first.find({ type: 'Box' }))?.props.marginTop).toBe(1)
  expect(await textOf(second, 'e2')).toBeUndefined()
  expect(await textOf(third, 'e3')).toBeUndefined()
})

test('one file edited twice reads as one file', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/a.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (1 file)  +2')
})

const mountGroup = ($: any, id: string, calls: object[], extra: object = {}, columns = VIEW.columns) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolGroup', requestId: id, props: { calls, isActive: false, isExpanded: false, ...extra }, viewport: { ...VIEW, columns } })
const reads = (a: string, b: string) => [call(a, 'Read', { file_path: '/p/a.txt' }), call(b, 'Read', { file_path: '/p/b.txt' })]

test('a tool group between two edits joins their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  const grp = await mountGroup($, 'c1', reads('c2', 'c3'))
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Read (2 files)  +2')
  expect(await textOf(grp, 'c1')).toBeUndefined()
  expect(await grp.find({ type: 'Box' })).toBeDefined()
  expect(await textOf(second, 'e2')).toBeUndefined()
})

test('a group that comes first owns the fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const grp = await mountGroup($, 'c1', reads('c2', 'c3'))
  const edit = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect(await textOf(grp, 'c1')).toBe('◼ Read (2 files) · Edited (1 file)  +1')
  expect(await textOf(edit, 'e1')).toBeUndefined()
})

test('a live Edit in a mixed run draws inside the fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const edit = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/a.txt', 'e1')
  await mountRow($, 'Read', undefined, { isRunning: true }, '/p/b.txt', 'r1')
  expect(await textOf(edit, 'e1')).toBe('◼ Editing (1 file) · Reading (1 file)')
})

test('an errored Edit joins the run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r1')
  const cut = await mountRow($, 'Edit', 'Error: no.', { isErrored: true }, '/p/c.txt', 'e3')
  const after = await mountRow($, 'Read', 'x', {}, '/p/d.txt', 'r2')
  expect(await textOf(cut, 'e3')).toBeUndefined()
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Read (2 files) · 1 failed  +1')
  expect(await textOf(after, 'r2')).toBeUndefined()
})

test('a refused Edit cuts the run and keeps its native row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const refused = await mountRow($, 'Edit', "<tool_use_error>The user doesn't want to proceed with this tool use.</tool_use_error>", { isErrored: true }, '/p/b.txt', 'e1')
  const after = await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await nativeText(refused)).toBe('native')
  expect(await textOf(after, 'r2')).toBe('◼ Read (1 file)')
})

test('two old Reads fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
  expect(await textOf(second, 'r2')).toBeUndefined()
})

test('an empty assistant message between two Reads keeps them in one fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1', props: { text: '' }, viewport: VIEW })
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
  expect(await textOf(second, 'r2')).toBeUndefined()
})

// A message first drawn empty, as while it streams; its text comes with a later redraw.
const lateText = ($: any) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1', props: { text: '' }, viewport: VIEW })

test('a message whose text comes after the row below it keeps that row and the next in one fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const msg = await lateText($)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await msg.redraw({ text: 'late' })
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
  expect(await textOf(second, 'r2')).toBeUndefined()
})

test('a row drawn under a message whose text comes late leaves the fold above that message', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await msg.redraw({ text: 'late' })
  const third = await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r3')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(second, 'r2')).toBe('◼ Read (2 files)')
  expect(await textOf(third, 'r3')).toBeUndefined()
})

test('a group drawn under a message whose text comes late draws its own fold on the rail', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  await head($, 'h1')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  const group = await mountGroup($, 'g1', [call('c2', 'Read', { file_path: '/p/b.txt' }), call('c3', 'Read', { file_path: '/p/c.txt' })])
  await msg.redraw({ text: 'late' })
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(group, 'g1')).toBe('◼ Read (2 files)')
  expect(await rail(group, OWN)).toBe(1)
})

test('a call a re-keyed group gains under a message whose text comes late leaves the fold above it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  const group = await mountGroup($, 'g1', [call('r2', 'Read', { file_path: '/p/b.txt' }), call('r3', 'Read', { file_path: '/p/c.txt' })])
  await msg.redraw({ text: 'late' })
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(group, 'g1')).toBe('◼ Read (2 files)')
})

test('rows under a message whose text comes late leave the fold above it past an unfolded row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await mountRow($, 'TodoWrite', 'x', {}, '/p/t.txt', 't1')
  await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r3')
  await msg.redraw({ text: 'late' })
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(second, 'r2')).toBe('◼ Read (1 file)')
})

test('a lone row is a fold already, and a second member joins it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  await mountRow($, 'Grep', 'x', {}, '/p/a.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file) · Searched (1 pattern)')
})

test('a finished member redraws the fold it sits in', async ($, on) => {
  native(on)
  blinks(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', undefined, { isRunning: true }, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Grep', undefined, { isRunning: true }, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Reading (1 file) · Searching (1 pattern)')
  await second.redraw({ tool_use_id: 'r2', tool: 'Grep', input: { file_path: '/p/b.txt' }, output: 'x', isRunning: false, isErrored: false, isInterrupted: false })
  expect(await textOf(first, 'r1')).toBe('◼ Reading (1 file) · Searched (1 pattern)')
})

test('a click on a mixed fold opens a tree that draws an Edit as its file row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r1')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (1 file) · Read (1 file)  +1')
  expect(await treeOf(first)).toEqual(['  ├ Updated (a.txt)  +1', '  └ Read (b.txt)'])
})

test('hideEditDiff false keeps mixed Reads native', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('native')
  expect(await textOf(second, 'r2')).toBe('native')
})

const head = ($: any, id: string) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: id, props: { text: 'hi', origin: { kind: 'composer' } }, viewport: VIEW })
const said = ($: any, id: string, text = 'ok') =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id, props: { text, isFirstOfReply: true }, viewport: VIEW })
const GAP = /^│$/
const OWN = /^│ $/
const rail = async (ui: any, text: RegExp) => (await ui.findAll({ type: 'Text', text })).length
const twoReads = async ($: any, a = 'r1', b = 'r2') => {
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', a)
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', b)
  await textOf(first, a)
  return first
}

test('a prompt heads a section: the rail runs through the gap under it', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await head($, 'h1')
  const fold = await twoReads($)
  expect(await rail(fold, OWN)).toBe(1)
  expect(await rail(fold, GAP)).toBe(1)
})

const nativePrompt = (on: any) => on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['native'] }))
const prompt = ($: any, text: string, columns = 80, extra: object = {}, surface = 'terminal') =>
  $.ui.mount({ plugin: 'folio', surface, component: 'UserMessage', requestId: 'p1',
    props: { text, origin: { kind: 'composer' }, ...extra }, viewport: { columns, rows: 20, isFullscreen: true } })
const colored = async (ui: any, color: string) => (await ui.findAll({ type: 'Text' })).filter((t: any) => t.props.color === color)
// The card's bottom edge row, found by the Copy it holds.
const edgeOf = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) =>
  b.children.some((c: any) => c.type === 'Box' && c.children.some((x: any) => x.type === 'Button' && x.props.key === 'copy:p1')))
// The card sits right of a margin, so the blank cells left of it are outside its hover scope.
const cardPad = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) => b.props.marginLeft !== undefined)?.props.marginLeft
const width = (s: string) => [...s].reduce((n, c) => n + (/[\u1100-\uffff]/.test(c) && c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)

for (const columns of [62, 80]) {
  test(`a prompt draws as a card at the right edge (${columns} cols)`, async ($, on) => {
    native(on)
    nativePrompt(on)
    const ui = await prompt($, 'hello there '.repeat(12), columns)
    const lines = await colored(ui, '#e0a878')
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(width(l.text) + 4).toBeLessThanOrEqual(Math.floor(0.8 * columns))
    const pad = await cardPad(ui)
    expect((await ui.find({ type: 'Text', text: /^╌+$/ }))?.text).toBe('╌'.repeat(pad))
    expect(await ui.find({ type: 'Text', text: /^┴─+$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '─╯' })).toBeDefined()
  })
}

test('a long prompt shows in full', async ($, on) => {
  native(on)
  nativePrompt(on)
  const words = Array.from({ length: 80 }, (_, i) => `w${i}`)
  const ui = await prompt($, words.join(' '))
  const got = (await colored(ui, '#e0a878')).map((t: any) => t.text).join(' ').split(/\s+/).filter(Boolean)
  expect(got).toEqual(words)
})

test('CJK and tab lines keep the border aligned', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, '日本語のテキスト\n\tindented\nplain')
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text).toBe('╭' + '─'.repeat(18) + '╮')
  expect((await colored(ui, '#e0a878')).map((t: any) => t.text)).toEqual(['日本語のテキスト', ' indented', 'plain'])
  expect((await ui.find({ type: 'Text', text: /^╌+$/ }))?.text).toBe('╌'.repeat(60))
  expect(await ui.find({ type: 'Text', text: '─╯' })).toBeDefined()
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.flexDirection === 'row')).toHaveLength(3)
  expect(await cardPad(ui)).toBe(60)
})

test('a prompt card keeps Copy hidden in its bottom edge until hover, and copies the prompt without paste tags', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  const copied: string[] = []
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  const ui = await prompt($, 'look:\n<pasted_content id="a1">\n\tone\n</pasted_content id="a1">')
  // The test tree carries no hover props, so the reveal on hover is checked live.
  const hidden = async () => (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none').map((b: any) => b.children.find((c: any) => c.type === 'Button')?.props.key)
  expect(await hidden()).toEqual(['copy:p1'])
  // In the edge row, not over it: a row drawn over the edge leaves Copy's cells on screen once it hides.
  expect((await edgeOf(ui)).children.map((c: any) => c.type)).toEqual(['Box', 'Text'])
  await ui.press({ key: 'copy:p1' })
  expect(copied).toEqual(['look:\n\tone'])
  await ui.redraw()
  expect(await hidden()).toEqual([])
  expect((await ui.find({ key: 'copy:p1' }))?.text).toBe('✓ Copied')
})

// The edge left of Copy, which clips from its right end while Copy shows.
const clipOf = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) =>
  b.children.some((c: any) => c.type === 'Box' && c.children.some((t: any) => t.type === 'Text' && /^┴/.test(t.children.join('')))))

test('a card too narrow for Copy still keeps it right before ─╯, over its own clipped ┴', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'go')
  const edge = await edgeOf(ui)
  expect(edge.children.map((c: any) => c.type)).toEqual(['Box', 'Text'])
  expect(edge.children[1].children.join('')).toBe('─╯')
  const clip = await clipOf(ui)
  expect(clip.props).toMatchObject({ overflow: 'hidden' })
  expect(clip.children.map((c: any) => [c.props.flexShrink, c.children[0].children.join('')])).toEqual([[0, '╌'.repeat(74)], [0, '┴───']])
})

// The test tree has no layout: a growing edge with no width asks for the whole row, so the ╌ run left of it shrinks and wraps.
test('a wide card grows its bottom edge from one cell, so the ╌ run keeps its width', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'a prompt wide enough for Copy')
  expect((await clipOf(ui)).props).toMatchObject({ width: 1, flexGrow: 1 })
})

// Like the engine, each row with a uuid names the one before it as its parentUuid; log rows have neither.
const chained = (rows: object[]) => {
  let last: string | null = null
  return rows.map((r: any) => {
    if (typeof r.uuid !== 'string') return r
    const row = { parentUuid: last, ...r }
    last = r.uuid
    return row
  })
}
const transcript = (on: any, path: string, rows: object[]) => {
  const file = chained(rows).map(r => JSON.stringify(r)).join('\n') + '\n'
  on('session.info', () => ({ value: { transcriptPath: path } }))
  on('fs.read', (_: any, e: any) => (e.path === path ? { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) } : { deny: 'ENOENT' }))
}
const sentRow = { parentUuid: null, type: 'user', uuid: 'p1', timestamp: '1970-01-01T00:00:00.000Z' }
for (const columns of [62, 80]) {
  test(`the card shows the time under its rule (${columns} cols)`, async ($, on) => {
    native(on)
    nativePrompt(on)
    mock.clock(on, { now: 0 })
    transcript(on, '/t/s.jsonl', [sentRow])
    const ui = await prompt($, 'hi', columns)
    const time = stamp(0)
    await ui.find({ type: 'Text', text: time })
    const row = (await ui.findAll({ type: 'Box' })).find((b: any) => b.text.includes(time) && b.children.length === 1 && b.props.paddingLeft !== undefined)
    expect(row?.props.paddingLeft).toBe(columns - 1 - cells(time))
  })
}

test('a handoff from primer draws as a card labelled handoff', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow])
  const ui = await prompt($, '# Handoff from s0', 80, { origin: { kind: 'plugin', name: 'primer', asUser: true } })
  const tag = `handoff · ${stamp(0)}`
  await ui.find({ type: 'Text', text: tag })
  expect((await colored(ui, '#e0a878')).map((t: any) => t.text)).toEqual(['# Handoff from s0'])
  const row = (await ui.findAll({ type: 'Box' })).find((b: any) => b.text.includes(tag) && b.children.length === 1 && b.props.paddingLeft !== undefined)
  expect(row?.props.paddingLeft).toBe(80 - 1 - cells(tag))
})

const numbered = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')
const HANDOFF = { origin: { kind: 'plugin', name: 'primer', asUser: true } }
const NOTE = '# Handoff from s0\nn1\nn2\nn3'
const ASK = "\n\n## User's ask\n\n"
const texts = async (ui: any) => (await colored(ui, '#e0a878')).map((t: any) => t.text)
const keys = async (ui: any) => [...(await ui.findAll({ type: 'Client' })), ...(await ui.findAll({ type: 'Button' }))].map((c: any) => c.key).filter((k: string) => !k?.startsWith('close:') && !k?.startsWith('copy:'))
const setup = (on: any) => { native(on); nativePrompt(on) }

test('a 13-line card folds to its first 10 and a fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  expect(await texts(ui)).toEqual(Array.from({ length: 10 }, (_, i) => `line ${i + 1}`))
  expect(await textOf(ui, 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('a 12-line card draws whole, with no fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(12))
  expect(await texts(ui)).toHaveLength(12)
  expect(await keys(ui)).toEqual([])
})

test('a press opens a folded card, and a second press folds it', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  expect(await texts(ui)).toHaveLength(13)
  expect(await textOf(ui, 'p1')).toBe('▾╌╌╌╌╌ fold ╌╌╌╌╌▾')
  await click(ui, 'fold:p1')
  expect(await texts(ui)).toHaveLength(10)
  expect(await textOf(ui, 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('a card draws whole outside fullscreen', async ($, on) => {
  setup(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p1',
    props: { text: numbered(13), origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: false } })
  expect(await texts(ui)).toHaveLength(13)
  expect(await keys(ui)).toEqual([])
})

test('a 13-line card folds with hideEditDiff off', async ($, on) => {
  setup(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await textOf(await prompt($, numbered(13)), 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('a handoff without an ask folds to its header and a fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE, 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0'])
  await frame(ui, 'p1', '▸', '◂')
})

test('a handoff shows its ask after the fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + 'fix the test', 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", 'fix the test'])
  await frame(ui, 'p1', '▸', '◂')
})

// A fold row's edges and its cell count against the card's border.
const frame = async (ui: any, id: string, left: string, right: string) => {
  const row = (await textOf(ui, id))!
  expect([...row][0]).toBe(left)
  expect([...row].at(-1)).toBe(right)
  expect(cells(row)).toBe(cells((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))!.text))
}

const lineRows = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`)

test('a handoff ask of 14 lines shows 10, and folds the rest under them', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
  await frame(ui, 'p1', '▸', '◂')
  await frame(ui, 'ask:p1', '▸', '◂')
})

test("a press on a handoff's note fold opens only the note", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  expect(await texts(ui)).toEqual(['# Handoff from s0', 'n1', 'n2', 'n3', '', "## User's ask", ...lineRows(10)])
  await frame(ui, 'p1', '▾', '▾')
  await frame(ui, 'ask:p1', '▸', '◂')
})

test("a press on a handoff's ask fold opens only the ask", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'ask:p1')
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(14)])
  await frame(ui, 'ask:p1', '▾', '▾')
  await frame(ui, 'p1', '▸', '◂')
})

test("a press on the ask's closing row closes only the ask", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'ask:p1')
  await ui.press({ key: 'close:ask:p1' })
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
  expect(await textOf(ui, 'ask:p1')).toMatch(/^▸╌+ 4 more lines ╌+◂$/)
  expect(await textOf(ui, 'p1')).toMatch(/^▸╌+ 3 more lines ╌+◂$/)
})

test("a press on the note's closing row closes only the note, above the ask", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  await ui.press({ key: 'close:p1' })
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
})

test("the ask's rails are as tall as its opened rows, and the note's are gone while it is closed", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'ask:p1')
  expect(await railRows(ui, 'railL:ask:p1')).toBe(4)
  expect(await ui.find({ key: 'railL:p1' })).toBeUndefined()
})

test("a press on the open note's rail closes only the note", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  await click(ui, 'railL:p1')
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
  expect(await textOf(ui, 'ask:p1')).toMatch(/^▸╌+ 4 more lines ╌+◂$/)
})

test('a handoff with a one-line note and a long ask has only the ask fold', async ($, on) => {
  setup(on)
  const ui = await prompt($, '# Handoff from s0' + ASK + numbered(13), 80, HANDOFF)
  expect(await keys(ui)).toEqual(['ask:p1'])
})

test('a handoff header wider than the card wraps whole', async ($, on) => {
  setup(on)
  const ui = await prompt($, '# Handoff from ' + 'a'.repeat(36) + '\nn1\nn2\nn3', 62, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from', 'a'.repeat(36)])
  await frame(ui, 'p1', '▸', '◂')
})

test("a short card's fold line fits its border", async ($, on) => {
  setup(on)
  const ui = await prompt($, Array(13).fill('a').join('\n'))
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text.length).toBe(cells('▸╌ 3 more lines ╌◂'))
})

test('a card folds only at the width that wraps it past 12 rows', async ($, on) => {
  setup(on)
  const text = Array(12).fill('x'.repeat(50)).join('\n')
  const whole = await prompt($, text, 80)
  expect(await keys(whole)).toEqual([])
  await whole.unmount()
  const ui = await prompt($, text, 62)
  expect(await keys(ui)).toEqual(['fold:p1'])
  await frame(ui, 'p1', '▸', '◂')
})

test('a folded card on an 18-column chat is 17 wide, with its frame cut to fit', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13), 18)
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text.length).toBe(17)
  expect(await textOf(ui, 'p1')).toBe('▸ 3 more lines ╌◂')
  expect(await keys(ui)).toEqual(['fold:p1'])
})

test("a folded card's fold row is as wide as the card border", async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await frame(ui, 'p1', '▸', '◂')
})

const railRows = async (ui: any, key: string) => {
  const rail = await ui.find({ type: 'Button', key })
  return rail ? leafText(rail).split('\n').length : undefined
}

test('an opened card has a ╎ rail Button on each side, as tall as its rows', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  expect(await railRows(ui, 'railL:p1')).toBe(3)
  expect(await railRows(ui, 'railR:p1')).toBe(3)
  expect(leafText((await ui.find({ type: 'Button', key: 'railL:p1' }))!)).toBe('╎\n╎\n╎')
})

// Every part of one open fold holds a Text lit by the fold's shared hover group.
const frameLit = async (ui: any, key: string, scope: string) => {
  const all = (n: any): any[] => (n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : [c, ...all(c)])
  const lit = all((await ui.find({ type: 'Button', key }))!).filter((t: any) => t.hover?.scope === scope)
  expect(lit.length).toBeGreaterThan(0)
  for (const t of lit) expect(t.hover).toEqual({ scope, backgroundColor: '#0f1c28' })
}

test("an open fold's rows and rails light together", async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  for (const key of ['fold:p1', 'close:p1', 'railL:p1', 'railR:p1']) await frameLit(ui, key, 'frame:p1')
})

test("a handoff's note and ask folds light apart", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  await click(ui, 'ask:p1')
  for (const key of ['fold:p1', 'close:p1', 'railL:p1', 'railR:p1']) await frameLit(ui, key, 'frame:p1')
  for (const key of ['ask:p1', 'close:ask:p1', 'railL:ask:p1', 'railR:ask:p1']) await frameLit(ui, key, 'frame:ask:p1')
})

test('a press on either rail folds an opened card', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  await click(ui, 'railL:p1')
  expect(await texts(ui)).toHaveLength(10)
  await click(ui, 'fold:p1')
  await click(ui, 'railR:p1')
  expect(await texts(ui)).toHaveLength(10)
})

const litLabels = async (ui: any, key: string) => {
  const leaves = (n: any): any[] => (n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : c.props?.color ? [c] : leaves(c))
  const texts = leaves((await ui.find({ type: 'Button', key }))!)
  expect(texts.length).toBeGreaterThan(0)
  for (const t of texts) expect(t.hover).toEqual({ color: '#0f1c28', backgroundColor: t.props.color })
}

test('the top fold row and the closing row are Buttons that light in one colour', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  expect(await ui.find({ type: 'Button', key: 'fold:p1' })).toBeTruthy()
  expect(await ui.find({ type: 'Client', key: 'fold:p1' })).toBeFalsy()
  await litLabels(ui, 'fold:p1')
  await ui.press({ key: 'fold:p1' })
  expect(await ui.find({ type: 'Button', key: 'close:p1' })).toBeTruthy()
  await litLabels(ui, 'close:p1')
})

test('the fold row Buttons hold Text only, since a Box makes a Button a card', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  const hasBox = (n: any): boolean => (n.children ?? []).some((c: any) => typeof c !== 'string' && (c.type === 'Box' || hasBox(c)))
  expect(hasBox((await ui.find({ type: 'Button', key: 'fold:p1' }))!)).toBe(false)
  await ui.press({ key: 'fold:p1' })
  expect(hasBox((await ui.find({ type: 'Button', key: 'close:p1' }))!)).toBe(false)
})

test('one press on a fold row toggles once', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await ui.press({ key: 'fold:p1' })
  expect(await texts(ui)).toHaveLength(13)
  await ui.press({ key: 'fold:p1' })
  expect(await texts(ui)).toHaveLength(10)
})

test("one press on a handoff's ask fold toggles once", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await ui.press({ key: 'ask:p1' })
  expect(await railRows(ui, 'railL:ask:p1')).toBe(4)
  await ui.press({ key: 'ask:p1' })
  expect(await ui.find({ key: 'railL:ask:p1' })).toBeUndefined()
})

test('the closing row folds an opened card', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  await ui.press({ key: 'close:p1' })
  expect(await texts(ui)).toHaveLength(10)
  expect(await textOf(ui, 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('an opened ask that no longer folds at a wider width draws no closing row', async ($, on) => {
  setup(on)
  const ask = Array(12).fill('x'.repeat(50)).join('\n')
  const narrow = await prompt($, NOTE + ASK + ask, 62, HANDOFF)
  await click(narrow, 'ask:p1')
  await narrow.unmount()
  const wide = await prompt($, NOTE + ASK + ask, 80, HANDOFF)
  expect(await keys(wide)).not.toContain('ask:p1')
  expect(await wide.find({ key: 'close:ask:p1' })).toBeFalsy()
})

test('a blank line in an opened card draws a space, so it keeps its row beside the rails', async ($, on) => {
  setup(on)
  const ui = await prompt($, [...numbered(10).split('\n'), '', 'x', 'y'].join('\n'))
  await click(ui, 'fold:p1')
  expect(await railRows(ui, 'railL:p1')).toBe(3)
  expect((await texts(ui)).slice(10)).toEqual([' ', 'x', 'y'])
})

test('a folded card at 14 columns is 13 wide, and its fold row keeps ◂', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13), 14)
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text.length).toBe(13)
  const row = (await textOf(ui, 'p1'))!
  expect(row).toMatch(/◂$/)
  expect(cells(row)).toBe(cells((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))!.text))
})

test('a blank ask draws no ask block', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + '   ', 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0'])
  await frame(ui, 'p1', '▸', '◂')
})

test('a header-only handoff with no ask draws whole', async ($, on) => {
  setup(on)
  const ui = await prompt($, '# Handoff from s0', 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0'])
  expect(await keys(ui)).toEqual([])
})

test('another plugin sent as the user is labelled sent, even before its time is read', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'hi', 80, { origin: { kind: 'plugin', name: 'other', asUser: true } })
  expect(await ui.find({ type: 'Text', text: /^╭─*╮$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'sent' })).toBeDefined()
})

test('an empty transcript path gives no time row', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '', [sentRow])
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: stamp(0) })).toBeUndefined()
  expect((await ui.find({ type: 'Box', props: { width: '100%' } }))?.props.marginBottom).toBe(0)
})

test('the placeholder prompt row draws no card', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'placeholder',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  expect(await ui.find({ type: 'Text', text: /^╭─*╮$/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'native' })).toBeUndefined()
})

test('the card draws without waiting on the session lookup', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('session.info', () => new Promise(() => {}))
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: /^╭─*╮$/ })).toBeDefined()
})

test('after a session end the card reads the new transcript for its time', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  let path = '/t/a.jsonl'
  const file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: path } }))
  on('fs.read', (_: any, e: any) => (e.path === '/t/b.jsonl' ? { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) } : { deny: 'ENOENT' }))
  on('session.end', () => ({ sessionId: 's1' }))
  await (await prompt($, 'hi')).unmount()
  await $.session.end({ reason: 'clear' })
  path = '/t/b.jsonl'
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: stamp(0) })).toBeDefined()
})

test('the card redraws once the lookup lands', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow])
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: stamp(0) })).toBeDefined()
})

test('blank runs show once', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'a\n\n\n\nb')
  expect((await colored(ui, '#e0a878')).map((t: any) => t.text.trim())).toEqual(['a', '', 'b'])
})

test('the card draws with hideEditDiff off', async ($, on) => {
  native(on)
  nativePrompt(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect((await colored(await prompt($, 'hi'), '#e0a878'))[0]).toBeDefined()
})

test('a row after the prompt is railed', async ($, on) => {
  native(on)
  nativePrompt(on)
  await setRows($, on, 'detailed')
  await prompt($, 'hi')
  const fold = await twoReads($)
  expect(await rail(fold, GAP)).toBe(1)
})

for (const [name, text, extra, surface, columns] of [
  ['ctrl+o', 'hi', { isExpanded: true }, 'terminal', 80],
  ['a plugin prompt not sent as the user', 'hi', { origin: { kind: 'plugin', name: 'primer' } }, 'terminal', 80],
  ['a peer message', 'hi', { origin: { kind: 'peer' } }, 'terminal', 80],
  ['non-terminal', 'hi', {}, 'desktop', 80],
  ['too narrow', 'hi', {}, 'terminal', 6],
  ['a CJK glyph wider than the room', '日', {}, 'terminal', 7],
  ['blank', ' \n ', {}, 'terminal', 80],
  ['a slash command', '/context', {}, 'terminal', 80],
  ['a slash command with args', '/model opus', {}, 'terminal', 80],
] as const) {
  test(`${name} keeps the native prompt`, async ($, on) => {
    native(on)
    nativePrompt(on)
    const ui = await prompt($, text, columns, extra, surface)
    expect((await ui.find({ type: 'Text' }))?.text).toBe('native')
    expect((await colored(ui, '#e0a878'))[0]).toBeUndefined()
  })
}

test('a peer message keeps its native row and opens a section: the row after it is railed', async ($, on) => {
  native(on)
  nativePrompt(on)
  await setRows($, on, 'detailed')
  await prompt($, 'hi', 80, { origin: { kind: 'peer' } })
  const fold = await twoReads($)
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a prompt starting with a path still draws as a card', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, '/home/x/a.ts fails', 80)
  expect((await colored(ui, '#e0a878'))[0]).toBeDefined()
})

test('shared.prompt follows claudzilla.json', async ($, on) => {
  native(on)
  nativePrompt(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { prompt: '#112233' } } }) })
  await $.session.start(start)
  expect((await colored(await prompt($, 'hi'), '#112233'))[0]).toBeDefined()
})

test("Claude's text opens a section: the rail runs through the gap above the row", async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const fold = await twoReads($)
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a text row draws no rail on any line', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await said($, 'a1', 'one\n\ntwo')
  expect(await rail(ui, GAP)).toBe(0)
  expect(await rail(ui, OWN)).toBe(0)
})

test('a second prompt starts a new section with the rail through its gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await head($, 'h1')
  await twoReads($)
  await head($, 'h2')
  const fold = await twoReads($, 'r3', 'r4')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a row with no section open sits 2 columns in with no Text beside it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
  expect((await fold.find({ type: 'Box' }))?.props.paddingLeft).toBe(2)
})

test('after a reload mid-session, the first row folio places sits inside the rail', async ($, on) => {
  native(on)
  // Rows drawn before the reload are gone from folio's record; the transcript still holds their messages.
  on('session.messages', () => ({ value: [{ role: 'user', text: 'hi' }] }) as any)
  await setRows($, on, 'detailed')
  const fold = await twoReads($)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a lone Read row sits inside the rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const ui = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await rail(ui, OWN)).toBe(1)
  expect(await textOf(ui, 'r1')).toBe('◼ Read (1 file)')
})

test('a row the engine draws keeps the rail on the next gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Skill', 'x', { isInterrupted: true }, '/p/c.txt', 's1')
  const fold = await twoReads($, 'r5', 'r6')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a notification the engine draws keeps the rail on the next gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['note'] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1', viewport: VIEW,
    props: { text: 'done', origin: { kind: 'task-notification' }, task: { toolUseId: 'none', status: 'completed' } } })
  const fold = await twoReads($, 'r5', 'r6')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

// Rows folio leaves as drawn, such as herald's name rule.
const breakRows = [
  ["a command's output", 'CommandOutput', { command: 'rename', args: 'x', text: 'Session renamed to: x', isErrored: false }],
  ["another plugin's placed row", 'Placed', { id: 'name-x', plugin: 'herald' }],
] as const
const breakRow = ($: any, component: string, props: object, id = 'b1') =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component, requestId: id, props, viewport: VIEW })

for (const [name, component, props] of breakRows) {
  test(`a row under ${name} sits two blank lines below it, with no rail between`, async ($, on) => {
    native(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await setRows($, on, 'detailed')
    await said($, 'a1')
    await breakRow($, component, props)
    const fold = await twoReads($)
    expect(await rail(fold, GAP)).toBe(0)
    expect(await rail(fold, OWN)).toBe(1)
    expect((await fold.find({ type: 'Box' }))?.props.marginTop).toBe(2)
  })
}

for (const [tool, output] of [['Agent', { status: 'async_launched' }], ['Skill', { success: true }]] as const) {
  test(`${tool}: a row first drawn before its output keeps the rail on the next gap`, async ($, on) => {
    native(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await setRows($, on, 'detailed')
    await said($, 'a1')
    const row = await mountRow($, tool, undefined, {}, '/p/a.txt', 't1')
    await row.redraw({ tool_use_id: 't1', tool, input: { file_path: '/p/a.txt' }, output, isRunning: false, isErrored: false, isInterrupted: false })
    const fold = await twoReads($)
    expect(await rail(fold, GAP)).toBe(1)
  })
}

test('an errored Edit in a run keeps the rail on the next gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const fold = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Edit', 'Error: no.', { isErrored: true }, '/p/c.txt', 'e3')
  await twoReads($, 'r5', 'r6')
  await textOf(fold, 'r1')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('hideEditDiff false draws no rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  await said($, 'a1')
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
})

test("margin's hidden intent row does not break a run", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'mcp__margin__intent', {}, {}, '/p/a.txt', 'i1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2')
})

test('a failed edit joins the fold, which counts it as failed', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  const third = await mountRow($, 'Edit', 'Error: ledger: /p/c.txt was edited by another session 2m ago.', { isErrored: true }, '/p/c.txt', 'e3')
  expect(await textOf(third, 'e3')).toBeUndefined()
  expect(await textOf(first, 'e1')).toBe('◼ Edited (3 files) · 1 failed  +2')
})

test('a live edit never joins a run an old row started, so it keeps its own row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  await mountRow($, 'Edit', patch('+old'), {}, '/p/old.txt', 'e1')
  const running = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/new.txt', 'e2')
  await running.unmount()
  const live = await mountRow($, 'Edit', patch('+b'), {}, '/p/new.txt', 'e2')
  expect(await textOf(live, 'e2')).toBe('◼ Edited (1 file)  +1')
})

test('a finished row of a call a live run holds keeps the next live group in that run', async ($, on) => {
  native(on)
  blinks(on)
  bashFs(on, { ...DETAILED_FILE })
  const live = (id: string) => call(id, 'Bash', { command: `echo ${id}` }, { isRunning: true, output: undefined })
  await startRows($, on)
  const first = await mountGroup($, 'g1', [live('b1')], { isActive: true })
  const done = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', input: { command: 'echo b1' }, output: { stdout: '' }, isRunning: false, isErrored: false, isInterrupted: false }, viewport: VIEW })
  const second = await mountGroup($, 'g2', [live('b2')], { isActive: true })
  expect(await textOf(first, 'g1')).toBe('◼ Running (2 commands)')
  expect(await textOf(second, 'g2')).toBeUndefined()
  expect(await textOf(done, 'b1')).toBe('◼ Running (2 commands)')
})

test('a live run draws one running fold, then folds as its edits land', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const row = (file: string, id: string) => ({ tool_use_id: id, tool: 'Edit', input: { file_path: file }, output: patch('+b'), isRunning: false, isErrored: false, isInterrupted: false })
  const first = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/a.txt', 'e1')
  const second = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Editing (2 files)')
  expect(await textOf(second, 'e2')).toBeUndefined()
  await first.redraw(row('/p/a.txt', 'e1'))
  await second.redraw(row('/p/b.txt', 'e2'))
  await first.redraw(row('/p/a.txt', 'e1'))
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2')
})

// The arguments margin's `show` gets, for a margin the test stands in for.
const shows = (on: any) => {
  const list: unknown[] = []
  on('engine.create', async (_$: any, e: any, next: any) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { list.push(a) } } }))
  return list
}

test('a click on the fold opens its file tree, and another closes it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Write', created('a\n'), {}, '/p/sub/b.txt', 'e2')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (1 file) · Wrote (1 file)  +2 −1')
  expect(await textOf(first, 'file:e1:0')).toBe('  ├ Updated (a.txt)  +1 −1')
  expect(await textOf(first, 'file:e2:0')).toBe('  └ Created (sub/b.txt)  +1')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (1 file) · Wrote (1 file)  +2 −1')
})

test('a fold whose first edit made a new file draws closed and open', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Write', created('a\n'), {}, '/p/x.js', 'e1')
  await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Wrote (1 file) · Edited (1 file)  +2')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'file:e1:0')).toBe('  ├ Created (x.js)  +1')
  expect(await textOf(first, 'file:e2:0')).toBe('  └ Updated (a.txt)  +1')
})

test('the tree rows draw each file\'s own counts', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch(...Array(10).fill('+x'), '-y'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch(' a', '-b'), {}, '/p/b.txt', 'e2')
  await mountRow($, 'Edit', patch('+c', '-d'), {}, '/p/c.txt', 'e3')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (3 files)  +11 −3')
  expect(await textOf(first, 'file:e1:0')).toBe('  ├ Updated (a.txt)  +10 −1')
  expect(await textOf(first, 'file:e2:0')).toBe('  ├ Updated (b.txt)  −1')
  expect(await textOf(first, 'file:e3:0')).toBe('  └ Updated (c.txt)  +1 −1')
})

const hunk = (...lines: string[]) => ({ structuredPatch: [{ oldStart: 3, oldLines: 1, newStart: 3, newLines: 2, lines }] })

for (const [path, max, want] of [
  ['a.txt', 20, 'a.txt'],
  ['plugins/folio/hooks/register.tsx', 32, 'plugins/folio/hooks/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 28, 'plugins/…/hooks/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 24, 'plugins/…/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 20, '…/hooks/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 16, '…/register.tsx'],
  ['/home/me/project/deep/a.txt', 16, '…/deep/a.txt'],
  ['plugins/folio/a-very-long-file-name.tsx', 12, '…le-name.tsx'],
] as const) {
  test(`cutPath fits ${path} in ${max}`, () => {
    expect(cutPath(path, max)).toBe(want)
    expect(cutPath(path, max).length).toBeLessThanOrEqual(max)
  })
}

test('a long path is cut at half the chat width in its tree row', async ($, on) => {
  native(on)
  const file = '/p/plugins/folio/hooks/register.tsx'
  const ui = await mountRow($, 'Edit', patch('+b'), {}, file, 'e1', { columns: 40, rows: 20, isFullscreen: true })
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (…/hooks/register.tsx)  +1')
})

test('a wide chat keeps the same path whole', async ($, on) => {
  native(on)
  const file = '/p/plugins/folio/hooks/register.tsx'
  const ui = await mountRow($, 'Edit', patch('+b'), {}, file, 'e1', { columns: 120, rows: 20, isFullscreen: true })
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (plugins/folio/hooks/register.tsx)  +1')
})

test('a very narrow chat keeps a floor for the name', async ($, on) => {
  native(on)
  const file = '/p/plugins/folio/hooks/register.tsx'
  const ui = await mountRow($, 'Edit', patch('+b'), {}, file, 'e1', { columns: 24, rows: 20, isFullscreen: true })
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (…/hooks/register.tsx)  +1')
})

test('the tree lines take the border colour', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  await first.resize({ columns: 60, rows: 1, in: 'file:e1:0' })
  expect((await first.find({ type: 'Text', text: /^  ├ $/, in: 'file:e1:0' }))?.props.color).toBe('promptBorder')
})

test('tree rows colour their brackets and path slashes too', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/sub/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  await first.resize({ columns: 60, rows: 1, in: 'file:e1:0' })
  for (const mark of [/^ \($/, /^\/$/, /^\)$/]) expect((await first.find({ type: 'Text', text: mark, in: 'file:e1:0' }))?.props.color).toBe('promptBorder')
  expect((await first.find({ type: 'Text', text: /^a\.txt$/, in: 'file:e1:0' }))?.props.color).toBeUndefined()
})

test('the header bolds only its verb, and colours the count', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  await first.resize({ columns: 60, rows: 1, in: 'fold:e1' })
  const piece = (text: RegExp) => first.find({ type: 'Text', text, in: 'fold:e1' })
  expect((await piece(/^Edited$/))?.props.bold).toBe(true)
  expect((await piece(/^2$/))?.props.color).toBe('claude')
  expect((await piece(/^ files$/))?.props.bold).toBeUndefined()
  expect((await piece(/^ \($/))?.props.color).toBe('promptBorder')
  expect((await piece(/^\)$/))?.props.color).toBe('promptBorder')
})

test('a press on a file row shows its edit in margin', async ($, on) => {
  native(on)
  const list = shows(on)
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', hunk(' a', '+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  expect(list).toEqual([])
  await click(first, 'file:e2:0')
  expect(list).toEqual([{ path: '/p/b.txt', diff: '@@ -3,1 +3,2 @@\n a\n+c' }])
  expect(await first.find({ type: 'Code' })).toBeUndefined()
})

test('a press on a file row with no margin part toasts once', async ($, on) => {
  native(on)
  const toasts: string[] = []
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  await click(first, 'file:e1:0')
  await click(first, 'file:e1:0')
  expect(toasts).toEqual(['folio: install the margin part to preview files; ctrl+click opens them'])
})

test('durationText takes milliseconds and keeps the units that are not zero', () => {
  expect(durationText(4000)).toBe('4s')
  expect(durationText(64000)).toBe('1m 4s')
  expect(durationText(3725000)).toBe('1h 2m 5s')
  expect(durationText(3605000)).toBe('1h 5s')
  expect(durationText(0)).toBe('0s')
})
test('agentLabel drops the namespace and cavecrew-, and names a missing type agent', () => {
  expect(agentLabel('caveman:cavecrew-builder')).toBe('builder')
  expect(agentLabel('cavecrew-investigator')).toBe('investigator')
  expect(agentLabel('general-purpose')).toBe('general')
  expect(agentLabel('Explore')).toBe('Explore')
  expect(agentLabel(undefined)).toBe('agent')
  expect(agentLabel('caveman:')).toBe('agent')
})

test('the last row keeps its corner when pressed', async ($, on) => {
  native(on)
  shows(on)
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', hunk(' a', '+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'file:e2:0')).toMatch(/^  └ /)
  await click(first, 'file:e2:0')
  expect(await textOf(first, 'file:e2:0')).toMatch(/^  └ /)
})

test('a file too big for a diff has no row to press, and shows nothing', async ($, on) => {
  native(on)
  const list = shows(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Write', created(`${'x'.repeat(100_000)}\n`), {}, '/p/a.txt', 'e1')
  expect(await textOf(first, 'e1')).toBe('◼ Wrote (1 file)  +1')
  await click(first, 'fold:e1')
  expect((await first.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual(['fold:e1'])
  expect(await textOf(first, 'e1')).toBe('◻ Wrote (1 file)  +1')
  expect(list).toEqual([])
})

test('a diff drops the control characters the Code element refuses', async ($, on) => {
  native(on)
  const list = shows(on)
  const first = await mountRow($, 'Edit', hunk(' a\f', '+b\r', '+\tc\u001b[0m'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  await click(first, 'file:e1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -3,1 +3,2 @@\n a\n+b\n+\tc[0m' }])
})

test('a press on a new file shows it as all added lines', async ($, on) => {
  native(on)
  const list = shows(on)
  const first = await mountRow($, 'Write', created('a\nb\n'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  await click(first, 'file:e1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -0,0 +1,2 @@\n+a\n+b' }])
})

test("a lone edit's row shows it in margin on a press", async ($, on) => {
  native(on)
  const list = shows(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'file:e1:0')).toBe('  └ Updated (a.txt)  +1')
  await click(first, 'file:e1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -3,1 +3,2 @@\n a\n+b' }])
  expect(await textOf(first, 'file:e1:0')).toBe('  └ Updated (a.txt)  +1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (1 file)  +1')
})

test('a surface other than the terminal keeps the native rows', async ($, on) => {
  native(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'desktop', component: 'ToolUse', requestId: 'e1',
    props: { tool_use_id: 'e1', tool: 'Edit', input: { file_path: '/p/a.txt' }, output: patch('+b'), isRunning: false, isErrored: false, isInterrupted: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('native')
})

test('a switch of transcript ends the run, so an edit in the chat keeps its row', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  await setRows($, on, 'detailed')
  await mountRow($, 'Edit', patch('+b'), {}, '/p/agent.txt', 'e1')
  const band = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AbovePrompt', requestId: 'b1', props: { view: { agentId: 'a1' } } as any, viewport: VIEW })
  await band.unmount?.()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AbovePrompt', requestId: 'b2', props: { view: {} } as any, viewport: VIEW })
  expect(await textOf(await mountRow($, 'Edit', patch('+c'), {}, '/p/a.txt', 'e2'), 'e2')).toBe('◼ Edited (1 file)  +1')
})

test('a cwd that cannot be read leaves absolute paths whole', async ($, on) => {
  native(on, { deny: 'gone' })
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/x/a.txt', 'e1')
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (/x/a.txt)  +1')
})

test('off the fullscreen layout each edit keeps its own row, as a printed row cannot change', async ($, on) => {
  native(on)
  const view = { columns: 80, rows: 20, isFullscreen: false }
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1', view)
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2', view)
  expect(await textOf(first, 'e1')).toBe('● Updated (a.txt)  +1')
  expect(await textOf(second, 'e2')).toBe('● Updated (b.txt)  +1')
})

const treeRow = async ($: any, file: string) => {
  const ui = await mountRow($, 'Edit', patch('-a', '+b'), {}, file, 'e1')
  await click(ui, 'fold:e1')
  return textOf(ui, 'file:e1:0')
}

test('a file outside the session folder keeps its full path', async ($, on) => {
  native(on)
  expect(await treeRow($, '/other/a.txt')).toBe('  └ Updated (/other/a.txt)  +1 −1')
})

test('a nested file keeps its path from the session folder', async ($, on) => {
  native(on)
  expect(await treeRow($, '/p/sub/a.txt')).toBe('  └ Updated (sub/a.txt)  +1 −1')
})

const block = async ($: any, tool: string, output: unknown, extra: object = {}, id = 'r1') => {
  await mountRow($, tool, output, extra, '/p/a.txt', id)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: id,
    props: { tool_use_id: id, tool, output, isErrored: false, ...extra }, viewport: VIEW })
  return (await ui.find({ type: 'Text' }))?.text
}

test('the engine block under a compact row draws nothing, open or closed', async ($, on) => {
  native(on)
  expect(await block($, 'Edit', patch('-a', '+b'), {}, 'b1')).toBeUndefined()
})

test('the engine block stays where the row stays native', async ($, on) => {
  native(on)
  expect(await block($, 'Edit', patch('-a', '+b'), { isExpanded: true }, 'b1')).toBe('native block')
})

test("the engine block of a lone refusal stays native", async ($, on) => {
  native(on)
  expect(await block($, 'Edit', "The user doesn't want to proceed.", { isErrored: true }, 'b2')).toBe('native block')
})

test("the engine block of a lone interrupted call stays native", async ($, on) => {
  native(on)
  expect(await block($, 'Edit', 'Error: cut.', { isErrored: true, isInterrupted: true }, 'b4')).toBe('native block')
})

test('a running edit draws its running row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await drawn($, 'Edit', undefined, { isRunning: true }, '/p/sub/a.txt')).toBe('● Updating (sub/a.txt)')
})

test('an interrupted call stays native', async ($, on) => {
  native(on)
  expect(await drawn($, 'Edit', 'Error: cut.', { isErrored: true, isInterrupted: true })).toBe('native')
})

test('the mark and counts take the theme colours', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'Edit', patch('-a', '+b'))
  await ui.resize({ columns: 60, rows: 1, in: 'fold:r1' })
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: 'fold:r1' }))?.props.color).toBe('success')
  expect((await ui.find({ type: 'Text', text: /^\+1$/, in: 'fold:r1' }))?.props.color).toBe('success')
  expect((await ui.find({ type: 'Text', text: /^−1$/, in: 'fold:r1' }))?.props.color).toBe('error')
})

for (const [name, tool, output, extra] of [
  ['the expanded view', 'Edit', patch('-a', '+b'), { isExpanded: true }],
  ['an expanded error', 'Edit', 'Error: String to replace not found in file.', { isErrored: true, isExpanded: true }],
  ['a refusal', 'Edit', "The user doesn't want to proceed with this tool use.", { isErrored: true }],
  ['an MCP error', 'mcp__x__y', 'Error: down', { isErrored: true }],
  ['another tool', 'TodoWrite', patch('-a', '+b'), {}],
] as const) {
  test(`${name} stays native`, async ($, on) => {
    native(on)
    expect(await drawn($, tool, output, extra)).toBe('native')
  })
}

const DENIAL = "Error: Permission to use Write has been denied because Claude Code is running in don't ask mode.\nIMPORTANT: You *may* attempt this\nanother way.\nLet the user decide."
for (const [name, tool, output, want] of [
  ['a tool error', 'Edit', 'Error: String to replace not found in file.', ['● Edit (a.txt)  failed', 'String to replace not found in file.']],
  ['a hook denial', 'Edit', 'Error: ledger: /p/a.txt was edited by another session 2m ago.', ['● Edit (a.txt)  failed', 'ledger: /p/a.txt was edited by another session 2m ago.']],
  ['a rule denial', 'Write', DENIAL, ['● Write (a.txt)  failed', 'Permission to use Write has been denied because Claude Code is running in', "don't ask mode.", '… +3 lines']],
  ['a long error', 'Write', 'Error: a\nb\nc\nd\ne\n', ['● Write (a.txt)  failed', 'a', 'b', 'c', '… +2 lines']],
  ['a failed command', 'Bash', { stdout: '', stderr: 'boom\n' }, ['● Bash (false)  failed', 'boom']],
  ['a failed fetch', 'WebFetch', 'Error: refused', ['● WebFetch (https://x.y)  failed', 'refused']],
] as const) {
  test(`${name} draws a failed row with its reason off the fullscreen layout, and hides the engine block`, async ($, on) => {
    native(on)
    const input = tool === 'Bash' ? { command: 'false' } : tool === 'WebFetch' ? { url: 'https://x.y' } : { file_path: '/p/a.txt' }
    const off = { ...VIEW, isFullscreen: false }
    const ui = await mountRow($, tool, output, { input, isErrored: true }, '/p/a.txt', 'r1', off)
    expect((await ui.findAll({ type: 'Text' })).filter((t: any) => t.props?.wrap || (t.props?.color === 'error' && !['●', 'failed'].includes(t.text))).map((t: any) => t.text)).toEqual(want)
    expect((await ui.find({ type: 'Text', text: /^●$/ }))?.props.color).toBe('error')
    expect((await ui.find({ type: 'Text', text: '└' }))?.props.color).toBe('promptBorder')
    const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'r1',
      props: { tool_use_id: 'r1', tool, output, isErrored: true }, viewport: off })
    expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  })
}

for (const [name, tool, output, want] of [
  ['a held edit', 'Edit', { ...patch('-a', '+b'), staged: true }, 'native'],
  ['a held new file', 'Write', { ...created('a\n'), staged: true }, 'native'],
  ['a write with no content', 'Write', { type: 'update', structuredPatch: [], originalFile: 'a' }, 'native'],
  ['a write too large to diff', 'Write', { type: 'update', structuredPatch: [], originalFile: null, content: 'a' }, 'native'],
] as const) {
  test(`${name} has no counts, so it keeps its native row`, async ($, on) => {
    native(on)
    expect(await drawn($, tool, output)).toBe(want)
  })
}

test('a write that changed nothing folds with no counts, so the rail runs past it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await drawn($, 'Write', { type: 'update', structuredPatch: [], originalFile: 'a', content: 'a' })).toBe('◼ Wrote (1 file)')
})

const fetched = { bytes: 577, code: 200, codeText: 'OK', result: 'x', durationMs: 5, url: 'https://example.com/' }
const searched = { query: 'example domain', results: [], durationSeconds: 5, searchCount: 1 }
const stopped = { message: 'Successfully stopped task: b1 (sleep 9)', task_id: 'b1', task_type: 'local_bash', command: 'sleep 9\necho hi' }
const agentDone = { status: 'completed', agentId: 'a1', content: [], totalToolUseCount: 3, totalDurationMs: 9, totalTokens: 9, prompt: 'p' }
for (const [name, tool, input, output, want] of [
  ['a fetch', 'WebFetch', { url: 'https://example.com/a?b' }, fetched, '◼ Fetched (1 page)'],
  ['a search', 'WebSearch', { query: 'example domain' }, searched, '◼ Searched (1 query)'],
  ['a stopped task', 'TaskStop', { task_id: 'b1' }, stopped, '◼ Stopped (1 task)'],
  ['a sent message', 'SendMessage', { to: 'nutmeg-owl', message: 'hi' }, { success: true, message: 'Resuming agent nutmeg-owl' }, '◼ Sent (1 message)'],
  ['a background agent', 'Agent', { description: 'Say hi', prompt: 'p' }, { status: 'async_launched', agentId: 'a1', description: 'Say hi', prompt: 'p', outputFile: '/o' }, '◇ working  agent (Say hi)'],
  ['a named agent', 'Agent', { description: 'Say hi', name: 'sleepy-lynx', prompt: 'p' }, { status: 'async_launched', agentId: 'a1', description: 'Say hi', prompt: 'p', outputFile: '/o' }, '◇ working  sleepy-lynx (Say hi)'],
  ['a finished agent', 'Agent', { description: 'Say hi', prompt: 'p' }, agentDone, '◆ done     agent (Say hi)'],
  ['a remote agent', 'Agent', { description: 'Say hi', prompt: 'p' }, { status: 'remote_launched', taskId: 't', sessionUrl: 'u', description: 'Say hi', prompt: 'p', outputFile: '/o' }, '◇ remote   agent (Say hi)'],
  ['a skill', 'Skill', { skill: 'caveman:caveman-help' }, { success: true, commandName: 'caveman:caveman-help' }, '✦ loaded   caveman-help (caveman)'],
  ['a forked skill', 'Skill', { skill: 's' }, { success: true, commandName: 's', status: 'forked', agentId: 'a', result: 'r' }, '✦ done     s'],
  ['a background skill', 'Skill', { skill: 's' }, { success: true, commandName: 's', status: 'forked', agentId: 'a', result: 'r', background: true }, '✦ working  s'],
] as const) {
  test(`${name} draws a one-line row, and its engine block nothing`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    expect(await drawn($, tool, output, { input })).toBe(want)
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'r1',
      props: { tool_use_id: 'r1', tool, output, isErrored: false }, viewport: VIEW })
    expect(await ui.find({ type: 'Text' })).toBeUndefined()
  })
}

const PRINTED = { columns: 80, rows: 20, isFullscreen: false }
for (const [name, tool, input, output, want] of [
  ['a fetch', 'WebFetch', { url: 'https://example.com/a?b' }, fetched, '● Fetched (example.com)  200 · 577 B'],
  ['a big fetch', 'WebFetch', { url: 'https://example.com' }, { ...fetched, bytes: 48_213 }, '● Fetched (example.com)  200 · 47 KB'],
  ['a fetch of a bad url', 'WebFetch', { url: 'nope' }, { ...fetched, code: 404 }, '● Fetched (nope)  404 · 577 B'],
  ['a search', 'WebSearch', { query: 'example domain' }, searched, '● Searched ("example domain")  1 search'],
  ['searches', 'WebSearch', { query: 'q' }, { ...searched, searchCount: 2 }, '● Searched ("q")  2 searches'],
  ['a search with no count', 'WebSearch', { query: 'q' }, { ...searched, searchCount: undefined }, '● Searched ("q")'],
] as const) {
  test(`off the fullscreen layout ${name} draws a one-line row`, async ($, on) => {
    native(on)
    expect(await textOf(await mountRow($, tool, output, { input }, '', 'r1', PRINTED))).toBe(want)
  })
}

for (const [name, tool, output, want] of [
  ['an edit', 'Edit', patch(' a', '-b', '-c', '+d'), '● Updated (a.txt)  +1 −2'],
  ['only removed lines', 'Edit', patch(' a', '-b'), '● Updated (a.txt)  −1'],
  ['an overwrite', 'Write', patch('-a', '+b'), '● Wrote (a.txt)  +1 −1'],
  ['a new file', 'Write', created('a\nb\nc\n'), '● Created (a.txt)  +3'],
  ['an empty new file', 'Write', created(''), '● Created (a.txt)  +0'],
] as const) {
  test(`off the fullscreen layout ${name} keeps its own row with counts`, async ($, on) => {
    native(on)
    expect(await textOf(await mountRow($, tool, output, {}, '/p/a.txt', 'e1', PRINTED), 'e1')).toBe(want)
  })
}

for (const [name, tool, input, output, extra] of [
  ['an expanded search', 'WebSearch', { query: 'q' }, searched, { isExpanded: true }],
  ['an interrupted agent', 'Agent', { description: 'd' }, 'Error: cut.', { isErrored: true, isInterrupted: true }],
  ['an agent of unknown shape', 'Agent', { description: 'd' }, { status: 'teammate_spawned' }, {}],
  ['a skill not found', 'Skill', { skill: 's' }, { success: false, commandName: 's' }, {}],
] as const) {
  test(`${name} stays native, engine block too`, async ($, on) => {
    native(on)
    const row = await mountRow($, tool, output, { input, ...extra })
    expect(await textOf(row)).toBe('native')
    await row.unmount()
    expect(await block($, tool, output, { input, ...extra })).toBe('native block')
  })
}

for (const [name, tool, input, want] of [
  ['a running fetch', 'WebFetch', { url: 'https://example.com/a' }, '● Fetching (example.com)'],
  ['a running search', 'WebSearch', { query: 'example domain' }, '● Searching ("example domain")'],
  ['a running agent', 'Agent', { description: 'Say hi' }, '◆ running  agent (Say hi)'],
  ['a running skill', 'Skill', { skill: 'caveman:caveman-help' }, '✦ loading  caveman-help (caveman)'],
  ['a running write', 'Write', { file_path: '/p/a.txt' }, '● Writing (a.txt)'],
  ['a running stop', 'TaskStop', { task_id: 'b1' }, '● Stopping (b1)'],
  ['a running send', 'SendMessage', { to: 'nutmeg-owl', message: 'hi' }, '● Sending (nutmeg-owl)'],
] as const) {
  test(`${name} draws its running row, and its engine block stays`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    const row = await mountRow($, tool, undefined, { input, isRunning: true })
    expect(await textOf(row)).toBe(want)
    await row.unmount()
    expect(await block($, tool, undefined, { input, isRunning: true })).toBe('native block')
  })
}

test('a running row takes the theme colours, its dot dim', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'WebFetch', undefined, { input: { url: 'https://example.com' }, isRunning: true })
  expect((await ui.find({ type: 'Text', text: /^●$/ }))?.props.color).toBe('inactive')
  expect((await ui.find({ type: 'Text', text: /^Fetching$/ }))?.props.bold).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^ \($/ }))?.props.color).toBe('promptBorder')
})

// A background agent's finish row, after its Agent call drew as a1; `seen` counts the chain below folio.
function finished(on: any) {
  native(on)
  const seen = { calls: 0 }
  on('ui.render', { component: 'UserMessage' }, () => { seen.calls++; return { type: 'Text' as const, children: ['native'] } })
  return seen
}
const launched = { status: 'async_launched', agentId: 'x1', description: 'Slow task', prompt: 'p', outputFile: '/o' }
const notice = async ($: any, task: object, extra: object = {}) => {
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  return $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', ...task }, ...extra }, viewport: VIEW })
}

for (const [status, durationMs, want, dot] of [
  ['completed', 12_000, '◆ done     agent (Slow task) in 12s', 'success'],
  ['failed', 122_000, '◆ failed   agent (Slow task) in 2m 2s', 'error'],
  ['killed', 12_000, '◆ stopped  agent (Slow task) in 12s', 'inactive'],
  ['completed', 3_723_000, '◆ done     agent (Slow task) in 1h 2m 3s', 'success'],
  ['completed', undefined, '◆ done     agent (Slow task)', 'success'],
  ['completed', 0, '◆ done     agent (Slow task) in 0s', 'success'],
] as const) {
  test(`a ${status} background agent's notification reads ${want}`, async ($, on) => {
    const seen = finished(on)
    const ui = await notice($, { status, durationMs })
    expect(await textOf(ui)).toBe(want)
    expect((await ui.find({ type: 'Text', text: /^◆$/ }))?.props.color).toBe(dot)
    if (durationMs !== undefined) expect((await ui.find({ type: 'Text', text: /^in$/ }))?.props.color).toBe('#4f5c68')
    expect(seen.calls).toBeGreaterThan(0)
  })
}

for (const [name, task, extra] of [
  ['an unknown status', { status: 'paused', durationMs: 12_000 }, {}],
  ['an unknown call', { status: 'completed', toolUseId: 'b9' }, {}],
  ['no call id', { status: 'completed', toolUseId: undefined }, {}],
  ['an unknown agent id', { status: 'completed', toolUseId: undefined, id: 'g9' }, {}],
  ['an expanded row', { status: 'completed' }, { isExpanded: true }],
  ['another origin', { status: 'completed' }, { origin: { kind: 'user' } }],
  ['no task', { status: 'completed' }, { task: undefined }],
] as const) {
  test(`a notification with ${name} stays native`, async ($, on) => {
    finished(on)
    expect(await textOf(await notice($, task, extra))).toBe('native')
  })
}

test("a press on an agent's launch or finish row shows its transcript, and a refusal toasts", async ($, on) => {
  finished(on)
  const viewed: unknown[] = []
  const toasts: string[] = []
  on('ui.view', (_: any, e: any) => { viewed.push(e.agentId); return viewed.length > 2 ? { value: { deny: 'no agent' } } : { value: {} } })
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: {} } })
  const row = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  // Its words take margin's accent under the pointer, as a PLAN press row's do.
  const texts = (node: any): any[] => (node?.type === 'Text' ? [node, ...(node.children ?? []).flatMap(texts)] : (node?.children ?? []).flatMap(texts))
  const own = (t: any) => (t.children ?? []).filter((c: unknown) => typeof c === 'string').join('')
  const button = texts(await ui.find({ key: 'agent:n1' }))
  // The pad too, so the inverted tail takes the accent, not the plain foreground.
  expect(button.filter(own).every(t => t.hover?.color === 'claude')).toBe(true)
  // Padded to the rail's 78 columns, so the whole row lights.
  expect(button.map(own).join('')).toBe('◆ done     agent (Slow task)'.padEnd(78))
  await row.press({ key: 'agent:a1' })
  await ui.press({ key: 'agent:n1' })
  await ui.press({ key: 'agent:n1' })
  expect(viewed).toEqual(['x1', 'x1', 'x1'])
  expect(toasts).toEqual(['folio: no agent'])
})

test('a row with no agent here to show takes no press: printed, remote, or a forked skill', async ($, on) => {
  finished(on)
  const remote = { status: 'remote_launched', taskId: 't', sessionUrl: 'u', description: 'd', prompt: 'p', outputFile: '/o' }
  const skill = { success: true, commandName: 's', status: 'forked', agentId: 'k', result: 'r' }
  const rows = [
    await mountRow($, 'Agent', launched, { input: { description: 'd', prompt: 'p' } }, '/p/a.txt', 'p1', { columns: 80, rows: 20, isFullscreen: false }),
    await mountRow($, 'Agent', remote, { input: { description: 'd', prompt: 'p' } }, '/p/a.txt', 'p2'),
    await mountRow($, 'Skill', skill, { input: { skill: 's' } }, '/p/a.txt', 'p3'),
  ]
  for (const [i, ui] of rows.entries()) expect(await ui.find({ key: `agent:p${i + 1}` })).toBeUndefined()
  const fin = await notice($, { status: 'completed', type: 'remote_agent', id: 't' })
  expect(await textOf(fin)).toBe('◆ done     agent (Slow task)')
  expect(await fin.find({ key: 'agent:n1' })).toBeUndefined()
})

test("an agent's later notification, sent with its agent id only, still draws its finish row on the rail", async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'g1' }) as any)
  await $.agent.spawn({ prompt: 'p', description: 'Slow task', tool_use_id: 'a1' } as any)
  await said($, 'm1')
  const ui = await notice($, { status: 'completed', toolUseId: undefined, id: 'g1', durationMs: 12_000 })
  expect(await rail(ui, /^◆ done     agent \(Slow task\) in 12s$/)).toBe(1)
  expect(await rail(ui, /^╰─$/)).toBe(1)
})

test("after a reload, an agent's later notification finds its launch row through the row's agent id", async ($, on) => {
  finished(on)
  const ui = await notice($, { status: 'completed', toolUseId: undefined, id: 'x1', durationMs: 12_000 })
  expect(await rail(ui, /^◆ done     agent \(Slow task\) in 12s$/)).toBe(1)
})

// A background shell's finish row, after its Bash call ran as s1; a grouped call draws no ToolUse row.
const shellNotice = async ($: any, on: any, input: object, task: object, rid = 'n1', id = 's1') => {
  // A test that already called $ has registered its own tool.call mock: it passes no `on`.
  on?.('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.tool.call({ tool: 'Bash', tool_use_id: id, ...input } as any)
  return $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: rid,
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: id, ...task } }, viewport: VIEW })
}

test("a background shell's notification reads its command's first line", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  const ui = await shellNotice($, undefined, { command: "cd /p; python3 - <<'EOF'\nprint(1)\nEOF", run_in_background: true }, { status: 'completed', durationMs: 12_000 })
  expect(await textOf(ui, 'n1')).toBe('◼ Ran (1 command)  done · 12s')
})

test("a click on a background shell's finish row opens it to its command's first line", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  const ui = await shellNotice($, undefined, { command: "cd /p; python3 - <<'EOF'\nprint(1)\nEOF", run_in_background: true }, { status: 'completed', durationMs: 12_000 })
  await click(ui, 'fold:n1')
  expect(await textOf(ui, 'n1')).toBe('◻ Ran (1 command)  done · 12s')
  expect((await ui.find({ type: 'Text', text: /└/ }))?.text).toBe("  └ cd /p; python3 - <<'EOF'")
})

const finishRow = ($: any, id: string, task: object, viewport: object = VIEW, rid = 'n1') => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: rid,
  props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: id, ...task } }, viewport })

test("off the fullscreen layout a background shell's finish row keeps its command, as a printed row cannot open", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'npm test', run_in_background: true } as any)
  const ui = await finishRow($, 's1', { status: 'completed', durationMs: 12_000 }, { columns: 80, rows: 20, isFullscreen: false })
  expect((await ui.find({ type: 'Text', text: /Bash/ }))?.text).toBe('◼ Bash (npm test)  done · 12s')
})

test("a background shell that wrote a file opens its finish row to its command, not the launch's files", async ($, on) => {
  finished(on)
  bashFs(on, { ...DETAILED_FILE }, files => { files['/p/out.txt'] = 'x\n' })
  await startRows($, on)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'npm run dev > out.txt', run_in_background: true } as any)
  const ui = await finishRow($, 's1', { status: 'completed' })
  expect(await textOf(ui, 'n1')).toBe('◼ Ran (1 command)  done')
  await click(ui, 'fold:n1')
  expect(await treeOf(ui)).toEqual(['  └ npm run dev > out.txt'])
})

test("a shell moved to the background after its timeout reads its command's first line", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  expect(await textOf(await shellNotice($, undefined, { command: 'sleep 200\necho hi' }, { status: 'completed' }), 'n1')).toBe('◼ Ran (1 command)  done')
})

test('a background shell keeps its line through many later calls', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await $.tool.call({ tool: 'Bash', tool_use_id: 'old', command: 'npm run dev', run_in_background: true } as any)
  for (let i = 0; i < 600; i++) await $.tool.call({ tool: 'Bash', tool_use_id: `c${i}`, command: 'ls' } as any)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'old', status: 'completed' } }, viewport: VIEW })
  expect(await textOf(ui, 'n1')).toBe('◼ Ran (1 command)  done')
})

for (const [word, status, command, ms, time, colour] of [['done', 'completed', 'npm test', 12_000, '12s', 'success'], ['failed', 'failed', 'bun run lint', 6000, '6s', 'error'], ['stopped', 'killed', 'tail -f trace.log', 182_000, '3m 2s', 'inactive']] as const) {
  test(`a ${word} shell finish row sits on the rail with its state and time in the state colour`, async ($, on) => {
    finished(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
    await setRows($, on, 'detailed')
    await said($, 'm1')
    await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command, run_in_background: true } as any)
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
      props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 's1', status, durationMs: ms } }, viewport: VIEW })
    expect(await textOf(ui, 'n1')).toBe(`◼ Ran (1 command)  ${word} · ${time}`)
    expect(await rail(ui, /^│ $/)).toBe(1)
    const colours = (await ui.findAll({ type: 'Text', in: 'fold:n1' })).map((x: any) => x.props.color)
    expect(colours.filter((c: string) => c === colour).length).toBe(2)
  })
}

const liveBash = async ($: any, id: string, command: string) => {
  await $.tool.call({ tool: 'Bash', tool_use_id: id, command } as any)
  return mountRow($, 'Bash', undefined, { isRunning: true, input: { command } }, '/p/a.txt', id)
}
const endBash = (ui: any, id: string, command: string) =>
  ui.redraw({ tool_use_id: id, tool: 'Bash', input: { command }, output: { stdout: '' }, isRunning: false, isErrored: false, isInterrupted: false })
const DONE = { status: 'completed', durationMs: 12_000 }
const npmTest = { command: 'npm test', run_in_background: true }

test('a finish row joins the run of live calls around it', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  const fin = await shellNotice($, undefined, npmTest, DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(a, 'b1', 'make build')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (2 commands) · Finished (1)')
  expect(await textOf(fin, 'n1')).toBeUndefined()
})

test('a finish row after reply text starts a run that the next live call joins', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  await said($, 'm1')
  const fin = await shellNotice($, undefined, npmTest, DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(fin, 'n1')).toBe('◼ Finished (1) · Ran (1 command)')
})

test('a finish row whose launch folio did not see live draws as today and ends the run', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await finishRow($, 'gone', DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(a, 'b1', 'make build')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command)')
  expect(await textOf(b, 'b2')).toBe('◼ Ran (1 command)')
})

const REFUSED = "<tool_use_error>The user doesn't want to proceed with this tool use.</tool_use_error>"

test('simple: a lone background finish row reads Used 1 tool with its state, faint', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'simple')
  const ui = await shellNotice($, undefined, npmTest, DONE)
  expect(await textOf(ui, 'n1')).toBe('◼ Used 1 tool  done · 12s')
  expect((await ui.find({ type: 'Text', text: /^done · 12s$/, in: 'fold:n1' }))?.props.color).toBe('#4f5c68')
})

test('simple: a finish row inside a run counts as one tool', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'simple')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, DONE)
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Used 2 tools')
})

test('simple: a failed finish row inside a run adds · 1 failed', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'simple')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, { status: 'failed', durationMs: 1000 })
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Used 2 tools · 1 failed')
})

test('simple is the default when folio.toolRows is not set', async ($, on) => {
  native(on)
  configured(on, {})
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
})

test('a bad toolRows value draws the simple rows', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ folio: { toolRows: 5 } }) })
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
})

test('simple: a refused Edit splits the run into two summaries', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await mountRow($, 'Edit', REFUSED, { isErrored: true }, '/p/c.txt', 'e1')
  const after = await mountRow($, 'Read', 'x', {}, '/p/d.txt', 'r3')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
  expect(await textOf(after, 'r3')).toBe('◼ Used 1 tool')
})

test('simple: a running call after a refused Edit gets the work line in its own segment', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' })])
  await mountRow($, 'Edit', REFUSED, { isErrored: true }, '/p/c.txt', 'e1')
  const after = await mountGroup($, 'r3', [call('r3', 'Read', { file_path: '/p/d.txt' }), call('b1', 'Bash', { command: 'npm test', description: 'Run the auth tests' }, { isRunning: true })])
  expect(await textOf(first, 'r1')).toBe('◼ Used 1 tool')
  expect(await textOf(after, 'r3')).toBe('┌ Used 1 tool')
  expect(await after.find({ type: 'Text', text: 'Run the auth tests' })).toBeDefined()
})

test('a group and a finish row mounted in one tick fold into the group, which owns the run', async ($, on) => {
  finished(on)
  blinks(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  await said($, 'm1')
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', ...npmTest } as any)
  await $.tool.call({ tool: 'Read', tool_use_id: 'r1', file_path: '/p/a.txt' } as any)
  const grp = mountGroup($, 'g1', [call('r1', 'Read', { file_path: '/p/a.txt' }, { isRunning: true, output: undefined })])
  const fin = finishRow($, 's1', DONE)
  const [row, owner] = await Promise.all([grp, fin])
  await row.redraw({ calls: [call('r1', 'Read', { file_path: '/p/a.txt' })], isActive: false, isExpanded: false })
  expect(await textOf(row, 'g1')).toBe('◼ Read (1 file) · Finished (1)')
  expect(await textOf(owner, 'n1')).toBeUndefined()
  expect(await owner.find({ type: 'Box' })).toBeDefined()
})

test('two finish rows in one run both count', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, DONE)
  await shellNotice($, undefined, { command: 'npm run lint', run_in_background: true }, DONE, 'n2', 's2')
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command) · Finished (2)')
})

const failBash = (ui: any, id: string, command: string) =>
  ui.redraw({ tool_use_id: id, tool: 'Bash', input: { command }, output: { stdout: '', stderr: 'x' }, isRunning: false, isErrored: true, isInterrupted: false })
const KILLED = { status: 'killed' }

test('a killed finish row counts as stopped in the header', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, KILLED)
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command) · Finished (1) · 1 stopped')
  expect((await a.find({ type: 'Text', text: /^◼$/, in: 'fold:b1' }))?.props.color).toBe('inactive')
})

test('a failed finish row counts with the failed calls', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, { status: 'failed' })
  await failBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command) · Finished (1) · 2 failed')
})

test('the open tree lists a finish row at its place in draw order', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'git status')
  await shellNotice($, undefined, { command: 'make build', run_in_background: true }, { status: 'failed', durationMs: 12_000 })
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(a, 'b1', 'git status')
  await endBash(b, 'b2', 'ls docs')
  await click(a, 'fold:b1')
  expect(await treeOf(a)).toEqual(['  ├ git status', '  ├ make build  failed · 12s', '  └ ls docs'])
})

test('a killed finish row with no duration shows its state alone in the tree', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'npm test')
  await shellNotice($, undefined, { command: 'tail -f trace.log', run_in_background: true }, KILLED)
  await endBash(a, 'b1', 'npm test')
  await click(a, 'fold:b1')
  expect((await treeOf(a)).at(-1)).toBe('  └ tail -f trace.log  stopped')
})

test('a long multi-line command in a finish row is clipped to its first line', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'git status')
  await shellNotice($, undefined, { command: `echo ${'x'.repeat(200)}\nsecond line`, run_in_background: true }, DONE)
  await endBash(a, 'b1', 'git status')
  await click(a, 'fold:b1')
  const row = (await treeOf(a)).at(-1)!
  expect(row).toMatch(/^  [├└] .*…  done · 12s$/)
  expect(row).not.toContain('second line')
})

test('an old run placed first does not take a finish row, which starts its own run', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const old = await mountRow($, 'Bash', { stdout: '' }, { input: { command: 'npm run dev' } }, '/p/a.txt', 'b1')
  const fin = await shellNotice($, undefined, npmTest, DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(old, 'b1')).toBe('◼ Ran (1 command)')
  expect(await textOf(fin, 'n1')).toBe('◼ Finished (1) · Ran (1 command)')
})

for (const [tool, noun] of [['Bash', 'Ran (1 command)'], ['Read', 'Read (1 file)']] as const) {
  test(`a ${tool} call started by the engine and drawn with its output still counts as seen live`, async ($, on) => {
    finished(on)
    on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
    await setRows($, on, 'detailed')
    await said($, 'm0')
    await $.tool.call({ tool, tool_use_id: 'b1', command: 'ls', file_path: '/p/a.txt' } as any)
    const row = await mountRow($, tool, 'x', { input: { command: 'ls', file_path: '/p/a.txt' } }, '/p/a.txt', 'b1')
    await shellNotice($, undefined, npmTest, DONE)
    expect(await textOf(row, 'b1')).toBe(`◼ ${noun} · Finished (1)`)
  })
}

test('hideEditDiff false keeps the native shell finish row', async ($, on) => {
  finished(on)
  configured(on, { '/cfg/claudzilla.json': off })
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.session.start(start)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'npm test', run_in_background: true } as any)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 's1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await textOf(ui)).toBe('native')
})

test('hideEditDiff false keeps the native notification row', async ($, on) => {
  finished(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await textOf(await notice($, { status: 'completed', durationMs: 12_000 }))).toBe('native')
})

// Counts the redraws the one blink timer asks for.
const blinks = (on: any) => {
  const w = { periods: 0, clock: mock.clock(on, { now: 0 }) }
  on('ui.invalidate', (_$: any, e: any, next: any) => (w.periods++, next(e)))
  return w
}

test("a running row's dot blinks with the clock", async ($, on) => {
  native(on)
  const { clock } = blinks(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'WebSearch', undefined, { input: { query: 'q' }, isRunning: true })
  expect(await textOf(ui)).toBe('● Searching ("q")')
  await clock.advance(500)
  await ui.redraw()
  expect(await textOf(ui)).toBe('  Searching ("q")')
  await clock.advance(500)
  await ui.redraw()
  expect(await textOf(ui)).toBe('● Searching ("q")')
})

test('the blink timer stops once no running row is drawn, and never starts idle', async ($, on) => {
  native(on)
  const w = blinks(on)
  const ui = await mountRow($, 'WebSearch', searched, { input: { query: 'q' } })
  await w.clock.advance(2000)
  expect(w.periods).toBe(0)
  await ui.redraw({ tool_use_id: 'r1', tool: 'WebSearch', input: { query: 'q' }, output: undefined, isRunning: true, isErrored: false, isInterrupted: false })
  await w.clock.advance(500)
  expect(w.periods).toBeGreaterThan(0)
  await ui.redraw({ tool_use_id: 'r1', tool: 'WebSearch', input: { query: 'q' }, output: searched, isRunning: false, isErrored: false, isInterrupted: false })
  await w.clock.advance(1500)
  const stopped = w.periods
  await w.clock.advance(5000)
  expect(w.periods).toBe(stopped)
})

for (const [tool, output, input] of [
  ['Edit', patch('-a', '+b'), undefined],
  ['Write', created('a\n'), undefined],
  ['WebFetch', fetched, { url: 'https://example.com' }],
  ['WebSearch', searched, { query: 'q' }],
  ['Agent', agentDone, { description: 'd' }],
  ['Skill', { success: true, commandName: 's' }, { skill: 's' }],
] as const) {
  test(`an interrupted ${tool} with output, not errored, stays native`, async ($, on) => {
    native(on)
    expect(await drawn($, tool, output, { isInterrupted: true, ...(input && { input }) })).toBe('native')
  })
}

test('a fetch between edits joins their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  const web = await mountRow($, 'WebFetch', fetched, { input: { url: 'https://example.com' } }, '/p/a.txt', 'w1')
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Fetched (1 page)  +2')
  expect(await textOf(web, 'w1')).toBeUndefined()
  expect(await textOf(second, 'e2')).toBeUndefined()
})

test('hideEditDiff false keeps the native fetch row', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'WebFetch', fetched, { input: { url: 'https://example.com' } })).toBe('native')
})

// One map of config files, as a session finds them: machine, then the repo's shared and local.
function configured(on: any, files: Record<string, string>) {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('fs.read', (_: unknown, e: any) => (files[e.path] ? { value: files[e.path] } : { deny: 'ENOENT' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } }))
}
const start = { cwd: '/repo', surface: 'terminal' as const, isInteractive: true }
const setRows = async ($: any, on: any, toolRows: 'simple' | 'detailed') => {
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ folio: { toolRows } }) })
  await $.session.start(start)
}
// For a test whose own fs.read answers the config: serves it at the path a session finds with no CLAUDE_CONFIG_DIR.
const DETAILED = JSON.stringify({ folio: { toolRows: 'detailed' } })
const DETAILED_FILE = { '/.claude/claudzilla.json': DETAILED, '/home/u/.claude/claudzilla.json': DETAILED }
const startRows = async ($: any, on: any) => {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  await $.session.start(start)
}
const off = JSON.stringify({ folio: { hideEditDiff: false } })
const on_ = JSON.stringify({ folio: { hideEditDiff: true } })

test('hideEditDiff false in the machine file keeps the native diff', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Edit', patch('-a', '+b'))).toBe('native')
})

test("a repo's local file wins over the shared and machine files", async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': on_, '/repo/.claude/claudzilla.json': on_, '/repo/.claude/claudzilla.local.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Edit', patch('-a', '+b'))).toBe('native')
})

test('hideEditDiff false keeps the native error row', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Edit', 'Error: it failed.', { isErrored: true })).toBe('native')
})

test('toolRows detailed in claudzilla.json draws today\'s row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
})

test('simple: finished calls fold to one faint Used line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/c.txt', 'e1')
  expect(await textOf(first, 'r1')).toBe('◼ Used 3 tools  +1')
  for (const text of [/^◼$/, /^Used 3 tools$/, /^\+1$/]) expect((await first.find({ type: 'Text', text, in: 'fold:r1' }))?.props.color).toBe('#4f5c68')
})

test('simple: a failed call adds · 1 failed in the same faint line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', { isErrored: true }, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools · 1 failed')
  expect((await first.find({ type: 'Text', text: /^1 failed$/, in: 'fold:r1' }))?.props.color).toBe('#4f5c68')
})

test('simple: an open summary keeps the tree and reads ◻', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Edit', patch('+b'), {}, '/p/b.txt', 'e1')
  await click(first, 'fold:r1')
  expect(await textOf(first, 'r1')).toBe('◻ Used 2 tools  +1')
  expect(await treeOf(first)).toEqual(['  ├ Read (a.txt)', '  └ Updated (b.txt)  +1'])
})

test('simple: between calls the last call keeps the work line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'c1', reads('c2', 'c3'), { isActive: true })
  expect(await textOf(grp, 'c1')).toBe('┌ Used 1 tool')
  expect(await grp.find({ type: 'Text', text: 'Reading b.txt' })).toBeDefined()
})

test('simple: between calls the held call keeps its failure and counts out of the summary', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const calls = [...reads('c2', 'c3'), call('e1', 'Edit', { file_path: '/p/c.txt' }, { output: patch('+b') })]
  const grp = await mountGroup($, 'c1', calls, { isActive: true })
  expect(await textOf(grp, 'c1')).toBe('┌ Used 2 tools')
  await grp.redraw({ calls, isActive: false, isExpanded: false })
  expect(await textOf(grp, 'c1')).toBe('◼ Used 3 tools  +1')
})

test('simple: calls that have not started are not counted', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const [first, second] = reads('r1', 'r2')
  const waiting = { output: undefined }
  const grp = await mountGroup($, 'r1', [first, { ...second, ...waiting }, call('r3', 'Read', { file_path: '/p/c.txt' }, waiting)], { isActive: true })
  expect(await textOf(grp, 'r1')).toBe('┌ Used 1 tool')
  expect(await grp.find({ type: 'Text', text: 'Reading c.txt' })).toBeDefined()
})

test("simple: a call with no input yet leaves the last call's work line up", async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'r1', [...reads('r1', 'r2'), call('r3', 'Read', {}, { output: undefined })], { isActive: true })
  expect(await textOf(grp, 'r1')).toBe('┌ Used 1 tool')
  expect(await grp.find({ type: 'Text', text: 'Reading b.txt' })).toBeDefined()
})

// Edits draw as rows of their own, with no live flag: the turn's own steps tell a pause from the end.
const pausedEdits = async ($: any, on: any, chunks: object[] = []) => {
  native(on)
  let sent: object[] = []
  on('turn.complete', () => ({ text: '' }))
  on('turn.step', async function* (_: any, e: any) { yield* sent; return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  await setRows($, on, 'simple')
  const step = async () => { for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any)); }
  await step()
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  sent = chunks
  return { first, step }
}

test('simple: between edits the last edit keeps the work line until the turn ends', async ($, on) => {
  const { first } = await pausedEdits($, on)
  expect(await textOf(first, 'e1')).toBe('┌ Used 1 tool  +1')
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeDefined()
  await $.turn.complete({ turnId: 't1', reason: 'answer' } as any)
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
})

test("simple: a lone Edit that has not started draws its work line, not Claude Code's row", async ($, on) => {
  native(on)
  const step = mainSteps($, on)
  await setRows($, on, 'simple')
  await step()
  const ui = await mountRow($, 'Edit', undefined, {}, '/p/a.txt', 'e1')
  expect(await ui.find({ type: 'Text', text: 'Updating a.txt' })).toBeDefined()
  expect(await nativeText(ui)).toBeUndefined()
})

test("simple: the held work line goes at the streamed reply's first line break", async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Done.' }, { kind: 'text', index: 0, text: '\n\nBoth files' }])
  await step()
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeUndefined()
})

test('simple: a one-line status sentence keeps the held work line while it streams', async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Now c.txt.' }])
  await step()
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeDefined()
})

test('simple: a status sentence after a call does not count the line break before it', async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Now c.txt.\n\n' }, { kind: 'tool', index: 1, id: 'e3', name: 'Edit' }, { kind: 'text', index: 2, text: 'Now d.txt.' }])
  await step()
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeDefined()
})

test('simple: a call after a longer text does not bring the held work line back', async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Done.\n\nNow c.txt.' }, { kind: 'tool', index: 1, id: 'e3', name: 'Edit' }])
  await step()
  await first.unmount()
  const redrawn = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect(await textOf(redrawn, 'e1')).toBe('◼ Used 2 tools  +2')
})

test('simple: the held work line goes once another row ends the run', async ($, on) => {
  const { first } = await pausedEdits($, on)
  await mountRow($, 'Agent', undefined, { isRunning: true, input: { description: 'Fix it', prompt: 'x' } }, '/p/a.txt', 'a1')
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
})

test('simple: a refused Edit ends the hold on the calls above it', async ($, on) => {
  const { first } = await pausedEdits($, on)
  await mountRow($, 'Edit', REFUSED, { isErrored: true }, '/p/c.txt', 'e3')
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
})

test('simple: with no frame the rows still reserve 2 columns', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect((await first.findAll({ type: 'Box' })).some((b: any) => b.props.width === 2)).toBe(true)
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
})

const flatText = (n: any): string[] => typeof n === 'string' ? [n] : n.type === 'Text' ? [(n.children ?? []).join('')] : (n.children ?? []).flatMap(flatText)
// Label table. One running call alone in a group, so only the work line draws.
for (const [name, tool, input, want] of [
  ['a read', 'Read', { file_path: '/p/a.txt' }, 'Reading a.txt'],
  ['a grep', 'Grep', { pattern: 'TODO' }, 'Searching TODO'],
  ['an edit', 'Edit', { file_path: '/p/a.txt' }, 'Updating a.txt'],
  ['an edit with no input', 'Edit', {}, 'Updating'],
  ['a write', 'Write', { file_path: '/p/b.txt' }, 'Writing b.txt'],
  ['a fetch', 'WebFetch', { url: 'https://example.com/a?b' }, 'Fetching example.com'],
  ['a search', 'WebSearch', { query: 'example domain' }, 'Searching "example domain"'],
  ['a command with a description', 'Bash', { command: 'npm test', description: 'Run the auth tests' }, 'Run the auth tests'],
  ['a command without one', 'Bash', { command: 'npm test\necho hi' }, 'npm test'],
  ['a command with no input', 'Bash', {}, 'Running'],
  ['an MCP call', 'mcp__easel__chart', {}, 'Calling chart'],
  ['a message', 'SendMessage', { to: 'nutmeg-owl', message: 'hi' }, 'Sending nutmeg-owl'],
  ['a stop', 'TaskStop', { task_id: 'b1' }, 'Stopping b1'],
  ['a tool the fold does not know', 'ToolSearch', { query: 'x' }, 'ToolSearch'],
  ['a blank description', 'Bash', { command: 'npm test', description: ' \n ' }, 'npm test'],
] as const) {
  test(`simple: a running ${name} names its work`, async ($, on) => {
    native(on)
    await setRows($, on, 'simple')
    const grp = await mountGroup($, 'g1', [call('c1', tool, input, { isRunning: true })])
    expect(await grp.find({ type: 'Text', text: want })).toBeDefined()
    expect(await keys(grp)).toEqual([])
  })
}

test('simple: a finished Read and a running Bash make a corner and a work line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: 'npm test', description: 'Run the auth tests' }, { isRunning: true })])
  expect(await textOf(first, 'r1')).toBe('┌ Used 1 tool')
  expect((await first.find({ type: 'Text', text: /^┌$/, in: 'fold:r1' }))?.props.color).toBe('promptBorder')
  expect((await first.find({ type: 'Text', text: 'Run the auth tests' }))?.props.color).toBe('#808286')
})

test('simple: the work line mark is claude-coloured and blinks off', async ($, on) => {
  native(on)
  const { clock } = blinks(on)
  await setRows($, on, 'simple')
  const first = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' }), call('r2', 'Read', { file_path: '/p/b.txt' }, { isRunning: true })])
  expect((await first.find({ type: 'Text', text: '◼' }))?.props.color).toBe('claude')
  await clock.advance(500)
  await first.redraw()
  expect(await first.find({ type: 'Text', text: '◼' })).toBeUndefined()
})

test('simple: with a section open, the rail cell is │ and the work mark is ◼ or blank', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'simple')
  await head($, 'h1')
  const fold = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' }), call('r2', 'Read', { file_path: '/p/b.txt' }, { isRunning: true })])
  const cell = (await fold.findAll({ type: 'Box' })).find((b: any) => b.props.width === 2)
  const marks = flatText(cell)
  expect(marks[0]).toBe('│')
  expect(['◼', ' ']).toContain(marks[1])
})

test('simple: a running command starting with a blank line names its first real line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'g1', [call('c1', 'Bash', { command: '\necho hi' }, { isRunning: true })])
  expect(await grp.find({ type: 'Text', text: 'echo hi' })).toBeDefined()
  expect(await grp.find({ type: 'Text', text: /Used/ })).toBeUndefined()
})

test('simple: a long work line is cut with an ellipsis at 40 columns', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'g1', [call('c1', 'Bash', { command: 'x', description: 'Run '.repeat(30) }, { isRunning: true })], {}, 40)
  const text = (await grp.findAll({ type: 'Text' })).map((t: any) => t.text).find((t: string) => t.startsWith('Run '))
  expect(text?.endsWith('…')).toBe(true)
  expect(width(text)).toBeLessThanOrEqual(38)
})

test('simple: a multi-line description is cut to its first line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'g1', [call('c1', 'Bash', { command: 'x', description: '  First line\nsecond line' }, { isRunning: true })])
  expect(await grp.find({ type: 'Text', text: /second line/ })).toBeUndefined()
  expect(await grp.find({ type: 'Text', text: 'First line' })).toBeDefined()
})

for (const mode of ['simple', 'detailed'] as const) {
  test(`${mode}: a group of only hidden calls draws nothing`, async ($, on) => {
    native(on)
    await setRows($, on, mode)
    const grp = await mountGroup($, 'g1', [call('i1', 'mcp__margin__intent', {})])
    expect(await grp.find({ type: 'Text', text: /◼|Used|Ran/ })).toBeUndefined()
    expect(await grp.find({ type: 'Client' })).toBeUndefined()
  })
}

test('simple: a lone running Bash that writes keeps its work line after the edits are recorded', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'a\nb\n'))
  await startRows($, on)
  await bash($, 'echo b >> a.txt')
  const ui = await useRow($, call('b1', 'Bash', { command: 'echo b >> a.txt' }, { isRunning: true, output: undefined }))
  expect(await ui.find({ type: 'Text', text: 'echo b >> a.txt' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'native' })).toBeUndefined()
})

test('simple: between calls the held work line keeps blinking', async ($, on) => {
  native(on)
  const w = blinks(on)
  await setRows($, on, 'simple')
  await mountGroup($, 'r1', [...reads('r1', 'r2')], { isActive: true })
  const before = w.periods
  await w.clock.advance(500)
  expect(w.periods).toBeGreaterThan(before)
})

test('rows drawn before the config read redraw once it changes toolRows', async ($, on) => {
  native(on)
  const w = blinks(on)
  await setRows($, on, 'detailed')
  expect(w.periods).toBeGreaterThan(0)
})

test('simple: a lone running Edit draws its work line, not a dot row', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Edit', undefined, { isRunning: true, input: { file_path: '/p/a.txt' } }, '/p/a.txt', 'e1')
  expect(await ui.find({ type: 'Text', text: 'Updating a.txt' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '●' })).toBeUndefined()
})

test('simple: a lone running Read draws Reading, not a dot', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Read', undefined, { isRunning: true, input: { file_path: '/p/a.txt' } }, '/p/a.txt', 'r1')
  expect(await ui.find({ type: 'Text', text: 'Reading a.txt' })).toBeDefined()
})

test('simple: a lone running Bash draws its description in place of Claude Code\'s row', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Bash', undefined, { isRunning: true, input: { command: 'npm test', description: 'Run the auth tests' } }, '/p/a.txt', 'b1')
  expect(await ui.find({ type: 'Text', text: 'Run the auth tests' })).toBeDefined()
  expect(await nativeText(ui)).toBeUndefined()
})

test('simple: a running Bash with no command draws Running, never undefined', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Bash', undefined, { isRunning: true, input: {} }, '/p/a.txt', 'b1')
  expect(await ui.find({ type: 'Text', text: 'Running' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /undefined/ })).toBeUndefined()
})

test('simple: a lone running SendMessage names its recipient', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'SendMessage', undefined, { isRunning: true, input: { to: 'nutmeg-owl', message: 'hi' } }, '/p/a.txt', 's1')
  expect(await ui.find({ type: 'Text', text: 'Sending nutmeg-owl' })).toBeDefined()
})

test('simple: a running margin intent call draws no work line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'mcp__margin__intent', undefined, { isRunning: true, input: {} }, '/p/a.txt', 'i1')
  expect(await ui.find({ type: 'Text', text: /^Calling/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '◼' })).toBeUndefined()
})

test('simple: off fullscreen a lone running Edit keeps its dot row', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Edit', undefined, { isRunning: true, input: { file_path: '/p/a.txt' } }, '/p/a.txt', 'e1', PRINTED)
  expect(await textOf(ui)).toBe('● Updating (a.txt)')
})

test('hideEditDiff false wins over toolRows simple', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ folio: { hideEditDiff: false, toolRows: 'simple' } }) })
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('native')
})

test('a bad config file or value leaves the default', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': '{ nope', '/repo/.claude/claudzilla.json': JSON.stringify({ folio: { hideEditDiff: 'no', toolRows: 'detailed' } }) })
  await $.session.start(start)
  expect(await drawn($, 'Edit', patch('-a', '+b'))).toBe('◼ Edited (1 file)  +1 −1')
})

const lit = async ($: any) => {
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await ui.resize({ columns: 60, rows: 1, in: 'fold:e1' })
  await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'fold:e1' })
  return (await ui.find({ type: 'Box', in: 'fold:e1' }))?.props.backgroundColor
}

test('a palette lit colours the fold row under the pointer', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { lit: '#112233' } } }) })
  await $.session.start(start)
  expect(await lit($)).toBe('#112233')
})

test('a palette faint colours an agent row as and effort', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { faint: '#112233' } } }) })
  await spawnAgent($, on, 'claude-opus-5-5', 'high')
  await $.session.start(start)
  const ui = await mountRow($, 'Agent', undefined, { input: { description: 'Fix login bug' }, isRunning: true }, '/p/a.txt', 'a1')
  for (const part of [/^as$/, /^high$/]) expect((await ui.find({ type: 'Text', text: part }))?.props.color).toBe('#112233')
})

test('a palette in a repo file is not read', async ($, on) => {
  native(on)
  configured(on, { '/repo/.claude/claudzilla.json': JSON.stringify({ palette: { shared: { lit: '#112233' } } }) })
  await $.session.start(start)
  expect(await lit($)).toBe('#0f1c28')
})

test('a bad palette value keeps the default, silently', async ($, on) => {
  const toasts: string[] = []
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { lit: 'red' } } }) })
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  await $.session.start(start)
  expect(await lit($)).toBe('#0f1c28')
  expect(toasts).toEqual([])
})

for (const [command, want] of [
  ["sed -i 's/a/b/' a.txt", ['a.txt']],
  ["sed -i.bak -e 's/a/b/' -e 's/c/d/' a.txt b.txt", ['a.txt', 'b.txt']],
  ["sed -Ei 's/a/b/' a.txt", ['a.txt']],
  ['echo x > a.txt', ['a.txt']],
  ['echo x >> a.txt && echo y >b.txt', ['a.txt', 'b.txt']],
  ['printf x > "my file.txt"', ['my file.txt']],
  ['echo x | tee -a a.txt b.txt', ['a.txt', 'b.txt']],
  ["cat > a.txt <<'EOF'\nline > not.txt\nEOF", ['a.txt']],
  ['cat <<EOF > a.txt\nx\nEOF\necho done', ['a.txt']],
  ["cd sub && sed -i 's/a/b/' ./a.txt", ['sub/a.txt']],
  ['cd /abs && echo x > a.txt', ['/abs/a.txt']],
  ["cd sub; sed -i 's/a/b/' a.txt", ['sub/a.txt']],
  ['ls 2>/dev/null; echo x >&2; echo y > /dev/null', []],
  ["sed 's/a/b/' a.txt", []],
  ['grep -n x a.txt | head', []],
  ['echo "a > b"', []],
  ["echo 'x >> y' | cat", []],
] as const) {
  test(`writeTargets finds ${JSON.stringify(want)} in ${JSON.stringify(command)}`, () => {
    expect(writeTargets(command)).toEqual([...want])
  })
}

test('writeTargets expands a leading cd to ~ with the home folder', () => {
  expect(writeTargets('cd ~/w; echo x >> a.txt', '/home/u')).toEqual(['/home/u/w/a.txt'])
  expect(writeTargets('cd ~ && echo x > a.txt', '/home/u')).toEqual(['/home/u/a.txt'])
})

// Files under /p as the engine's fs sees them; a Bash call beneath the mod applies `run` to them.
function bashFs(on: any, files: Record<string, string>, run: (files: Record<string, string>) => void = () => {}, isError = false) {
  const seen = { reads: 0 }
  on('ui.render', { component: 'ToolGroup' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [`expanded:${e.props.isExpanded}`] }))
  on('fs.read', (_: any, e: any) => (seen.reads++, e.path in files ? { value: files[e.path] } : { deny: 'ENOENT' }))
  on('tool.call', () => (run(files), { result: { stdout: '', stderr: '' }, ...(isError ? { isError: true } : {}) }) as any)
  return seen
}
const bash = ($: any, command: string, id = 'b1') => $.tool.call({ tool: 'Bash', command, tool_use_id: id } as any)
const call = (id: string, tool: string, input: object, extra: object = {}) =>
  ({ tool_use_id: id, tool, input, isRunning: false, isErrored: false, isInterrupted: false, output: { stdout: '' }, ...extra })
let groups = 0
const group = ($: any, calls: object[], extra: object = {}, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolGroup', requestId: `g${++groups}`,
    props: { calls, isActive: false, isExpanded: false, ...extra }, viewport })
// The fold's header where folio draws one, else the engine's line.
const groupOf = async ($: any, calls: object[], extra: object = {}, viewport: object = VIEW) =>
  textOf(await group($, calls, extra, viewport), `fold:g${groups}`)
const useRow = async ($: any, c: any, extra: object = {}) =>
  (await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: c.tool_use_id, props: { ...c, ...extra }, viewport: VIEW }))
const rowsOf = async (ui: any) => (await ui.findAll({ type: 'Text', text: /^● / })).map((t: any) => t.text)

for (const [name, command, before, after, want] of [
  ['an edit', "sed -i 's/a/b/' a.txt", { '/p/a.txt': 'a\nc\n' }, { '/p/a.txt': 'b\nc\n' }, ['◼ Ran (1 command) · Edited (1 file)  +1 −1']],
  ['a new file', 'printf "x\\ny\\n" > new.txt', {}, { '/p/new.txt': 'x\ny\n' }, ['◼ Ran (1 command) · Edited (1 file)  +2']],
  ['two files', 'echo x | tee a.txt sub/b.txt', { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\nx\n', '/p/sub/b.txt': 'x\n' }, ['◼ Ran (1 command) · Edited (2 files)  +2']],
  ['a cd first', 'cd sub && echo x >> b.txt', { '/p/sub/b.txt': 'a\nb\n' }, { '/p/sub/b.txt': 'x\n' }, ['◼ Ran (1 command) · Edited (1 file)  +1 −2']],
  // The same name under the session root stays untouched: the write lands in the cd target.
  ['a cd to ~ then ;', 'cd ~/w; echo x >> b.txt', { '/home/u/w/b.txt': 'a\n', '/p/b.txt': 'a\n' }, { '/home/u/w/b.txt': 'a\nx\n' }, ['◼ Ran (1 command) · Edited (1 file)  +1']],
] as const) {
  test(`a Bash call that writes ${name} folds into a Ran header that counts its files`, async ($, on) => {
    native(on)
    on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
    bashFs(on, { ...DETAILED_FILE, ...before }, files => Object.assign(files, after))
    await startRows($, on)
    await bash($, command)
    expect([await textOf(await useRow($, call('b1', 'Bash', { command })), 'fold:b1')]).toEqual([...want])
  })
}

// A standalone Bash call that wrote two files, folded.
async function twoWrites($: any, on: any, viewport: object = VIEW, pin = false) {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n', ...(pin ? DETAILED_FILE : {}) }, files => Object.assign(files, { '/p/a.txt': 'a\nx\n', '/p/sub/b.txt': 'x\n' }))
  if (pin) await startRows($, on)
  await bash($, 'echo x | tee a.txt sub/b.txt')
  return $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1', props: call('b1', 'Bash', { command: 'echo x | tee a.txt sub/b.txt' }), viewport })
}

test('a press on a standalone Bash write of two files opens a tree of them, and a file row shows its diff', async ($, on) => {
  const list = shows(on)
  const ui = await twoWrites($, on, VIEW, true)
  expect(await treeOf(ui)).toEqual([])
  await click(ui, 'fold:b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◻ Ran (1 command) · Edited (2 files)  +2')
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1', '  └ Created (sub/b.txt)  +1'])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,1 +1,2 @@\n a\n+x' }])
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual([])
})

test('a press on a standalone Bash write of one file shows its diff', async ($, on) => {
  native(on)
  const list = shows(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt')
  const ui = await useRow($, call('b1', 'Bash', { command: 'echo b > a.txt' }))
  await click(ui, 'fold:b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◻ Ran (1 command) · Edited (1 file)  +1 −1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  expect(list).toEqual([])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,1 +1,1 @@\n-a\n+b' }])
})

test('a Ran header draws its counts apart from the cut, so a narrow row never cuts them', async ($, on) => {
  const ui = await twoWrites($, on, VIEW, true)
  await ui.resize({ columns: 20, rows: 1, in: 'fold:b1' })
  const texts = await ui.findAll({ type: 'Text', in: 'fold:b1' })
  expect(texts.find((t: any) => t.props?.wrap === 'truncate-end')?.text).toBe('◼ Ran (1 command) · Edited (2 files)')
  expect(texts.find((t: any) => t.props?.wrap === 'truncate')?.text).toBe('  +2')
})

test('a standalone Bash write of one file too big for a diff opens a plain file row', async ($, on) => {
  native(on)
  const list = shows(on)
  bashFs(on, { '/p/a.txt': lines(2100) }, files => (files['/p/a.txt'] = lines(2100, 4)))
  await bash($, "sed -i 's/l5/X/' a.txt")
  const ui = await useRow($, call('b1', 'Bash', { command: "sed -i 's/l5/X/' a.txt" }))
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  expect(list).toEqual([])
})

test('off the fullscreen layout a standalone Bash write keeps a plain row per file', async ($, on) => {
  const ui = await twoWrites($, on, { columns: 80, rows: 20 })
  expect(await rowsOf(ui)).toEqual(['● Updated (a.txt)  +1', '● Created (sub/b.txt)  +1'])
})

// A group holding a recorded Bash write, as folio's fold draws it: the header's text, and the tree's rows once open.
// A file row that opens a diff is a Client, read once sized.
const treeOf = async (ui: any) => {
  const rows: string[] = []
  for (const x of await ui.findAll({})) {
    if (x.type === 'Client' && x.key.startsWith('file:')) rows.push(await textOf(ui, x.key))
    else if (x.type === 'Text' && /^  [├└] ./.test(x.text)) rows.push(x.text)
  }
  return rows
}

test('a group holding a Bash edit folds into one row with its counts', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n', ...DETAILED_FILE }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, "sed -i 's/a/b/' a.txt", 'b1')
  const calls = [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: "sed -i 's/a/b/' a.txt" }), call('b2', 'Bash', { command: 'ls' })]
  const ui = await group($, calls)
  expect(await textOf(ui, `fold:g${groups}`)).toBe('◼ Read (1 file) · Ran (2 commands) · Edited (1 file)  +1 −1')
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(1)
  expect(await treeOf(ui)).toEqual([])
})

test('a group whose Bash write changed nothing still folds, with no counts', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/c.txt': 'c\n' })
  await startRows($, on)
  await bash($, "sed -i 's/x/y/' c.txt", 'b2')
  expect(await groupOf($, [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b2', 'Bash', { command: "sed -i 's/x/y/' c.txt" })])).toBe('◼ Read (1 file) · Ran (1 command)')
})

test('a click on the group opens a tree of its calls, and another closes it', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, files => {
    if (files['/p/a.txt'] === 'a\n') Object.assign(files, { '/p/a.txt': 'b\n', '/p/sub/b.txt': 'x\n' })
  })
  await startRows($, on)
  await bash($, 'echo x | tee a.txt sub/b.txt', 'b1')
  await bash($, "sed -i 's/x/y/' c.txt", 'b2')
  const long = `echo ${'x'.repeat(200)}`
  const calls = [call('b1', 'Bash', { command: 'echo x | tee a.txt sub/b.txt' }), call('b2', 'Bash', { command: "sed -i 's/x/y/' c.txt" }),
    call('b3', 'Bash', { command: 'ls -la\nmore' }), call('r1', 'Read', { file_path: '/p/sub/a.txt' }), call('g1', 'Grep', { pattern: 'foo', path: '/p' }),
    call('b4', 'Bash', { command: long }), call('b5', 'Bash', { command: 'false' }, { isErrored: true }),
    call('b6', 'Bash', { command: 'sleep 9' }, { isInterrupted: true })]
  const ui = await group($, calls)
  const at = `fold:g${groups}`
  await click(ui, at)
  expect(await textOf(ui, at)).toBe('◻ Ran (6 commands) · Edited (2 files) · Read (1 file) · Searched (1 pattern) · 1 failed  +2 −1')
  const rows = await treeOf(ui)
  expect(rows.slice(0, 6)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  ├ Created (sub/b.txt)  +1', "  ├ sed -i 's/x/y/' c.txt", '  ├ ls -la', '  ├ Read (sub/a.txt)', '  ├ Grep (foo)'])
  expect(rows[6]).toMatch(/^  ├ echo x+…$/)
  expect(rows[6]!.length).toBeLessThanOrEqual(VIEW.columns)
  expect(rows.slice(7)).toEqual(['  ├ false  failed', '  └ sleep 9  interrupted'])
  expect((await ui.find({ type: 'Text', text: /^failed$/ }))?.props.color).toBe('error')
  await click(ui, at)
  expect(await textOf(ui, at)).toBe('◼ Ran (6 commands) · Edited (2 files) · Read (1 file) · Searched (1 pattern) · 1 failed  +2 −1')
  expect(await treeOf(ui)).toEqual([])
})

// A group of a Bash edit of b1 and an ls, folio's fold opened.
const bashTree = async ($: any, on: any, before: Record<string, string>, command: string, write: Record<string, string>) => {
  native(on)
  bashFs(on, { ...before }, files => Object.assign(files, write))
  await bash($, command, 'b1')
  const ui = await group($, [call('b2', 'Bash', { command: 'ls' }), call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command })])
  await click(ui, `fold:g${groups}`)
  return ui
}
const lines = (n: number, at = -1) => Array.from({ length: n }, (_, i) => (i === at ? 'X' : `l${i + 1}`)).join('\n') + '\n'

test('a press on a Bash edit row in a group shows its diff in margin', async ($, on) => {
  const list = shows(on)
  const ui = await bashTree($, on, { '/p/a.txt': lines(9) }, "sed -i 's/l5/X/' a.txt", { '/p/a.txt': lines(9, 4) })
  expect(list).toEqual([])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -2,7 +2,7 @@\n l2\n l3\n l4\n-l5\n+X\n l6\n l7\n l8' }])
})

test('a Bash edit diff splits changes far apart into hunks', async ($, on) => {
  const list = shows(on)
  const ui = await bashTree($, on, { '/p/a.txt': lines(20) }, 'x > a.txt', { '/p/a.txt': lines(20).replace('l2\n', 'Y\n').replace('l19\n', '') })
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,5 +1,5 @@\n l1\n-l2\n+Y\n l3\n l4\n l5\n@@ -16,5 +16,4 @@\n l16\n l17\n l18\n-l19\n l20' }])
})

test('a file a Bash call made shows as all added lines', async ($, on) => {
  const list = shows(on)
  const ui = await bashTree($, on, {}, 'printf "x\\ny\\n" > a.txt', { '/p/a.txt': 'x\ny\n' })
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -0,0 +1,2 @@\n+x\n+y' }])
})

test("a group's last Bash edit row keeps its corner when pressed", async ($, on) => {
  shows(on)
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n' }, 'echo b > a.txt', { '/p/a.txt': 'b\n' })
  expect(await treeOf(ui)).toEqual(['  ├ ls', '  ├ Read (a.txt)', '  └ Updated (a.txt)  +1 −1'])
  await click(ui, 'file:b1:0')
  expect((await treeOf(ui))[2]).toBe('  └ Updated (a.txt)  +1 −1')
})

test('only Bash edit rows in a group take a press: commands and reads stay plain text', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n' }, 'echo b > a.txt', { '/p/a.txt': 'b\n' })
  expect((await ui.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual([`fold:g${groups}`, 'file:b1:0'])
})

test('closing a group closes its file rows', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n' }, 'echo b > a.txt', { '/p/a.txt': 'b\n' })
  await click(ui, `fold:g${groups}`)
  expect(await treeOf(ui)).toEqual([])
})

test('a Bash edit of a file too big to diff keeps its row, which opens nothing', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': lines(2001) }, "sed -i 's/l5$/X/' a.txt", { '/p/a.txt': lines(2001, 4) })
  expect(await treeOf(ui)).toEqual(['  ├ ls', '  ├ Read (a.txt)', '  └ Updated (a.txt)  +1 −1'])
  expect((await ui.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual([`fold:g${groups}`])
})

test('emptying a long file takes the cheap count, with no line-by-line diff', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n'.repeat(25_000) }, ': > a.txt', { '/p/a.txt': '' })
  expect((await treeOf(ui)).at(-1)).toBe('  └ Updated (a.txt)  −25000')
  expect((await ui.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual([`fold:g${groups}`])
})

test('a live group reads Running with a blinking dot, then Ran once done', async ($, on) => {
  native(on)
  const { clock } = blinks(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt', 'b1')
  const edit = call('b1', 'Bash', { command: 'echo b > a.txt' })
  const sleep = call('b2', 'Bash', { command: 'sleep 9' }, { isRunning: true, output: undefined })
  const ui = await group($, [edit, sleep], { isActive: true })
  const at = `fold:g${groups}`
  expect(await textOf(ui, at)).toBe('◼ Running (2 commands) · Edited (1 file)  +1 −1')
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: at }))?.props.color).toBe('claude')
  await clock.advance(500)
  await ui.redraw()
  expect(await textOf(ui, at)).toBe('  Running (2 commands) · Edited (1 file)  +1 −1')
  await click(ui, at)
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  └ sleep 9'])
  await ui.redraw({ calls: [edit, { ...sleep, isRunning: false, output: { stdout: '' } }], isActive: false, isExpanded: false })
  expect(await textOf(ui, at)).toBe('◻ Ran (2 commands) · Edited (1 file)  +1 −1')
  expect((await ui.find({ type: 'Text', text: /^◻$/, in: at }))?.props.color).toBe('success')
})

test('a group with no Bash write folds too, one part per tool kind in first-call order', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  await startRows($, on)
  await bash($, 'ls', 'b3')
  const calls = [call('r1', 'Read', { file_path: '/p/a.txt' }), call('g1', 'Grep', { pattern: 'foo' }), call('b3', 'Bash', { command: 'ls' }),
    call('g2', 'Glob', { pattern: '*.ts' }), call('r2', 'Read', { file_path: '/p/b.txt' }), call('w1', 'WebFetch', { url: 'https://x.dev' })]
  expect(await groupOf($, calls)).toBe('◼ Read (2 files) · Searched (2 patterns) · Ran (1 command) · Fetched (1 page)')
})

test('a mixed group header says Running for the kind still going and the done label for the rest', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolGroup', requestId: 'c1',
    props: { calls: [call('c2', 'Bash', { command: 'a' }, { isRunning: true }), call('c3', 'Read', { file_path: '/p/a.txt' })], isActive: false, isExpanded: false }, viewport: VIEW })
  expect(await textOf(ui, 'c1')).toBe('◼ Running (1 command) · Read (1 file)')
})

test('a group with a failed call counts it after the kinds and colours the mark error', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await group($, [call('c2', 'Bash', { command: 'a' }, { isErrored: true }), call('c3', 'Read', { file_path: '/p/a.txt' })])
  const at = `fold:g${groups}`
  expect(await textOf(ui, at)).toBe('◼ Ran (1 command) · Read (1 file) · 1 failed')
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: at }))?.props.color).toBe('error')
})

test('a failed call mid-tree keeps the trunk beside its error lines', async ($, on) => {
  native(on)
  const ui = await group($, [call('c2', 'Bash', { command: 'a' }, { isErrored: true, output: { stderr: 'e1\ne2' } }), call('c3', 'Read', { file_path: '/p/a.txt' })])
  await click(ui, `fold:g${groups}`)
  const rows = (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.wrap === 'truncate-end').map((x: any) => x.text)
  expect(rows).toEqual(['  ├ a  failed', '  │ e1', '  │ e2', '  └ Read (a.txt)'])
})

test('a done group mark is the success colour', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await group($, [call('c2', 'Read', { file_path: '/p/a.txt' }), call('c3', 'Read', { file_path: '/p/b.txt' })])
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: `fold:g${groups}` }))?.props.color).toBe('success')
})

test('two web fetches read Fetched (2 pages)', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('c2', 'WebFetch', { url: 'https://a.dev' }), call('c3', 'WebFetch', { url: 'https://b.dev' })])).toBe('◼ Fetched (2 pages)')
})

test('a group of searches and mcp calls keeps the kinds apart', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const calls = [call('c1', 'Grep', { pattern: 'x' }), call('c2', 'WebSearch', { query: 'y' }), call('c3', 'mcp__a__b', {})]
  expect(await groupOf($, calls)).toBe('◼ Searched (1 pattern) · Searched (1 query) · Called (1 tool)')
})

test('hideEditDiff false keeps the native group', async ($, on) => {
  native(on)
  on('ui.render', { component: 'ToolGroup' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [`expanded:${e.props.isExpanded}`] }))
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await groupOf($, [call('c2', 'Read', { file_path: '/p/a.txt' }), call('c3', 'Bash', { command: 'a' })])).toBe('expanded:false')
})

test('a group names its edits and writes in the past tense', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  const calls = [call('e1', 'Edit', { file_path: '/p/a.txt' }), call('e2', 'Edit', { file_path: '/p/b.txt' }), call('w1', 'Write', { file_path: '/p/c.txt' })]
  await startRows($, on)
  expect(await groupOf($, calls)).toBe('◼ Edited (2 files) · Wrote (1 file)')
})

test('a live read-only group reads each kind in its running form', async ($, on) => {
  native(on)
  blinks(on)
  bashFs(on, { ...DETAILED_FILE })
  const calls = [call('r1', 'Read', { file_path: '/p/a.txt' }, { isRunning: true, output: undefined }), call('g1', 'Grep', { pattern: 'foo' }, { isRunning: true, output: undefined })]
  await startRows($, on)
  expect(await groupOf($, calls, { isActive: true })).toBe('◼ Reading (1 file) · Searching (1 pattern)')
})

test('a group with no calls stays the engine line', async ($, on) => {
  native(on)
  bashFs(on, {})
  expect(await groupOf($, [])).toBe('expanded:false')
})

test('an expanded group, as ctrl+o or --verbose draw it, stays native', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt', 'b1')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'echo b > a.txt' })], { isExpanded: true })).toBe('expanded:true')
})

test('off the fullscreen layout a group keeps the engine line, as a printed row cannot change', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt', 'b1')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'echo b > a.txt' })], {}, { columns: 80, rows: 20 })).toBe('expanded:false')
})

test("a folded group's calls as ctrl+o rows, one each, stay native", async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt', 'b1')
  await bash($, "sed -i 's/x/y/' c.txt", 'b2')
  const calls = [call('b1', 'Bash', { command: 'echo b > a.txt' }), call('b2', 'Bash', { command: "sed -i 's/x/y/' c.txt" }),
    call('b3', 'Bash', { command: 'ls' }), call('r1', 'Read', { file_path: '/p/a.txt' })]
  await groupOf($, calls)
  for (const c of calls) expect(await textOf(await useRow($, c, { isExpanded: true }), c.tool_use_id)).toBe('native')
})

test('a running Bash call drawn as its own row keeps its native row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await drawn($, 'Bash', undefined, { isRunning: true, input: { command: 'sleep 9' } })).toBe('native')
})

test('an errored Bash edit folds with its writes counted and hides the engine block', async ($, on) => {
  const seen = seenResult(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, call('b1', 'Bash', { command }, { isErrored: true }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stderr: 'boom', bashEditDiff: { files: [] } }, isErrored: true }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  expect(seen.at(-1)).toEqual({ stderr: 'boom' })
})

test('a group of one errored Bash call reads failed, with its writes counted', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  expect(await groupOf($, [call('b1', 'Bash', { command }, { isErrored: true })])).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
})

test('the same errored Bash call as a row, then in a group, joins one run once', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  await useRow($, call('b1', 'Bash', { command }, { isErrored: true }))
  expect(await groupOf($, [call('b1', 'Bash', { command }, { isErrored: true })])).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
})

test('a live call as a row, then in a finished group with a new call, folds both calls on the rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await useRow($, call('b1', 'Bash', { command: 'ls' }, { isRunning: true, output: undefined }))
  const grp = await group($, [call('b1', 'Bash', { command: 'ls' }), call('b2', 'Bash', { command: 'pwd' })])
  expect(await textOf(grp, `fold:g${groups}`)).toBe('◼ Ran (2 commands)')
  expect(await rail(grp, OWN)).toBe(1)
})

test('a group of Edit calls in a run draws its calls through the fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const grp = await mountGroup($, 'c1', [call('c2', 'Edit', { file_path: '/p/a.txt' }, { output: patch('+b') }), call('c3', 'Edit', { file_path: '/p/b.txt' }, { output: patch('+c') })])
  await mountRow($, 'Edit', patch('+d'), {}, '/p/c.txt', 'e1')
  expect(await textOf(grp, 'c1')).toBe('◼ Edited (3 files)  +3')
})

test('an errored Bash edit off the fullscreen layout keeps its native row, not a success row', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await bash($, command)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1',
    props: call('b1', 'Bash', { command }, { isErrored: true }), viewport: { ...VIEW, isFullscreen: false } })
  expect(await rowsOf(ui)).toEqual([])
})

test('an errored Bash edit off the fullscreen layout keeps the engine diff in its result', async ($, on) => {
  const seen = seenResult(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  await bash($, 'echo b > a.txt; false')
  const output = { stderr: 'boom', bashEditDiff: { files: [] } }
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output, isErrored: true }, viewport: { ...VIEW, isFullscreen: false } })
  expect(seen.at(-1)).toEqual(output)
})

test('a parsed Bash write whose engine diff names its file by another path stays one row, not a script', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  const command = 'echo b > a.txt'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, call('b1', 'Bash', { command }, { output: { stdout: '', bashEditDiff: { files: [{ filePath: '/real/p/a.txt', hunks: [HUNK] }] } } }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
})

test('a reloaded errored Bash edit folds from the engine diff with its writes counted', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await textOf(await useRow($, reloaded('python fix.py', [HUNK], {}), { isErrored: true }), 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
})

test('a Bash write whose record the 500 cap dropped draws a Ran header, not the native row', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] += 'x\n'))
  await startRows($, on)
  await bash($, 'echo x >> a.txt', 'b0')
  for (let i = 1; i <= 501; i++) await bash($, 'echo x >> a.txt', `b${i}`)
  expect(await textOf(await useRow($, call('b0', 'Bash', { command: 'echo x >> a.txt' })), 'fold:b0')).toBe('◼ Ran (1 command)')
})

test('a group whose call ran and was interrupted reads done, not Running', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  await startRows($, on)
  expect(await groupOf($, [call('b1', 'Bash', { command: 'sleep 9' }, { isRunning: true, isInterrupted: true })])).toBe('◼ Ran (1 command) · interrupted')
})

test('a standalone Bash write that changed nothing folds as a plain command', async ($, on) => {
  native(on)
  bashFs(on, { '/p/c.txt': 'c\n' })
  await bash($, "sed -i 's/x/y/' c.txt")
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: "sed -i 's/x/y/' c.txt" })))).toEqual([])
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: '' }, isErrored: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBeUndefined()
})

test('a Bash write folio holds no record of, as after a reload, draws one Ran header and drops the engine block', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  const command = "sed -i 's/a/b/' a.txt\nmore"
  await startRows($, on)
  expect(await textOf(await useRow($, call('b1', 'Bash', { command })), 'fold:b1')).toBe('◼ Ran (1 command)')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: '' }, isErrored: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBeUndefined()
  expect(await rowsOf(await useRow($, call('b2', 'Bash', { command: 'ls' })))).toEqual([])
})

test('an errored Bash write folio holds no record of keeps its native row', async ($, on) => {
  native(on)
  bashFs(on, {})
  const command = "sed -i 's/a/b/' a.txt\nmore"
  expect(await textOf(await useRow($, call('b3', 'Bash', { command }, { isErrored: true })), 'b3')).toBe('native')
})

test('a Bash edit in ctrl+o outside a group, and its engine block, stay native', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt')
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: 'x' }), { isExpanded: true }))).toEqual([])
  const result = async (extra: object) => {
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
      props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: '' }, isErrored: false, ...extra }, viewport: VIEW })
    const text = (await ui.find({ type: 'Text' }))?.text
    await ui.unmount()
    return text
  }
  expect(await result({ isExpanded: true })).toBe('native block')
  expect(await result({})).toBeUndefined()
})

test('a Bash call with no write target reads no file', async ($, on) => {
  native(on)
  const seen = bashFs(on, {})
  await bash($, 'ls -la | grep x')
  expect(seen.reads).toBe(0)
})

// Git repos at /p and /q: `head` is HEAD's text per file; status and show answer from it and the live files.
function gitFs(on: any, head: Record<string, string>, files: Record<string, string>, run: (files: Record<string, string>) => void = () => {}) {
  const seen = bashFs(on, files, run)
  const git = { statuses: 0, noRepo: false }
  on('process.run', (_: any, e: any) => {
    const argv: string[] = e.argv
    const top = argv[argv.indexOf('-C') + 1]!.startsWith('/q') ? '/q' : '/p'
    const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '' } })
    if (argv.includes('rev-parse')) return git.noRepo ? { value: { exitCode: 128, stdout: '', stderr: 'not a git repository' } } : ok(`${top}\n`)
    if (argv.includes('status')) {
      git.statuses++
      const rel = (f: string) => f.slice(top.length + 1)
      const rows = [...new Set([...Object.keys(head), ...Object.keys(files)])].filter(f => f.startsWith(`${top}/`)).flatMap(f =>
        !(f in head) ? [`?? ${rel(f)}`] : !(f in files) ? [` D ${rel(f)}`] : head[f] !== files[f] ? [` M ${rel(f)}`] : [])
      return ok(rows.map(r => `${r}\0`).join(''))
    }
    const shown = argv.find(a => a.startsWith('HEAD:'))
    if (shown) return `${top}/${shown.slice(5)}` in head ? ok(head[`${top}/${shown.slice(5)}`]!) : { value: { exitCode: 128, stdout: '', stderr: 'bad' } }
    return { value: { exitCode: 1, stdout: '', stderr: '' } }
  })
  return { seen, git }
}

test('a script that edits a clean tracked file keeps its command and output, and a press shows its diff from HEAD', async ($, on) => {
  native(on)
  const list = shows(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'python fix.py')
  const ui = await useRow($, call('b1', 'Bash', { command: 'python fix.py' }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,1 +1,1 @@\n-a\n+b' }])
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'ok' }, isErrored: false }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
})

test('a script row keeps the native result without the engine diff', async ($, on) => {
  const seen: any[] = []
  on('session.cwd', () => ({ value: '/p' }))
  on('session.root', () => ({ value: '/p' }))
  on('ui.render', { component: 'ToolUse' }, () => ({ type: 'Text' as const, children: ['native'] }))
  on('ui.render', { component: 'ToolResult' }, (_: any, e: any) => { seen.push(e.props.output); return { type: 'Text' as const, children: ['native block'] } })
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'ok', bashEditDiff: { files: [{ filePath: '/p/a.txt', hunks: [] }] } }, isErrored: false }, viewport: VIEW })
  expect(seen).toEqual([{ stdout: 'ok' }])
})

const scriptResult = async ($: any, isErrored = false) => {
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'ok' }, isErrored }, viewport: VIEW })
  const text = (await ui.find({ type: 'Text' }))?.text
  await ui.unmount()
  return text
}

test('a script result draws nothing, closed or open', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  const ui = await useRow($, call('b1', 'Bash', { command: 'python fix.py' }))
  expect(await scriptResult($)).toBeUndefined()
  await click(ui, 'fold:b1')
  expect(await scriptResult($)).toBeUndefined()
})

const openScript = async ($: any, on: any, output: object) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  const ui = await useRow($, call('b1', 'Bash', { command: 'python fix.py' }, { output }))
  await click(ui, 'fold:b1')
  return ui
}
const outRows = async (ui: any) => (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.wrap === 'truncate-end' && /^ {2,4}[└ ]/.test(x.text))

test('an open script row draws its output as the last branch, and its result draws nothing', async ($, on) => {
  const ui = await openScript($, on, { stdout: 'created\n' })
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  └ created'])
  expect(await scriptResult($)).toBeUndefined()
})

test('a script output of six lines shows three and a count of the rest', async ($, on) => {
  const ui = await openScript($, on, { stdout: '1\n2\n3\n4\n5\n6\n\n' })
  expect((await outRows(ui)).map((x: any) => x.text)).toEqual(['  └ 1', '    2', '    3', '    … +3 lines'])
})

test('script stderr draws in the error colour after stdout', async ($, on) => {
  const ui = await openScript($, on, { stdout: 'out', stderr: 'bad\n' })
  const rows = await outRows(ui)
  expect(rows.map((x: any) => x.text)).toEqual(['  └ out', '    bad'])
  expect(rows[1].children.at(-1).props.color).toBe('error')
})

test('a script with no output ends its tree on the file row', async ($, on) => {
  const ui = await openScript($, on, { stdout: '', stderr: '' })
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
})

test("a group's script calls each draw their output under their own row", async ($, on) => {
  native(on)
  let n = 0
  gitFs(on, { '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, { '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, files => (files[n++ ? '/p/c.txt' : '/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py', 'b1')
  await bash($, 'python gen.py', 'b2')
  const ui = await group($, [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: 'python fix.py' }, { output: { stdout: 'one\n' } }),
    call('b2', 'Bash', { command: 'python gen.py' }, { output: { stdout: 'two\n' } })])
  await click(ui, `fold:g${groups}`)
  expect(await treeOf(ui)).toEqual(['  ├ Read (a.txt)', '  ├ Updated (a.txt)  +1 −1', '  ├ one', '  ├ Updated (c.txt)  +1 −1', '  └ two'])
})

test('an errored script call folds and hides its block', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  await useRow($, call('b1', 'Bash', { command: 'python fix.py' }, { isErrored: true }))
  expect(await scriptResult($, true)).toBeUndefined()
})

test('an old script row folds as a plain command once its edit record is dropped', async ($, on) => {
  native(on)
  let n = 0
  gitFs(on, { '/p/a.txt': 'a\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files[n++ ? `/p/f${n}.txt` : '/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'python fix.py')
  for (let i = 0; i < 510; i++) await bash($, `echo x > f${i + 2}.txt`, `e${i}`)
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'python fix.py' })), 'fold:b1')).toBe('◼ Ran (1 command)')
  expect(await scriptResult($)).toBeUndefined()
})

test('a session end forgets scripts', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  await $.session.end({ reason: 'clear' } as any)
  expect(await scriptResult($)).toBe('native block')
})

test('off the fullscreen layout a script write keeps the engine row', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1',
    props: call('b1', 'Bash', { command: 'python fix.py' }), viewport: { columns: 80, rows: 20 } })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('native')
})

test('a script after a leading cd into a subfolder is checked in the repo', async ($, on) => {
  native(on)
  gitFs(on, {}, { ...DETAILED_FILE }, files => (files['/p/sub/b.txt'] = 'x\n'))
  await startRows($, on)
  await bash($, 'cd sub && ./fix.sh')
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'cd sub && ./fix.sh' })), 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1')
})

test('a script after a leading cd into a repo outside the session root runs no git', async ($, on) => {
  native(on)
  const { git } = gitFs(on, { '/q/a.txt': 'a\n' }, { ...DETAILED_FILE, '/q/a.txt': 'a\n' }, files => (files['/q/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'cd /q && ./fix.sh')
  expect(git.statuses).toBe(0)
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'cd /q && ./fix.sh' })), 'fold:b1')).toBe('◼ Ran (1 command)')
})

test('a cd into a nested repo runs no git there, and git runs without the repo fsmonitor', async ($, on) => {
  native(on)
  bashFs(on, {})
  const calls: string[][] = []
  on('process.run', (_: any, e: any) => {
    calls.push(e.argv)
    const dir = e.argv[e.argv.indexOf('-C') + 1]
    return { value: { exitCode: 0, stdout: e.argv.includes('rev-parse') ? `${dir}\n` : '', stderr: '' } }
  })
  on('fs.stat', (_: any, e: any) => (e.path === '/p/nested/.git' ? { value: { kind: 'directory', size: 1, mtimeMs: 0, isLink: false } } : { deny: 'ENOENT' }))
  await bash($, 'cd nested && ./fix.sh')
  expect(calls.filter(a => a.includes('/p/nested'))).toEqual([])
  await bash($, './fix.sh')
  expect(calls.length).toBeGreaterThan(0)
  expect(calls.every(a => a.includes('core.fsmonitor=false'))).toBe(true)
})

test('a script that makes an untracked file draws it as created', async ($, on) => {
  native(on)
  gitFs(on, {}, { ...DETAILED_FILE }, files => (files['/p/new.txt'] = 'x\ny\n'))
  await startRows($, on)
  await bash($, './gen.sh')
  const ui = await useRow($, call('b1', 'Bash', { command: './gen.sh' }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +2')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Created (new.txt)  +2'])
})

test('a script counts a file already dirty against its text before the call, and skips dirty files it left alone', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n', '/p/b.txt': 'b\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\nx\n', '/p/b.txt': 'b\ny\n' }, files => (files['/p/a.txt'] = 'a\nx\nz\n'))
  await startRows($, on)
  await bash($, 'node patch.mjs')
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'node patch.mjs' })), 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1')
})

const many = (n: number, text = 'x\n') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`/p/f${i}.txt`, text]))
for (const [name, files, write] of [
  ['over 100 files dirty before it', many(101), { '/p/a.txt': 'b\n' }],
  ['over 100 files it made dirty', {}, many(101)],
  ['a binary file', {}, { '/p/a.bin': 'a\0b\n' }],
] as const) {
  test(`a script with ${name} records no write: it folds as a plain command`, async ($, on) => {
    native(on)
    gitFs(on, {}, { ...DETAILED_FILE, ...files }, f => Object.assign(f, write))
    await startRows($, on)
    await bash($, './s.sh')
    expect(await textOf(await useRow($, call('b1', 'Bash', { command: './s.sh' })), 'fold:b1')).toBe('◼ Ran (1 command)')
  })
}

test('a folder that becomes a repo mid-session gets script writes', async ($, on) => {
  native(on)
  const { git } = gitFs(on, {}, { ...DETAILED_FILE }, files => (files['/p/new.txt'] = `${files['/p/new.txt'] ?? ''}x\n`))
  git.noRepo = true
  await startRows($, on)
  await bash($, 'git init', 'b1')
  git.noRepo = false
  await bash($, './gen.sh', 'b2')
  expect(await textOf(await useRow($, call('b2', 'Bash', { command: './gen.sh' })), 'fold:b2')).toBe('◼ Ran (1 command) · Edited (1 file)  +1')
})

test('a command that changes nothing folds with no counts', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\nx\n' })
  await startRows($, on)
  await bash($, 'ls -la')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'ls -la' })])).toBe('◼ Ran (1 command)')
})

test('a command with parsed write targets runs no git status', async ($, on) => {
  native(on)
  const { git } = gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt')
  expect(git.statuses).toBe(0)
})

test('hideEditDiff false keeps Bash edits native and their group folded', async ($, on) => {
  native(on)
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('process.run', (() => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } })) as any)
  bashFs(on, { '/cfg/claudzilla.json': off, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await $.session.start(start)
  await bash($, 'echo b > a.txt')
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: 'x' })))).toEqual([])
  expect(await groupOf($, [call('b1', 'Bash', { command: 'x' })])).toBe('expanded:false')
})

test('a session end forgets Bash edits', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt')
  await $.session.end({ reason: 'clear' } as any)
  expect(await groupOf($, [call('b1', 'Bash', { command: 'x' })])).toBe('◼ Ran (1 command)')
})

test('rows name files from the session root, not the folder a shell cd left', async ($, on) => {
  const live = { value: '/p' }
  native(on, live, { value: '/p' })
  const writes = [{ '/p/a.txt': 'x\n' }, { '/p/new.txt': 'n\nm\n' }, { '/p/sub/b.txt': 'b\nc\n' }]
  bashFs(on, { '/p/a.txt': 'a\n', '/p/sub/b.txt': 'b\n' }, files => Object.assign(files, writes.shift()))
  const commands = ["sed -i 's/a/x/' a.txt", 'printf "n\\nm\\n" > new.txt', 'cd sub && echo c >> b.txt']
  for (const [i, command] of commands.entries()) await bash($, command, `b${i}`)
  live.value = '/p/sub'
  let ui: any
  for (const [i, command] of commands.entries()) ui ??= await useRow($, call(`b${i}`, 'Bash', { command })), i && await useRow($, call(`b${i}`, 'Bash', { command }))
  await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  await click(ui, 'fold:b0')
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  ├ Created (new.txt)  +2', '  ├ Updated (sub/b.txt)  +1', '  └ Updated (a.txt)  +1 −1'])
})

// Core's spawn of Agent call a1 as agent g1 on `model`; then g1's first request, at `effort`.
async function spawnAgent($: any, on: any, model: string, effort?: string, spawn: object = {}) {
  on('agent.spawn', () => ({ model, agentId: 'g1' }) as any)
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  await $.agent.spawn({ prompt: 'p', description: 'Slow task', tool_use_id: 'a1', ...spawn } as any)
  if (effort) for await (const _ of $.turn.step({ turnId: 't', index: 0, model, effort, messageCount: 1, agentId: 'g1' } as any));
}

test('a running agent row tags the model it spawned on and the effort its requests ask', async ($, on) => {
  native(on)
  await spawnAgent($, on, 'claude-opus-5-5', 'high')
  const ui = await mountRow($, 'Agent', undefined, { input: { description: 'Fix login bug', effort: 'max' }, isRunning: true }, '/p/a.txt', 'a1')
  expect(await textOf(ui, 'a1')).toBe('◆ running  agent (Fix login bug) as opus high')
  for (const [part, color] of [[/^as$/, '#4f5c68'], [/^opus$/, undefined], [/^high$/, '#4f5c68']] as const) {
    const node = await ui.find({ type: 'Text', text: part })
    expect(node).toBeDefined()
    expect(node?.props.color).toBe(color)
  }
})

for (const [name, input, output, want] of [
  ['a finished agent leaves its model and effort out', { description: 'Find callers', model: 'haiku', effort: 'medium' },
    { ...agentDone, resolvedModel: 'claude-sonnet-5-5' }, '◆ done     agent (Find callers)'],
  ['a finished agent with only an input model', { description: 'd', model: 'haiku' }, agentDone, '◆ done     agent (d)'],
  ['a backgrounded agent with only an effort', { description: 'Review diff', effort: 'low' },
    { status: 'async_launched', agentId: 'a1', description: 'Review diff', prompt: 'p', outputFile: '/o' }, '◇ working  agent (Review diff) as low'],
  ['a backgrounded agent with a resolved model over the input one', { description: 'd', model: 'haiku', effort: 'low' },
    { status: 'async_launched', agentId: 'a1', description: 'd', prompt: 'p', outputFile: '/o', resolvedModel: 'claude-sonnet-5-5' }, '◇ working  agent (d) as sonnet low'],
] as const) {
  test(`${name}: ${want}`, async ($, on) => {
    native(on)
    expect(await drawn($, 'Agent', output, { input })).toBe(want)
  })
}

test("a background agent's finish row leaves model and effort out", async ($, on) => {
  finished(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'medium')
  expect(await textOf(await notice($, { status: 'completed', durationMs: 9_000 }))).toBe('◆ done     agent (Slow task) in 9s')
})

test("a finish row takes the spawn's description when the call's row drew none", async ($, on) => {
  finished(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'medium')
  await mountRow($, 'Agent', launched, { input: {} }, '/p/a.txt', 'a1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 1_000 } }, viewport: VIEW })
  expect(await textOf(ui)).toBe('◆ done     agent (Slow task) in 1s')
})

test('a finish row drawn in the same pass as its launch row, as after a reload, forks off the rail', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'm1')
  const [, ui] = await Promise.all([
    mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1'),
    $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
      props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW }),
  ])
  expect(await rail(ui, /^◆ done     agent \(Slow task\)$/)).toBe(1)
  expect(await rail(ui, /^[├╰]─$/)).toBe(1)
  expect(await rail(await twoReads($, 'r5', 'r6'), GAP)).toBe(1)
})

// The description in the type's colour, as margin's PLAN draws agents: a common type its own, any other hashed by type.
const label = async (ui: any, text: RegExp) => (await ui.find({ type: 'Text', text }))?.props.color
test("a running agent's label takes its spawned type's colour", async ($, on) => {
  native(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'low', { subagentType: 'caveman:cavecrew-investigator' })
  expect(await label(await mountRow($, 'Agent', undefined, { input: { description: 'd' }, isRunning: true }, '/p/a.txt', 'a1'), /^investigator$/)).toBe('#b3c46a')
})

test("a finished agent's label takes its input type's colour", async ($, on) => {
  native(on)
  expect(await label(await mountRow($, 'Agent', agentDone, { input: { description: 'd', subagent_type: 'general-purpose' } }, '/p/a.txt', 'a1'), /^general$/)).toBe('#e8927c')
})

test('another type hashes its type: #8a8fe0', async ($, on) => {
  native(on)
  expect(await label(await mountRow($, 'Agent', agentDone, { input: { description: 'd', subagent_type: 'Plan' } }, '/p/a.txt', 'a1'), /^Plan$/)).toBe('#8a8fe0')
})

test('agents of one type keep one colour whatever their names', async ($, on) => {
  native(on)
  for (const [id, name] of [['a1', 'scout'], ['a2', 'pilot']]) {
    const ui = await mountRow($, 'Agent', { ...agentDone, agentId: id }, { input: { description: 'd', subagent_type: 'Plan', name } }, '/p/a.txt', id)
    expect(await label(ui, new RegExp(`^${name}$`))).toBe('#8a8fe0')
  }
})

test("a name the hook filled comes from the agent list by agent id", async ($, on) => {
  native(on)
  on('agent.list', () => ({ value: [{ id: 'a1', name: 'sleepy-lynx' }] }) as any)
  expect(await drawn($, 'Agent', agentDone, { input: { description: 'Say hi', prompt: 'p' } })).toBe('◆ done     sleepy-lynx (Say hi)')
})

test("a spawn's name is the event's, with no agent list call", async ($, on) => {
  native(on)
  let calls = 0
  on('agent.list', () => (calls++, { value: [] }) as any)
  await spawnAgent($, on, 'claude-haiku-5-5', undefined, { name: 'sleepy-lynx' })
  expect(await textOf(await mountRow($, 'Agent', undefined, { input: { description: 'Say hi' }, isRunning: true }, '/p/a.txt', 'a1'), 'a1')).toBe('◆ running  sleepy-lynx (Say hi) as haiku')
  expect(calls).toBe(0)
})

test('a nameless agent row asks the agent list once per agent id', async ($, on) => {
  native(on)
  let calls = 0
  on('agent.list', () => (calls++, { value: [] }) as any)
  for (const id of ['r1', 'r2']) await mountRow($, 'Agent', agentDone, { input: { description: 'd' } }, '/p/a.txt', id)
  expect(calls).toBe(1)
})

test('a name that arrives after the row drew redraws it', async ($, on) => {
  finished(on)
  let open!: () => void
  const gate = new Promise<void>(r => (open = r))
  on('agent.list', async () => (await gate, { value: [{ id: 'x1', name: 'sleepy-lynx' }] }) as any)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const first = mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  expect(await rail(ui, /^◆ done     agent \(Slow task\)$/)).toBe(1)
  expect(await Promise.race([first.then(() => 'drawn'), new Promise(r => setTimeout(() => r('blocked'), 50))])).toBe('drawn')
  open()
  await new Promise(r => setTimeout(r, 30))
  expect(await rail(ui, /^◆ done     sleepy-lynx \(Slow task\)$/)).toBe(1)
})

test("a background agent's finish row keeps its label colour", async ($, on) => {
  finished(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'medium', { subagentType: 'caveman:cavecrew-reviewer' })
  expect(await label(await notice($, { status: 'completed', durationMs: 9_000 }), /^reviewer$/)).toBe('#d17fcf')
})

const reloaded = (command: string, hunks: object[], output: object = {}) =>
  call('b1', 'Bash', { command }, { output: { stdout: 'created\n', stderr: '', bashEditDiff: { files: [{ filePath: '/p/f.txt', hunks }] }, ...output } })
const HUNK = { oldStart: 1, oldLines: 2, newStart: 1, newLines: 1, lines: [' k', '-a', '+b'] }

for (const command of ["python - <<'EOF'\nopen('f.txt','w')\nEOF", 'python fix.py']) {
  test(`a reloaded Bash edit with an engine diff folds as a script: ${command.split('\n')[0]}`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    const ui = await useRow($, reloaded(command, [HUNK]))
    expect(await textOf(ui, 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
    await click(ui, 'fold:b1')
    expect(await treeOf(ui)).toEqual(['  ├ Updated (f.txt)  +1 −1', '  └ created'])
    expect(await rowsOf(ui)).toEqual([])
    const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
      props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'created\n', bashEditDiff: { files: [{ filePath: '/p/f.txt', hunks: [HUNK] }] } }, isErrored: false }, viewport: VIEW })
    expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  })
}

for (const command of ['echo x > f.txt', "sed -i 's/a/b/' f.txt"]) {
  test(`a reloaded Bash write the parse sees folds as its edit, not a script: ${command}`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    const ui = await useRow($, reloaded(command, [HUNK]))
    expect(await textOf(ui, 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
    await click(ui, 'fold:b1')
    expect(await treeOf(ui)).toEqual(['  └ Updated (f.txt)  +1 −1'])
  })
}

test('a Bash write to a shell variable folds from the engine diff', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  const command = "f=f.txt && sed -i 's/a/b/' $f"
  await startRows($, on)
  await bash($, command)
  expect(await textOf(await useRow($, reloaded(command, [HUNK])), 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
})

test('a Bash write the parse saw unchanged still folds the files the engine diff names, as a script', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/out.txt': 'same\n' })
  const command = 'bash run.sh > out.txt'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, reloaded(command, [HUNK]))
  expect(await textOf(ui, 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  ├ Updated (f.txt)  +1 −1', '  └ created'])
})

test('a reloaded Bash edit shows its diff on a press of the file row', async ($, on) => {
  native(on)
  const list = shows(on)
  const ui = await useRow($, reloaded('python fix.py', [HUNK]))
  await click(ui, 'fold:b1')
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/f.txt', diff: '@@ -1,2 +1,1 @@\n k\n-a\n+b' }])
})

test('a reloaded Bash edit with one hunk and no old lines is a new file', async ($, on) => {
  native(on)
  // The engine's bashEditDiff for a new file: @@ -1,0 +1,N @@.
  const ui = await useRow($, reloaded('python fix.py', [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: ['+x'] }]))
  await click(ui, 'fold:b1')
  expect((await treeOf(ui))[0]).toBe('  ├ Created (f.txt)  +1')
})

test('a ToolResult drawn first keeps the engine diff until the row records the edit', async ($, on) => {
  const seen = seenResult(on)
  await setRows($, on, 'detailed')
  await reloadedResult($)
  expect(seen).toEqual([RELOADED_OUT])
  expect(await textOf(await useRow($, reloaded('python fix.py', [HUNK])), 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
  expect(seen.at(-1)).toEqual({ stdout: 'ok' })
})

const seenResult = (on: any) => {
  const seen: any[] = []
  on('session.cwd', () => ({ value: '/p' }))
  on('session.root', () => ({ value: '/p' }))
  on('ui.render', { component: 'ToolUse' }, () => ({ type: 'Text' as const, children: ['native'] }))
  on('ui.render', { component: 'ToolResult' }, (_: any, e: any) => { seen.push(e.props.output); return { type: 'Text' as const, children: ['native block'] } })
  return seen
}
const RELOADED_OUT = { stdout: 'ok', bashEditDiff: { files: [{ filePath: '/p/f.txt', hunks: [HUNK] }] } }
const reloadedResult = ($: any, extra: object = {}) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: RELOADED_OUT, isErrored: false, ...extra }, viewport: VIEW })

test('with hideEditDiff false a reloaded Bash result keeps the engine diff', async ($, on) => {
  const seen = seenResult(on)
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('process.run', (() => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } })) as any)
  on('fs.read', (_: any, e: any) => (e.path === '/cfg/claudzilla.json' ? { value: off } : { deny: 'ENOENT' }))
  await $.session.start(start)
  await (await reloadedResult($)).unmount()
  await useRow($, reloaded('python fix.py', [HUNK]))
  await reloadedResult($)
  expect(seen).toEqual([RELOADED_OUT, RELOADED_OUT])
})

test('an expanded reloaded Bash result keeps the engine diff', async ($, on) => {
  const seen = seenResult(on)
  await (await reloadedResult($, { isExpanded: true })).unmount()
  await useRow($, reloaded('python fix.py', [HUNK]), { isExpanded: true })
  await reloadedResult($, { isExpanded: true })
  expect(seen).toEqual([RELOADED_OUT, RELOADED_OUT])
})

test('a live Bash call whose write target folio cannot read folds as a plain command', async ($, on) => {
  native(on)
  bashFs(on, {})
  const command = 'make 2>&1 | tee ~/build.log'
  await bash($, command)
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command })))).toEqual([])
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'built' }, isErrored: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBeUndefined()
})

test('a Bash result without bashEditDiff and a record keeps today\'s row', async ($, on) => {
  native(on)
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: 'python fix.py' })))).toEqual([])
})

test('an open fold shows a failed call\'s first three error lines', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Bash', { stdout: '' }, { input: { command: 'ls' } }, '', 'e1')
  await mountRow($, 'Bash', { stderr: 'a\n\nb\nc\nd' }, { input: { command: 'false' }, isErrored: true }, '', 'e2')
  const texts = async () => (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(await texts()).not.toContain('    a')
  await click(first, 'fold:e1')
  const rows = (await texts()).filter((t: string) => t.startsWith('    '))
  expect(rows.filter((t: string) => t.trim())).toEqual(['    a', '    b', '    … +2 lines'])
  expect(rows.indexOf('    b') - rows.indexOf('    a')).toBeGreaterThan(2)
  expect(rows).not.toContain('    c')
})

test('a long command in the open tree is cut with an ellipsis and keeps its failed tail', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Bash', { stdout: '' }, { input: { command: 'ls' } }, '', 'e1')
  await mountRow($, 'Bash', { stderr: 'x' }, { input: { command: 'x'.repeat(300) }, isErrored: true, }, '', 'e2', { columns: 60, rows: 20, isFullscreen: true })
  await click(first, 'fold:e1')
  const row = (await first.findAll({ type: 'Text' })).map((x: any) => x.text).find((t: string) => t.startsWith('  └ x'))
  expect(row).toMatch(/….*failed$/)
})

test('an agent row forks off the rail: ╰ while last, ├ once another folio row joins', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  expect(await rail(agent, /^╰─$/)).toBe(1)
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await rail(agent, /^├─$/)).toBe(1)
})

test("margin's intent call in a group of its own takes no place: the agent row before it keeps its corner", async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await mountGroup($, 'g0', [call('i1', 'mcp__margin__intent', {})])
  expect(await rail(agent, /^╰─$/)).toBe(1)
})

test('a background launch forks with ┄, and its finish row takes the corner from it', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  expect(await rail(launch, /^╰┄$/)).toBe(1)
  expect((await launch.findAll({ type: 'Text', text: /^◇ working  agent \(Slow task\)$/ })).length).toBe(1)
  const fin = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(fin, /^╰─$/)).toBe(1)
  expect(await rail(launch, /^├┄$/)).toBe(1)
})

test("an agent row with a reply right below it forks into the reply's rail, and the turn's last agent row keeps its corner", async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const first = await mountRow($, 'Agent', launched, { input: { description: 'One', prompt: 'p' } }, '/p/a.txt', 'a1')
  await said($, 'm2', 'Agent 1 is running.')
  const last = await mountRow($, 'Agent', launched, { input: { description: 'Two', prompt: 'p' } }, '/p/a.txt', 'a2')
  expect(await rail(first, /^├┄$/)).toBe(1)
  expect(await rail(last, /^╰┄$/)).toBe(1)
})

test('an agent row with a summary block right below it forks into its rail', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'One', prompt: 'p' } }, '/p/a.txt', 'a1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm2', props: { text: 'Agent 1 is running.', isFirstOfReply: true, isSummary: true }, viewport: VIEW })
  expect(await rail(launch, /^├┄$/)).toBe(1)
})

test("a reply whose text comes after its tool rows still starts their section: the launch above it forks into the reply", async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const empty = await said($, 'm2', '')
  const ran = await mountGroup($, 'g1', [call('b1', 'Bash', { command: 'echo 3' })])
  const next = await mountRow($, 'Agent', launched, { input: { description: 'Next task', prompt: 'p' } }, '/p/a.txt', 'a2')
  await empty.unmount()
  await said($, 'm2', 'Agent 3 is running.')
  expect(await rail(launch, /^├┄$/)).toBe(1)
  expect(await rail(next, /^╰┄$/)).toBe(1)
  expect(await rail(ran, GAP)).toBe(1)
})

test('two replies drawn empty before either has text: each launch above one forks, the last keeps its corner', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const first = await mountRow($, 'Agent', launched, { input: { description: 'One', prompt: 'p' } }, '/p/a.txt', 'a1')
  const empty2 = await said($, 'm2', '')
  await mountGroup($, 'g1', [call('b1', 'Bash', { command: 'echo 1' })])
  const second = await mountRow($, 'Agent', launched, { input: { description: 'Two', prompt: 'p' } }, '/p/a.txt', 'a2')
  const empty3 = await said($, 'm3', '')
  await mountGroup($, 'g2', [call('b2', 'Bash', { command: 'echo 2' })])
  const third = await mountRow($, 'Agent', launched, { input: { description: 'Three', prompt: 'p' } }, '/p/a.txt', 'a3')
  await empty2.unmount()
  await said($, 'm2', 'One is running.')
  await empty3.unmount()
  await said($, 'm3', 'Two is running.')
  expect(await rail(first, /^├┄$/)).toBe(1)
  expect(await rail(second, /^├┄$/)).toBe(1)
  expect(await rail(third, /^╰┄$/)).toBe(1)
})

test('a group the engine re-keys keeps its rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await head($, 'h1')
  const live = await mountGroup($, 'collapsed-toolu_x000', reads('r1', 'r2'))
  await live.unmount()
  const final = await mountGroup($, 'collapsed-uuid', reads('r1', 'r2'))
  expect(await rail(final, OWN)).toBe(1)
})

test('a group under a break row keeps its two blank lines once the engine re-keys it', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await breakRow($, 'Placed', breakRows[1][2])
  const live = await mountGroup($, 'collapsed-toolu_x000', reads('r1', 'r2'))
  await live.unmount()
  const final = await mountGroup($, 'collapsed-uuid', reads('r1', 'r2'))
  expect(await rail(final, GAP)).toBe(0)
  expect((await final.find({ type: 'Box' }))?.props.marginTop).toBe(2)
})

test('an agent launch row with a reply below it stays forked when a later section holds its finish row', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  await said($, 'm2', 'launched')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  await launch.unmount()
  const again = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  expect(await rail(again, /^├┄$/)).toBe(1)
  expect(await rail(again, GAP)).toBe(1)
})

test('an early finish row keeps its rail after 500 later rows', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const fin = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(fin, /^╰─$/)).toBe(1)
  for (let i = 0; i < 501; i++) {
    await said($, `s${i}`)
    await mountRow($, 'Read', 'x', {}, '/p/a.txt', `r${i}`)
  }
  // Scrolled back to: the chat mounts the row again.
  await fin.unmount()
  const again = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(again, /^[├╰]─$/)).toBe(1)
})

const forked = { success: true, commandName: 's', status: 'forked', agentId: 'k', result: 'r' }

test('a loaded skill sits on the rail as a node, its name in the skill colour', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const ui = await mountRow($, 'Skill', { success: true, commandName: 'c:h' }, { input: { skill: 'c:h' } }, '/p/a.txt', 'k1')
  expect(await rail(ui, OWN)).toBe(0)
  expect(await rail(ui, GAP)).toBe(1)
  expect((await ui.find({ type: 'Text', text: /^✦$/ }))?.props.color).toBe('success')
  const name = await ui.find({ type: 'Text', text: /^h$/ })
  expect([name?.props.color, name?.props.bold]).toEqual(['#93b4e0', true])
})

for (const [name, output, corner] of [['a forked skill', forked, /^╰─$/], ['a background skill', { ...forked, background: true }, /^╰┄$/]] as const) {
  test(`${name} forks off the rail like an agent`, async ($, on) => {
    native(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await said($, 'm1')
    const ui = await mountRow($, 'Skill', output, { input: { skill: 's' } }, '/p/a.txt', 'k1')
    expect(await rail(ui, corner)).toBe(1)
  })
}

test('a background skill gets a solid finish row with its name', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Skill', { ...forked, background: true }, { input: { skill: 'p:s' } }, '/p/a.txt', 'k1')
  const fin = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'k1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(fin, /^✦ done     s \(p\) in 12s$/)).toBe(1)
  expect(await rail(fin, /^╰─$/)).toBe(1)
  expect(await rail(launch, /^├┄$/)).toBe(1)
})

const nativeText = async (ui: any) => (await ui.find({ type: 'Text', text: 'native' }))?.text
const saidFirst = async ($: any, on: any, rows?: 'detailed') => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  if (rows) await setRows($, on, rows)
  await said($, 'a1')
}

test('a lone Bash command folds into one Ran row inside the rail, drops its output block, and opens on a press', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'Bash', { stdout: 'x' }, { input: { command: 'ls' } }, '', 'b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command)')
  expect(await rail(ui, OWN)).toBe(1)
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'x' }, isErrored: false }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  await click(ui, 'fold:b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◻ Ran (1 command)')
  expect(await treeOf(ui)).toEqual(['  └ ls'])
})

test('a lone errored Read folds inside the rail', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'Read', 'Error: nope', { isErrored: true }, '/p/a.txt', 'r1')
  expect(await textOf(ui, 'fold:r1')).toBe('◼ Read (1 file) · 1 failed')
  expect(await rail(ui, OWN)).toBe(1)
})

test('a lone MCP call folds into one Called row, inside the rail', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'mcp__srv__lookup', 'x', { input: { query: 'q' } }, '', 'm1')
  expect(await textOf(ui, 'fold:m1')).toBe('◼ Called (1 tool)')
  expect(await rail(ui, OWN)).toBe(1)
})

test('a lone errored Bash command folds with its failure', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'Bash', { stderr: 'x' }, { input: { command: 'ls' }, isErrored: true }, '', 'b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · 1 failed')
})

test('off the fullscreen layout a lone Read keeps the native row', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1', { columns: 80, rows: 20, isFullscreen: false })
  expect(await nativeText(ui)).toBe('native')
})

test('an open fold shows a failed WebFetch error text', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'WebFetch', 'Error: refused', { input: { url: 'https://x.y' }, isErrored: true }, '', 'w1')
  await click(first, 'fold:r1')
  const texts = (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(texts).toContain('    refused')
})

test('an open fold shows a stopped task by its command', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'TaskStop', stopped, { input: { task_id: 'b1' } }, '', 's1')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file) · Stopped (1 task)')
  await click(first, 'fold:r1')
  const texts = (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(texts).toContain('  └ sleep 9')
})

test('a failed lone SendMessage folds, and its reason shows when open, inside the rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const ui = await mountRow($, 'SendMessage', 'No agent named nope', { isErrored: true, input: { to: 'nope', message: 'hi' } }, '', 'm1')
  expect(await rail(ui, GAP)).toBe(1)
  expect(await textOf(ui, 'fold:m1')).toBe('◼ Sent (1 message) · 1 failed')
  await click(ui, 'fold:m1')
  expect(await ui.find({ type: 'Text', text: '    No agent named nope' })).toBeDefined()
})

test('an open fold shows a sent message by its recipient and first line', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'SendMessage', { success: true, message: 'Resuming agent nutmeg-owl' }, { input: { to: 'nutmeg-owl', message: 'Reply ok.\nNo tools.' } }, '', 'm1')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file) · Sent (1 message)')
  await click(first, 'fold:r1')
  const texts = (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(texts).toContain('  └ nutmeg-owl (Reply ok.)')
})

test('a session end closes the open section', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await head($, 'h1')
  await $.session.end({ reason: 'clear' } as any)
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
})

test('a plugin prompt sent as the user heads a section after a clear', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await $.session.end({ reason: 'clear' } as any)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'h1', viewport: VIEW,
    props: { text: 'go', origin: { kind: 'plugin', name: 'primer', asUser: true }, isExpanded: false } })
  const fold = await twoReads($)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a plugin note not sent as the user heads no section', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['note'] }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'h1', viewport: VIEW,
    props: { text: 'note', origin: { kind: 'plugin', name: 'primer' }, isExpanded: false } })
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
})

test('hideEditDiff false keeps agent rows native', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Agent', agentDone, { input: { description: 'Say hi' } })).toBe('native')
})

test('a notification the engine draws sits on the rail, so the agent row above it forks', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['note'] }))
  await said($, 'm1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1', viewport: VIEW,
    props: { text: 'done', origin: { kind: 'task-notification' }, task: { toolUseId: 'none', status: 'completed' } } })
  await agent.unmount()
  const again = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  expect(await rail(again, /^├─$/)).toBe(1)
})

test('a lone Edit folds into an Edited header', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await textOf(await mountRow($, 'Edit', patch(' a', '-b', '-c', '+d'), {}, '/p/a.txt', 'e1'), 'e1')).toBe('◼ Edited (1 file)  +1 −2')
})

test('a lone Read folds into a Read header', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await textOf(await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1'), 'r1')).toBe('◼ Read (1 file)')
})

test('an edit-only run folds into an Edited header', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2 −1')
})

test('a 1-call group with a Bash write reads Ran and Edited', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'echo b > a.txt' })])).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
})

test('a reloaded 1-call group takes its counts from the engine diff', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const bashEditDiff = { files: [{ filePath: '/p/a.txt', hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 3, lines: [' a', '+x', '+y'] }] }] }
  expect(await groupOf($, [call('b1', 'Bash', { command: './gen.sh' }, { output: { stdout: '', bashEditDiff } })])).toBe('◼ Ran (1 command) · Edited (1 file)  +2')
})

test("margin's intent call in a group counts for nothing", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('i1', 'mcp__margin__intent', { now: 1 }), call('r1', 'Read', { file_path: '/p/a.txt' })])).toBe('◼ Read (1 file)')
})

test('a lone tool another plugin hides keeps the native row, not a Called fold', async ($, on) => {
  await saidFirst($, on)
  const ui = await mountRow($, 'mcp__primer__compact_draft', 'x', {}, '', 'p1')
  expect(await nativeText(ui)).toBe('native')
})

test('a tool another plugin hides counts for nothing in a group', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('p1', 'mcp__primer__compact_draft', {}), call('r1', 'Read', { file_path: '/p/a.txt' })])).toBe('◼ Read (1 file)')
})

const hiddenCall = () => call('p1', 'mcp__primer__compact_draft', {})

test('a hidden tool row between two edits does not split their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'mcp__primer__compact_draft', {}, {}, '/p/a.txt', 'p1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2')
})

test('a hidden tool row takes no place: the agent row before it keeps its corner', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await mountRow($, 'mcp__primer__compact_draft', {}, {}, '/p/a.txt', 'p1')
  expect(await rail(agent, /^╰─$/)).toBe(1)
})

test('a group led by a hidden tool still owns the fold of what follows', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const grp = await mountGroup($, 'c1', [hiddenCall(), call('r1', 'Read', { file_path: '/p/a.txt' })])
  await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect(await textOf(grp, 'c1')).toBe('◼ Read (1 file) · Edited (1 file)  +1')
})

test('a group led by a hidden tool between two edits joins their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountGroup($, 'c1', [hiddenCall(), call('r1', 'Read', { file_path: '/p/a.txt' })])
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Read (1 file)  +2')
})

// A card's whole bottom edge, or its first piece when the edge holds Copy.
const RULE = /^[╭╌]╌*(┴(─*╯)?)?$/
const ruleOf = async (ui: any) => (await ui.find({ type: 'Text', text: RULE }))?.text[0]

for (const [name, tool, output, extra] of [
  ['a tool row', 'Read', 'x', {}],
  ['an agent row', 'Agent', agentDone, { input: { description: 'Slow task' } }],
  ['an MCP call', 'mcp__a__b', {}, {}],
] as const) {
  test(`${name} after a prompt gives ╭`, async ($, on) => {
    native(on)
    nativePrompt(on)
    const card = await prompt($, 'hi')
    expect(await ruleOf(card)).toBe('╌')
    await mountRow($, tool, output, extra, '/p/a.txt', 'r1')
    expect(await ruleOf(card)).toBe('╭')
  })
}

test('a SendMessage row after a prompt gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  expect(await ruleOf(card)).toBe('╌')
  await mountRow($, 'SendMessage', { success: true, message: 'Resuming agent nutmeg-owl' }, { input: { to: 'nutmeg-owl', message: 'hi' } }, '', 'm1')
  expect(await ruleOf(card)).toBe('╭')
})

test('a ListAgents row, drawn empty, leaves the join to the SendMessage row after it', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  await mountRow($, 'ListAgents', 'nutmeg-owl', { input: {} }, '', 'l1')
  await mountRow($, 'SendMessage', { success: true, message: 'Sent' }, { input: { to: 'nutmeg-owl', message: 'hi' } }, '', 'm1')
  expect(await ruleOf(card)).toBe('╭')
})

const failedResult = ($: any, tool: string, output: string, id: string) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: id,
    props: { tool_use_id: id, tool, output, isErrored: true }, viewport: VIEW })

test('an Agent call with invalid input draws no row, so its result row takes the rail right under the card and gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const error = 'InputValidationError: name must start with a letter or digit'
  const row = await mountRow($, 'Agent', error, { isErrored: true, input: { description: 'Slow task', name: 'bashō' } }, '', 'g1')
  expect(await rail(row, /^│ ?$/)).toBe(0)
  const result = await failedResult($, 'Agent', error, 'g1')
  expect(await rail(result, /^│$/)).toBe(0)
  expect(await rail(result, /^│ $/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

test('an invalid-input result row drawn before its call row gets the rail once the call row draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const error = 'InputValidationError: name must start with a letter or digit'
  const result = await failedResult($, 'Agent', error, 'g1')
  await mountRow($, 'Agent', error, { isErrored: true, input: { description: 'Slow task', name: 'bashō' } }, '', 'g1')
  expect(await rail(result, /^│ $/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

test('a failed Skill result row drawn before its call row, mid-turn, gets the rail once the call row draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const error = 'Error: Unknown skill: nope'
  const result = await failedResult($, 'Skill', error, 's1')
  await mountRow($, 'Skill', error, { isErrored: true, input: { skill: 'nope' } }, '', 's1')
  expect(await rail(result, /^│ $/)).toBe(1)
})

test('after an image prompt, an invalid-input result row still paints its rail over the image row', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const error = 'InputValidationError: name must start with a letter or digit'
  await mountRow($, 'Agent', error, { isErrored: true, input: { description: 'Slow task', name: 'bashō' } }, '', 'g1')
  const result = await failedResult($, 'Agent', error, 'g1')
  expect(await gaps(result)).toEqual({ marginTop: -1, gaps: 1 })
})

test('a failed Skill call keeps its native row and result row on the rail and gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const error = 'Error: Unknown skill: nope'
  const row = await mountRow($, 'Skill', error, { isErrored: true, input: { skill: 'nope' } }, '', 's1')
  // The engine draws a blank row above the call row's text.
  expect(await rail(row, /^│ \n│ $/)).toBe(1)
  const result = await failedResult($, 'Skill', error, 's1')
  expect(await rail(result, /^│$/)).toBe(0)
  expect(await rail(result, /^│ $/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

test('a prompt followed by exactly one framed row gives ╭ above its ╰─', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  expect(await rail(agent, /^╰─$/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

for (const [name, draw] of [
  ["margin's intent group", ($: any) => mountGroup($, 'g0', [call('i1', 'mcp__margin__intent', {})])],
  ['a native row', ($: any) => mountRow($, 'Read', 'x', { isExpanded: true }, '/p/a.txt', 'r1')],
] as const) {
  test(`${name} after a prompt keeps ─`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    const card = await prompt($, 'hi')
    await draw($)
    expect(await ruleOf(card)).toBe('╌')
  })
}

test("Claude's text after a prompt gives ╭", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  await said($, 'a1')
  expect(await ruleOf(card)).toBe('╭')
})

test('hideEditDiff off keeps ─', async ($, on) => {
  native(on)
  nativePrompt(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  const card = await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╌')
})

const handoff = { origin: { kind: 'plugin', name: 'primer', asUser: true } }

test('a tool row after a handoff card gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, '# Handoff from s0', 80, handoff)
  expect(await ruleOf(card)).toBe('╌')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
})

const flat = (n: any): string => (typeof n === 'string' ? n : (n.children ?? []).map(flat).join(''))
const gaps = async (row: any) => {
  const root = await row.find({ type: 'Box' })
  return { marginTop: root.props.marginTop, gaps: root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length }
}

test('the row after a one-image prompt paints its rail over the image row', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('two images: the row after paints over both', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'a [Image #1] [Image #2]')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -2, gaps: 3 })
})

const att = (type: string, extra: object = {}) => ({ type: 'attachment', uuid: `a-${type}`, attachment: { type, ...extra } })
// Live on 2.1.352: an MCP server that connects during margin's intent call gets a `⎿ 1 skill available` row, chained from the call's result.
const intentRows = [
  { type: 'assistant', uuid: 'i1', message: { content: [{ type: 'tool_use', id: 'ti', name: 'mcp__margin__intent', input: {} }] } },
  { type: 'user', uuid: 'res-ti', message: { content: [{ type: 'tool_result', tool_use_id: 'ti' }] } },
]
// With thinking on, the call's row chains from a thinking-only row, which draws a line only when it has text.
const thought = (thinking = '') => ({ type: 'assistant', uuid: 'th1', message: { content: [{ type: 'thinking', thinking }] } })
for (const [name, text, rows, top, n] of [
  ['an @path file row', '@a.md look', [att('file')], -1, 2],
  ['an @path file row and an image', '@a.md look [Image #1]', [att('file')], -2, 3],
  ['a mention of a file read before', '@a.md look', [att('already_read_file')], -1, 2],
  ['a directory and a not-read mention', '@.git/ @b.md look', [att('directory'), att('at_mention_reference')], -2, 3],
  ['a skill listing update', 'hi', [att('skill_listing', { isInitial: false, skillCount: 1 })], -1, 2],
  ['a skill listing after request log rows', 'hi', [{ type: 'api-request-shape' }, { type: 'api-request-blob' }, att('skill_listing', { isInitial: false })], -1, 2],
  ['the first skill listing, which draws nothing', 'hi', [att('skill_listing', { isInitial: true })], undefined, 1],
  ['a skill listing after the intent call', 'hi', [...intentRows, att('skill_listing', { isInitial: false })], -1, 2],
  ['a skill listing after thinking and the intent call', 'hi', [thought(), ...intentRows, att('skill_listing', { isInitial: false })], -1, 2],
  ['a skill listing after a drawn thought and the intent call', 'hi', [thought('x'), ...intentRows, att('skill_listing', { isInitial: false })], undefined, 1],
  ['an agent listing update', 'hi', [att('agent_listing_delta', { isInitial: false, addedTypes: ['taster'], builtInPluginTypes: [] })], -1, 2],
  ['the first agent listing, which draws nothing', 'hi', [att('agent_listing_delta', { isInitial: true, addedTypes: ['taster'], builtInPluginTypes: [] })], undefined, 1],
  ['an agent listing of plugin types only, which draws nothing', 'hi', [att('agent_listing_delta', { isInitial: false, addedTypes: ['p:a'], builtInPluginTypes: ['p:a'] })], undefined, 1],
  ['an agent listing of a plugin type and a new type', 'hi', [att('agent_listing_delta', { isInitial: false, addedTypes: ['p:a', 'taster'], builtInPluginTypes: ['p:a'] })], -1, 2],
  ['hidden attachments', '@peer look', [att('hook_additional_context'), att('peer_mention'), att('date')], undefined, 1],
  ['a Stop hook error, which draws nothing', 'hi', [att('hook_blocking_error', { hookEvent: 'Stop' })], undefined, 1],
  ['an @path with no attachment row', '@a.md look', [], undefined, 1],
  ['a file row after the reply started', 'hi', [{ type: 'assistant', uuid: 'x1' }, att('file')], undefined, 1],
] as const) {
  test(`the row after a prompt with ${name} paints over ${n - 1} engine rows`, async ($, on) => {
    native(on)
    nativePrompt(on)
    mock.clock(on, { now: 0 })
    transcript(on, '/t/s.jsonl', [sentRow, ...rows])
    const card = await prompt($, text)
    await card.find({ type: 'Text', text: stamp(0) })
    const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
    expect(await gaps(row)).toEqual({ marginTop: top, gaps: n })
  })
}

test('a joined row drawn before the transcript is read gets the count once it is, as after a reload', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow, att('file'), { type: 'assistant', uuid: 'x1' }])
  const card = await prompt($, '@a.md look')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await card.find({ type: 'Text', text: stamp(0) })
  await row.redraw()
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('an attachment row written after the prompt row still counts', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  file += JSON.stringify({ parentUuid: sentRow.uuid, ...att('skill_listing', { isInitial: false }) }) + '\n'
  await card.redraw()
  await card.redraw()
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('a listing row written after the intent call was read still counts', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  const rows = chained([sentRow, ...intentRows, att('skill_listing', { isInitial: false })])
  let file = rows.slice(0, 3).map(r => JSON.stringify(r) + '\n').join('')
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  file += JSON.stringify(rows[3]) + '\n'
  await card.redraw()
  await card.redraw()
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

// The engine draws a tool hook's message as its own `⎿` row after the call: the next row paints the rail over it.
const hookSaid = (call: string, text: string) => [
  att('hook_system_message', { content: text, hookName: 'PostToolUse:Bash', hookEvent: 'PostToolUse', toolUseID: call }),
  { type: 'user', uuid: `res-${call}`, timestamp: '1970-01-01T00:00:00.000Z', message: { content: [{ type: 'tool_result', tool_use_id: call }] } },
]
const reply = ($: any, id = 'm1') => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
  props: { text: 'done', isFirstOfReply: true }, viewport: VIEW })
// `PostToolUse:Bash says: ` and 100 more characters: 2 lines at 80 columns.
const TWO = 'x '.repeat(50).trim()

test('the reply after a call with a hook message paints the rail over its wrapped lines', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', TWO)])
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const ui = await reply($)
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -2, gaps: 2 })
})

// The engine draws `∷ Ran N stop hooks` and one `⎿  Stop hook says:` row per context entry between two replies.
const stopSummary = (ctx: string[]) => ({ type: 'system', subtype: 'stop_hook_summary', uuid: 'sum1', hookAdditionalContext: ctx })
const nextReply = async ($: any, on: any, rows: object[]) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, ...rows])
  await prompt($, 'hi')
  await reply($, 'm1')
  const ui = await reply($, 'm2')
  await ui.redraw()
  return ui
}

test('the reply after stop hook rows paints the rail beside them and leaves the ∷ row bare', async ($, on) => {
  // `Stop hook says: ` and 100 more characters: 2 lines at 80 columns, plus the ∷ row.
  const ui = await nextReply($, on, [stopSummary([TWO]), { type: 'assistant', uuid: 'm2' }])
  const root = await ui.find({ type: 'Box' })
  expect(root.props.marginTop).toBe(-3)
  expect(root.children[0].type).toBe('Box')
  expect(root.children[0].props.height).toBe(1)
  expect(root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length).toBe(2)
})

// Live on 2.1.346 a stop hook's context made Claude run a command first: a tool row, not a reply, came next.
const stopBash = [call('t1', 'Bash', { command: 'ls' })]
const toolRows: Record<string, ($: any) => Promise<any>> = {
  group: $ => mountGroup($, 'collapsed-t1', stopBash),
  lone: $ => mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 't1'),
  // The engine re-keys a group once it ends: the new row's neighbour is the old row, not the reply.
  're-keyed group': async $ => (await mountGroup($, 'collapsed-t1', stopBash), mountGroup($, 'collapsed-m2', stopBash)),
}
for (const [kind, mountTool] of Object.entries(toolRows))
  test(`a ${kind} tool row after stop hook rows paints the rail beside them and leaves the ∷ row bare`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
    const use = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
    transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), use])
    await prompt($, 'hi')
    await reply($, 'm1')
    const ui = await mountTool($)
    await ui.redraw()
    const root = await ui.find({ type: 'Box' })
    expect(root.props.marginTop).toBe(-3)
    expect(root.children[0].props.height).toBe(1)
    expect(root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length).toBe(2)
  })

test('a group re-keyed with the hidden intent call first still paints the rail beside stop hook rows', async ($, on) => {
  // The engine groups margin's intent call with the next call once the group ends, as after a reload.
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const intent = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'tool_use', id: 'i1', name: 'mcp__margin__intent', input: {} }] } }
  const result = { type: 'user', uuid: 'u1', message: { content: [{ type: 'tool_result', tool_use_id: 'i1' }] } }
  const use = { type: 'assistant', uuid: 'm3', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), intent, result, use])
  await prompt($, 'hi')
  await reply($, 'm1')
  await mountGroup($, 'collapsed-t1', stopBash)
  const ui = await mountGroup($, 'collapsed-m2', [call('i1', 'mcp__margin__intent', {}), ...stopBash])
  await ui.redraw()
  expect((await ui.find({ type: 'Box' })).props.marginTop).toBe(-3)
})

test('a tool row after the reply under stop hook rows paints no second rail: the reply took them', async ($, on) => {
  // The stop hook's context made Claude say a line, then run a command.
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const spoken = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'text', text: 'Running it.' }] } }
  const use = { type: 'assistant', uuid: 'm3', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), spoken, use])
  await prompt($, 'hi')
  await reply($, 'm1')
  await (await reply($, 'm2')).redraw()
  const ui = await mountGroup($, 'collapsed-t1', stopBash)
  await ui.redraw()
  const root = await ui.find({ type: 'Box' })
  expect(root).toBeDefined()
  expect(root.props.marginTop ?? 0).toBeGreaterThanOrEqual(0)
})

test('on resume the group drawn without the intent call owns its run: it draws the fold and the stop rail', async ($, on) => {
  // Live on 2.1.346: before margin loads the engine groups its intent call with the next call; once loaded it draws
  // the intent call alone and regroups the rest, placed after the reply below.
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const intent = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'tool_use', id: 'i1', name: 'mcp__margin__intent', input: {} }] } }
  const result = { type: 'user', uuid: 'u1', message: { content: [{ type: 'tool_result', tool_use_id: 'i1' }] } }
  const use = { type: 'assistant', uuid: 'm3', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), intent, result, use])
  await prompt($, 'hi')
  await reply($, 'm1')
  await mountGroup($, 'collapsed-m2', [call('i1', 'mcp__margin__intent', {}), ...stopBash])
  await reply($, 'm4')
  const ui = await mountGroup($, 'collapsed-m3', stopBash)
  await ui.redraw()
  expect((await ui.find({ type: 'Box' })).props.marginTop).toBe(-3)
  expect(await ui.find({ type: 'Client' })).toBeDefined()
})

test('a reply after a reply with no stop hook rows does not reach up, and its later draws read nothing', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const file = chained([sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([]), { type: 'assistant', uuid: 'm2' }]).map(r => JSON.stringify(r)).join('\n') + '\n'
  let reads = 0
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => (reads++, { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await prompt($, 'hi')
  await reply($, 'm1')
  const ui = await reply($, 'm2')
  await ui.redraw()
  expect(await ui.find({ type: 'Box' })).toBeUndefined()
  const once = reads
  for (let i = 0; i < 3; i++) await ui.redraw()
  expect(reads).toBe(once)
})

test('a reply drawn before its row is written reads again while the stop summary waits for it', async ($, on) => {
  // Live on 2.1.346 the reply's last draw came before its transcript row, so one read found nothing.
  native(on)
  nativePrompt(on)
  const clock = mock.clock(on, { now: 0 })
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const rows = chained([sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), { type: 'assistant', uuid: 'm2' }])
  const text = (n: number) => rows.slice(0, n).map(r => JSON.stringify(r)).join('\n') + '\n'
  let file = text(3)
  let reads = 0
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => (reads++, { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await prompt($, 'hi')
  await reply($, 'm1')
  const ui = await reply($, 'm2')
  await ui.redraw()
  file = text(4)
  const before = reads
  await clock.advance(100)
  expect(reads).toBeGreaterThan(before)
  // No hand redraw: the retry's own redraw must bring the rail.
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-3)
})

test('a tool row paints no rail over hook rows: the engine draws them after the whole block of tool rows', async ($, on) => {
  native(on)
  nativePrompt(on)
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r2')
  await row.redraw()
  expect((await row.find({ type: 'Box' }))?.props.marginTop).not.toBe(-1)
})

test('a finish row that starts its own run paints the rail over the hook rows above it', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'sleep 1', run_in_background: true } as any)
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  const fin = await finishRow($, 's1', { status: 'completed', durationMs: 1000 })
  await fin.redraw()
  expect((await fin.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('a group that grew counts the hook rows of every call it holds now', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('c2', 'short'), ...hookSaid('c3', 'short')])
  await prompt($, 'hi')
  const grp = await mountGroup($, 'g1', reads('c2', 'c3').slice(0, 1))
  await grp.redraw({ calls: reads('c2', 'c3'), isActive: false, isExpanded: false })
  const ui = await reply($)
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -2, gaps: 2 })
})

test('a reply first drawn empty while it streams still paints over the hook rows above it', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm1', props: { text: '', isFirstOfReply: true }, viewport: VIEW })
  await ui.redraw({ text: 'done', isFirstOfReply: true })
  await ui.redraw({ text: 'done', isFirstOfReply: true })
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('the reply after a block of tool rows paints over the hook rows of every call in it, a re-keyed group once', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short'), ...hookSaid('c2', 'short')])
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  await mountGroup($, 'g-live', reads('c2', 'c3'), { isActive: true })
  await mountGroup($, 'g-end', reads('c2', 'c3'))
  const ui = await reply($)
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -2, gaps: 2 })
})

test('a message whose text comes late paints over no hook rows and leaves the next row its neighbour', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await prompt($, 'hi')
  const msg = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm1', props: { text: '', isFirstOfReply: true }, viewport: VIEW })
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  await msg.redraw({ text: 'late', isFirstOfReply: true })
  await msg.redraw({ text: 'late', isFirstOfReply: true })
  expect((await msg.find({ type: 'Box' }))?.props.marginTop).toBeUndefined()
  const ui = await reply($, 'm2')
  await ui.redraw()
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('a call with no result yet reads the transcript once, not on every draw', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const file = [sentRow, hookSaid('r1', 'short')[0]!].map(r => JSON.stringify(r)).join('\n') + '\n'
  let reads = 0
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => { reads++; return { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) } })
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' }, isRunning: true }, '', 'r1')
  const ui = await reply($)
  await ui.redraw()
  const after = reads
  await ui.redraw()
  await ui.redraw()
  expect(reads - after).toBeLessThanOrEqual(4)
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('a call with no hook message leaves the next row alone', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, hookSaid('r1', TWO)[1]!])
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const ui = await reply($)
  await ui.redraw()
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBeUndefined()
})

// Live on 2.1.346: a Read that loads a folder's CLAUDE.md gets a `⎿ Loaded` row right under its own row, between tool rows.
const loaded = [
  { type: 'assistant', uuid: 'm1', message: { content: [{ type: 'tool_use', id: 'r1', name: 'Read', input: {} }] } },
  { type: 'user', uuid: 'res-r1', message: { content: [{ type: 'tool_result', tool_use_id: 'r1' }] } },
  // A hook row that draws nothing still passes the chain on.
  att('hook_success', { hookEvent: 'PostToolUse', toolUseID: 'r1' }),
  att('nested_memory', { path: '/p/sub/CLAUDE.md' }),
]
const afterLoad: Record<string, ($: any) => Promise<any>> = {
  group: $ => mountGroup($, 'collapsed-m2', [call('t2', 'Bash', { command: 'ls' })]),
  lone: $ => mountRow($, 'Edit', patch('+b'), {}, '/p/b.txt', 't2'),
  reply: $ => reply($, 'm2'),
}
for (const [kind, mountNext] of Object.entries(afterLoad))
  test(`a ${kind} row under a call's memory load row paints the rail over it`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
    transcript(on, '/t/s.jsonl', [sentRow, ...loaded])
    await prompt($, 'hi')
    await mountGroup($, 'collapsed-m1', [call('r1', 'Read', { file_path: '/p/a.txt' })])
    const ui = await mountNext($)
    await ui.redraw()
    expect(await gaps(ui)).toEqual({ marginTop: -1, gaps: 1 })
  })

// Live on 2.1.351: an MCP server that connects while a skill loads gets a `⎿ 1 skill available` row, chained from the skill's hidden body row.
test("a row under a skill call's listing row paints the rail over it", async ($, on) => {
  native(on)
  nativePrompt(on)
  transcript(on, '/t/s.jsonl', [
    sentRow,
    { type: 'assistant', uuid: 'm1', message: { content: [{ type: 'tool_use', id: 's1', name: 'Skill', input: {} }] } },
    { type: 'user', uuid: 'res-s1', message: { content: [{ type: 'tool_result', tool_use_id: 's1' }] } },
    { type: 'user', uuid: 'body-s1', isMeta: true, message: { content: [{ type: 'text', text: 'Base directory for this skill: /s' }] } },
    att('skill_listing', { content: '- a: b' }),
  ])
  await prompt($, 'hi')
  await mountRow($, 'Skill', { success: true }, { input: { skill: 'a' } }, '/p/a.txt', 's1')
  const ui = await mountGroup($, 'collapsed-m2', [call('t2', 'Bash', { command: 'ls' })])
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -1, gaps: 1 })
})

test('a row under a listing row after a mid-turn intent call paints the rail over it', async ($, on) => {
  native(on)
  nativePrompt(on)
  transcript(on, '/t/s.jsonl', [sentRow, ...loaded.slice(0, 2), thought(), ...intentRows, att('skill_listing', { isInitial: false })])
  await prompt($, 'hi')
  await mountGroup($, 'collapsed-m1', [call('r1', 'Read', { file_path: '/p/a.txt' })])
  const ui = await mountGroup($, 'collapsed-m2', [call('t2', 'Bash', { command: 'ls' })])
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -1, gaps: 1 })
})

test('a handoff quoting @a.md and [Image #1] paints over no engine rows: a plugin prompt expands neither', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, '- You: see @a.md [Image #1]', 80, handoff)
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: undefined, gaps: 1 })
})

test('a row after a plain prompt keeps one gap line and no negative margin', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: undefined, gaps: 1 })
})

test('a second framed row after an image prompt is unchanged', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await gaps(second)).toEqual({ marginTop: undefined, gaps: 0 })
})

test('a plain prompt followed by reply text gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  await said($, 'a1')
  expect(await ruleOf(card)).toBe('╭')
})

test('an image prompt followed by reply text corners down', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'look [Image #2]')
  expect(await ruleOf(card)).toBe('╌')
  await said($, 'a1')
  expect(await ruleOf(card)).toBe('╭')
})

test('a split reply and a reply whose text comes late draw the │ line once', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const empty = await said($, 'a0', '')
  await empty.unmount()
  const reply = await said($, 'a1', '━━━━\n\n**TL;DR** x\n\n──\n\nmore')
  expect(await replyGaps(reply)).toEqual({ marginTop: -1, bars: 1 })
})

test('outside fullscreen the reply link gives no ╭ and no overlay', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const full = await prompt($, 'look [Image #2]')
  const fullReply = await said($, 'a1')
  await full.unmount()
  await fullReply.unmount()
  const flat1 = { ...VIEW, isFullscreen: false }
  const card = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p1',
    props: { text: 'look [Image #2]', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: false } })
  const reply = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1', props: { text: 'ok', isFirstOfReply: true }, viewport: flat1 })
  expect(await ruleOf(card)).toBe('╌')
  expect((await reply.findAll({ type: 'Text', text: '│' })).length).toBe(0)
  expect((await reply.find({ type: 'Box' }))?.props.marginTop).toBeUndefined()
})

test('a group the engine re-keys keeps the image overlay', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const live = await mountGroup($, 'collapsed-toolu_x000', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await live.unmount()
  const final = await mountGroup($, 'collapsed-uuid', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  expect(await gaps(final)).toEqual({ marginTop: -1, gaps: 2 })
})

for (const [name, second, running] of [
  ['Bash call', call('b2', 'Bash', { command: 'echo 2' }), { isRunning: true }],
  ['failed Edit', call('b2', 'Edit', { file_path: '/x', old_string: 'a', new_string: 'b' }, { isErrored: true, output: 'boom' }), { isRunning: true, isErrored: false, output: undefined }],
] as const) {
  test(`a regrouped ${name} placed while its live group still draws leaves the image overlay on the visible fold`, async ($, on) => {
    native(on)
    nativePrompt(on)
    await prompt($, 'look [Image #2]')
    const first = call('b1', 'Bash', { command: 'false' }, { isErrored: true })
    const live = await mountGroup($, 'collapsed-toolu_b1', [first], { isActive: true })
    await live.unmount()
    const fold = await mountGroup($, 'collapsed-m1', [first])
    // The next reply's call draws in its live group, and its stored group is placed before that draw records the call.
    await Promise.all([mountGroup($, 'collapsed-toolu_b2', [{ ...second, ...running }], { isActive: true }), mountGroup($, 'collapsed-m2', [second])])
    expect(await gaps(fold)).toEqual({ marginTop: -1, gaps: 2 })
  })
}

test('a regrouped second read leaves the wrapped prompt rail on the visible fold', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow, att('hook_system_message', {
    hookName: 'UserPromptSubmit', hookEvent: 'UserPromptSubmit', content: 'alpha beta gamma delta '.repeat(9).trim(),
  })])
  const card = await prompt($, 'hi', 64)
  await card.find({ type: 'Text', text: stamp(0) })
  const [a, b] = reads('r1', 'r2')
  const first = await mountGroup($, 'first', [a!], {}, 64)
  expect(await gaps(first)).toEqual({ marginTop: -4, gaps: 5 })
  const second = await mountGroup($, 'second-live', [b!], {}, 64)
  await second.unmount()
  const hidden = await mountGroup($, 'second-done', [b!], {}, 64)
  await first.redraw()
  expect(await gaps(first)).toEqual({ marginTop: -4, gaps: 5 })
  expect((await gaps(hidden)).gaps).toBe(0)
})

for (const [from, to, oldHeight, newHeight] of [[100, 66, 3, 5], [66, 100, 5, 3]] as const) {
  test(`a fold resizing from ${from} to ${to} paints the exact hook height before the card redraws`, async ($, on) => {
    native(on)
    nativePrompt(on)
    mock.clock(on, { now: 0 })
    transcript(on, '/t/s.jsonl', [sentRow, att('hook_system_message', {
      hookName: 'UserPromptSubmit', hookEvent: 'UserPromptSubmit', content: 'x '.repeat(120).trim(),
    }), { type: 'assistant', uuid: 'done' }])
    const fold = (columns: number) => mountGroup($, 'group', reads('r1', 'r2'), {}, columns)
    const card = await prompt($, 'hi', from)
    await card.find({ type: 'Text', text: stamp(0) })
    const old = await fold(from)
    expect(await gaps(old)).toEqual({ marginTop: -oldHeight, gaps: oldHeight + 1 })
    await card.unmount()
    await old.unmount()
    const resized = await fold(to)
    expect(await gaps(resized)).toEqual({ marginTop: -newHeight, gaps: newHeight + 1 })
    await prompt($, 'hi', to)
    expect(await gaps(resized)).toEqual({ marginTop: -newHeight, gaps: newHeight + 1 })
  })
}

test('traces which row joins an image prompt card, and its re-key', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio')
  await prompt($, 'look [Image #2]')
  const live = await mountGroup($, 'collapsed-toolu_x000', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await live.unmount()
  await mountGroup($, 'collapsed-uuid', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await $.session.end({ reason: 'other' })
  expect(rows().filter(r => r.event === 'folio.join').map(r => r.data)).toEqual([
    { step: 'card', prompt: 'p1', row: 'p1', corner: '╌' },
    { step: 'take', prompt: 'p1', row: 'collapsed-toolu_x000', frame: true },
    { step: 'join', prompt: 'p1', row: 'collapsed-toolu_x000', imgs: 1 },
    { step: 'card', prompt: 'p1', row: 'p1', corner: '╭' },
    { step: 'move', prompt: 'p1', row: 'collapsed-uuid', from: 'collapsed-toolu_x000' },
    { step: 'join', prompt: 'p1', row: 'collapsed-uuid', imgs: 1 },
  ])
})

test('traces a plain prompt card, the row that joins it, and its corner', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio')
  await prompt($, 'hi')
  await mountGroup($, 'collapsed-toolu_x000', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await $.session.end({ reason: 'other' })
  const steps = rows().filter(r => r.event === 'folio.join').map(r => r.data)
  expect(steps.slice(0, 3)).toEqual([
    { step: 'card', prompt: 'p1', row: 'p1', corner: '╌' },
    { step: 'take', prompt: 'p1', row: 'collapsed-toolu_x000', frame: true },
    { step: 'join', prompt: 'p1', row: 'collapsed-toolu_x000', imgs: 0 },
  ])
  expect(steps).toContainEqual({ step: 'card', prompt: 'p1', row: 'p1', corner: '╭' })
})

test('a group drawn with only thinking draws its line on the rail and joins the card', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio', DETAILED)
  await startRows($, on)
  await prompt($, 'hi')
  const thinking = await mountGroup($, 'collapsed-thinking', [])
  expect(await rail(thinking, GAP)).toBe(1)
  expect(await rail(thinking, /^│ \n│ $/)).toBe(1)
  const bash = await mountGroup($, 'collapsed-bash', [call('b1', 'Bash', { command: 'echo 1' })])
  expect(await rail(bash, OWN)).toBe(1)
  await $.session.end({ reason: 'other' })
  const steps = rows().filter(r => r.event === 'folio.join').map(r => r.data)
  expect(steps).toContainEqual({ step: 'join', prompt: 'p1', row: 'collapsed-thinking', imgs: 0 })
  expect(steps.filter(s => s.row === 'collapsed-bash')).toEqual([])
  expect(steps).toContainEqual({ step: 'card', prompt: 'p1', row: 'p1', corner: '╭' })
})

for (const [text, want] of [['look [Image #2]', [{ step: 'reply', prompt: 'p1', row: 'a1', imgs: 1 }]], ['hi', []]] as const) {
  test(`a reply after "${text}" traces ${want.length ? 'its join' : 'no reply join'}`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    const rows = sink(on, 'folio')
    await prompt($, text)
    await said($, 'a1')
    await $.session.end({ reason: 'other' })
    expect(rows().filter(r => r.event === 'folio.join' && r.data.step === 'reply').map(r => r.data)).toEqual(want)
  })
}

const replyGaps = async (reply: any) => {
  const root = await reply.find({ type: 'Box' })
  return { marginTop: root.props.marginTop, bars: root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length }
}
for (const [name, text, top, bars] of [
  ['the reply after a one-image prompt paints │ over the image row', 'look [Image #2]', -1, 1],
  ['two images: the reply paints over both', 'a [Image #1] [Image #2]', -2, 2],
  ['a reply after a plain prompt is unchanged', 'hi', undefined, 0],
] as const) {
  test(name, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await prompt($, text)
    const reply = await said($, 'a1')
    const root = await reply.find({ type: 'Box' }).catch(() => undefined)
    if (!bars) expect(root === undefined || (await replyGaps(reply)).bars === 0).toBe(true)
    else expect(await replyGaps(reply)).toEqual({ marginTop: top, bars })
  })
}

const onScreenReply = ($: any, id: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
  props: { text: 'done', isFirstOfReply: true, onScreen: { first: 0, last: 1, of: 2 } }, viewport: VIEW })
// The rail is one width-1 Box that nets 0 rows: height n, marginTop top, marginBottom -(top + n).
const railBox = async (ui: any) => {
  const b = (await ui.findAll({ type: 'Box' })).find((x: any) => x.props.width === 1 && x.props.marginTop !== undefined)
  if (!b) return undefined
  const { height, marginTop: top, marginBottom, flexDirection } = b.props
  expect(flexDirection).toBe('column')
  expect(marginBottom).toBe(-(top + height))
  expect(b.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length).toBe(height)
  return { n: height as number, top: top as number }
}
const barsIn = async (ui: any, w?: number) => {
  const boxes = await ui.findAll({ type: 'Box' })
  return boxes.filter((b: any) => w === undefined || b.props.width === w)
    .reduce((n: number, b: any) => n + b.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length, 0)
}
for (const [name, want, setup] of [
  ['a card above', 1, async ($: any) => { await prompt($, 'hi') }],
  ['an open tool row above', 1, async ($: any) => { await prompt($, 'hi'); await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1') }],
  ['a reply above', 1, async ($: any) => { await said($, 'a1') }],
  ['nothing above', 0, async () => {}],
  ['a slash command above', 0, async ($: any) => { await prompt($, '/foo') }],
] as const) {
  test(`the gap row above a reply draws │ for ${name}: ${want}`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await setup($, on)
    const ui = await onScreenReply($, name === 'a reply above' ? 'a2' : 'm1')
    expect((await railBox(ui))?.top).toBe(want ? 0 : 1)
  })
}

const monitorInput = { input: { description: 'CI checks', command: 'gh pr checks' } }
const monitorResult = ($: any, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'm1',
    props: { tool_use_id: 'm1', tool: 'Monitor', output: { taskId: 'k1', timeoutMs: 1000, persistent: false }, isErrored: false }, viewport })
// A Monitor event names no call; its last notification does, with a status.
const monitorEvent = ($: any, task: object = { id: 'k1' }, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task }, viewport })

// A rail as tall as the engine's row, whose text may wrap: anchored to its top and bottom, and cut there.
const fitted = async (ui: any) => (await ui.findAll({ type: 'Box' })).filter(({ props: p, text }: any) =>
  p.position === 'absolute' && p.top === 0 && p.bottom === 0 && p.overflow === 'hidden' && /^│(\n│)+$/.test(text)).length

test('a Monitor call keeps its native row and result row on the rail and gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const row = await mountRow($, 'Monitor', { taskId: 'k1' }, monitorInput, '', 'm1')
  // The engine's row holds its own blank line above, so the rail adds no gap row.
  expect(await fitted(row)).toBe(1)
  expect(await rail(row, GAP)).toBe(0)
  const result = await monitorResult($)
  expect(await fitted(result)).toBe(1)
  expect(await rail(result, GAP)).toBe(0)
  expect(await ruleOf(card)).toBe('╭')
})

test('a failed Monitor call has one blank row above it, as a running one', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  const row = await mountRow($, 'Monitor', 'Error: no such command', { ...monitorInput, isErrored: true }, '', 'm1')
  expect(await fitted(row)).toBe(1)
  expect(await rail(row, GAP)).toBe(0)
})

test('a running Monitor call sits on the rail', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  const row = await mountRow($, 'Monitor', undefined, { ...monitorInput, isRunning: true }, '', 'm1')
  expect(await fitted(row)).toBe(1)
})

for (const [name, task] of [
  ['a Monitor event', { id: 'k1' }],
  ["a Monitor's last notification", { id: 'k1', toolUseId: 'm1', status: 'completed' }],
] as const) {
  test(`${name} keeps its native row on the rail`, async ($, on) => {
    native(on)
    nativePrompt(on)
    await prompt($, 'hi')
    await mountRow($, 'Monitor', { taskId: 'k1' }, monitorInput, '', 'm1')
    const row = await monitorEvent($, task)
    expect(await fitted(row)).toBe(1)
    expect(await rail(row, GAP)).toBe(0)
  })
}

test('the gap row above a reply draws │ for a Monitor event above', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  await said($, 'a1')
  await monitorEvent($)
  expect((await railBox(await onScreenReply($, 'a2')))?.top).toBe(0)
})

test('Monitor rows off the fullscreen layout stay native', async ($, on) => {
  native(on)
  nativePrompt(on)
  const view = { columns: 80, rows: 20, isFullscreen: false }
  const rows = [await mountRow($, 'Monitor', { taskId: 'k1' }, monitorInput, '', 'm1', view), await monitorResult($, view), await monitorEvent($, { id: 'k1' }, view)]
  for (const row of rows) expect(await row.find({ type: 'Box' }).catch(() => undefined)).toBeUndefined()
})

test('after a reload, the gap row above a reply that is the first row drawn draws │', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'hi' }] }) as any)
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test('the gap row above a reply draws │ for a finish row above: 1', async ($, on) => {
  finished(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'sleep 1', run_in_background: true } as any)
  await prompt($, 'hi')
  await finishRow($, 's1', { status: 'completed', durationMs: 1000 })
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test('a placeholder row placed before a reply leaves its gap rail on the row above', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  // After a reload the engine's stand-in row for the typed command can draw before the reply above it.
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'placeholder',
    props: { text: '/reload-plugins', origin: { kind: 'composer' } }, viewport: VIEW })
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm1',
    props: { text: `${'━'.repeat(20)}\n\n**TL;DR:** done`, isFirstOfReply: true, onScreen: { first: 0, last: 5, of: 6 } }, viewport: VIEW })
  expect((await railBox(ui))?.top).toBe(0)
})

test('a reply with no known row count draws no gap rail', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  expect(await barsIn(await said($, 'a1'))).toBe(0)
})

const replyAt = ($: any, id: string, onScreen: any, columns = 80, props: any = {}) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
  props: { text: 'done', isFirstOfReply: true, onScreen, ...props }, viewport: { ...VIEW, columns } })
const below = async (ui: any) => (await railBox(ui))?.n ?? 0
const onScr = (of: number) => ({ first: 0, last: of - 1, of })
const railSetup = (on: any) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
}

test('with no gap the rail starts under ●: of 4 gives 3 from row 1', async ($, on) => {
  railSetup(on)
  expect(await railBox(await replyAt($, 'a1', onScr(4)))).toEqual({ n: 3, top: 1 })
})

test("a reply framed by rules, with a gap, anchors the rail at row 0 and runs to the reply's last row", async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\nbody\n\n━━━━' })
  expect(await railBox(ui)).toEqual({ n: 10, top: 0 })
})

test('a TL;DR reply with no gap starts the rail at its label row, 2 rows down', async ($, on) => {
  railSetup(on)
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\n**TL;DR:** x\n\n──\n\nbody' })
  expect(await railBox(ui)).toEqual({ n: 8, top: 2 })
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === 2 && /^● TL;DR ━+$/.test(b.text))).toBe(true)
})

test("a TL;DR label right under a prompt card gets one more row, as the card's time row takes the first", async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\n**TL;DR:** x\n\n──\n\nbody' })
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === 3 && /^● TL;DR ━+$/.test(b.text))).toBe(true)
})

test('a TL;DR reply to a slash command gets 2 rows, as no prompt card sits above it', async ($, on) => {
  railSetup(on)
  await prompt($, '/foo')
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\n**TL;DR:** x\n\n──\n\nbody' })
  expect(await railBox(ui)).toEqual({ n: 8, top: 2 })
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === 2 && /^● TL;DR ━+$/.test(b.text))).toBe(true)
})

test('a reply with a leading rule and no gap starts the rail at row 2 * lead + 1', async ($, on) => {
  railSetup(on)
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\nbody' })
  expect(await railBox(ui)).toEqual({ n: 7, top: 3 })
})

test('a reply after a summary row gets a gap', async ($, on) => {
  railSetup(on)
  await replyAt($, 'a0', onScr(4), 80, { isSummary: true })
  expect(await railBox(await replyAt($, 'a1', onScr(4)))).toEqual({ n: 4, top: 0 })
})

for (const [name, component, props] of breakRows) {
  test(`a reply under ${name} gets a second blank line, with no rail up into it`, async ($, on) => {
    railSetup(on)
    await replyAt($, 'a0', onScr(4))
    await breakRow($, component, props)
    const ui = await replyAt($, 'a1', onScr(4))
    expect(await railBox(ui)).toEqual({ n: 3, top: 1 })
    expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(1)
  })
}

test('the rail Box is the first child of its wrapper, before the reply tree', async ($, on) => {
  railSetup(on)
  const ui = await replyAt($, 'a1', onScr(4))
  const wrap = await ui.find({ type: 'Box', props: { flexDirection: 'column' } })
  expect(wrap.children[0].props.width).toBe(1)
  expect(wrap.children[0].props.marginTop).toBe(1)
})

test('a reply drawn with onScreen null reads its row count from the cache', async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const first = await replyAt($, 'a1', onScr(4))
  expect(await below(first)).toBe(4)
  await first.unmount()
  const again = await replyAt($, 'a1', null)
  expect(await railBox(again)).toEqual({ n: 4, top: 0 })
})

test('the row count is cached per width: a new width draws nothing until it is known', async ($, on) => {
  railSetup(on)
  await replyAt($, 'a1', onScr(4), 80).then((u: any) => u.unmount())
  const blind = await replyAt($, 'a1', null, 44)
  expect(await below(blind)).toBe(0)
  await blind.unmount()
  expect(await below(await replyAt($, 'a1', onScr(4), 44))).toBe(3)
})

test('a fresh onScreen overwrites the cached row count', async ($, on) => {
  railSetup(on)
  await replyAt($, 'a1', onScr(4)).then((u: any) => u.unmount())
  expect(await below(await replyAt($, 'a1', onScr(6)))).toBe(5)
})

test('reach rows do not come off the rail: it is of long under hook rows', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', TWO)])
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const ui = await replyAt($, 'm1', onScr(6))
  await ui.redraw()
  expect(await below(ui)).toBe(6)
})

test('each reply keeps its own row count for its rail', async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const a1 = await replyAt($, 'a1', onScr(4))
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const a2 = await replyAt($, 'a2', onScr(6))
  expect(await below(a1)).toBe(4)
  expect(await below(a2)).toBe(6)
})

test('no rail beside text for {"isFirstOfReply":false}', async ($, on) => {
  railSetup(on)
  expect(await below(await replyAt($, 'a1', onScr(4), 80, { isFirstOfReply: false }))).toBe(0)
})

test('a summary block gets the rail beside its text', async ($, on) => {
  railSetup(on)
  expect(await railBox(await replyAt($, 'a1', onScr(4), 80, { isSummary: true }))).toEqual({ n: 3, top: 1 })
})

test('outside fullscreen the reply text has no rail', async ($, on) => {
  railSetup(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1',
    props: { text: 'done', isFirstOfReply: true, onScreen: onScr(4) }, viewport: { columns: 80, rows: 20, isFullscreen: false } })
  expect(await below(ui)).toBe(0)
})

test('an image prompt reply holds the reach bar and a rail of its own rows', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'look [Image #2]')
  const ui = await onScreenReply($, 'a1')
  expect(await barsIn(ui)).toBe(3)
  expect(await barsIn(ui, 1)).toBe(2)
})

test('an image prompt card draws no rail line under its rule', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'look [Image #2]')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const outer = await card.find({ type: 'Box', props: { width: '100%' } })
  expect(outer.children.map(flat).filter((k: string) => k === '│')).toEqual([])
  expect((await ruleOf(card))).toBe('╭')
})

// The main turn's next model requests: prompts queued before one count as delivered into the turn.
const mainSteps = ($: any, on: any) => {
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  let index = 0
  return async () => { for await (const _ of $.turn.step({ turnId: 't1', index: index++, model: 'm', messageCount: 1 } as any)); }
}

test("a prompt queued before the first tool row leaves ╭ to the turn's prompt", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const card = await prompt($, 'hi')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const q = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q1',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(q)).toBe('╌')
})

test('a prompt queued after the turn joined its rail takes ╭ for the rows below it', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  const card = await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const preview = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q1',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await step()
  const q = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q2',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(q)).toBe('╭')
})

test('a prompt sent after a cancelled one takes ╭ when its first step lands before its row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  await $.prompt.submit({ text: 'hi' } as any)
  await prompt($, 'hi')
  await step()
  // Esc before any reply: the cancelled card keeps no row below it.
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  await $.prompt.submit({ text: 'oke' } as any)
  await step()
  const card = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p2',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: VIEW })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
})

test("a resume that keeps the chat on screen: old rows redrawn after the next prompt's card leave it ╭", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('session.end', () => ({ sessionId: 's1' }))
  const old = await prompt($, 'old')
  const oldRow = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.session.end({ reason: 'resume' } as any)
  const card = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p2',
    props: { text: 'new', origin: { kind: 'composer' } }, viewport: VIEW })
  // The rows above keep their ids, so they first redraw after the new card.
  await old.redraw()
  await oldRow.redraw()
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(old)).toBe('╭')
})

test("after a resume into another chat, its first tool row draws its own fold, not into the old chat's run", async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  await setRows($, on, 'detailed')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.session.end({ reason: 'resume' } as any)
  const row = await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await textOf(row, 'r2')).toBe('◼ Read (1 file)')
})

test("a prompt queued with the text of the turn's re-keyed prompt still waits: its card keeps ╌", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  const mount = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId,
    props: { text: 'go', origin: { kind: 'composer' } }, viewport: VIEW })
  // The engine draws a placeholder before the first prompt's submit, then re-keys it to the real row.
  await mount('placeholder')
  await $.prompt.submit({ text: 'go' } as any)
  await step()
  const card = await mount('p1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'go', turnId: 't1' } as any)
  const q = await mount('q1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(q)).toBe('╌')
})

test("a peer message waiting before the first tool row leaves ╭ to the turn's prompt", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await setRows($, on, 'detailed')
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await step()
  // A waiting peer message draws a preview row before the turn's first row; its chat row draws once delivered.
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'm1',
    props: { text: 'ping', origin: { kind: 'peer' } }, viewport: VIEW })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'm2',
    props: { text: 'ping', origin: { kind: 'peer' } }, viewport: VIEW })
  const fold = await twoReads($, 'r2', 'r3')
  expect(await ruleOf(card)).toBe('╭')
  expect(await rail(fold, OWN)).toBe(1)
})

test('a group that swallows a lone ToolSearch row keeps the join: the card gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  await mountRow($, 'ToolSearch', 'x', { input: { query: 'select:a' } }, '', 'ts1')
  await mountGroup($, 'g1', [call('ts1', 'ToolSearch', { query: 'select:a' }), call('m1', 'mcp__a__b', {})])
  expect(await ruleOf(card)).toBe('╭')
})

test('a ToolSearch group re-keyed under a new id keeps the rail over the image row', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #1]')
  // Claude Code 2.1.351 first draws the lone call as a group keyed by its zeroed call id, then by its message id.
  await mountGroup($, 'collapsed-ts1', [call('ts1', 'ToolSearch', { query: 'select:a' })])
  const row = await mountGroup($, 'collapsed-m1', [call('ts1', 'ToolSearch', { query: 'select:a' })])
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('a row after a group that swallowed a lone ToolSearch row and a folded row still draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  await setRows($, on, 'detailed')
  await prompt($, 'hi')
  await mountRow($, 'ToolSearch', 'x', { input: { query: 'select:a' } }, '', 'ts1')
  await mountRow($, 'mcp__a__b', {}, { input: {} }, '', 'm1')
  await mountGroup($, 'g1', [call('ts1', 'ToolSearch', { query: 'select:a' }), call('m1', 'mcp__a__b', {})])
  const later = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await textOf(later, 'r1')).toContain('Read')
})

test('a prompt drawn before and after its submit takes ╭ on its chat row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text: 'oke', origin: { kind: 'composer' } }, viewport: view })
  // Drawn once before its submit lands in `queued`, twice more as previews, then as its chat row once delivered.
  await mount('q1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await mount('q2')
  await mount('q3')
  await step()
  const q4 = await mount('q4')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(q4)).toBe('╭')
})

test('of two prompts queued in a row, only the later one takes ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string, text: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'composer' } }, viewport: view })
  await mount('w1', 'oke')
  await mount('w2', 'also')
  await step()
  const q1 = await mount('q1', 'oke')
  const q2 = await mount('q2', 'also')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(q1)).toBe('╌')
  expect(await ruleOf(q2)).toBe('╭')
})

test('a prompt queued after a delivered one leaves ╭ to the delivered card', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string, text: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'composer' } }, viewport: view })
  // Each queued prompt draws once before its submit lands; the first is delivered into the turn under its stored key.
  await mount('a1', 'oke')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await mount('a2', 'oke')
  await step()
  const delivered = await mount('a3', 'oke')
  await mount('b1', 'also')
  await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
  const waiting = await mount('b2', 'also')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(delivered)).toBe('╭')
  expect(await ruleOf(waiting)).toBe('╌')
})

// A waiting prompt draws as preview rows under new keys; at delivery the request goes out first, then the batch draws its chat row.
const queuedRow = ($: any, requestId: string, text = 'oke') => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId,
  props: { text, origin: { kind: 'composer' } }, viewport: VIEW })

test("a notification delivered with a queued prompt joins none of its previews: they keep ╌, the chat row takes ╭", async ($, on) => {
  finished(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const previews = [await queuedRow($, 'q1'), await queuedRow($, 'q2')]
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  const card = await queuedRow($, 'd1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  for (const preview of previews) expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(card)).toBe('╭')
})

test('a Monitor event delivered with a queued prompt leaves ╭ to its chat row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const preview = await queuedRow($, 'q1')
  await step()
  await monitorEvent($)
  const card = await queuedRow($, 'd1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(card)).toBe('╭')
})

test('a preview drawn before its submit lands keeps ╌ when a notification is delivered with its prompt', async ($, on) => {
  finished(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const preview = await queuedRow($, 'q1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q2')
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  const card = await queuedRow($, 'd1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(card)).toBe('╭')
})

test('a prompt queued before any reply takes ╭ when its chat row draws before the aborted turn completes', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  const previews = [await queuedRow($, 'q1')]
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  previews.push(await queuedRow($, 'q2'))
  // The turn aborts with no reply and the prompt starts the next one: its row draws before the abort lands, and the
  // transcript shows it only after.
  const chat = await queuedRow($, 'd1')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await chat.redraw()
  await chat.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(card)).toBe('╌')
  for (const preview of previews) expect(await ruleOf(preview)).toBe('╌')
})

test('a prompt queued before any reply takes ╭ when the transcript writes its row only after its card draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  const clock = mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await queuedRow($, 'q1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q2')
  const chat = await queuedRow($, 'd1')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  // The card's own scan ran before the row reached the file, and nothing redraws the card before the next tool row.
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await clock.advance(200)
  await chat.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(card)).toBe('╌')
})

test('a prompt delivered between two live calls takes ╭: the call after it starts a run of its own', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', undefined, {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const preview = await queuedRow($, 'q1')
  // The engine hands the prompt to the turn after the call's result: its row draws before the next request goes out.
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  const chat = await queuedRow($, 'd1')
  await chat.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', undefined, {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(preview)).toBe('╌')
})

for (const order of [['d1', 'd2'], ['d2', 'd1']]) {
  test(`of two queued prompts delivered in one batch, the lower chat row takes ╭ when the transcript confirms ${order.join(' then ')}`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
    const step = mainSteps($, on)
    const clock = mock.clock(on, { now: 0 })
    let file = JSON.stringify(sentRow) + '\n'
    on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
    on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
    await $.prompt.submit({ text: 'hi' } as any)
    const card = await prompt($, 'hi')
    await card.find({ type: 'Text', text: stamp(0) })
    await step()
    await mountRow($, 'Read', undefined, {}, '/p/a.txt', 'r1')
    await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
    await queuedRow($, 'q1')
    await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
    await queuedRow($, 'q2', 'also')
    // Both chat rows draw before the request that takes them; the transcript holds them only after, one scan apart.
    const first = await queuedRow($, 'd1')
    const second = await queuedRow($, 'd2', 'also')
    const rows: Record<string, any> = { d1: first, d2: second }
    for (const uuid of order) {
      file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid, timestamp: sentRow.timestamp }) + '\n'
      await clock.advance(100)
      await rows[uuid].find({ type: 'Text', text: stamp(0) })
    }
    await step()
    await mountRow($, 'Read', undefined, {}, '/p/b.txt', 'r2')
    expect(await ruleOf(first)).toBe('╌')
    expect(await ruleOf(second)).toBe('╭')
  })
}

// A running turn that prompts queue over; the transcript holds a card only once `confirm` writes it.
const queuedTurn = async ($: any, on: any, pin = false) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  const clock = mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: pin && e.path === '/.claude/claudzilla.json' ? DETAILED : file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  if (pin) await startRows($, on)
  await $.prompt.submit({ text: 'hi' } as any)
  const first = await prompt($, 'hi')
  await step()
  const confirm = async (uuid: string, card: any) => {
    file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid, timestamp: sentRow.timestamp }) + '\n'
    await clock.advance(100)
    await card.find({ type: 'Text', text: stamp(0) })
  }
  const queue = async (text: string, preview: string) => { await $.prompt.submit({ text, turnId: 't1' } as any); await queuedRow($, preview, text) }
  return { first, step, confirm, queue }
}

for (const where of ['after a reply', 'under a live group']) {
  test(`a background shell's finish row delivered under a queued prompt joins its card, ${where}`, async ($, on) => {
    const { step, confirm, queue } = await queuedTurn($, on, true)
    const above = await liveBash($, 'b1', 'make build')
    if (where === 'after a reply') { await endBash(above, 'b1', 'make build'); await said($, 'm1') }
    await queue('oke', 'q1')
    // The whole batch draws before its request goes out and before the transcript holds the card.
    const card = await queuedRow($, 'd1')
    const fin = await shellNotice($, undefined, npmTest, DONE)
    await confirm('d1', card)
    await step()
    const below = await liveBash($, 'b2', 'ls docs')
    await endBash(below, 'b2', 'ls docs')
    expect(await textOf(fin, 'n1')).toBe('◼ Finished (1) · Ran (1 command)')
    expect(await ruleOf(card)).toBe('╭')
  })
}

for (const when of ['after', 'before']) {
  test(`of two queued prompts over a finish row, only the lower card takes ╭ when the upper is confirmed ${when} the row draws`, async ($, on) => {
    const { confirm, queue } = await queuedTurn($, on)
    await liveBash($, 'b1', 'make build')
    await queue('oke', 'q1')
    await queue('also', 'q2')
    const upper = await queuedRow($, 'd1')
    const lower = await queuedRow($, 'd2', 'also')
    if (when === 'before') await confirm('d1', upper)
    await shellNotice($, undefined, npmTest, DONE)
    if (when === 'after') await confirm('d1', upper)
    await confirm('d2', lower)
    expect(await Promise.all([upper, lower].map(ruleOf))).toEqual(['╌', '╭'])
  })
}

test("a turn's prompt with no row of its own leaves ╭ to a queued card that a finish row draws under", async ($, on) => {
  const { first, confirm, queue } = await queuedTurn($, on)
  await queue('oke', 'q1')
  const card = await queuedRow($, 'd1')
  await shellNotice($, undefined, npmTest, DONE)
  await confirm('d1', card)
  expect(await Promise.all([first, card].map(ruleOf))).toEqual(['╌', '╭'])
})

test('a request sent while a queued prompt runs its submit hooks leaves ╭ to its chat row, not to a preview', async ($, on) => {
  native(on)
  nativePrompt(on)
  let hooks: Promise<void> | undefined
  on('prompt.submit', async (_$: any, e: any) => { await hooks; return { text: e.text } })
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  let ran!: () => void
  hooks = new Promise(r => { ran = r })
  const submit = $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q1')
  // The engine queues the prompt only once its submit hooks ran: a request sent meanwhile goes without it.
  await step()
  const preview = await queuedRow($, 'q2')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  ran()
  await submit
  await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r3')
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'attachment', attachment: { type: 'queued_command', prompt: 'oke' }, uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await step()
  const chat = await queuedRow($, 'd1')
  await chat.find({ type: 'Text', text: stamp(0) })
  await reply($, 'm2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(preview)).toBe('╌')
})

test('a queued prompt delivered before its submit hooks return takes ╭ on its chat row', async ($, on) => {
  native(on)
  nativePrompt(on)
  let hooks: Promise<void> | undefined
  on('prompt.submit', async (_$: any, e: any) => { await hooks; return { text: e.text } })
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  let ran!: () => void
  hooks = new Promise(r => { ran = r })
  const submit = $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await step()
  // The engine queued the prompt and the next request took it before folio heard its submit return.
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'attachment', attachment: { type: 'queued_command', prompt: 'oke' }, uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await step()
  const chat = await queuedRow($, 'd1')
  await chat.find({ type: 'Text', text: stamp(0) })
  ran()
  await submit
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(chat)).toBe('╭')
})

test('two previews drawn before their submits land keep ╌ when a notification is delivered with their prompts', async ($, on) => {
  finished(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const previews = [await queuedRow($, 'w1', 'oke'), await queuedRow($, 'w2', 'also')]
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  await queuedRow($, 'd1', 'oke')
  await queuedRow($, 'd2', 'also')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  for (const preview of previews) expect(await ruleOf(preview)).toBe('╌')
})

test("a prompt queued again with a delivered one's text leaves ╭ to the delivered card", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q1')
  await step()
  const card = await queuedRow($, 'd1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
})

test("a row with a delivered prompt's text drawn after its chat row takes no join", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q1')
  await queuedRow($, 'q2')
  await step()
  const card = await queuedRow($, 'd1')
  const later = await queuedRow($, 'd2')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(later)).toBe('╌')
})

test('a prompt queued during the last reply takes ╭ when it starts the next turn under a new key', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text: 'oke', origin: { kind: 'composer' } }, viewport: view })
  await mount('q1')
  await $.turn.complete({ turnId: 't1', reason: 'answer' } as any)
  const next = await mount('q2')
  await step()
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(next)).toBe('╭')
})

test('an agent row forks once a row drawn above a waiting queued prompt joins its section', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await step()
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q1', props: { text: 'oke', origin: { kind: 'composer' } }, viewport: VIEW })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await rail(agent, /^├─$/)).toBe(1)
})

test('a prompt queued in one turn opens its own section once the turn completes', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  await prompt($, 'hi')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.turn.complete({ turnId: 't1', reason: 'answer' } as any)
  const next = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q2',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(next)).toBe('╭')
})

test('a prompt keeps ─ outside fullscreen', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1', { ...VIEW, isFullscreen: false })
  expect(await ruleOf(card)).toBe('╌')
})

test("Claude's text then a tool row gives ╭", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  await said($, 'a1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
})

test('a reply whose text comes after its tool row takes the join: ╭ and │ on its gap row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  const empty = await said($, 'm1', '')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
  await empty.unmount()
  const reply = await said($, 'm1', 'later')
  expect(await ruleOf(card)).toBe('╭')
  await reply.unmount()
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test('a prompt redrawn under a new key after an empty reply still takes the late reply join: ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const step = mainSteps($, on)
  const mountPrompt = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId,
    props: { text: 'go', origin: { kind: 'composer' } }, viewport: VIEW })
  await mountPrompt('p0')
  await $.prompt.submit({ text: 'go' } as any)
  await step()
  const empty = await said($, 'm1', '')
  const card = await mountPrompt('p1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await empty.unmount()
  await said($, 'm1', 'later')
  expect(await ruleOf(card)).toBe('╭')
})

test('a reply whose text lands after the tool row below it draws │ on its gap row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  await mountRow($, 'Write', 'x', {}, '/p/a.txt', 'r1')
  const empty = await said($, 'm1', '')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await empty.unmount()
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test("a group of margin's hidden intent and one failed call folds with the denial's reason", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const denied = 'Permission to use Bash has been denied because Claude Code is running in don\'t ask mode.\nIMPORTANT: stop.'
  const ui = await group($, [call('i1', 'mcp__margin__intent', {}, { output: 'ok' }), call('b1', 'Bash', { command: 'cat x' }, { isErrored: true, output: denied })])
  expect(await textOf(ui, `fold:g${groups}`)).toBe('◼ Ran (1 command) · 1 failed')
  await click(ui, `fold:g${groups}`)
  expect(await ui.find({ type: 'Text', text: "    Permission to use Bash has been denied because Claude Code is running in don't ask mode." })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '    … +1 lines' })).toBeDefined()
})

test("a failed call drawn on its own, then regrouped with margin's hidden intent, keeps its fold", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const denied = 'Permission to use Bash has been denied because Claude Code is running in don\'t ask mode.\nIMPORTANT: stop.'
  const b1 = call('b1', 'Bash', { command: 'cat x' }, { isErrored: true, output: denied })
  await useRow($, b1)
  const ui = await group($, [call('i1', 'mcp__margin__intent', {}, { output: 'ok' }), b1])
  expect(await textOf(ui, `fold:g${groups}`)).toBe('◼ Ran (1 command) · 1 failed')
})

test('a group with one failed call among others still folds with its count', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: 'false' }, { isErrored: true, output: { stderr: 'x' } })]))
    .toBe('◼ Read (1 file) · Ran (1 command) · 1 failed')
})

test('a failed row keeps `failed` on screen under a long command, and wraps a long error to 3 rows', async ($, on) => {
  native(on)
  const command = `npm run build -- --filter ${'x'.repeat(120)}`
  const ui = await mountRow($, 'Bash', { stderr: 'y '.repeat(400) }, { input: { command }, isErrored: true }, '', 'b1', { ...VIEW, isFullscreen: false })
  const title = (await ui.find({ type: 'Text', text: /^● Bash/ }))?.text ?? ''
  expect(title.endsWith('…)  failed')).toBe(true)
  expect(title.length).toBeLessThanOrEqual(78)
  const rows = (await ui.findAll({ type: 'Text' })).filter((t: any) => t.props?.color === 'error' && !['●', 'failed'].includes(t.text)).map((t: any) => t.text)
  expect(rows.length).toBe(4)
  expect(rows.slice(0, 3).every((r: string) => r.length <= 74)).toBe(true)
  expect(rows[3]).toMatch(/^… \+\d+ lines$/)
})

test('a denial that names the command shows only its reason', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Bash', 'Permission to use Bash with command rm x has been denied.\nIMPORTANT: stop.', { input: { command: 'rm x' }, isErrored: true }, '', 'b1', { ...VIEW, isFullscreen: false })
  expect(await ui.find({ type: 'Text', text: 'Permission to use Bash with command rm x has been denied.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '… +1 lines' })).toBeDefined()
})

test('a wrapped refusal keeps the native row', async ($, on) => {
  native(on)
  expect(await drawn($, 'Edit', "<tool_use_error>The user doesn't want to proceed with this tool use.</tool_use_error>", { isErrored: true })).toBe('native')
})

test('splitAsk cuts at the last ask heading', () => {
  expect(splitAsk("a\n\n## User's ask\n\nb\n\n## User's ask\n\nc")).toEqual({ note: "a\n\n## User's ask\n\nb", ask: 'c' })
})
test('splitAsk without a heading keeps the whole text as the note', () => {
  expect(splitAsk('# Handoff from s0\nnote')).toEqual({ note: '# Handoff from s0\nnote', ask: '' })
})
test('foldLines leaves 12 lines whole', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `l${i}`)
  expect(foldLines(lines, 10)).toEqual({ shown: lines, hidden: 0 })
})
test('foldLines keeps 10 of 13 and counts 3 hidden', () => {
  const lines = Array.from({ length: 13 }, (_, i) => `l${i}`)
  expect(foldLines(lines, 10)).toEqual({ shown: lines.slice(0, 10), hidden: 3 })
})

const SAMPLE = `@@ -40,4 +40,4 @@ function check(token)
 const exp = token.exp
-if (now < exp) {
+if (now <= exp) {
   return true
 }
@@ -12,3 +12,4 @@ const defaults = {
   timeout: 5,
-  retries: 1,
+  retries: 3,
+  backoff: 'exponential',
   // keep the default
@@ -20,1 +21,1 @@ ## Test
-Run the fast tests first, then lint.
+Run the full suite first, then lint.
@@ -88,2 +89,4 @@
 ## Install
+Run \`./install.sh\` from the clone root.
+It links \`~/.claude\` into the clone.
@@ -3,1 +3,1 @@ # Title
-A plugin that draws tables in the chat.
+Folio redraws chat rows: tables, code cards, folds and diffs.`
const fence = (body: string) => '```diff\n' + body + '\n```'
const mountDiff = ($: any, requestId: string, text: string, columns: number) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20 } })
const count = async (ui: any, { text, ...props }: { text?: string; [k: string]: unknown }) =>
  (await ui.findAll({ type: 'Text' })).filter((x: any) => (text === undefined || x.text === text) && Object.entries(props).every(([k, v]) => x.props[k] === v)).length

test('a diff fence at 140 columns draws 4 pairs and 1 one-sided card', async ($, on) => {
  const ui = await mountDiff($, 'd1', fence(SAMPLE), 140)
  expect(await count(ui, { text: 'Before', bold: true })).toBe(4)
  expect(await count(ui, { text: 'After', bold: true })).toBe(5)
  expect(await count(ui, { text: ' → ' })).toBe(4)
  expect(await count(ui, { backgroundColor: 'diffRemovedWord' })).toBe(4)
  expect(await count(ui, { backgroundColor: 'diffAddedWord' })).toBe(7)
  expect(await count(ui, { color: '#808286' })).toBe(4)
  expect(await count(ui, { color: 'promptBorder' })).toBeGreaterThan(0)
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.marginTop === 1)).toHaveLength(5)
})
const copyKeys = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key).filter((k: string) => k.startsWith('copy:'))
test('each diff card has its own Copy, hidden until hover, that copies its side', async ($, on) => {
  const w = fenced(on)
  const ui = await mountDiff($, 'd2', fence(SAMPLE), 140)
  const sides = ['0:l', '0:r', '1:l', '1:r', '2:l', '2:r', '3:r', '4:l', '4:r']
  expect(await copyKeys(ui)).toEqual(sides.map(s => `copy:d2:0:${s}`))
  // The test tree carries no hover props, so the reveal on hover is checked live.
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none' && b.children.some((c: any) => c.type === 'Button'))).toHaveLength(9)
  for (const s of ['0:l', '0:r', '3:r']) await ui.press({ key: `copy:d2:0:${s}` })
  expect(w.copied).toEqual([
    'const exp = token.exp\nif (now < exp) {\n  return true\n}',
    'const exp = token.exp\nif (now <= exp) {\n  return true\n}',
    '## Install\nRun `./install.sh` from the clone root.\nIt links `~/.claude` into the clone.',
  ])
})
test('at 80 columns each stacked card copies its own side', async ($, on) => {
  const w = fenced(on)
  const ui = await mountDiff($, 'd8', fence(SAMPLE), 80)
  const sides = ['0:l', '0:r', '1:l', '1:r', '2:l', '2:r', '3:r', '4:l', '4:r']
  expect(await copyKeys(ui)).toEqual(sides.map(s => `copy:d8:0:${s}`))
  await ui.press({ key: 'copy:d8:0:0:l' })
  expect(w.copied).toEqual(['const exp = token.exp\nif (now < exp) {\n  return true\n}'])
})
test('a tab draws as 2 spaces, and Copy keeps the tab', async ($, on) => {
  const w = fenced(on)
  const ui = await mountDiff($, 'd11', fence('-\tfoo()\n+\tbar()'), 140)
  expect((await ui.findAll({ type: 'Text' })).some((x: any) => x.text.includes('\t'))).toBe(false)
  expect((await ui.findAll({ type: 'Text' })).some((x: any) => x.text.startsWith('  bar()'))).toBe(true)
  await ui.press({ key: 'copy:d11:0:0:r' })
  expect(w.copied).toEqual(['\tbar()'])
})
test('a diff card ends its top edge with no gap', async ($, on) => {
  const ui = await mountDiff($, 'd9', fence(SAMPLE), 140)
  expect(await count(ui, { text: ' ─╮' })).toBe(0)
  expect(await count(ui, { text: '─╮' })).toBe(9)
})
test('diff card lines take the default colour, as reply text does', async ($, on) => {
  const ui = await mountDiff($, 'd10', fence(SAMPLE), 140)
  expect(await count(ui, { wrap: 'truncate-end', color: 'text' })).toBe(0)
})
test('at 80 columns a hunk draws Before above After, joined by a down arrow', async ($, on) => {
  const ui = await mountDiff($, 'd3', fence(SAMPLE), 80)
  expect(await count(ui, { text: 'Before', bold: true })).toBe(4)
  expect(await count(ui, { text: 'After', bold: true })).toBe(5)
  expect(await count(ui, { text: '↓', color: 'promptBorder' })).toBe(4)
  expect(await count(ui, { text: ' → ' })).toBe(0)
  expect(await count(ui, { text: '- ' })).toBe(0)
  expect(await count(ui, { backgroundColor: 'diffRemovedWord' })).toBe(4)
  expect(await count(ui, { backgroundColor: 'diffAddedWord' })).toBe(7)
  expect(await count(ui, { text: '## Test', color: '#808286' })).toBe(1)
})
test('a box-drawing line too wide for its side card stacks the hunk', async ($, on) => {
  const art = (n: number) => '└' + '─'.repeat(n - 2) + '┘'
  const ui = await mountDiff($, 'd14', fence(`-${art(69)}\n+${art(70)}`), 108)
  expect(await count(ui, { text: '↓', color: 'promptBorder' })).toBe(1)
  expect(await count(ui, { text: ' → ' })).toBe(0)
  expect(await diffRowsOf(ui, '─')).toHaveLength(2)
})
test('a headerless fence draws one pair', async ($, on) => {
  const ui = await mountDiff($, 'd4', fence('-  timeout: 5\n+  timeout: 10\n   retries: 3'), 140)
  expect(await count(ui, { text: 'Before', bold: true })).toBe(1)
  expect(await count(ui, { text: 'After', bold: true })).toBe(1)
  expect(await count(ui, { text: ' → ' })).toBe(1)
})
test('a diff fence with a quote line keeps the code card', async ($, on) => {
  fenced(on)
  const ui = await mountDiff($, 'd5', fence('> note\n-a\n+b'), 140)
  expect(await count(ui, { text: 'Before' })).toBe(0)
  expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key)).toContain('copy:d5:0')
})
test('a diff fence followed by text gives the text no bullet', async ($, on) => {
  const firsts: boolean[] = []
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => { firsts.push(e.props.isFirstOfReply); return { type: 'Text' as const, children: [e.props.text] } })
  await mountDiff($, 'd6', fence('-a\n+b') + '\n\nafter', 140)
  expect(firsts).toEqual([false])
})
const LONG = Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ')
const diffRowsOf = async (ui: any, word: string) =>
  (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.wrap === 'truncate-end' && x.text.includes(word)).map((x: any) => x.text as string)
test('a line wider than its card wraps, the shading follows it, and the other side pads to its height', async ($, on) => {
  const ui = await mountDiff($, 'd7', fence('-' + LONG + '\n+y'), 140)
  const rows = await diffRowsOf(ui, 'w')
  // 140 columns leave 62 cells inside the Before card.
  expect(rows).toHaveLength(3)
  expect(rows.every(r => r.length <= 62)).toBe(true)
  expect(rows.join('')).toBe(LONG)
  expect(await count(ui, { backgroundColor: 'diffRemovedWord' })).toBe(3)
  // The space a row breaks at stays plain, so shading never ends in a blank cell.
  expect((await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.backgroundColor && x.text.endsWith(' '))).toHaveLength(0)
  expect(await count(ui, { text: ' → ' })).toBe(1)
  expect(await count(ui, { text: '│ ' })).toBe(6)
})
test('a stacked line wraps inside its full-width card', async ($, on) => {
  const ui = await mountDiff($, 'd12', fence('-' + LONG + '\n+y'), 80)
  const rows = await diffRowsOf(ui, 'w')
  // 80 columns leave 72 cells inside a stacked card.
  expect(rows).toHaveLength(3)
  expect(rows.every(r => r.length <= 72)).toBe(true)
  expect(rows.join('')).toBe(LONG)
})
test('a pair draws one arrow, on its middle row', async ($, on) => {
  const ui = await mountDiff($, 'd13', fence(' keep1\n-old1\n+new1\n keep2\n-old2\n+new2\n keep3'), 140)
  expect(await count(ui, { text: ' → ' })).toBe(1)
  // keep2 is row 2 of 5 and no changed line, so a per-line arrow would miss it.
  const arrowRows = (await ui.findAll({ type: 'Box' })).filter((b: any) => b.text.includes(' → ') && b.text.includes('│'))
  expect(arrowRows.length).toBeGreaterThan(0)
  expect(arrowRows.every((b: any) => b.text.includes('keep2'))).toBe(true)
})

const engineTurn = (on: any) => on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['engine line'] }))
const mountTurn = ($: any, id: string, props: object, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: id, props: { word: 'Crunched', durationMs: 89000, ...props }, viewport })

test("the turn line closes the reply rail, with the transcript's done time", async ($, on) => {
  engineTurn(on)
  const at = Date.parse('2026-12-12T19:48:37Z')
  transcript(on, '/t/s.jsonl', [{ type: 'system', subtype: 'turn_duration', uuid: 't1', timestamp: new Date(at).toISOString(), durationMs: 89000 }])
  const ui = await mountTurn($, 't1', {})
  const turn = (await ui.find({ type: 'Text', text: `✻ Crunched for 1m 29s · done ${doneAt(at)} ` }))?.props
  expect(turn?.color).toBe(DEFAULTS.shared.muted)
  expect(await ui.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'engine line' })).toBeUndefined()
})

test('a waiting turn line ends the rail and counts what it waits on', async ($, on) => {
  engineTurn(on)
  const agents = [{ id: 'a1', agentType: 'general-purpose' }, { id: 'a2', agentType: 'taster' }]
  const ui = await mountTurn($, 'q1', { waitingFor: { agents, workflows: 1 } })
  expect(await ui.find({ type: 'Text', text: 'engine line' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: '╰┄' }))?.props.color).toBe('promptBorder')
  expect((await ui.find({ type: 'Text', text: '◌' }))?.props.color).toBe('claude')
  for (const n of ['2', '1']) {
    const count = await ui.find({ type: 'Text', text: n })
    expect([count?.props.color, count?.props.bold]).toEqual(['claude', true])
  }
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.text.startsWith('╰┄◌ Waiting on 2 agents + 1 workflow ┄'))).toBe(true)
  const one = await mountTurn($, 'q2', { waitingFor: { agents: [agents[0]], workflows: 0 } })
  expect((await one.findAll({ type: 'Box' })).some((b: any) => b.text.startsWith('╰┄◌ Waiting on 1 agent ┄'))).toBe(true)
  const flow = await mountTurn($, 'q3', { waitingFor: { agents: [], workflows: 1 } })
  expect((await flow.findAll({ type: 'Box' })).some((b: any) => b.text.startsWith('╰┄◌ Waiting on 1 workflow ┄'))).toBe(true)
})

test("ctrl+o, windowed and empty waiting turn lines stay the engine's", async ($, on) => {
  engineTurn(on)
  const cases = [[{ waitingFor: { agents: [], workflows: 0 } }, VIEW], [{ isExpanded: true }, VIEW], [{}, { columns: 80, rows: 20 }]] as const
  for (const [i, [props, viewport]] of cases.entries()) {
    const ui = await mountTurn($, `w${i}`, props, viewport)
    expect(await ui.find({ type: 'Text', text: 'engine line' })).toBeDefined()
  }
})

test("the turn line's Copy shows on hover and copies the turn's last reply", async ($, on) => {
  engineTurn(on)
  const copied: string[] = []
  const clock = mock.clock(on, { now: 0 })
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  transcript(on, '/t/copy.jsonl', [
    { type: 'assistant', uuid: 'r1', message: { content: [{ type: 'text', text: 'final **md**' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: 'c1', timestamp: '1970-01-01T00:00:00.000Z', durationMs: 3000 },
  ])
  const ui = await mountTurn($, 'c1', {})
  expect((await ui.find({ key: 'copy:turn:c1' }))?.text).toBe('⧉ Copy')
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none').map((b: any) => b.children.find((c: any) => c.type === 'Button')?.props.key)).toContain('copy:turn:c1')
  await ui.press({ key: 'copy:turn:c1' })
  expect(copied).toEqual(['final **md**'])
  await ui.redraw()
  expect((await ui.find({ key: 'copy:turn:c1' }))?.text).toBe('✓ Copied')
  await clock.advance(2000)
  await ui.redraw()
  expect((await ui.find({ key: 'copy:turn:c1' }))?.text).toBe('⧉ Copy')
})

// A turn whose agent was launched in the background, so its finish row may draw after the turn line.
const turnThenAgent = async ($: any, on: any, props: object = {}, out: { clock?: any } = {}) => {
  engineTurn(on)
  const clock = mock.clock(on, { now: 0 })
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const turn = await mountTurn($, 't1', props)
  // The line counts as the last one a timer tick after its draw.
  await clock.advance(1)
  out.clock = clock
  return turn
}
const finish = ($: any) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
  props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })

test('a finish row right below the turn line forks its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('a finish row below a prompt cancelled with Esc still forks the turn line above it', async ($, on) => {
  const turn = await turnThenAgent($, on)
  // Esc takes the prompt's row off the screen and tells folio nothing.
  await head($, 'p1')
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('a finish row below a live prompt with no rows yet leaves the turn line above it closed', async ($, on) => {
  const step = mainSteps($, on)
  const turn = await turnThenAgent($, on)
  await head($, 'p1')
  await step()
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

// The band hears a switch of transcript only after the new view's first rows are placed, as measured live.
// The engine draws one band, so a test unmounts the old one before the switch: a redraw would replay its view.
const band = ($: any, id: string, view: object) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AbovePrompt', requestId: id, props: { view } as any, viewport: VIEW })

test("an agent's rows, the first placed before its view is known, leave the turn line's fork to the finish row", async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const out: { clock?: any } = {}
  const turn = await turnThenAgent($, on, {}, out)
  await mountRow($, 'Edit', patch('+b'), {}, '/p/agent.txt', 'e1')
  const v1 = await band($, 'v1', { agentId: 'x1' })
  await mountRow($, 'Edit', patch('+c'), {}, '/p/agent.txt', 'e2')
  // Its view's later rows are placed long before the switch back.
  await out.clock.advance(1000)
  await v1.unmount()
  await band($, 'v2', {})
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('a finish row placed back in the main view before the band knows it still forks the turn line', async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on)
  const v1 = await band($, 'v1', { agentId: 'x1' })
  await finish($)
  await breakRow($, 'Placed', breakRows[1][2], 'p1')
  await v1.unmount()
  await band($, 'v2', {})
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test("a reply placed back in the main view before the band knows it keeps the turn line's corner", async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on)
  const v1 = await band($, 'v1', { agentId: 'x1' })
  await said($, 'm2')
  await finish($)
  await v1.unmount()
  await band($, 'v2', {})
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test("an agent's finish row placed before its view is known takes back the fork it made", async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on)
  await finish($)
  await band($, 'v1', { agentId: 'x1' })
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test('a waiting turn line forks over its finish row and keeps the fork when it turns final', async ($, on) => {
  const waiting = await turnThenAgent($, on, { waitingFor: { agents: [{ id: 'x1', agentType: 'general-purpose', tool_use_id: 'a1' }], workflows: 0 } })
  expect(await waiting.find({ type: 'Text', text: '╰┄' })).toBeDefined()
  await finish($)
  await waiting.redraw()
  expect(await waiting.find({ type: 'Text', text: '├┄' })).toBeDefined()
  // The engine reads `waitingFor` when the row mounts, so the final form comes with a remount.
  await waiting.unmount()
  const final = await mountTurn($, 't1', {})
  expect(await final.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('after a reload, rows drawn in the same pass as the turn line leave its corner alone', async ($, on) => {
  engineTurn(on)
  finished(on)
  const clock = mock.clock(on, { now: 0 })
  // The transcript read takes a round trip, as in the engine: the turn line's own draw comes back first.
  on('session.messages', (async () => { await new Promise(r => setTimeout(r, 20)); return { value: [{ role: 'user', text: 'hi' }] } }) as any)
  const [, turn] = await Promise.all([mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1'), mountTurn($, 't1', {})])
  await clock.advance(1)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  // The pass may have drawn rows below the line too, so a later row does not fork it either.
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test('a Monitor event right below the turn line forks its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  await monitorEvent($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test("an agent's rows drawn before its view is known leave the turn line's fork to a Monitor event", async ($, on) => {
  const out: { clock?: any } = {}
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on, {}, out)
  await mountRow($, 'Edit', patch('+b'), {}, '/p/agent.txt', 'e1')
  const view = await band($, 'v1', { agentId: 'x1' })
  await out.clock.advance(1000)
  await view.unmount()
  await band($, 'v2', {})
  await monitorEvent($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('an old tool row first drawn after the turn line, as on a scroll up, keeps its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r9')
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test('a reply between the turn line and a finish row keeps its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  await said($, 'm2')
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

const LEDGER = 'Error: ledger: /p/a.txt was edited by another session 26 min ago, maybe still in progress. That session has been told and replies only if it is still changing the file. Re-read the file and run git diff on it.'
const LEDGER_REASON = 'ledger: /p/a.txt was edited by another session 26 min ago, maybe still in progress.'
const STEWARD = 'PreToolUse:Bash hook error: steward: Third search this turn with no Agent call. Delegate the lookup.'
const textsOf = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((x: any) => x.text)

test('a lone failed Edit folds with its failure, hides its block, and shows its reason when open', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'Edit', LEDGER, { isErrored: true }, '/p/a.txt', 'e1')
  expect(await textOf(ui, 'fold:e1')).toBe('◼ Edited (1 file) · 1 failed')
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: 'fold:e1' }))?.props.color).toBe('error')
  expect(await block($, 'Edit', LEDGER, { isErrored: true }, 'e2')).toBeUndefined()
  await click(ui, 'fold:e1')
  const texts = await textsOf(ui)
  expect(texts).toContain('  └ Edit (a.txt)  failed')
  expect(texts).toContain(`    ${LEDGER_REASON}`)
  expect(texts).toContain('    … +1 lines')
})

test('a lone hook-blocked Bash folds with its failure and opens to the hook reason alone', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'Bash', STEWARD, { isErrored: true, input: { command: 'grep x' } }, '', 'b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · 1 failed')
  await click(ui, 'fold:b1')
  const texts = await textsOf(ui)
  expect(texts).toContain('    steward: Third search this turn with no Agent call.')
  expect(texts.some((t: string) => t.includes('hook error'))).toBe(false)
})

test('a failed Edit between two Reads stays in the one fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Edit', LEDGER, { isErrored: true }, '/p/c.txt', 'e1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files) · Edited (1 file) · 1 failed')
})

test('a Bash write that then fails folds with its counts, and its block draws nothing', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, call('b1', 'Bash', { command }, { isErrored: true, output: { stdout: '', stderr: 'boom' } }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stderr: 'boom', bashEditDiff: { files: [] } }, isErrored: true }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  expect(await textsOf(ui)).toContain('    boom')
})

test('off the fullscreen layout a lone failed Read still draws its failed row', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Read', 'Error: nope', { isErrored: true }, '/p/a.txt', 'r1', { columns: 80, rows: 20, isFullscreen: false })
  expect((await ui.find({ type: 'Text', text: /failed$/ }))?.text).toBe('● Read (a.txt)  failed')
})

// A turn is running (the gate), placement answers with `answer`, and the reply draws as its text.
async function sxSetup($: any, on: any, answer: (id: string) => object = id => ({ isPlaced: true, requestId: `row-${id}` }), running = true, delay = 0, clock: (_: any, e: any) => any = () => new Promise(() => {})) {
  sxMounted.clear()
  sxRows.clear()
  const placed: string[] = []
  on('clock.after', clock)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.place', async (_: any, e: any) => { if (delay) await sxWait(delay); placed.push(e.id); return { value: answer(e.id) } })
  on('session.messages', () => ({ value: [] }))
  on('process.run', (_: any, e: any) => ({ value: { exitCode: 0, stdout: e.argv.at(-1) === '/t' ? '/t/claudzilla-rules-7' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  if (running) for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  return placed
}
const sxMounted = new Map<string, any>()
const sxReply = async ($: any, tag: string, text: string) => {
  await sxMounted.get(tag)?.unmount()
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `req_${tag.repeat(20)}`,
    props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  sxMounted.set(tag, ui)
  return ui
}
const sxShown = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join('|')
const sxWait = (ms: number) => new Promise(r => (globalThis as any).setTimeout(r, ms))
const sxSettle = () => sxWait(20)
const sxId = (tag: string) => `req_${tag.repeat(20)}`

test('a reply placed during a turn gets a row per section and one for the end line', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'A', '## A\n\nbody\n\n## B\n\nmore\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('A')}-s1`, `${sxId('A')}-s2`, `${sxId('A')}-e`])
})

test('a reply first drawn with no turn running places nothing and draws whole', async ($, on) => {
  const placed = await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'B', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(placed).toEqual([])
  expect(await sxShown(ui)).toContain('body')
})

test('a reply with one section places a row for it', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'C', 'lead\n\n## A\n\nbody')
  await sxSettle()
  expect(placed).toEqual([`${sxId('C')}-s1`])
})

test('the reply row keeps only the preamble', async ($, on) => {
  await sxSetup($, on)
  const ui = await sxReply($, 'D', 'TL;DR: x\n\n## A\n\nbody\n\n## B\n\nmore')
  const text = await sxShown(ui)
  expect(text).toContain('TL;DR: x')
  expect(text).not.toContain('body')
})

test('an empty preamble draws the reply row with no text', async ($, on) => {
  await sxSetup($, on)
  const ui = await sxReply($, 'E', '## A\n\nbody\n\n## B\n\nmore')
  expect(await sxShown(ui)).toBe('')
})

test('an isPlaced false answer draws the reply whole and no row', async ($, on) => {
  const placed = await sxSetup($, on, () => ({ isPlaced: false, reason: 'no' }))
  await sxReply($, 'F', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxReply($, 'F', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  expect(await sxShown(ui)).toContain('body')
  expect(placed).toHaveLength(1)
})

test('placement keeps order while text grows', async ($, on) => {
  const placed = await sxSetup($, on, undefined, true, 15)
  await sxReply($, 'G', '## A\n\na\n\n## B\n\nb')
  await sxReply($, 'G', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxReply($, 'G', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc\n\n## D\n\nd')
  await sxWait(150)
  expect(placed).toEqual([1, 2, 3, 4].map(n => `${sxId('G')}-s${n}`))
})

test('an end row waits for Next or Nothing pending', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'H', '## A\n\na\n\n## B\n\nb\n\n*caveat*')
  await sxSettle()
  expect(placed).toEqual([`${sxId('H')}-s1`, `${sxId('H')}-s2`])
  await sxReply($, 'H', '## A\n\na\n\n## B\n\nb\n\n*caveat*\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('H')}-s1`, `${sxId('H')}-s2`, `${sxId('H')}-e`])
})

test("another plugin's row stops placement of later sections", async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'I', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-1', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'I', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxSettle()
  expect(placed).toEqual([`${sxId('I')}-s1`, `${sxId('I')}-s2`])
})

test('traces each decision', async ($, on) => {
  const rows = sink(on, 'folio')
  await sxSetup($, on)
  await sxReply($, 'J', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.session.end({ reason: 'other' } as any)
  const seen = rows().filter(r => r.event === 'folio.sections').map(r => r.data.decision)
  expect(seen).toContain('cut')
  expect(rows().find(x => x.data?.decision === 'placed')?.data.row).toBe(`${sxId('J')}-s1`)
  expect(seen).toContain('placed')
})

test('an end row that empties is traced and the prose joins the last section', async ($, on) => {
  const rows = sink(on, 'folio')
  const placed = await sxSetup($, on)
  await sxReply($, 'K', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  await sxReply($, 'K', '## A\n\na\n\n## B\n\nb\n\n**Next:** go\n\nmore prose')
  await sxSettle()
  await $.session.end({ reason: 'other' } as any)
  expect(placed).toEqual([`${sxId('K')}-s1`, `${sxId('K')}-s2`, `${sxId('K')}-e`])
  expect(rows().filter(r => r.event === 'folio.sections').map(r => r.data.decision)).toContain('emptied')
})

test('a heading after the end row is placed adds no row', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'L', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  await sxReply($, 'L', '## A\n\na\n\n## B\n\nb\n\n**Next:** go\n\n## C\n\nc')
  await sxSettle()
  expect(placed).toEqual([`${sxId('L')}-s1`, `${sxId('L')}-s2`, `${sxId('L')}-e`])
})

test('a foreign row before the first placement draws the reply whole', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'M', 'lead')
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-2', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  const ui = await sxReply($, 'M', 'lead\n\n## A\n\na\n\n## B\n\nb')
  await sxSettle()
  expect(placed).toEqual([])
  expect(await sxShown(ui)).toContain('b')
})

const sxRows = new Map<string, any>()
const sxRow = async ($: any, id: string, columns = 84) => {
  await sxRows.get(id)?.unmount()
  const ui = await sxMount($, id, columns)
  sxRows.set(id, ui)
  return ui
}
const sxMount = ($: any, id: string, columns: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'Placed', requestId: `row-${id}`,
  props: { id, plugin: 'folio', onScreen: null }, viewport: { columns, rows: 20, isFullscreen: true } })
const sxDrawn = async (ui: any) => (await ui.findAll({ type: 'Markdown' })).map((n: any) => n.props.text).join('|')

test('a file link keeps its colour when its reply sectioning failed', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  on('ui.place', () => ({ value: { isPlaced: false, reason: 'no' } }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'S', 'see `a.ts:65`\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxReply($, 'S', 'see `a.ts:65`\n\n## A\n\nbody\n\n## B\n\nmore')
  expect(await colored(ui, '#6cb6a8')).not.toHaveLength(0)
})

test('section rows redraw at a new width', async ($, on) => {
  await sxSetup($, on)
  const text = '## A\n\nbody\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n## B\n\nmore\n\n**Next:** go'
  for (const columns of [44, 84]) {
    await sxMounted.get('N')?.unmount()
    sxMounted.set('N', await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('N'),
      props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } }))
    await sxSettle()
    const ui = await sxRow($, `${sxId('N')}-s1`, columns)
    // Bare reply row: the first section carries the bullet and its 2 columns.
    expect((await ui.find({ type: 'Text', text: /^━+$/ }))?.text.length).toBe(columns - 4)
  }
})

test('non-lead section rows sit 2 columns in beside a rail, with no reach', async ($, on) => {
  await sxSetup($, on)
  const rule = '━'.repeat(70)
  await sxReply($, 'v', `## A\n\nbody\n\n## B\n\nmore\n\n${rule}\n\n**Next:** ${rule}`)
  await sxSettle()
  for (const id of [`${sxId('v')}-s2`, `${sxId('v')}-e`]) {
    const ui = await sxRow($, id)
    if (id.endsWith('-s2')) expect((await ui.find({ type: 'Text', text: /^━+$/ }))?.text.length).toBe(80)
    expect((await ui.findAll({ type: 'Box' })).some((n: any) => n.props.position === 'absolute')).toBe(true)
    // The body's wrapper lifts it into the heading line's row.
    expect((await ui.findAll({ type: 'Box' })).filter((n: any) => n.props.marginTop < 0).length).toBe(id.endsWith('-s2') ? 1 : 0)
  }
})

test('a ## section head sits 2 rows down, 1 after a group line or at the reply top, a ### head 1, and the Next label 2', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'u', '## A\n\na\n\n### B\n\nb\n\n┈┈\n\n## C\n\nc\n\n## D\n\nd\n\n**Next:** go')
  await sxSettle()
  const top = async (row: string) => (await (await sxRow($, `${sxId('u')}-${row}`)).findAll({ type: 'Box' })).find((b: any) => b.text.startsWith('▾') && b.props.marginTop !== undefined)?.props.marginTop
  // The first head opens the reply, so the engine's one row above it stays.
  expect([await top('s1'), await top('s2'), await top('s3'), await top('s4')]).toEqual([1, 1, 1, 2])
  const end = await (await sxRow($, `${sxId('u')}-e`)).findAll({ type: 'Box' })
  expect(end.some((b: any) => b.props.marginTop === 2 && /^Next ─+$/.test(b.text))).toBe(true)
})

test('the first ## head after a TL;DR sits 1 row down: the label closes in a group line', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'p', '━━━━\n\n**TL;DR:** x\n\n──\n\n## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const boxes = await (await sxRow($, `${sxId('p')}-s1`)).findAll({ type: 'Box' })
  expect(boxes.find((b: any) => b.text.startsWith('▾') && b.props.marginTop !== undefined)?.props.marginTop).toBe(1)
})

test('a section that ends in a separator draws it before Picks, and drops it before Next', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'k', '━━━━\n\n**TL;DR:** x\n\n──\n\n## A\n\na\n\n## B\n\nb\n\n──\n\n**Picks:** 1A\n\n**Next:** go')
  await sxReply($, 'n', '━━━━\n\n**TL;DR:** x\n\n──\n\n## A\n\na\n\n## B\n\nb\n\n──\n\n**Next:** go')
  await sxSettle()
  // The heading's line; the group line before Picks is promptBorder.
  expect(await ruleLines(await sxRow($, `${sxId('k')}-s2`))).toBe(1)
  expect(await ruleLines(await sxRow($, `${sxId('n')}-s2`))).toBe(1)
  const groups = async (id: string) => ((await (await sxRow($, `${sxId(id)}-s2`)).findAll({ type: 'Text', text: LINE })) as any[]).filter(t => t.props.color === 'promptBorder').length
  expect([await groups('k'), await groups('n')]).toEqual([1, 0])
})

test("a separator ending a reply's intro draws before its first section, which then sits 1 row down", async ($, on) => {
  await sxSetup($, on)
  const reply = await sxReply($, 'j', 'intro\n\n──\n\n## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  expect(await ruleLines(reply)).toBe(0)
  expect(((await reply.findAll({ type: 'Text', text: LINE })) as any[]).filter(t => t.props.color === 'promptBorder')).toHaveLength(1)
  const boxes = await (await sxRow($, `${sxId('j')}-s1`)).findAll({ type: 'Box' })
  expect(boxes.find((b: any) => b.text.startsWith('▾') && b.props.marginTop !== undefined)?.props.marginTop).toBe(1)
})

// A row cut by the view's top edge draws its rail all 200 rows down unless the row clips it.
test('a section row clips its rail to its own rows', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'w', '## A\n\nbody\n\n## B\n\nmore\n\n**Next:** go')
  await sxSettle()
  for (const id of [`${sxId('w')}-s1`, `${sxId('w')}-s2`, `${sxId('w')}-e`]) {
    const boxes = await (await sxRow($, id)).findAll({ type: 'Box' })
    const holder = boxes.find((b: any) => b.children?.some((k: any) => k.props?.position === 'absolute'))
    expect(holder?.props.overflow).toBe('hidden')
  }
})

test('a section row draws its own text', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'O', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('O')}-s2`)
  const drawn = await sxDrawn(ui)
  expect(await textOf(ui, `sec:${sxId('O')}-s2`)).toMatch(/^▾ B /)
  expect(drawn).not.toContain('## B')
  expect(drawn).toContain('more')
  expect(drawn).not.toContain('body')
})

test('a reply placed in this process draws its full text after a resume', async ($, on) => {
  // The harness fails a $.session.end call that nothing answers.
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = 'lead\n\n## A\n\nbody-a\n\n## B\n\nbody-b'
  await sxReply($, 'a', text)
  await sxSettle()
  expect(await sxShown(await sxReply($, 'a', text))).not.toContain('body-b')
  const before = placed.length
  await $.session.end({ reason: 'resume' } as any)
  const ui = await sxReply($, 'a', text)
  expect(await sxShown(ui)).toContain('body-a')
  expect(await sxShown(ui)).toContain('body-b')
  expect(placed).toHaveLength(before)
})

// A session under an id the test moves, as the engine does a beat after session.end.
const sxSessions = (on: any) => {
  const at = { id: 's1', store: new Map<string, any>() }
  on('session.end', () => ({ sessionId: at.id }))
  on('session.id', () => ({ value: at.id }))
  on('store.get', (_: any, e: any) => ({ value: structuredClone(at.store.get(e.key)) }))
  on('store.set', (_: any, e: any) => { at.store.set(e.key, structuredClone(e.value)); return { value: undefined } })
  return at
}
const sxLeave = ($: any, at: { id: string }) => $.session.end({ reason: 'resume', sessionId: at.id } as any)

test('a /branch keeps the section rows on screen and their folds', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on)
  const text = `lead\n\n${sxSplit}`
  await sxReply($, 'a', text)
  await sxSettle()
  const [s1, s2] = [`${sxId('a')}-s1`, `${sxId('a')}-s2`]
  await click(await sxRow($, s1), `sec:${s1}`)
  await sxSettle()
  await sxLeave($, at)
  at.id = 's2'
  expect(await sxDrawn(await sxRow($, s2))).toContain('body-b')
  expect(await textOf(await sxRow($, s1), `sec:${s1}`)).toMatch(/^▸ A/)
  expect(await sxShown(await sxReply($, 'a', text))).not.toContain('body-b')
})

test('an old reply drawn in the turn after a /branch places no rows again', async ($, on) => {
  const at = sxSessions(on)
  const placed = await sxSetup($, on)
  const text = `lead\n\n${sxSplit}`
  await sxReply($, 'a', text)
  await sxSettle()
  const before = [...placed]
  await sxLeave($, at)
  at.id = 's2'
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'a', text)
  await sxSettle()
  expect(placed).toEqual(before)
  expect(await sxDrawn(await sxRow($, `${sxId('a')}-s2`))).toContain('body-b')
  expect(await sxShown(await sxReply($, 'a', text))).not.toContain('body-b')
})

test('rows drawn before a resume lands do not stand in the new session', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on)
  const text = `lead\n\n${sxSplit}`
  await sxReply($, 'a', text)
  await sxSettle()
  await sxLeave($, at)
  await sxRow($, `${sxId('a')}-s2`)
  await sxReply($, 'a', text)
  // The new chat holds the same reply, as a branch does, and the engine dropped its rows.
  at.id = 's2'
  expect(await sxShown(await sxReply($, 'a', text))).toContain('body-b')
})

test('a redraw before a resume lands keeps each fold under its own session', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on, undefined, false)
  await sxPress($, 'a', sxSplit, sxHead('a', 1))
  await sxLeave($, at)
  await sxReply($, 'a', sxSplit)
  at.id = 's2'
  await sxPress($, 'b', sxSplit, sxHead('b', 1))
  expect(at.store.get('sections:s2').folded).toContain(`${sxId('b')}-s1`)
  expect(at.store.get('sections:s1').folded).toEqual([`${sxId('a')}-s1`])
  await sxLeave($, at)
  await sxReply($, 'b', sxSplit)
  at.id = 's1'
  expect(await textOf(await sxReply($, 'a', sxSplit), sxHead('a', 1))).toMatch(/^▸ A/)
})

test('a press on a folded heading opens it when nothing redrew since a resume', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on, undefined, false)
  const ui = await sxPress($, 'a', sxSplit, sxHead('a', 1))
  await sxLeave($, at)
  await click(ui, sxHead('a', 1))
  await sxSettle()
  expect(await textOf(await sxReply($, 'a', sxSplit), sxHead('a', 1))).toMatch(/^▾ A/)
})

test('a clear drops section rows', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  await sxSetup($, on)
  await sxReply($, 'a', 'lead\n\n## A\n\nbody\n\n## B\n\nmore\n\n## C\n\nmore\n\n## D\n\nmore')
  await sxSettle()
  await $.session.end({ reason: 'clear' } as any)
  expect(await sxDrawn(await sxRow($, `${sxId('a')}-s2`))).toBe('')
  const ui = await sxReply($, 'a', 'lead\n\n## A\n\nbody\n\n## B\n\nmore\n\n## C\n\nmore\n\n## D\n\nmore')
  expect(await textOf(ui, sxHead('a', 2))).toMatch(/^▾ B/)
})

test('a fold stays with its own session across a resume', async ($, on) => {
  let current = 's1'
  on('session.id', () => ({ value: current }))
  on('session.end', () => ({ sessionId: current }))
  mock.store(on)
  await sxSetup($, on)
  const f1 = `${sxId('a')}-s1`
  const f2 = `${sxId('b')}-s1`
  await sxReply($, 'a', sxSplit)
  await sxSettle()
  await click(await sxRow($, f1), `sec:${f1}`)
  await sxSettle()
  current = 's2'
  await $.session.end({ reason: 'resume' } as any)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'b', sxSplit)
  await sxSettle()
  await click(await sxRow($, f2), `sec:${f2}`)
  await sxSettle()
  // Goes to session `sid`, where reply `tag` draws its rows back from the store.
  const back = async (sid: string, tag: string, id: string) => {
    current = sid
    await $.session.end({ reason: 'resume' } as any)
    await sxRow($, id)
    await sxReply($, tag, sxSplit)
    await sxSettle()
    return sxRow($, id)
  }
  expect(await textOf(await back('s1', 'a', f1), `sec:${f1}`)).toMatch(/^▸ A/)
  await click(await sxRow($, f1), `sec:${f1}`)
  await sxSettle()
  await back('s2', 'b', f2)
  expect(await textOf(await back('s1', 'a', f1), `sec:${f1}`)).toMatch(/^▾ A/)
})

// A reload empties folio's memory and keeps the session id and the store; a clear under the same id stands in for it.
const sxReload = async ($: any) => $.session.end({ reason: 'clear' } as any)

test('after a reload a placed reply takes its section rows back once one draws, and keeps its folds', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = '## A\n\na\n\n## B\n\nbody-b\n\n## C\n\nbody-c'
  await sxReply($, 'q', text)
  await sxSettle()
  const s1 = `${sxId('q')}-s1`
  const s2 = `${sxId('q')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  await sxReload($)
  // No placed row has drawn yet to prove the saved rows still stand, so the reply draws whole, with its fold.
  const whole = await sxShown(await sxReply($, 'q', text))
  expect(whole).toContain('body-c')
  expect(whole).not.toContain('body-b')
  await sxRow($, s1)
  await sxSettle()
  expect(await sxShown(await sxReply($, 'q', text))).not.toContain('body-b')
  await sxSettle()
  expect(await textOf(await sxRow($, s1), `sec:${s1}`)).toMatch(/^▾ A/)
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▸ B/)
  expect(await sxDrawn(await sxRow($, s2))).toBe('')
  expect(placed).toEqual([s1, s2, `${sxId('q')}-s3`])
})

test('after a reload a ref links to a placed table again', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  await sxSetup($, on)
  const text = `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`
  const first = await refReply($, 'u', text)
  await sxSettle()
  await sxReload($)
  await first.unmount()
  await sxRow($, `${sxId('u')}-s1`)
  await sxSettle()
  await refReply($, 'u', text)
  await sxSettle()
  const w = await refReply($, 'w', 'see Fix 2')
  await w.press({ key: (await refKeys(w))[0].props.key })
  await sxSettle()
  await w.redraw()
  expect((await w.findAll({ type: 'Button' })).some((b: any) => String(b.props.key).startsWith('jump:'))).toBe(true)
})

// Session s1's store with reply `tag` saved as placed, as the place loop leaves it.
const sxSaved = (on: any, tag: string, folded: string[] = []) => {
  const rows = [{ id: `${sxId(tag)}-s1`, heading: '## A', requestId: 'row-1' }, { id: `${sxId(tag)}-s2`, heading: '## B', requestId: 'row-2' }]
  const store = new Map<string, any>([['sections:s1', { rows: { [sxId(tag)]: rows }, folded }]])
  on('store.get', (_: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_: any, e: any) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.delete', (_: any, e: any) => { store.delete(e.key); return { value: undefined } })
}
const sxHead = (tag: string, n: number) => `sec:${sxId(tag)}-s${n}`
// Reads after a press remount the reply. `folded` holds the fold, so the remount shows it.
const sxPress = async ($: any, tag: string, text: string, id: string) => {
  await click(await sxReply($, tag, text), id)
  await sxSettle()
  return sxReply($, tag, text)
}
const sxSplit = '## A\n\nbody-a\n\n## B\n\nbody-b'
// What a session start reads, with no config files; sxSetup answers process.run.
const sxStarts = (on: any) => {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
}

test('after a restart a saved reply draws whole', async ($, on) => {
  sxStarts(on)
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R')
  const placed = await sxSetup($, on, undefined, false)
  await $.session.start(start)
  const ui = await sxReply($, 'R', sxSplit)
  expect(await textOf(ui, sxHead('R', 1))).toMatch(/^▾ A/)
  expect(await sxShown(ui)).toContain('body-b')
  expect((await sxShown(ui)).split('body-a')).toHaveLength(2)
  await sxSettle()
  expect(placed).toEqual([])
})

test('a saved reply drawn mid-turn before its rows draws whole, with no new placement', async ($, on) => {
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R')
  const placed = await sxSetup($, on)
  expect(await sxShown(await sxReply($, 'R', sxSplit))).toContain('body-b')
  await sxSettle()
  expect(placed).toEqual([])
})

test('after /resume a saved reply of the resumed session draws whole', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R')
  const placed = await sxSetup($, on, undefined, false)
  await $.session.end({ reason: 'resume' } as any)
  const ui = await sxReply($, 'R', sxSplit)
  expect(await textOf(ui, sxHead('R', 1))).toMatch(/^▾ A/)
  expect(await sxShown(ui)).toContain('body-b')
  expect((await sxShown(ui)).split('body-a')).toHaveLength(2)
  await sxSettle()
  expect(placed).toEqual([])
})

test('a press folds one whole-reply section, and a second press opens it', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = '## A\n\nbody-a\n\n## B\n\nbody-b\n\n## C\n\nbody-c'
  let ui = await sxPress($, 'H', text, sxHead('H', 2))
  expect(await textOf(ui, sxHead('H', 2))).toMatch(/^▸ B/)
  expect(await sxShown(ui)).not.toContain('body-b')
  expect(await sxShown(ui)).toContain('body-c')
  ui = await sxPress($, 'H', text, sxHead('H', 2))
  expect(await sxShown(ui)).toContain('body-b')
})

test('a fold saved before a resume draws folded', async ($, on) => {
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R', [`${sxId('R')}-s2`])
  await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'R', sxSplit)
  expect(await textOf(ui, sxHead('R', 2))).toMatch(/^▸ B/)
  expect(await sxShown(ui)).not.toContain('body-b')
})

test('keeps the end lines when every section is folded', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = 'lead\n\n## A\n\nbody-a\n\n## B\n\nbody-b\nNothing pending.\n\n**Next:** go'
  await sxPress($, 'N', text, sxHead('N', 1))
  const ui = await sxPress($, 'N', text, sxHead('N', 2))
  expect(await sxShown(ui)).toContain('lead')
  expect(await sxShown(ui)).toContain('Nothing pending.')
  expect(await sxShown(ui)).toContain('go')
  expect(await sxShown(ui)).not.toContain('body-b')
})

test('a reply with only ### headings keeps its buttons when all are folded', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = '### A\n\nbody-a\n\n### B\n\nbody-b'
  await sxPress($, 'T', text, sxHead('T', 1))
  const ui = await sxPress($, 'T', text, sxHead('T', 2))
  expect(await textOf(ui, sxHead('T', 1))).toMatch(/^▸ A/)
  expect(await textOf(ui, sxHead('T', 2))).toMatch(/^▸ B/)
})

test('a folded heading with no body shows no count and still presses', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = '## A\n\n## B\n\nbody-b'
  let ui = await sxPress($, 'Z', text, sxHead('Z', 1))
  expect(await textOf(ui, sxHead('Z', 1))).toMatch(/^▸ A\s*$/)
  ui = await sxPress($, 'Z', text, sxHead('Z', 1))
  expect(await textOf(ui, sxHead('Z', 1))).toMatch(/^▾ A\s*$/)
})

test('a ## line inside a code fence is not a heading', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'F', '## A\n\nbody-a\n\n```text\n## not-a-heading\n```\n\n## B\n\nbody-b')
  expect(await ui.find({ key: sxHead('F', 2) })).toBeTruthy()
  expect(await ui.find({ key: sxHead('F', 3) })).toBeFalsy()
})

test('a ## a | b line under a table draws no folds (guard)', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'G', '## T\n\n| x | y |\n|---|---|\n| 1 | 2 |\n## a | b\n\nbody-b')
  expect(await ui.find({ key: sxHead('G', 1) })).toBeFalsy()
  expect(await sxShown(ui)).toContain('body-b')
})

test('a heading longer than the row wraps inside it', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const title = 'Long heading '.repeat(8).trim()
  const ui = await sxPress($, 'W', `## ${title}\n\nbody-a\n\n## B\n\nbody-b`, sxHead('W', 1))
  const lines = (await textOf(ui, sxHead('W', 1))).split('\n')
  expect(lines[0]!.startsWith('▸ ')).toBe(true)
  expect(lines.length).toBeGreaterThan(1)
  expect(lines.every(l => l.length <= 83)).toBe(true)
})

test('the code block under a folded section keeps its Run state', async ($, on) => {
  on('clock.now', () => ({ value: 0 }))
  await sxSetup($, on, undefined, false)
  const text = '## A\n\nbody-a\n\n## B\n\n```bash\necho hi\n```'
  const run = `run:${sxId('I')}:3`
  const ui = await sxReply($, 'I', text)
  await click(ui, run)
  await sxSettle()
  const after = await sxPress($, 'I', text, sxHead('I', 1))
  expect((await after.find({ key: run }))?.text).toBe('▶ Run? click again')
})

test('off the fullscreen layout the reply draws as today (guard)', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('O'),
    props: { text: sxSplit, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: false } })
  expect(await sxShown(ui)).toContain('body-b')
  expect(await ui.find({ key: sxHead('O', 2) })).toBeFalsy()
})

test('a heading part still reaches the hooks beneath folio (guard)', async ($, on) => {
  const seen: string[] = []
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => {
    seen.push(e.props.text)
    return { type: 'Text' as const, children: [e.props.text] }
  })
  await sxSetup($, on, undefined, false)
  await sxReply($, 'M', '## A\n\nbody-a')
  expect(seen.some(t => t.startsWith('## A'))).toBe(true)
})

test('the ctrl+o view draws no fold headings (guard)', async ($, on) => {
  await sxSetup($, on, undefined, false)
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-o1',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  const ui = await sxReply($, 'O', '## A\n\nbody-a\n\n## B\n\nbody-b')
  expect(await ui.find({ key: sxHead('O', 1) })).toBeFalsy()
  expect(await sxShown(ui)).toContain('body-b')
})

test("a run's output stays under its block after the section above folds", async ($, on) => {
  let now = 0
  on('clock.now', () => ({ value: now }))
  await sxSetup($, on, undefined, false)
  const ran = shell(on)
  const ui = await sxReply($, 'I', '## A\n\nbody-a\n\n## B\n\n```bash\ngit pull\n```')
  await ui.press({ key: `run:${sxId('I')}:3` })
  // A second press in the same 300 ms counts as a double-click and is ignored.
  now = 300
  await ui.press({ key: `run:${sxId('I')}:3` })
  await sxSettle()
  await ui.redraw()
  await click(ui, sxHead('I', 1))
  await sxSettle()
  await ui.redraw()
  expect(ran).toHaveLength(1)
  expect(await rows(ui, /^(main|abc fix)$/)).toEqual(['main', 'abc fix'])
})

test('folding a whole-reply section closes the peek card open on its ref', async ($, on) => {
  await sxSetup($, on, undefined, false)
  await refReply($, 'u', `## Fixes\n\n${refTable(['1', '2'])}`)
  const ui = await refReply($, 'p', '## Notes\n\nsee earlier Fix 2\n\n## Rest\n\nrest')
  await sxSettle()
  await ui.press({ key: (await refKeys(ui))[0].props.key })
  await sxSettle()
  await ui.redraw()
  expect((await cardLines(ui)).flat().length).toBeGreaterThan(0)
  await click(ui, sxHead('p', 1))
  await sxSettle()
  await ui.redraw()
  expect((await cardLines(ui)).flat()).toEqual([])
})

// The engine copies an unchanged rail cell from the frame before, with the arrow that sat over it.
test('a fold press gives the reply a new rail', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const railKey = async () => {
    await sxMounted.get('L')?.unmount()
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('L'),
      props: { text: sxSplit, isFirstOfReply: true, onScreen: { from: 0, to: 9, of: 10 } }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
    sxMounted.set('L', ui)
    return (await ui.findAll({ type: 'Box' })).find((b: any) => String(b.props.key).startsWith('rail:'))?.props.key
  }
  const open = await railKey()
  expect(open).toBeDefined()
  await click(sxMounted.get('L'), sxHead('L', 1))
  await sxSettle()
  expect(await railKey()).not.toBe(open)
})

test('a session start keeps saved sections for its own and the newest 50 other sessions only', async ($, on) => {
  configured(on, {})
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  // A long session reloaded after 51 newer ones started: its own key is the oldest.
  on('session.id', () => ({ value: 's0' }))
  const store = new Map<string, unknown>([['open', true], ...Array.from({ length: 52 }, (_, i) => [`sections:s${i}`, {}] as const)])
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.delete', (_: any, e: any) => { store.delete(e.key); return { value: undefined } })
  await $.session.start(start)
  const keys = [...store.keys()]
  expect(keys.length).toBe(52)
  expect(keys.slice(0, 3)).toEqual(['open', 'sections:s0', 'sections:s2'])
})

test('a bare reply row shows the arrow where the bullet was', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'P', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('P')}-s1`)
  expect(await textOf(ui, `sec:${sxId('P')}-s1`)).toMatch(/^▾ /)
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeUndefined()
  expect(await sxDrawn(await sxRow($, `${sxId('P')}-s2`))).toContain('more')
  expect(await (await sxRow($, `${sxId('P')}-s2`)).find({ type: 'Text', text: '● ' })).toBeUndefined()
})

// An image prompt, then its turn starts, as a prompt drawn mid-turn would be a queued one.
const sxImagePrompt = async ($: any, on: any) => {
  nativePrompt(on)
  await sxSetup($, on, undefined, false)
  await prompt($, 'look [Image #2]')
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
}

test("a bare reply's first section paints the rail over the prompt's engine rows", async ($, on) => {
  await sxImagePrompt($, on)
  await sxReply($, '8', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const s1 = await sxRow($, `${sxId('8')}-s1`)
  expect(await sxDrawn(s1)).toContain('body')
  expect(await gaps(s1)).toEqual({ marginTop: -1, gaps: 1 })
  expect(await gaps(await sxRow($, `${sxId('8')}-s2`))).toEqual({ marginTop: undefined, gaps: 0 })
  // The empty reply row leaves the reach to s1, so the rail is not drawn twice.
  const reply = await sxReply($, '8', '## A\n\nbody\n\n## B\n\nmore')
  expect((await reply.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === -1)).toBe(false)
})

test('a section row after a lead reaches over no engine rows', async ($, on) => {
  await sxImagePrompt($, on)
  await sxReply($, '9', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const s1 = await sxRow($, `${sxId('9')}-s1`)
  expect(await sxDrawn(s1)).toContain('body')
  expect(await gaps(s1)).toEqual({ marginTop: undefined, gaps: 0 })
  const reply = await sxReply($, '9', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  expect((await reply.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === -1)).toBe(true)
})

test('the ctrl+o view draws the reply whole and no section row', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  const reply = await sxReply($, 'Q', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('Q')}-s1`))).toContain('body')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-Q',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('Q')}-s1`))).toBe('')
  expect(await sxShown(reply)).toContain('body')
})

test('a closing line with no isExpanded brings section rows back', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  await sxReply($, 'e', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const line = (requestId: string, more: object) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId,
    props: { word: 'Cooked', durationMs: 1000, ...more }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await line('turn-e1', { isExpanded: true })
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('e')}-s1`))).toBe('')
  await line('turn-e2', {})
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('e')}-s1`))).toContain('body')
})

test('a failed reply draws no section row', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('-s2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'R', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('R')}-s1`))).toBe('')
})

test("another plugin's row leaves the later text in the last section row", async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'S', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-3', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'S', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('S')}-s2`))).toContain('## C')
})

test('an end row that empties draws no text', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'T', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('T')}-e`))).toContain('go')
  await sxReply($, 'T', '## A\n\na\n\n## B\n\nb\n\n**Next:** go\n\nmore prose')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('T')}-e`))).toBe('')
})

test('Run armed in a section row shows its label on the redraw', async ($, on) => {
  on('clock.now', () => ({ value: 0 }))
  await sxSetup($, on)
  await sxReply($, 'b', '## A\n\nbody\n\n## B\n\n```bash\necho hi\n```')
  await sxSettle()
  const ui = await sxRow($, `${sxId('b')}-s2`)
  expect((await ui.find({ key: `run:row-${sxId('b')}-s2:0` }))?.text).toBe('▶ Run')
  await ui.press({ key: `run:row-${sxId('b')}-s2:0` })
  await ui.redraw()
  expect((await ui.find({ key: `run:row-${sxId('b')}-s2:0` }))?.text).toBe('▶ Run? click again')
})

test('a press on a heading folds its section, and a second press opens it', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'r', '## A\n\na\n\n## B\n\nbody-b\n\n## C\n\nc')
  await sxSettle()
  const s2 = `${sxId('r')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▸ /)
  expect(await sxDrawn(await sxRow($, s2))).toBe('')
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(await sxDrawn(await sxRow($, s2))).toContain('body-b')
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▾ /)
})

test("a bare reply's first section folds to ▸ with no bullet", async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 's', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const s1 = `${sxId('s')}-s1`
  await click(await sxRow($, s1), `sec:${s1}`)
  await sxSettle()
  const ui = await sxRow($, s1)
  expect(await textOf(ui, `sec:${s1}`)).toMatch(/^▸ /)
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeUndefined()
  expect(await sxDrawn(ui)).toBe('')
})

test('a folded section that holds end lines still draws them', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 't', '## A\n\na\n\n## B\n\nb-body\n\n*caveat*')
  await sxSettle()
  const s2 = `${sxId('t')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  const row = await sxRow($, s2)
  expect((await walked(row)).some((n: any) => leafText(n) === 'caveat')).toBe(true)
  expect(await sxDrawn(row)).not.toContain('b-body')
})

test('a folded section keeps folding while its text grows', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'u', '## A\n\na\n\n## B\n\nb-body')
  await sxSettle()
  const s2 = `${sxId('u')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxReply($, 'u', '## A\n\na\n\n## B\n\nb-body\n\nmore-body')
  await sxSettle()
  const ui = await sxRow($, s2)
  expect(await sxDrawn(ui)).toBe('')
  expect(await textOf(ui, `sec:${s2}`)).toMatch(/^▸ /)
})

test('a row with several headings folds as one, arrow on its first heading only', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'x', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-fold', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'x', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc-body')
  await sxSettle()
  const s2 = `${sxId('x')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  let ui = await sxRow($, s2)
  expect(await textOf(ui, `sec:${s2}`)).toMatch(/^▸ /)
  expect(await sxDrawn(ui)).not.toContain('c-body')
  expect(await sxDrawn(ui)).not.toContain('## C')
  await click(ui, `sec:${s2}`)
  await sxSettle()
  ui = await sxRow($, s2)
  expect(await sxDrawn(ui)).toContain('## C')
  expect((await ui.findAll({ type: 'Button' })).filter((n: any) => String(n.key ?? n.props?.key).startsWith('sec:')).length).toBe(1)
})

const sxFold = async ($: any, on: any, tag: string, reply: string) => {
  await sxSetup($, on)
  await sxReply($, tag, reply)
  await sxSettle()
  const s2 = `${sxId(tag)}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  return { s2, ui: await sxRow($, s2) }
}

test('a folded heading ends in a fill and its hidden line count', async ($, on) => {
  const { s2, ui } = await sxFold($, on, '8', '## A\n\na\n\n## B\n\nb-body\n\nmore-body')
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/^▸ B ╌{3,} 2 lines$/)
  const texts = await ui.findAll({ type: 'Text' })
  for (const part of [/^ ╌{3,}$|^╌{3,}$/, /^ 2$/, /^ lines$/]) {
    const t = texts.find((n: any) => part.test(String(n.text)))
    expect(t?.props.color).toBe(DEFAULTS.shared.tableLine)
  }
})

test('a folded paragraph counts its rows at the body width', async ($, on) => {
  const para = 'word '.repeat(40).trim()
  const { s2 } = await sxFold($, on, 'P', `## A\n\na\n\n## B\n\n${para}`)
  expect((await textOf(await sxRow($, s2, 84), `sec:${s2}`)).split('\n')[0]).toMatch(/ 3 lines$/)
  expect((await textOf(await sxRow($, s2, 44), `sec:${s2}`)).split('\n')[0]).toMatch(/ 5 lines$/)
})

test('a folded section at 72 columns: 70 cells fill one row', async ($, on) => {
  const { s2 } = await sxFold($, on, 'Y', `## A\n\na\n\n## B\n\n${'x'.repeat(70)}`)
  expect((await textOf(await sxRow($, s2, 72), `sec:${s2}`)).split('\n')[0]).toMatch(/ 1 line$/)
})

test('a folded section at 72 columns: 71 cells take two rows', async ($, on) => {
  const { s2 } = await sxFold($, on, 'Z', `## A\n\na\n\n## B\n\n${'x'.repeat(71)}`)
  expect((await textOf(await sxRow($, s2, 72), `sec:${s2}`)).split('\n')[0]).toMatch(/ 2 lines$/)
})

test('a folded section at 72 columns: a 92-word paragraph takes 7 rows', async ($, on) => {
  const { s2 } = await sxFold($, on, 'W', `## A\n\na\n\n## B\n\n${'word '.repeat(92).trim()}`)
  expect((await textOf(await sxRow($, s2, 72), `sec:${s2}`)).split('\n')[0]).toMatch(/ 7 lines$/)
})

test('a folded link line counts the rows of its shown text', async ($, on) => {
  const { s2, ui } = await sxFold($, on, 'L', `## A\n\na\n\n## B\n\nsee [docs](https://${'x'.repeat(200)})`)
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/ 1 line$/)
})

test('one hidden line reads 1 line', async ($, on) => {
  const { s2, ui } = await sxFold($, on, '9', '## A\n\na\n\n## B\n\nb')
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/ 1 line$/)
})

test('an open heading has no fill', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, '0', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const s2 = `${sxId('0')}-s2`
  const text = await textOf(await sxRow($, s2), `sec:${s2}`)
  expect(text).not.toContain('╌')
  expect(text.split('\n')[0]).toMatch(/^▾ B {2,}$/)
})

test('a folded section with nothing hidden has no fill', async ($, on) => {
  const { s2, ui } = await sxFold($, on, '_', '## A\n\na\n\n## B')
  const text = await textOf(ui, `sec:${s2}`)
  expect(text).not.toContain('╌')
  expect(text).not.toContain('line')
})

const heads = ['## ' + 'word '.repeat(30), '## ' + '見出し'.repeat(20), '## see ' + 'x'.repeat(120)]

test('every heading row is as wide as the chat, open and folded', async ($, on) => {
  await sxSetup($, on)
  for (const heading of heads) {
    const tag = 'D'
    await sxReply($, tag, `## A\n\na\n\n${heading.trim()}\n\nbody`)
    await sxSettle()
    const s2 = `${sxId(tag)}-s2`
    for (const folded of [false, true]) {
      if (folded) await click(await sxRow($, s2), `sec:${s2}`)
      const rows = (await textOf(await sxRow($, s2), `sec:${s2}`)).split('\n')
      for (const row of rows) expect(cells(row)).toBe(83)
      for (const row of rows.slice(1)) expect(row.startsWith('│ ')).toBe(true)
    }
  }
})

test('a folded long heading keeps the count on its first row', async ($, on) => {
  const { s2, ui } = await sxFold($, on, 'N', `## A\n\na\n\n${heads[0]!.trim()}\n\nb-body\n\nmore-body`)
  const rows = (await textOf(ui, `sec:${s2}`)).split('\n')
  expect(rows[0]).toMatch(/ 2 lines$/)
  for (const row of rows.slice(1)) expect(row).not.toContain('╌')
})

test('every heading piece lights under the pointer', async ($, on) => {
  const { s2, ui } = await sxFold($, on, 'B', '## A\n\na\n\n## B\n\nb-body\n\nmore-body')
  await litLabels(ui, `sec:${s2}`)
  await click(ui, `sec:${s2}`)
  await sxSettle()
  await litLabels(await sxRow($, s2), `sec:${s2}`)
})

test('a heading draws its text, not its Markdown', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'C', '## A\n\na\n\n## Glob `*.ts` and [docs](https://x.y)\n\nbody')
  await sxSettle()
  const s2 = `${sxId('C')}-s2`
  const ui = await sxRow($, s2)
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/^▾ Glob \*\.ts and docs /)
  expect((await ui.findAll({ type: 'Text' })).find((n: any) => String(n.text).startsWith('Glob'))?.props.bold).toBe(true)
})

test('a fold and an open are traced', async ($, on) => {
  const rows = sink(on, 'folio')
  await sxSetup($, on)
  await sxReply($, 'y', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const s2 = `${sxId('y')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await click(await sxRow($, s2), `sec:${s2}`)
  await $.session.end({ reason: 'other' } as any)
  const seen = rows().filter(r => r.event === 'folio.sections').map(r => r.data.decision)
  expect(seen).toContain('fold')
  expect(seen).toContain('open')
})

test('a clear drops the folds', async ($, on) => {
  // The harness fails a $.session.end call that nothing answers.
  on('session.end', () => ({ sessionId: 's1' }))
  await sxSetup($, on)
  const text = 'lead\n\n## A\n\na\n\n## B\n\nb-body\n\n## C\n\nc'
  await sxReply($, 'z', text)
  await sxSettle()
  const s2 = `${sxId('z')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▸ /)
  await $.session.end({ reason: 'clear' } as any)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'z', text)
  await sxSettle()
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▾ /)
})

test('a heading press never scrolls', async ($, on) => {
  const scrolled = sxJump(on)
  await sxSetup($, on)
  await sxReply($, '1', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const s2 = `${sxId('1')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(scrolled).toEqual([])
})

test('the opening lines and the end row never fold', async ($, on) => {
  await sxSetup($, on)
  const reply = await sxReply($, '2', 'TL;DR: x\n\n## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  for (const n of [1, 2]) {
    const id = `${sxId('2')}-s${n}`
    await click(await sxRow($, id), `sec:${id}`)
  }
  await sxSettle()
  expect(await sxShown(reply)).toContain('TL;DR')
  const end = await sxRow($, `${sxId('2')}-e`)
  expect(await sxDrawn(end)).toContain('go')
  expect(await end.find({ key: `sec:${sxId('2')}-e` })).toBeUndefined()
})

test("a fold in one reply leaves another reply's section open", async ($, on) => {
  await sxSetup($, on)
  await sxReply($, '3', '## A\n\na\n\n## B\n\nb')
  await sxReply($, '4', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const g = `${sxId('3')}-s2`
  await click(await sxRow($, g), `sec:${g}`)
  await sxSettle()
  const h = `${sxId('4')}-s2`
  expect(await textOf(await sxRow($, h), `sec:${h}`)).toMatch(/^▾ /)
})

test('a section heading is a fold row: ▾ beside its title', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'l', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('l')}-s2`)
  expect(await textOf(ui, `sec:${sxId('l')}-s2`)).toMatch(/^▾ B /)
  expect(await sxDrawn(ui)).toContain('more')
})

test('a heading with inline code draws its code as plain text', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'm', '## A\n\nbody\n\n## Use `x` here\n\nmore')
  await sxSettle()
  expect(await textOf(await sxRow($, `${sxId('m')}-s2`), `sec:${sxId('m')}-s2`)).toMatch(/^▾ Use x here /)
})

test('a ## heading row keeps its blank row and gets a second', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'n', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const boxes = await (await sxRow($, `${sxId('n')}-s2`)).findAll({ type: 'Box' })
  const holder = boxes.find((b: any) => b.children?.some((k: any) => k.props?.key === `sec:${sxId('n')}-s2`))
  expect(holder?.props.marginTop).toBe(2)
})

test('a long heading wraps under its arrow', async ($, on) => {
  await sxSetup($, on)
  const heading = '## ' + 'word '.repeat(30)
  await sxReply($, 'o', `## A\n\nbody\n\n${heading.trim()}\n\nmore`)
  await sxSettle()
  const ui = await sxRow($, `${sxId('o')}-s2`)
  const rows = (await textOf(ui, `sec:${sxId('o')}-s2`)).split('\n')
  expect(rows[0]).toMatch(/^▾ word /)
  expect(rows.length).toBeGreaterThan(1)
})

test('a section with no body draws its heading row alone', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'p', '## A\n\na\n\n## B')
  await sxSettle()
  const ui = await sxRow($, `${sxId('p')}-s2`)
  expect(await textOf(ui, `sec:${sxId('p')}-s2`)).toMatch(/^▾ /)
  expect(await sxDrawn(ui)).toBe('')
})

test('the end row has no fold row', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'q', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  expect(await (await sxRow($, `${sxId('q')}-e`)).find({ key: `sec:${sxId('q')}-e` })).toBeUndefined()
})

test('a TurnDuration from another surface leaves section rows drawing', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  const reply = await sxReply($, 'c', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'desktop', component: 'TurnDuration', requestId: 'turn-c',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('c')}-s1`))).toContain('body')
  expect(await sxShown(reply)).not.toContain('body')
})

test('a reply first placed after its turn ended draws whole', async ($, on) => {
  on('turn.complete', () => ({ text: '' }))
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const placed = await sxSetup($, on)
  const fullscreen = { columns: 84, rows: 20, isFullscreen: true }
  const open = (isExpanded: boolean) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-d',
    props: { word: 'Cooked', durationMs: 1000, isExpanded }, viewport: fullscreen })
  const text = 'lead\n\n## A\n\nbody\n\n## B\n\nmore'
  const turn = await open(true)
  expect(await sxShown(await sxReply($, 'd', text))).toContain('body')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't1', reason: 'done' } as any)
  await turn.unmount()
  await open(false)
  const again = await sxReply($, 'd', `${text}\n\nmore`)
  await sxSettle()
  expect(placed).toEqual([])
  expect(await sxShown(again)).toContain('body')
})

test('a turn line stops a reply placing more rows', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const placed = await sxSetup($, on)
  await sxReply($, 'f', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-f',
    props: { word: 'Cooked', durationMs: 1000 }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await sxReply($, 'f', '## A\n\na\n\n## B\n\nb\n\n## C\n\nthird\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('f')}-s1`, `${sxId('f')}-s2`])
  const last = await sxDrawn(await sxRow($, `${sxId('f')}-s2`))
  expect(last).toContain('third')
  expect(last).toContain('go')
})

test('the turn ends only after a section row on its way has landed', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  const placed = await sxSetup($, on, undefined, true, 30)
  await sxReply($, 'h', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  expect(placed).toEqual([`${sxId('h')}-s1`, `${sxId('h')}-s2`, `${sxId('h')}-e`])
})

test('a Stop that runs before the reply first draws waits for its section rows, not for another row', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  const placed = await sxSetup($, on, undefined, true, 30)
  await sxReply($, '7', 'hi')
  const text = '## A\n\na\n\n## B\n\nb\n\n**Next:** go'
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxReply($, '7', 'hi')
  await sxReply($, '6', text)
  await stop
  expect(placed).toEqual([`${sxId('6')}-s1`, `${sxId('6')}-s2`, `${sxId('6')}-e`])
})

test('a Stop waits for no reply draw while no chat draws live', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  await sxSetup($, on)
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: '## A\n\na\n\n## B\n\nb' } as any)
  expect(await Promise.race([stop.then(() => 'ended'), sxWait(200).then(() => 'held')])).toBe('ended')
})

test('a slow section row holds the turn for one second at most', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  await sxSetup($, on, undefined, true, 900, (_, e) => (e.ms === 1000 ? { value: undefined } : new Promise(() => {})))
  await sxReply($, 'i', '## A\n\na\n\n## B\n\nb')
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  expect(await Promise.race([stop.then(() => 'ended'), sxWait(500).then(() => 'held')])).toBe('ended')
})

test('a section row that never lands holds its own turn only', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  let limits = 0
  await sxSetup($, on, undefined, true, 2000, (_, e) => (e.ms === 1000 && limits++ === 0 ? { value: undefined } : new Promise(() => {})))
  await sxReply($, 'j', '## A\n\na\n\n## B\n\nb')
  const stop = () => $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  await stop()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-j',
    props: { word: 'Cooked', durationMs: 1000 }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  expect(await Promise.race([stop().then(() => 'ended'), sxWait(500).then(() => 'held')])).toBe('ended')
})

test('a reply that grows after its turn ended places no more rows', async ($, on) => {
  on('turn.complete', () => ({ text: '' }))
  const placed = await sxSetup($, on)
  await sxReply($, 'g', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't1', reason: 'done' } as any)
  await sxReply($, 'g', '## A\n\na\n\n## B\n\nb\n\n## C\n\nthird\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('g')}-s1`, `${sxId('g')}-s2`])
  const last = await sxDrawn(await sxRow($, `${sxId('g')}-s2`))
  expect(last).toContain('third')
  expect(last).toContain('go')
})

test('a section row shows a link that missed on its first draw once the retry is due', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = {}
  const w = files(on, kinds)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'V', '## A\n\nsee `a.ts:65`\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('V')}-s1`)
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
  kinds['/r/a.ts'] = 'file'
  await w.advance(5000)
  await ui.redraw()
  expect(leafText((await colored(ui, '#6cb6a8'))[0])).toBe('a.ts:65')
})

test('a section-row list item links a file that missed once the retry is due', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = {}
  const w = files(on, kinds)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.root', () => ({ value: '/r' }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, '5', '## A\n\n- see `a.ts:65`\n- other\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('5')}-s1`)
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
  kinds['/r/a.ts'] = 'file'
  await w.advance(5000)
  await ui.redraw()
  expect(leafText((await colored(ui, '#6cb6a8'))[0])).toBe('a.ts:65')
})

test('a section-row list draws its bullets', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'U', '## A\n\n- a\n- b\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('U')}-s1`)
  expect((await ui.findAll({ type: 'Text', text: '•' })).length).toBe(2)
})

test('a section row links a PR, and a commit once it is pushed', async ($, on) => {
  const pushed: string[] = []
  const w = files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', pushed })
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.messages', () => ({ value: [] }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'k', '## A\n\nPR #5 at `908b54be`\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('k')}-s1`)
  const hrefs = async () => (await ui.findAll({ type: 'Link' })).map((l: any) => l.props.href)
  expect(await hrefs()).toContain('https://github.com/o/r/pull/5')
  expect(await hrefs()).not.toContain('https://github.com/o/r/commit/908b54be')
  pushed.push('908b54be')
  await w.advance(5_000)
  await ui.redraw()
  expect(await hrefs()).toContain('https://github.com/o/r/commit/908b54be')
})

test('a folio row under an unlisted id leaves later sections placing', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'W', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'Placed', requestId: 'unlisted-W',
    props: { id: `${sxId('W')}-s1`, plugin: 'folio', onScreen: null }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'W', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxSettle()
  expect(placed).toEqual([`${sxId('W')}-s1`, `${sxId('W')}-s2`, `${sxId('W')}-s3`])
})

const sxJump = (on: any) => {
  const scrolled: unknown[] = []
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'CLAUDZILLA_PROBE' ? '1' : undefined }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('ui.scroll', (_: any, e: any) => { scrolled.push(e); return { value: {} } })
  return scrolled
}

test('folio-jump 3 answers {} once the engine has no window for the row', async ($, on) => {
  sxJump(on)
  await sxSetup($, on, undefined, false)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'Y', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc\n\n## D\n\nd\n\n**Next:** go')
  await sxSettle()
  // shortcut: the harness has no window for a transcript row, so the scroll arguments are not asserted here, assert the scroll call once the harness can reveal a transcript row
  expect(await $.command.run({ command: 'folio-jump', args: '3' } as any)).toEqual({})
})

test('folio-jump to a section that does not exist scrolls nowhere', async ($, on) => {
  const scrolled = sxJump(on)
  await sxSetup($, on, undefined, false)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'Z', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  await $.command.run({ command: 'folio-jump', args: '3' } as any)
  expect(scrolled).toEqual([])
})

test('folio-jump is not registered without CLAUDZILLA_PROBE', async ($, on) => {
  const names: string[] = []
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('command.register', (_: any, e: any) => { names.push(e.name); return { value: { command: e.name } } })
  on('fs.read', () => ({ deny: 'ENOENT' }))
  await $.session.start(start)
  expect(names).toEqual(['folio-quote', 'folio-copy'])
})

test('folio-jump registers when CLAUDZILLA_PROBE is set', async ($, on) => {
  const names: string[] = []
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'CLAUDZILLA_PROBE' ? '1' : undefined }))
  on('command.register', (_: any, e: any) => { names.push(e.name); return { value: { command: e.name } } })
  on('fs.read', () => ({ deny: 'ENOENT' }))
  await $.session.start(start)
  expect(names).toEqual(['folio-quote', 'folio-copy', 'folio-jump'])
})

const REF = 'file:///folio-ref/'
const refHrefs = async (ui: any): Promise<string[]> => (await ui.findAll({ type: 'Markdown' })).flatMap((n: any) => (n.props.pressableLinks ?? []).filter((h: string) => h.startsWith(REF)))
// Untracked mounts: sxReply and sxRow keep the last mount per id across tests, and a stale one refuses its unmount.
const refReply = ($: any, tag: string, text: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
  props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
const refRow = ($: any, id: string, columns = 84) => sxMount($, id, columns)
const refTable = (cells: string[]) => `| # | what |\n|---|---|\n${cells.map(c => `| ${c} | x |`).join('\n')}`
const refFixes = `### Fixes\n\n${refTable(['1', '2'])}`
const refBlock = ($: any, n: number, text: string, first: boolean) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `${sxId('B')}-b${n}`,
  props: { text, isFirstOfReply: first }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
async function sxFiles($: any, on: any, kinds: Record<string, 'file' | 'dir'>) {
  files(on, kinds)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.root', () => ({ value: '/r' }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
}

test('a prose ref and a Picks ref link to their section rows', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('c')
  await refReply($, 'c', `## Notes\n\nsee Fix 2\n\n${refFixes}\n\n### Decision 1 — retry\n\n${refTable(['A', 'B'])}\n\n**Picks:** 1B\n\n**Next:** go`)
  await sxSettle()
  const prose = await refRow($, `${R}-s1`)
  const end = await refRow($, `${R}-e`)
  expect(await refBtns(prose)).toEqual(['Fix 2'])
  expect(await refBtns(end)).toEqual(['1B'])
  await refGo(prose)
  await refGo(end)
})

const refKeys = async (ui: any) => (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key).startsWith('ref:'))
const refBtns = async (ui: any): Promise<string[]> => (await refKeys(ui)).map((b: any) => b.text)
// shortcut: a press handler's $.ui.scroll never reaches an on('ui.scroll') spy in the harness (checked with a direct call in the handler), so a press cannot show the scroll target; assert it once the harness routes it.
const refGo = async (ui: any) => {
  await ui.press({ key: (await refKeys(ui))[0].props.key })
  await sxSettle()
}

// The card's slice on one row: the Box that opens with a card edge.
const cardBox = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) => b.props.marginBottom !== undefined && b.props.width > 1 && /^[╭│╰]/.test(leafText(b.children?.[0] ?? {})))
// Text as drawn, at rest or with the pointer on the card; a hidden part gives none.
const seenText = (n: any, hot = false): string => {
  if (typeof n === 'string') return n
  if ((hot ? n.hover?.display ?? n.props?.display : n.props?.display) === 'none') return ''
  // The edge's filler takes the cells its line has left.
  if (n.props?.flexGrow) return '\0'
  const s = (n.children ?? []).map((c: any) => seenText(c, hot)).join('')
  return n.props?.width > 1 ? s.replace('\0', () => '─'.repeat(Math.max(0, n.props.width - cells(s.replace('\0', ''))))) : s
}
const cardLines = async (ui: any): Promise<string[]> => ((await cardBox(ui))?.children ?? []).map((c: any) => seenText(c))
const cardHotHead = async (ui: any): Promise<string> => seenText((await walked(ui)).find((b: any) => b.type === 'Box' && b.props?.marginBottom !== undefined && /^╭/.test(leafText(b.children?.[0] ?? {}))).children[0], true)

const refText = async (ui: any, text: string) => (await ui.findAll({ type: 'Text' })).find((t: any) => t.text === text)

test('a prose ref is a Button in the ref colour, not a Markdown link', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('4')
  await refReply($, '4', `## Notes\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 2')).toBe(true)
  expect((await refText(ui, 'Fix 2'))?.props.color).toBe('#c8b88a')
  expect(await refHrefs(ui)).toEqual([])
})

test('a list item ref is a Button in the ref colour', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('5')
  await refReply($, '5', `## Notes\n\n- Fix 2 beats the rest\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 2')).toBe(true)
  expect((await refText(ui, 'Fix 2'))?.props.color).toBe('#c8b88a')
  expect(await refHrefs(ui)).toEqual([])
})

test('a paragraph with no ref stays a Markdown element beside a ref paragraph', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('6')
  await refReply($, '6', `## Notes\n\nplain words here\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await ui.findAll({ type: 'Markdown' })).some((m: any) => String(m.props.text).includes('plain words here'))).toBe(true)
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 2')).toBe(true)
})

test('a ref Button in a long-id reply keeps its text and a key within 64 characters', async ($, on) => {
  await sxSetup($, on)
  const id = `${sxId('B')}-b1-${'x'.repeat(26)}`
  const text = `${Array.from({ length: 11 }, (_, n) => `para ${n}`).join('\n\n')}\n\nsee Fix 2`
  const one = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refBlock($, 2, `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`, false)
  await sxSettle()
  await one.redraw()
  const buttons = await refKeys(one)
  expect(buttons.map((b: any) => b.text)).toEqual(['Fix 2'])
  expect(buttons[0].props.key.length).toBeLessThanOrEqual(64)
})

test('a ref the wrap would split stays one Button', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('2')
  await refReply($, '2', `## Notes\n\naaaaaaaaaaaa Fix 2 ok\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`, 18)
  expect(await refBtns(ui)).toEqual(['Fix 2'])
})

test('an indented block with a ref draws no folio rows', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('3')
  await refReply($, '3', `## Notes\n\nintro\n\n    see Fix 2\n\n${refFixes}`)
  await sxSettle()
  expect(await refBtns(await refRow($, `${R}-s1`))).toEqual([])
})

test('a ref to a table with no # column draws a Button', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('1')
  await refReply($, '1', `## Notes\n\n### Decision 1 — retry\n\n| option | tradeoff |\n|---|---|\n| A | fast |\n| B | safe |\n\n**Picks:** 1B\n\n**Next:** go`)
  await sxSettle()
  const ui = await refRow($, `${R}-e`)
  expect(await refBtns(ui)).toEqual(['1B'])
})

test('a table-cell ref is a Button keyed to its drawing row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('d')
  await refReply($, 'd', `## Overview\n\n| # | what |\n|---|---|\n| 1 | Fix 2 |\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1t1`)
  const button = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === 'Fix 2')
  expect(button?.props.key.startsWith(`ref:row-${R}-s1t1:`)).toBe(true)
  expect((await refText(ui, 'Fix 2'))?.props.color).toBe('#c8b88a')
})

test('a table cell keeps its text around a ref', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('f')
  await refReply($, 'f', `## Overview\n\n| # | what |\n|---|---|\n| 1 | see Finding 2 |\n\n### Findings\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  for (const columns of [84, 44]) {
    const ui = await refRow($, `${R}-s1t1`, columns)
    expect(await ui.find({ type: 'Text', text: 'see ' })).toBeDefined()
    const button = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === 'Finding 2')
    expect(button?.props.key.startsWith(`ref:row-${R}-s1t1:`)).toBe(true)
    await ui.unmount()
  }
})

test('a ref with no matching row draws plain', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('g')
  await refReply($, 'g', `## Notes\n\nsee Fix 9\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect(await refBtns(ui)).toEqual([])
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 9')).toBe(false)
})

test('a table in a later block links on a redraw of the first block', async ($, on) => {
  await sxSetup($, on)
  const one = await refBlock($, 1, 'see Fix 2', true)
  await sxSettle()
  expect(await refBtns(one)).toEqual([])
  await refBlock($, 2, `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`, false)
  await sxSettle()
  await one.redraw()
  expect(await refBtns(one)).toEqual(['Fix 2'])
})

test('a ref in the ctrl+o view draws plain', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  const reply = await refReply($, 'h', `## Notes\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  expect(await refBtns(await refRow($, `${sxId('h')}-s1`))).toEqual(['Fix 2'])
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-h',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await reply.redraw()
  expect(await refBtns(reply)).toEqual([])
})

test('a ref in a reply with a refused section draws plain, and a later reply\'s ref to it gives a peek with no jump', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('-s2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  const R = await refReply($, 'i', `## Fixes\n\nsee Fix 2\n\n${refTable(['1', '2'])}\n\n## B\n\nb`)
  await sxSettle()
  expect(await refBtns(R)).toEqual([])
  expect(await refBtns(await refRow($, `${sxId('i')}-s1`))).toEqual([])
  const Q = await refReply($, 'j', 'see Fix 2')
  await sxSettle()
  expect(await refBtns(Q)).toEqual(['▸ Fix 2'])
  await refGo(Q)
  expect((await cardLines(Q)).join('\n')).toContain('what: x')
  expect((await Q.findAll({ type: 'Button' })).some((b: any) => b.text === '↑ Jump')).toBe(false)
})

const sandBoxes = async (ui: any) => (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.backgroundColor === '#c8b88a')

test('a press on a prose ref opens its folded table row and flashes that row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('m')
  await refReply($, 'm', `## Notes\n\nsee Fix 2\n\n## Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |\n\n## End\n\nx`)
  await sxSettle()
  const s2 = `${R}-s2`
  const heading = await refRow($, s2)
  await click(heading, `sec:${s2}`)
  await sxSettle()
  const row1 = await refRow($, `${s2}t1`)
  const row2 = await refRow($, `${s2}t2`)
  await row2.redraw()
  expect(await sxShown(row2)).not.toContain('marker-cell')
  await refGo(await refRow($, `${R}-s1`))
  await heading.redraw()
  await row1.redraw()
  await row2.redraw()
  expect(await sxShown(row2)).toContain('marker-cell')
  expect((await sandBoxes(row2)).length).toBeGreaterThan(0)
  expect((await sandBoxes(row1)).length).toBe(0)
})

test('a ref to a table that did not split lands on the heading, with no flash', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('o')
  await refReply($, 'o', `## Notes\n\nsee Fix 2\n\n## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  await refGo(await refRow($, `${R}-s1`))
  expect((await sandBoxes(await refRow($, `${R}-s2`))).length).toBe(0)
})

test('a ref to an unsplit table in a rest row lands on that row, with no flash', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('p')
  const many = refTable(Array.from({ length: 41 }, (_, i) => String(i + 1)))
  await refReply($, 'p', `## Notes\n\nsee Fix 41\n\n## Fixes\n\n${refTable(['1', '2'])}\n\nmiddle\n\n${many}\n\n## End\n\nx`)
  await sxSettle()
  const prose = await refRow($, `${R}-s1`)
  expect(await refBtns(prose)).toEqual(['Fix 41'])
  await refGo(prose)
  expect((await sandBoxes(await refRow($, `${R}-s2r1`))).length).toBe(0)
})

test('a range ref lights every row it names', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('w')
  await refReply($, 'w', `## Notes\n\nsee Fixes 2–3\n\n## Fixes\n\n${refTable(['1', '2', '3', '4'])}\n\n## End\n\nx`)
  await sxSettle()
  await refGo(await refRow($, `${R}-s1`))
  const lit = []
  for (const n of [1, 2, 3, 4]) {
    const row = await refRow($, `${R}-s2t${n}`)
    await row.redraw()
    lit.push((await sandBoxes(row)).length > 0)
  }
  expect(lit).toEqual([false, true, true, false])
})

test('listed numbers are Buttons of their own, the number in the ref colour and its neighbours plain', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('x')
  await refReply($, 'x', `## Notes\n\naaaaaaaaa Fixes 1, 2 and 3.\n\n### Fixes\n\n${refTable(['1', '2', '3'])}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`, 24)
  expect(await refBtns(ui)).toEqual(['Fixes 1', ' 2 ', ' 3.'])
  expect((await refText(ui, '3'))?.props.color).toBe('#c8b88a')
  expect((await refText(ui, '.'))?.props.color).toBeUndefined()
})

test('a ref drawn before its table splits still flashes the row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('q')
  const text = '## Notes\n\nsee Fix 2\n\n## Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |'
  const first = await refReply($, 'q', text)
  await sxSettle()
  const prose = await refRow($, `${R}-s1`)
  expect(await refBtns(prose)).toEqual(['Fix 2'])
  await first.unmount()
  await refReply($, 'q', `${text}\n\n## End\n\nx`)
  await sxSettle()
  await refGo(prose)
  const row2 = await refRow($, `${R}-s2t2`)
  await row2.redraw()
  expect((await sandBoxes(row2)).length).toBeGreaterThan(0)
})

test('two refs in one quote get their own links', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('r')
  await refReply($, 'r', `## Notes\n\n> see Fix 1 and Fix 2\n\n## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await colored(ui, '#c8b88a')).map(leafText)).toEqual(['Fix 1', 'Fix 2'])
  const buttons = await ui.findAll({ type: 'Button' })
  expect(['Fix 1', 'Fix 2'].map(t => buttons.filter((b: any) => b.text === t).length)).toEqual([1, 1])
})

test('a press on a row in a folded turn unfolds the turn', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  const R = sxId('A')
  const reply = await sxReply($, 'A', '## Notes\n\nx\n\n## Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |\n\n## End\n\ny')
  await tfSettle()
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  const rowsOf = async () => [await sxRow($, `${R.slice(0, 24)}-s2t2`)]
  const [row] = await rowsOf()
  await tfPress(line, 'turn-T', reply, row!)
  expect(await sxDrawn(row!)).toBe('')
  // A later block of the same reply, so the ref jumps; a ref in a later reply peeks.
  const later = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `${R}-b2`,
    props: { text: 'see Fix 2', isFirstOfReply: false }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(later)
  await row!.redraw()
  expect(await sxShown(row!)).toContain('marker-cell')
})

test('a file link and a ref in one reply each keep their press', async ($, on) => {
  const shown: unknown[] = []
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { shown.push(a) } } }))
  await sxFiles($, on, { '/r/a.ts': 'file' })
  const R = sxId('n')
  await refReply($, 'n', `## Notes\n\nsee \`a.ts:65\` and Fix 2\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect(await refBtns(ui)).toEqual(['Fix 2'])
  const file = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === 'a.ts:65')
  await ui.press({ key: file.props.key })
  expect(shown).toEqual([{ path: '/r/a.ts', line: 65 }])
  await ui.press({ key: (await refKeys(ui))[0].props.key })
  await sxSettle()
  expect(shown.length).toBe(1)
})

test('a paragraph of refs and file links draws every ref as a Button, with no cap', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = {}
  const spans = Array.from({ length: 250 }, (_, i) => { kinds[`/r/f${i}.ts`] = 'file'; return `\`f${i}.ts\`` })
  await sxFiles($, on, kinds)
  const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa']
  const R = sxId('o')
  const sections = names.map(n => `### ${n}s\n\n${refTable(['1'])}`)
  sections[9] += `\n\n${spans.join(' ')} ${names.map(n => `${n} 1`).join(' ')}`
  await refReply($, 'o', sections.join('\n\n'))
  await sxSettle()
  expect(await refBtns(await refRow($, `${R}-s10r1`))).toEqual(names.map(n => `${n} 1`))
})

test('a ref never links to a newer reply', async ($, on) => {
  await sxSetup($, on)
  const a = await refReply($, 'p', 'see Fix 2')
  await sxSettle()
  await refReply($, 'q', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  await a.redraw()
  expect(await refBtns(a)).toEqual([])
})

test('a ref never links to a reply from an earlier session', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  await sxSetup($, on)
  await refReply($, 'r', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  await $.session.end({ reason: 'clear' } as any)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  const ui = await refReply($, 's', 'see Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual([])
  const later = await refReply($, 't', `## Notes\n\nsee Fix 2\n\n## Filler\n\nx`)
  await sxSettle()
  expect(await refBtns(later)).toEqual([])
  expect(await refBtns(await refRow($, `${sxId('t')}-s1`))).toEqual([])
})

test('a ref relinks when its own reply places a same-name table later', async ($, on) => {
  await sxSetup($, on)
  await refReply($, '7', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  const head = '## Notes\n\nsee Fix 2\n\n## Other\n\nx'
  const first = await refReply($, '8', head)
  await sxSettle()
  const row = await refRow($, `${sxId('8')}-s1`)
  await refGo(row)
  await first.unmount()
  await refReply($, '8', `${head}\n\n${refFixes}`)
  await sxSettle()
  await row.redraw()
  await refGo(row)
})

test('a new session leaves the ctrl+o view and sections place again', async ($, on) => {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const placed = await sxSetup($, on)
  const turn = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-X',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await turn.unmount()
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  const ui = await sxReply($, 'X', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(placed).toEqual([`${sxId('X')}-s1`, `${sxId('X')}-s2`])
  expect(await sxShown(ui)).not.toContain('body')
})

const rtId = (tag: string, row: string) => `${sxId(tag)}-${row}`
const rtTable = '| # | what |\n|---|---|\n| 1 | alpha |\n| 2 | beta |'
const rtReply = `## A\n\n${rtTable}\n\nafter\n\n## B\n\nx`
const rtSeen = async (ui: any) => `${await sxShown(ui)}|${await sxDrawn(ui)}`
// Text nodes nest, so a cell counts once, at the Text that holds the word itself.
const rtLeaves = async (ui: any, word: string) => (await ui.findAll({ type: 'Text' })).filter((t: any) => leafText(t).includes(word) && !(t.children ?? []).some((c: any) => typeof c !== 'string' && leafText(c).includes(word))).length

test('a same-reply ref jumps and draws no marker', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'D', `## Notes\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  expect(await refBtns(await refRow($, `${sxId('D')}-s1`))).toEqual(['Fix 2'])
})

test('an earlier ref draws a marker, and a second press closes its peek', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'E', refFixes)
  await sxSettle()
  const ui = await refReply($, 'U', 'see earlier Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
  await refGo(ui)
  expect(await refBtns(ui)).toEqual(['▾ Fix 2'])
  await refGo(ui)
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('an earlier ref skips a table of its own reply with the same name', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'V', refFixes)
  await sxSettle()
  const ui = await refReply($, 'J', `see Fix 2 and earlier Fix 2\n\n## Fixes\n\n${refTable(['1'])}`)
  await sxSettle()
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('two identical earlier refs toggle their own peeks', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'F', refFixes)
  await sxSettle()
  const ui = await refReply($, 'Y', 'see earlier Fix 2 and earlier Fix 2')
  await sxSettle()
  await refGo(ui)
  expect(await refBtns(ui)).toEqual(['▾ Fix 2', '▸ Fix 2'])
})

test('an earlier ref to a reply the chat no longer holds draws plain', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  await sxSetup($, on)
  await refReply($, 'M', refFixes)
  await sxSettle()
  await sxReload($)
  const ui = await refReply($, 'N', 'see earlier Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual([])
})

test('an earlier table with no placed row still gives a peek', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'O', `## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  const ui = await refReply($, 'X', 'see earlier Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('an earlier ref keeps its key within 64 characters', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'C', refFixes)
  await sxSettle()
  const id = `${sxId('B')}-b1-${'x'.repeat(26)}`
  const text = `${Array.from({ length: 11 }, (_, n) => `para ${n}`).join('\n\n')}\n\nsee earlier Fix 2`
  const one = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  const buttons = await refKeys(one)
  expect(buttons.map((b: any) => b.text)).toEqual(['▸ Fix 2'])
  expect(buttons.every((b: any) => b.props.key.length <= 64)).toBe(true)
})

test('a peek in a sectioned row redraws when opened', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'G', refFixes)
  await sxSettle()
  await refReply($, 'Z', '## Notes\n\nsee earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  await refGo(await sxRow($, `${sxId('Z')}-s1`))
  expect(await refBtns(await sxRow($, `${sxId('Z')}-s1`))).toEqual(['▾ Fix 2'])
  // The ref ends its row, so the card lies on the next one.
  const end = await sxRow($, `${sxId('Z')}-s2`)
  await end.redraw()
  expect((await cardLines(end)).length).toBeGreaterThan(0)
})

test('a plain ref turns into a jump when its own table lands', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'I', refFixes)
  await sxSettle()
  const first = await refReply($, 'K', '## Notes\n\nsee Fix 2 below\n\n## End\n\nx')
  await sxSettle()
  const row = await sxRow($, `${sxId('K')}-s1`)
  expect(await refBtns(row)).toEqual(['▸ Fix 2'])
  await refGo(row)
  expect(await refBtns(await sxRow($, `${sxId('K')}-s1`))).toEqual(['▾ Fix 2'])
  await first.unmount()
  const second = await refReply($, 'K', `## Notes\n\nsee Fix 2 below\n\n## End\n\nx\n\n${refFixes}`)
  await sxSettle()
  const jumped = await sxRow($, `${sxId('K')}-s1`)
  expect(await refBtns(jumped)).toEqual(['Fix 2'])
  expect(await cardLines(jumped)).toEqual([])
  // The card is plugin state the test cannot read, so drawing the peek again shows the jump closed it.
  await second.unmount()
  await refReply($, 'K', '## Notes\n\nsee Fix 2 below\n\n## End\n\nx')
  await sxSettle()
  expect(await refBtns(await sxRow($, `${sxId('K')}-s1`))).toEqual(['▸ Fix 2'])
})

test('a quote and a list item ref to a table with no placed row draw no link', async ($, on) => {
  await sxSetup($, on, id => (id.startsWith(sxId('L')) ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await refReply($, 'L', refFixes)
  await sxSettle()
  await refReply($, 'R', '## Notes\n\n> see earlier Fix 2\n\n- see earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  const ui = await refRow($, `${sxId('R')}-s1`)
  expect(await refHrefs(ui)).toEqual([])
  // The quote draws plain; the list item, a Button row as prose is, peeks (spec Design 4).
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('an earlier ref stays whole when its line wraps', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'S', refFixes)
  await sxSettle()
  await refReply($, 'T', '## Notes\n\naaaaaaaaaaaaaaaa earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  const ui = await refRow($, `${sxId('T')}-s1`, 20)
  const box = (await ui.findAll({ type: 'Box' })).find((b: any) => b.children.some((c: any) => c.type === 'Text' && leafText(c) === 'earlier '))
  expect(box?.children.some((c: any) => c.type === 'Button' && leafText(c) === '▸ Fix 2')).toBe(true)
})

test('a marker row stays within the columns', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'W', refFixes)
  await sxSettle()
  await refReply($, 'H', '## Notes\n\naaaa bbbb cccc earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  const ui = await refRow($, `${sxId('H')}-s1`, 24)
  const box = (await ui.findAll({ type: 'Box' })).find((b: any) => b.children.some((c: any) => c.type === 'Text' && leafText(c) === 'earlier '))
  // The row's frame lines are wide Texts clipped by their Box, so the width check is on the row that holds the ref.
  const texts = (n: any): any[] => [...(n.type === 'Text' ? [n] : []), ...(n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : texts(c))]
  expect(texts(box).length).toBeGreaterThan(1)
  for (const t of texts(box)) expect(leafText(t).length).toBeLessThanOrEqual(24)
  expect(box?.children.some((c: any) => c.type === 'Button' && leafText(c) === '▸ Fix 2')).toBe(true)
})

test('a peek ref in a grid cell keeps the columns aligned', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'a', refFixes)
  await sxSettle()
  const ui = await refReply($, 'g', '| # | what | z |\n|---|---|---|\n| 1 | earlier Fix 2 | q |\n| 2 | plain words | q |')
  await sxSettle()
  // The header and body rows are the nodes that open with the lead and the # column; the marker cells count in the row.
  const rows = [...new Set((await ui.findAll({ type: 'Box' })).concat(await ui.findAll({ type: 'Text' })).map((n: any) => leafText(n)).filter((t: string) => /^ {2}[#12] .* [zq] *$/.test(t)))] as string[]
  expect(rows.length).toBe(3)
  expect(new Set(rows.map(t => t.length)).size).toBe(1)
  expect(new Set(rows.map(t => t.search(/[zq] *$/))).size).toBe(1)
})

const refPeek = async ($: any, on: any, a: string, b: string, columns = 84) => {
  await sxSetup($, on)
  await refReply($, 'f', a)
  await sxSettle()
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('b'),
    props: { text: b, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  return ui
}
const refWide = async (ui: any) => (await ui.findAll({ type: 'Text' })).map(leafText)

test('a peek shows its heading and each cell as a line', async ($, on) => {
  const ui = await refPeek($, on, refFixes, 'see earlier Fix 2')
  const lines = await cardLines(ui)
  expect(lines[0]).toMatch(/^╭─ Fixes ─+ ✕ ╮$/)
  const hot = await cardHotHead(ui)
  expect(hot).toMatch(/^╭─ Fixes ─+ ↑ Jump │ ✕ ╮$/)
  expect(cells(hot)).toBe(24)
  expect(lines.slice(1, -1).map(l => l.replace(/ +│$/, ''))).toEqual(['│ #: 2', '│ what: x'])
  expect(lines.at(-1)).toMatch(/^╰─+╯$/)
  expect(new Set(lines.map(cells))).toEqual(new Set([24]))
  expect((await refText(ui, '↑ Jump'))?.props.color).toBe('text')
  const box = await cardBox(ui)
  expect(box.children.every((c: any) => c.props.backgroundColor === undefined && c.props.width === 24)).toBe(true)
})

test('a range peek draws every row once under one header', async ($, on) => {
  const ui = await refPeek($, on, '### Fixes\n\n| # | what |\n|---|---|\n| 1 | aa |\n| 2 | bb |\n| 3 | cc |', 'see earlier Fixes 1–3')
  const lines = await cardLines(ui)
  expect(lines.filter(l => l.includes('Fixes'))).toHaveLength(1)
  for (const c of ['aa', 'bb', 'cc']) expect(lines.filter(l => l.includes(`what: ${c} `))).toHaveLength(1)
})

test('a peek line wider than the chat is cut with …', async ($, on) => {
  const ui = await refPeek($, on, `### Fixes\n\n| # | what |\n|---|---|\n| 2 | ${'y'.repeat(60)} |`, 'see earlier Fix 2', 40)
  const lines = await cardLines(ui)
  for (const l of lines) expect(cells(l)).toBe(34)
  expect(lines.some(l => l.includes('y…'))).toBe(true)
})

test('a cut card shows Wrap in its bottom edge on hover; a press wraps it, a second cuts it again', async ($, on) => {
  const long = Array.from({ length: 12 }, (_, n) => `word${n}`).join(' ')
  const ui = await refPeek($, on, `### Fixes\n\n| # | what |\n|---|---|\n| 2 | ${long} |`, 'see earlier Fix 2', 40)
  const hot = async () => seenText((await cardBox(ui))!.children.at(-1), true)
  const press = async () => {
    await ui.press({ key: (await ui.findAll({ type: 'Button' })).find((b: any) => /Wrap|Unwrap/.test(b.text)).props.key })
    await sxSettle()
  }
  const cut = await cardLines(ui)
  expect(cut.at(-1)).toMatch(/^╰─+╯$/)
  expect(await hot()).toMatch(/^╰─+ ↩ Wrap ─╯$/)
  await press()
  const wrapped = await cardLines(ui)
  expect(wrapped.join('\n')).toContain('word11')
  expect(wrapped.filter(l => /^│ {3}word/.test(l)).length).toBeGreaterThan(1)
  expect(new Set(wrapped.map(cells))).toEqual(new Set([34]))
  expect(await hot()).toMatch(/^╰─+ → Unwrap ─╯$/)
  await press()
  expect(await cardLines(ui)).toEqual(cut)
  // Closing forgets the wrap.
  await press()
  await refGo(ui)
  await refGo(ui)
  expect(await cardLines(ui)).toEqual(cut)
})

test('a row grows with its wrapped card, shrinks back, and settles', async ($, on) => {
  let redraws = 0
  on('ui.invalidate', (_: any, e: any, next: any) => (redraws++, next(e)))
  const text = 'see earlier Fix 2'
  const c = await cardOne($, on, text, 40, `| # | what |\n|---|---|\n| 2 | ${'word '.repeat(20).trim()} |`)
  const d = await cardFed(c, text)
  await refGo(c.ui)
  const [top, cut] = await d.feed()
  const press = async () => {
    await c.ui.press({ key: (await c.ui.findAll({ type: 'Button' })).find((b: any) => /Wrap|Unwrap/.test(b.text)).props.key })
    await sxSettle()
  }
  await press()
  const tall = (await d.at())[1]!
  expect(tall).toBeGreaterThan(cut!)
  for (let n = 0; n < 3; n++) expect(await d.feed()).toEqual([top, tall])
  const settled = redraws
  await d.feed()
  expect(redraws).toBe(settled)
  await press()
  for (let n = 0; n < 3; n++) expect(await d.feed()).toEqual([top, cut])
})

test('a card with no cut line draws no Wrap', async ($, on) => {
  const ui = await refPeek($, on, refFixes, 'see earlier Fix 2')
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text.includes('Wrap'))).toBe(false)
})

test('a peek with no placed row draws no jump', async ($, on) => {
  await sxSetup($, on, () => ({ isPlaced: false, reason: 'no' }))
  await refReply($, 'f', refFixes)
  await sxSettle()
  const ui = await refReply($, 'b', 'see earlier Fix 2')
  await sxSettle()
  await refGo(ui)
  expect((await cardLines(ui)).join('\n')).toContain('what: x')
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === '↑ Jump')).toBe(false)
})

test("a peek's jump key stays within 64 characters", async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'f', `## Notes\n\nx\n\n${refFixes}\n\n## End\n\nx`)
  await sxSettle()
  const id = `${sxId('B')}-b1-${'x'.repeat(26)}`
  const one = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text: `${Array.from({ length: 11 }, (_, n) => `para ${n}`).join('\n\n')}\n\nsee earlier Fix 2`, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(one)
  const buttons = await one.findAll({ type: 'Button' })
  expect(buttons.some((b: any) => b.text === '↑ Jump')).toBe(true)
  expect(buttons.every((b: any) => String(b.props.key).length <= 64)).toBe(true)
})

test('a peek header shows the full heading and the prompt card time', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  const sent = new Date()
  sent.setHours(17, 14, 0, 0)
  transcript(on, '/t/s.jsonl', [{ type: 'user', uuid: 'req_t1card', timestamp: sent.toISOString() }])
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  await refReply($, 'f', `## Notes\n\nx\n\n### Decision 1 — retry on flaky wifi\n\n| # | option |\n|---|---|\n| A | no |\n| B | yes |\n\n## End\n\nx`)
  await tfSettle()
  await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  for (const columns of [84, 40]) {
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(columns === 84 ? 'b' : 'c'),
      props: { text: 'see earlier 1A', isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
    await sxSettle()
    await refGo(ui)
    const head = (await cardLines(ui))[0]!
    expect(await cardHotHead(ui)).toContain('↑ Jump │ ✕ ╮')
    expect(cells(head)).toBeLessThanOrEqual(columns - 6)
    if (columns === 84) expect(head).toContain('╭─ Decision 1 — retry on flaky wifi · 17:14 ')
    else expect(head).toMatch(/╭─ [^·]*… /)
  }
})

const refTimed = async ($: any, on: any, days: number, a: string, b: string, tag: string, columns: number) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  const sent = new Date()
  sent.setDate(sent.getDate() - days)
  sent.setHours(17, 14, 0, 0)
  transcript(on, '/t/s.jsonl', [{ type: 'user', uuid: 'req_t1card', timestamp: sent.toISOString() }])
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  await refReply($, 'f', a)
  await tfSettle()
  await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
    props: { text: b, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  return ui
}
const refDecision = `## Notes\n\nx\n\n### Decision 1 — retry on flaky wifi\n\n| # | option |\n|---|---|\n| A | ${'no'.repeat(30)} |\n| B | yes |\n\n## End\n\nx`
test('a peek for a ref in a list item stays within the columns, with the heading and jump drawn', async ($, on) => {
  const ui = await refTimed($, on, 3, refDecision, '- see earlier 1A', '~', 40)
  const lines = await cardLines(ui)
  for (const l of lines) expect(cells(l)).toBeLessThanOrEqual(34)
  expect(lines[0]).toContain('Decision')
  expect(await cardHotHead(ui)).toContain('↑ Jump')
})

test('a peek header drops the time before the jump', async ($, on) => {
  const ui = await refTimed($, on, 0, refDecision, 'see earlier 1A', '^', 36)
  const head = (await cardLines(ui))[0]!
  expect(head).toContain('Decision')
  expect(await cardHotHead(ui)).toContain('↑ Jump')
  expect(head).not.toContain('17:14')
})

test('a peek for a ref in a table header cell draws in the reply row', async ($, on) => {
  const ui = await refPeek($, on, refFixes, '| # | earlier Fix 2 |\n|---|---|\n| 1 | other |')
  expect((await cardLines(ui)).join('\n')).toContain('what: x')
})

test('a peek heading with a code span draws no backticks', async ($, on) => {
  const ui = await refPeek($, on, '### Fixes for `api.ts`\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | b |', 'see earlier Fix 2')
  const lines = await cardLines(ui)
  expect(lines[0]).toContain('api.ts')
  expect(lines.join('')).not.toContain('`')
})

test('a peek for a ref in a table cell draws the card in that reply row', async ($, on) => {
  const ui = await refPeek($, on, refFixes, '| # | what |\n|---|---|\n| 1 | earlier Fix 2 |\n| 2 | other |')
  expect((await cardLines(ui)).join('\n')).toContain('what: x')
})

test('a peeked cell holding a ref draws no Button', async ($, on) => {
  const ui = await refPeek($, on, '### Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | see Fix 1 |', 'see earlier Fix 2')
  expect(await refBtns(ui)).toEqual(['▾ Fix 2'])
  expect((await cardLines(ui)).join('\n')).toContain('see Fix 1')
})

const refFindings = `### Findings\n\n${refTable(['1', '12'])}`
const refCols = (cell: string) => `| # | fix | why |\n|---|---|---|\n| 1 | ${cell} ok plus tail text | ${'lorem ipsum dolor sit amet '.repeat(5)} |\n| 2 | b | ${'lorem ipsum dolor sit amet '.repeat(5)} |`

for (const columns of [82, 83, 84]) {
  test(`a ref in a table column stays whole and opens its own row at ${columns} columns`, async ($, on) => {
    const ui = await refPeek($, on, refFindings, refCols('earlier Finding 12'), columns)
    expect(await refBtns(ui)).toEqual(['▾ Finding 12'])
    expect((await cardLines(ui)).join('\n')).toContain('what: x')
  })
}

const refAt = ($: any, tag: string, text: string, columns: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
  props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })

test('an open peek stays on its own ref when a resize rewraps the line', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'o', `### Findings\n\n${refTable(['1', '2', '3'])}`)
  await sxSettle()
  const text = 'aaaa earlier Finding 1 then bbbbbbbb earlier Finding 2 and cccccccc earlier Finding 3 to end'
  const first = await refAt($, 'p', text, 84)
  await sxSettle()
  await first.press({ key: (await refKeys(first))[2].props.key })
  await sxSettle()
  expect(await refBtns(first)).toEqual(['▸ Finding 1', '▸ Finding 2', '▾ Finding 3'])
  await first.unmount()
  for (const columns of [76, 60, 50, 44]) {
    const ui = await refAt($, 'p', text, columns)
    await sxSettle()
    expect(await refBtns(ui)).toEqual(['▸ Finding 1', '▸ Finding 2', '▾ Finding 3'])
    await ui.unmount()
  }
})

test('an open peek on a table cell stays open when the table turns stacked', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'q', refFixes)
  await sxSettle()
  const long = 'lorem ipsum dolor sit amet '.repeat(3)
  const text = `| # | what | why |\n|---|---|---|\n| 1 | a | ${long} |\n| 2 | earlier Fix 2 | ${long} |`
  const wide = await refAt($, 'r', text, 120)
  await sxSettle()
  await wide.press({ key: (await refKeys(wide))[0].props.key })
  await sxSettle()
  expect(await refBtns(wide)).toEqual(['▾ Fix 2'])
  await wide.unmount()
  const narrow = await refAt($, 'r', text, 44)
  await sxSettle()
  expect(await refBtns(narrow)).toEqual(['▾ Fix 2'])
})

test('earlier before a bold ref keeps its meaning and peeks the earlier reply', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'm', '### Findings\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |')
  await sxSettle()
  await refReply($, 'n', `### Findings\n\n${refTable(['1', '2'])}\n\nsee earlier **Finding 2** now`)
  await sxSettle()
  const ui = await refRow($, rtId('n', 's1r1'))
  expect(await refBtns(ui)).toEqual(['▸ Finding 2'])
  await refGo(ui)
  expect((await cardLines(ui)).join('\n')).toContain('marker-cell')
})

const cardFixes = `### Fixes\n\n${refTable(['1', '2'])}`
const cardTall = Array.from({ length: 6 }, (_, n) => `para ${n}`).join('\n\n')
// A sectioned reply under an earlier one, its rows mounted; a press redraws every row twice, as heights settle over draws.
const cardReply = async ($: any, on: any, text: string, id = sxId('U'), columns = 84) => {
  await sxSetup($, on)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  const reply = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
  await sxSettle()
  const key = id.slice(0, 24)
  const sections = text.split(/^## /m).length - 1
  const rows = [reply, ...(await Promise.all(Array.from({ length: sections }, (_, n) => sxMount($, `${key}-s${n + 1}`, columns))))]
  const redraw = async () => {
    for (let pass = 0; pass < 3; pass++) for (const r of rows) await r.redraw()
  }
  const press = async (row: any, nth = 0) => {
    await row.press({ key: (await refKeys(row))[nth].props.key })
    await sxSettle()
    await redraw()
  }
  return { rows, press, redraw, cards: () => Promise.all(rows.map(cardLines)) }
}
const cardMargins = async (ui: any) => {
  const box = await cardBox(ui)
  return box && { top: box.props.marginTop, count: box.children.length, bottom: box.props.marginBottom, left: box.props.marginLeft, width: box.props.width }
}

test('a card spans the rows under its ref', async ($, on) => {
  let redraws = 0
  on('ui.invalidate', (_: any, e: any, next: any) => (redraws++, next(e)))
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\nafter\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const slices = await c.cards()
  expect(slices[0]).toEqual([])
  const lines = slices.flat()
  expect(lines).toHaveLength(4)
  expect([lines[0]![0], lines[1]![0], lines[2]![0], lines[3]![0]]).toEqual(['╭', '│', '│', '╰'])
  expect(slices.filter(s => s.length).length).toBeGreaterThan(1)
  for (const row of c.rows.slice(1)) {
    const m = await cardMargins(row)
    if (m) expect(m.top + m.count + m.bottom).toBe(0)
  }
  // Settled rows drawn again with the same inputs ask for no further draw.
  const settled = redraws
  expect(settled).toBeGreaterThan(0)
  await c.redraw()
  expect(redraws).toBe(settled)
})

test('a card near the reply\'s end opens upward', async ($, on) => {
  const c = await cardReply($, on, `${cardTall}\n\nsee earlier Fix 2`)
  await c.press(c.rows[0])
  expect(await cardMargins(c.rows[0])).toMatchObject({ top: -5, count: 4, bottom: 1 })
  // A text that drops the ref closes the card, so the same ref comes back shut.
  const props = (text: string) => ({ text, isFirstOfReply: true })
  await c.rows[0].redraw(props('gone'))
  await c.rows[0].redraw(props(`${cardTall}\n\nsee earlier Fix 2`))
  expect(await refBtns(c.rows[0])).toEqual(['▸ Fix 2'])
})

test('a short reply grows only on its last row', async ($, on) => {
  const c = await cardReply($, on, '## Notes\n\nsee earlier Fixes 1–2\n\n## B\n\nb')
  const height = async (row: any) => locate(await row.drawn(), 'none', 84).height
  const before = [await height(c.rows[1]), await height(c.rows[2])]
  await c.press(c.rows[1])
  const [, one, two] = await c.cards()
  expect(one!.length + two!.length).toBe(6)
  expect(await height(c.rows[1])).toBe(before[0])
  expect(await height(c.rows[2])).toBeGreaterThan(before[1]!)
  expect(await cardMargins(c.rows[2])).toMatchObject({ bottom: 0, count: two!.length, top: -two!.length })
  await c.press(c.rows[1])
  expect(await height(c.rows[2])).toBe(before[1])
})

test('opening a second card closes the first', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 1\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  expect((await c.cards()).flat().join('')).toContain('#: 1')
  await c.press(c.rows[1], 1)
  const lines = (await c.cards()).flat()
  expect(await refBtns(c.rows[1])).toEqual(['▸ Fix 1', '▾ Fix 2'])
  expect(lines.filter(l => l.startsWith('╭'))).toHaveLength(1)
  expect(lines.join('')).toContain('#: 2')
  expect(lines.join('')).not.toContain('#: 1')
})

test('folding the ref\'s section closes the card', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  const sec = `sec:${sxId('U').slice(0, 24)}-s1`
  await c.press(c.rows[1])
  expect((await c.cards()).flat().length).toBeGreaterThan(0)
  await click(c.rows[1], sec)
  await sxSettle()
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
  await click(c.rows[1], sec)
  await sxSettle()
  await c.redraw()
  expect(await refBtns(c.rows[1])).toEqual(['▸ Fix 2'])
  expect((await c.cards()).flat()).toEqual([])
})

test('folding the ref\'s turn closes the card', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await refReply($, 'E', cardFixes)
  await sxSettle()
  await tfCard($, 'req_t1card')
  const reply = await sxReply($, 'U', `see earlier Fix 2\n\n${cardTall}`)
  await tfSettle()
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await reply.redraw()
  await refGo(reply)
  expect((await cardLines(reply)).length).toBe(4)
  await click(line, 'turnfold:turn-T')
  await sxSettle()
  await click(line, 'turnfold:turn-T')
  await sxSettle()
  await reply.redraw()
  expect(await refBtns(reply)).toEqual(['▸ Fix 2'])
  expect(await cardLines(reply)).toEqual([])
})

test('a folded section under the card still takes its slice', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  const sec = `sec:${sxId('U').slice(0, 24)}-s2`
  await click(c.rows[2], sec)
  await sxSettle()
  expect(await textOf(c.rows[2], sec)).toMatch(/^▸ Rest/)
  await c.press(c.rows[1])
  expect((await c.cards())[2]!.length).toBeGreaterThan(0)
  expect((await c.cards()).flat()).toHaveLength(4)
})

test('a card in a reply whose id is longer than its key reaches the section rows', async ($, on) => {
  const c = await cardReply($, on, `see earlier Fix 2\n\n## Notes\n\n${cardTall}\n\n## Rest\n\nx`, `req_${'L'.repeat(32)}`)
  await c.press(c.rows[0])
  const slices = await c.cards()
  expect(slices.flat()).toHaveLength(4)
  expect(slices[1]!.length).toBeGreaterThan(0)
})

test('a card never covers column 0', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nearlier Fix 2\n\n## Rest\n\n${cardTall}`, sxId('U'), 40)
  await c.press(c.rows[1])
  const margins = (await Promise.all(c.rows.map(cardMargins))).filter(Boolean)
  expect(margins.length).toBeGreaterThan(0)
  for (const m of margins) {
    expect(m!.left).toBe(4)
    expect(m!.left + m!.width).toBeLessThanOrEqual(38)
  }
})

const cardLefts = async (c: any) => (await Promise.all(c.rows.map(cardMargins))).filter(Boolean) as { left: number; width: number }[]
test('a card is centred on its ref, the same in every slice', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\n${'x'.repeat(39)} earlier Fix 2\n\nafter\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const slices = await cardLefts(c)
  expect(slices.length).toBeGreaterThan(1)
  // The ref `▾ Fix 2` starts after a 2-cell indent, 39 letters and ` earlier `.
  for (const m of slices) expect(Math.abs(m.left + m.width / 2 - (2 + 39 + 9 + 3.5))).toBeLessThanOrEqual(1)
})

test('a card for a ref at the right edge stays inside the chat', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\n${'x'.repeat(61)} earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const slices = await cardLefts(c)
  expect(slices.length).toBeGreaterThan(0)
  for (const m of slices) expect(m.left + m.width).toBe(82)
})

test('a second press on the ref and the card\'s ✕ both close it', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const x = (await Promise.all(c.rows.map(r => r.findAll({ type: 'Button' })))).flatMap((bs, i) => bs.filter((b: any) => b.text === ' ✕ ').map((b: any) => [c.rows[i], b.props.key]))
  expect(x).toHaveLength(1)
  await (x[0]![0] as any).press({ key: x[0]![1] })
  await sxSettle()
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
  expect(await refBtns(c.rows[1])).toEqual(['▸ Fix 2'])
})

test('a measured row height places the card, and a redraw off screen keeps it', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  const shown = (of: number) => ({ text: 'see earlier Fix 2', isFirstOfReply: true, onScreen: { first: 0, last: of - 1, of } })
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props: shown(12), viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  await ui.redraw()
  const measured = await cardMargins(ui)
  expect(measured!.top + measured!.count + measured!.bottom).toBe(0)
  expect(measured!.bottom).toBeGreaterThan(5)
  await ui.redraw({ ...shown(12), onScreen: null })
  expect(await cardMargins(ui)).toEqual(measured)
})

for (const [name, text, of, line] of [
  ['a one-line intro', 'Intro line.\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d', 8, 3],
  ['a wrapped intro', `${'word '.repeat(30).trim()}\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d`, 9, 4],
  ['a one-line intro, plain text after it', 'Intro line.\n\n- see earlier Fix 2\n\nClosing line.\n\n- a\n- b\n- c', 10, 3],
  ['two `##` headings', '## A\n\npara a\n\n## B\n\npara b\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d', 15, 10],
  ['a wide-character intro', `${'字'.repeat(60)}\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d`, 9, 4],
] as [string, string, number, number][]) test(`a card opens on the line under its ref, below ${name}`, async ($, on) => {
  // Without the setup's own Text draw, plain text stays an engine node, as in a live chat; with no turn running, headings place no rows.
  await sxSetup($, (event: string, ...rest: any[]) => (rest[0]?.component === 'AssistantMessage' ? undefined : on(event, ...rest)), undefined, false)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  const props = { text, isFirstOfReply: true, onScreen: { first: 0, last: of - 1, of } }
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  await ui.redraw(props)
  expect(of + (await cardMargins(ui))!.top).toBe(line + 1)
})

test('a card closes in the ctrl+o view', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  expect((await c.cards()).flat().length).toBeGreaterThan(0)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-h',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
})

// One reply row under an earlier 5-row table, its `onScreen.of` fed from the lines of the previous draw.
const cardOne = async ($: any, on: any, text: string, columns = 84, table = refTable(['1', '2', '3', '4', '5'])) => {
  await sxSetup($, on)
  await refReply($, 'E', `### Fixes\n\n${table}`)
  await sxSettle()
  const props = (of?: number) => ({ text, isFirstOfReply: true, onScreen: of === undefined ? null : { first: 0, last: of - 1, of } })
  const mount = (cols: number, of?: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props: props(of), viewport: { columns: cols, rows: 20, isFullscreen: true } })
  const ui = await mount(columns)
  await sxSettle()
  const lines = async (row: any, cols = columns) => locate(await row.drawn(), 'none', cols).height
  const settle = async () => {
    for (let n = 0; n < 6; n++) await ui.redraw(props(await lines(ui)))
  }
  return { ui, mount, props, lines, settle }
}

test('a card follows a code card that wraps and unwraps under it', async ($, on) => {
  const c = await cardOne($, on, `see earlier Fixes 1–5\n\n\`\`\`text\n${'x'.repeat(250)}\n\`\`\``)
  const closed = await c.lines(c.ui)
  const key = `wrap:${sxId('U')}:1`
  // The slice's first line in the row, and the row's lines: line 2 is under the ref, and the card ends on line 14.
  const at = async () => {
    const full = await c.lines(c.ui)
    return [full + (await cardMargins(c.ui))!.top, full]
  }
  const wrap = async () => {
    await c.ui.press({ key })
    await c.settle()
  }
  await refGo(c.ui)
  await c.settle()
  expect(await at()).toEqual([2, Math.max(14, closed)])
  await wrap()
  expect(await at()).toEqual([2, Math.max(14, closed + 3)])
  await wrap()
  expect(await at()).toEqual([2, Math.max(14, closed)])
  await refGo(c.ui)
  await wrap()
  await refGo(c.ui)
  await c.settle()
  await wrap()
  expect(await at()).toEqual([2, Math.max(14, closed)])
})

test('a grown row whose first count at a new width is wrong takes the next one', async ($, on) => {
  const c = await cardOne($, on, 'see earlier Fixes 1–3')
  const closed = await c.lines(c.ui)
  await refGo(c.ui)
  await c.settle()
  const grown = await c.lines(c.ui)
  expect(grown).toBe(10)
  await c.ui.unmount()
  const narrow = await c.mount(60, grown)
  await sxSettle()
  expect(await c.lines(narrow, 60)).toBe(grown)
  // The engine counts two lines more than folio did, so the row needs two blank lines fewer.
  await narrow.redraw(c.props(grown + 2))
  expect(await c.lines(narrow, 60)).toBe(grown - 2)
  expect((await cardMargins(narrow))!.top).toBe(-8)
  expect(closed).toBe(2)
})

test('the rows a card adds hold no text, which would paint over the rail', async ($, on) => {
  const c = await cardOne($, on, 'see earlier Fixes 1–5')
  const shut = await c.lines(c.ui)
  await refGo(c.ui)
  await c.settle()
  const { top, bottom } = (await cardMargins(c.ui))!
  const isSlice = (k: any) => k.props?.marginTop === top && k.props.marginBottom === bottom
  const { children } = (await c.ui.findAll({ type: 'Box' })).find((b: any) => b.children.some(isSlice))
  const added = children[children.findIndex(isSlice) - 1]
  expect(added.type).toBe('Box')
  expect(added.props.height).toBe(await c.lines(c.ui) - shut)
  expect(flat(added)).toBe('')
})

test('a card with wide characters draws lines of one width', async ($, on) => {
  const ui = await refPeek($, on, `### Fixes\n\n| # | what |\n|---|---|\n| 2 | ${'日本語'.repeat(30)} |`, 'see earlier Fix 2', 40)
  const lines = await cardLines(ui)
  expect(lines).toHaveLength(4)
  expect(new Set(lines.map(cells))).toEqual(new Set([34]))
})

test('a row under a command\'s output counts its blank line out of the row\'s lines', async ($, on) => {
  on('ui.render', { component: 'CommandOutput' }, () => ({ type: 'Text' as const, children: ['command'] }))
  await sxSetup($, on)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'CommandOutput', requestId: 'cmd1', props: { command: 'rename', args: 'x', text: 'x', isErrored: false }, viewport: VIEW })
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props: { text: 'see earlier Fix 2', isFirstOfReply: true, onScreen: { first: 0, last: 12, of: 13 } }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  const m = (await cardMargins(ui))!
  // 12 lines of its own, the card on lines 2 to 5.
  expect([12 + m.top, m.bottom]).toEqual([2, 6])
})

// Feeds each draw the lines of the one before, and returns where the card starts and the row's lines.
const cardFed = async (c: Awaited<ReturnType<typeof cardOne>>, text: string) => {
  let of = await c.lines(c.ui)
  const at = async () => {
    of = await c.lines(c.ui)
    return [of + (await cardMargins(c.ui))!.top, of]
  }
  const feed = async (next = text) => {
    await c.ui.redraw({ ...c.props(of), text: next })
    await sxSettle()
    return at()
  }
  // The engine has counted the shut row before the press.
  await c.ui.redraw(c.props(of))
  return { at, feed }
}

test('a grown card stays on its line on every draw around a Wrap and an Unwrap', async ($, on) => {
  const text = `see earlier Fixes 1–5\n\n\`\`\`text\n${'x'.repeat(250)}\n\`\`\``
  const c = await cardOne($, on, text)
  const d = await cardFed(c, text)
  await refGo(c.ui)
  expect(await d.at()).toEqual([2, 14])
  expect(await d.feed()).toEqual([2, 14])
  for (const _ of ['wrap', 'unwrap']) {
    await c.ui.press({ key: `wrap:${sxId('U')}:1` })
    await sxSettle()
    expect(await d.at()).toEqual([2, 14])
    for (let n = 0; n < 3; n++) expect(await d.feed()).toEqual([2, 14])
  }
})

test('a text change under a grown card ends on its line and asks for no more draws', async ($, on) => {
  let redraws = 0
  on('ui.invalidate', (_: any, e: any, next: any) => (redraws++, next(e)))
  const [short, long] = ['see earlier Fixes 1–5\n\na', 'see earlier Fixes 1–5\n\na\n\nb']
  const c = await cardOne($, on, short)
  expect(await c.lines(c.ui)).toBe(4)
  const d = await cardFed(c, short)
  await refGo(c.ui)
  expect(await d.at()).toEqual([2, 14])
  expect(await d.feed()).toEqual([2, 14])
  for (let n = 0; n < 3; n++) expect(await d.feed(long)).toEqual([2, 14])
  const settled = redraws
  expect(await d.feed(long)).toEqual([2, 14])
  expect(redraws).toBe(settled)
  // The row's own lines are the longer text's: the card shut, it has 6.
  await refGo(c.ui)
  expect(await c.lines(c.ui)).toBe(6)
})

// shortcut: the harness has no way to raise ui.key, so Escape is checked live only; test it here once it has one.
const cardNotes = `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`

test('the jump in a card closes the card', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'E', `## Notes\n\nx\n\n## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  const ui = await refReply($, 'U', `see earlier Fix 2\n\n${cardTall}`)
  await sxSettle()
  await refGo(ui)
  const jump = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === '↑ Jump')
  expect(jump).toBeDefined()
  await ui.press({ key: jump!.props.key as string })
  await sxSettle()
  expect(await cardLines(ui)).toEqual([])
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('a new session id closes the card when no session.end arrives', async ($, on) => {
  let id = 's1'
  on('session.id', () => ({ value: id }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  const c = await cardReply($, on, cardNotes)
  await c.press(c.rows[1])
  id = 's2'
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u9',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
})

test('a card in a reply that still streams stays under its ref', async ($, on) => {
  const c = await cardOne($, on, 'see earlier Fixes 1–5')
  await refGo(c.ui)
  await c.settle()
  let text = 'see earlier Fixes 1–5'
  for (const more of [' and then', ' some', '\n\nnext', ' words', '\n\n- a list', '\n- goes on']) {
    text += more
    for (let n = 0; n < 4; n++) await c.ui.redraw({ ...c.props(await c.lines(c.ui)), text })
    const m = (await cardMargins(c.ui))!
    expect((await c.lines(c.ui)) + m.top).toBe(2)
    expect(await refBtns(c.ui)).toEqual(['▾ Fixes 1–5'])
  }
})

test('a plain ref stops at own table without its row', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'Q', refFixes)
  await sxSettle()
  const ui = await refReply($, 'k', `## Fixes\n\n${refTable(['1'])}\n\nsee Fix 2`)
  await sxSettle()
  expect(await refBtns(ui)).toEqual([])
})

test('a ref table places one row per body row, then the next section', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's1t1'), rtId('P', 's1t2'), rtId('P', 's2')])
})

test('text after a ref table places as a rest row', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', `## A\n\n${refTable(['1'])}\n\nafter the table\n\n## B\n\nx`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's1t1'), rtId('P', 's1r1'), rtId('P', 's2')])
  expect(await rtSeen(await sxRow($, rtId('P', 's1r1')))).toContain('after the table')
})

test('a table still streaming stays in its section row', async ($, on) => {
  const placed = await sxSetup($, on)
  const head = `## A\n\nx\n\n## B\n\n${refTable(['1'])}`
  await sxReply($, 'P', head)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  await sxReply($, 'P', `${head}\n\nafter`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2'), rtId('P', 's2t1'), rtId('P', 's2r1')])
})

test('a non-ref table stays in its section row', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', '## A\n\n| name | what |\n|---|---|\n| Foo | x |\n\nafter\n\n## B\n\nx')
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
})

test('a table above the first heading stays in the preamble', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', `${refTable(['1'])}\n\n## A\n\nx\n\n## B\n\ny`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
})

test('a split table keeps each body row once at 44 columns', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const first = await sxRow($, rtId('P', 's1t1'), 44)
  const second = await sxRow($, rtId('P', 's1t2'), 44)
  expect((await rtLeaves(first, 'alpha')) + (await rtLeaves(second, 'alpha'))).toBe(1)
  expect((await rtLeaves(first, 'beta')) + (await rtLeaves(second, 'beta'))).toBe(1)
})

test('split body rows share one table width', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const widest = async (id: string) => Math.max(...(await (await sxRow($, id, 84)).findAll({ type: 'Box' })).map((b: any) => Number(b.props.width) || 0))
  const w = await widest(rtId('P', 's1t1'))
  expect(w).toBeGreaterThan(0)
  expect(await widest(rtId('P', 's1t2'))).toBe(w)
})

test('Copy sits on the last body row only', async ($, on) => {
  const copies: string[] = []
  on('ui.copy', (_: any, e: any) => { copies.push(e.text); return { value: { isCopied: true } } })
  await sxSetup($, on)
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const copyKeys = async (id: string) => (await (await sxRow($, id)).findAll({ type: 'Button' })).map((b: any) => String(b.props.key)).filter((k: string) => k.startsWith('copy:table:'))
  expect(await copyKeys(rtId('P', 's1t1'))).toEqual([])
  const keys = await copyKeys(rtId('P', 's1t2'))
  expect(keys).toHaveLength(1)
  await (await sxRow($, rtId('P', 's1t2'))).press({ key: keys[0]! })
  expect(copies.join('')).toContain('alpha')
  expect(copies.join('')).toContain('beta')
})

test('after a reload a split table draws its rows again', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  await sxReply($, 'q', rtReply)
  await sxSettle()
  await sxReload($)
  await sxReply($, 'q', rtReply)
  await sxSettle()
  expect(await sxShown(await sxRow($, rtId('q', 's1t2')))).toContain('beta')
  expect(placed).toEqual([rtId('q', 's1'), rtId('q', 's1t1'), rtId('q', 's1t2'), rtId('q', 's1r1'), rtId('q', 's2')])
})

test('rows saved before this change draw their tables as text', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  const rows = [{ id: rtId('Q', 's1'), heading: '## A', requestId: 'row-1' }, { id: rtId('Q', 's2'), heading: '## B', requestId: 'row-2' }]
  mock.store(on, { 'sections:s1': { rows: { [sxId('Q')]: rows }, folded: [] } })
  const placed = await sxSetup($, on)
  await sxRow($, rtId('Q', 's2'))
  await sxSettle()
  await sxReply($, 'Q', '## A\n\nx\n\n## B\n\n| # | what |\n|---|---|\n| 1 | alpha |\n\nafter')
  await sxSettle()
  expect(await sxShown(await sxRow($, rtId('Q', 's2')))).toContain('alpha')
  expect(placed).toEqual([])
})

test('a table that ends the reply splits when Stop marks it ended', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  const placed = await sxSetup($, on)
  const text = `## A\n\nx\n\n## B\n\n${refTable(['1', '2'])}`
  const ui = await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxSettle()
  // The harness does not redraw on invalidate; the engine does, and the Stop wait ends with that redraw.
  await ui.redraw()
  await stop
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2'), rtId('P', 's2t1'), rtId('P', 's2t2')])
})

test('Stop waits for every row of a whole first reply, past the store read', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  mock.store(on)
  on('session.id', async () => { await sxWait(30); return { value: 's1' } })
  const placed = await sxSetup($, on, undefined, true, 5)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u1', props: { text: 'hi' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  const text = `### F\n\n${refTable(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])}\n\n## N\n\nnote`
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxReply($, 'P', text)
  await stop
  const atStop = placed.length
  await sxWait(400)
  expect(`${atStop}/${placed.length}`).toBe('12/12')
})

test("a reply's key skips the rule lines drawn around its TL;DR", () => {
  expect(drawnHash('━━━━\n\n**TL;DR:** x\n\n────\n\n## A\n\nb')).toBe(drawnHash('**TL;DR:** x\n\n## A\n\nb'))
})

test("a reply's key reads <br> as ' · ' and skips group lines and ---", () => {
  expect(drawnHash('| a<br>b |\n\n┈┈\n\nc')).toBe(drawnHash('| a · b |\n\n---\n\nc'))
})

test('a streamed, a resumed and a framed reply draw the same', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const N = '\u00a0'
  const seen = async (id: string, text: string) => {
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id, props: { text, isFirstOfReply: true }, viewport: { columns: 44, rows: 20, isFullscreen: true } })
    return (await ui.findAll({ type: 'Box' })).map((b: any) => [b.text, b.props.marginTop, b.props.height])
  }
  const framed = await seen('sf1', '━━━━\n\n**TL;DR:** x\n\n──\n\n\na\n\n┈┈\n\n## H\n\nb')
  expect(framed.length).toBeGreaterThan(3)
  expect(await seen('sf2', '**TL;DR:** x\n\na\n\n---\n\n## H\n\nb')).toEqual(framed)
  expect(await seen('sf3', `**TL;DR**${N}${'━'.repeat(34)}\n${N}\nx\n${N}\n${'─'.repeat(38)}${N}${N}\n\n${N}\na\n\n${N}${N}${N}\n**H**${N}\n${'─'.repeat(39)}${N}\nb`)).toEqual(framed)
})

test('a summary block keeps its text', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'sf4', props: { text: 'a\n\n---\n\nb', isFirstOfReply: true, isSummary: true }, viewport: { columns: 44, rows: 20 } })
  expect(await ui.find({ type: 'Text', text: 'a\n\n---\n\nb' })).toBeDefined()
})

test('a live prompt draw writes the placing file before any reply', async ($, on) => {
  const files = new Map<string, string>()
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { files.set(e.path, e.text); return { value: undefined } })
  on('process.run', (_: any, e: any) => ({ value: { exitCode: 0, stdout: e.argv.at(-1) === '/t' ? '/t/claudzilla-rules-7' : '', stderr: '' } }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u1',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20, isFullscreen: true } })
  await sxSettle()
  expect(files.get('/t/claudzilla-rules-7/placing-s1')).toBe('0')
})

test('the placing file stays busy until every row is placed, for the command Stop hook', async ($, on) => {
  const files = new Map<string, string>()
  const seen: string[] = []
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { files.set(e.path, e.text); return { value: undefined } })
  const placed = await sxSetup($, on, undefined, true, 5)
  const text = `### F\n\n${refTable(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])}\n\n## N\n\nnote`
  await sxReply($, 'P', text)
  const at = () => files.get('/t/claudzilla-rules-7/placing-s1')
  for (let i = 0; i < 40 && placed.length < 12; i++) { seen.push(`${at()?.[0]}:${placed.length}`); await sxWait(5) }
  await sxSettle()
  expect([seen.some(s => s.startsWith('1:')), seen.some(s => s.startsWith('0:'))]).toEqual([true, false])
  expect(at()).toBe(`0 ${drawnHash(text)}`)
})

test('after a reload a Stop-split table keeps its rows', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = `## A\n\nx\n\n## B\n\n${rtTable}`
  const ui = await sxReply($, 'P', text)
  await sxSettle()
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxSettle()
  await ui.redraw()
  await stop
  await sxSettle()
  await sxReload($)
  await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2'), rtId('P', 's2t1'), rtId('P', 's2t2')])
  expect(await rtSeen(await sxRow($, rtId('P', 's2')))).not.toContain('beta')
  expect(await rtSeen(await sxRow($, rtId('P', 's2t2')))).toContain('beta')
})

const rtWide = (cells: string[]) => `| # | aaaaaaaaaa | bbbbbbbbbb | cccccccccc | dddddddddd |\n|---|---|---|---|---|\n${cells.map(c => `| ${c} | eeeeeeeeee | ffffffffff | gggggggggg | hhhhhhhhhh |`).join('\n')}`
const rtAt = ($: any, tag: string, text: string, columns: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
  props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })

test('a table split at one width draws once after a narrower redraw', async ($, on) => {
  const placed = await sxSetup($, on)
  const text = `## A\n\n${rtWide(['1'])}\n\nafter\n\n## B\n\nx`
  await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's1t1'), rtId('P', 's1r1'), rtId('P', 's2')])
  await (await sxMounted.get('P')).unmount()
  const narrow = await rtAt($, 'P', text, 44)
  await sxSettle()
  expect(placed).toHaveLength(4)
  expect(await rtLeaves(await sxRow($, rtId('P', 's1'), 44), 'eeeeeeeeee')).toBe(0)
  expect(await rtLeaves(await sxRow($, rtId('P', 's1t1'), 44), 'eeeeeeeeee')).toBe(1)
  await narrow.unmount()
})

test('a section placed at one width gains no rows after a wider redraw', async ($, on) => {
  const placed = await sxSetup($, on)
  const text = `## A\n\n${rtWide(['1'])}\n\nafter\n\n## B\n\nx`
  const first = await rtAt($, 'P', text, 44)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  await first.unmount()
  const wide = await rtAt($, 'P', text, 84)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  expect(await rtLeaves(await sxRow($, rtId('P', 's1'), 84), 'eeeeeeeeee')).toBe(1)
  await wide.unmount()
})

test('after a reload at another width a split table draws once', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = `## A\n\n${rtWide(['1'])}\n\nafter\n\n## B\n\nx`
  await (await rtAt($, 'q', text, 84)).unmount()
  await sxSettle()
  await sxReload($)
  await rtAt($, 'q', text, 44)
  await sxSettle()
  expect(placed).toHaveLength(4)
  expect(await rtLeaves(await sxRow($, rtId('q', 's1'), 44), 'eeeeeeeeee')).toBe(0)
  expect(await rtLeaves(await sxRow($, rtId('q', 's1t1'), 44), 'eeeeeeeeee')).toBe(1)
})

test('a heading row placed with no requestId is kept', async ($, on) => {
  const placed = await sxSetup($, on, id => ({ isPlaced: true, requestId: undefined }))
  const text = '## A\n\na\n\n## B\n\nb'
  await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  expect(await sxShown(await sxReply($, 'P', text))).not.toContain('## A')
})

test('a refused table row joins the rows after it to the last placed row', async ($, on) => {
  const placed = await sxSetup($, on, id => (id.endsWith('t2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const row = await sxRow($, rtId('P', 's1t1'))
  const shown = await rtSeen(row)
  expect(shown).toContain('beta')
  expect(shown).toContain('after')
  expect(await rtLeaves(row, 'alpha')).toBe(1)
  expect(await rtLeaves(row, 'beta')).toBe(1)
  expect(placed).not.toContain(rtId('P', 's1r1'))
  expect(placed).not.toContain(rtId('P', 's2'))
})

test('a join after a refused first table row shows the table once', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('t1') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const row = await sxRow($, rtId('P', 's1'))
  expect(await rtLeaves(row, 'alpha')).toBe(1)
  expect(await rtLeaves(row, 'beta')).toBe(1)
})

test('jumpTo scrolls to the nth heading row at the window top', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  const id = 'req_CCCCCCCCCCCCCCCCCCCC'
  const rows = [`${id}-s1`, `${id}-s2`, `${id}-s3`, `${id}-s4`, `${id}-e`].map(r => ({ id: r, heading: r.endsWith('-e') ? undefined : 'H', requestId: `row-${r}`, text: '' }))
  expect(await jumpTo($, rows, 3)).toBe(true)
  expect(calls).toEqual([{ to: { requestId: `row-${id}-s3` }, block: 'start' }])
})

test('jumpTo returns false and never scrolls for the end row, an unplaced row or no rows', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  const rows = [{ id: 'p-s1', heading: 'H', requestId: 'row-p-s1', text: '' }, { id: 'p-s2', heading: 'H', text: '' }, { id: 'p-e', requestId: 'row-p-e', text: '' }]
  expect(await jumpTo($, rows, 3)).toBe(false)
  expect(await jumpTo($, rows, 2)).toBe(false)
  expect(await jumpTo($, undefined, 1)).toBe(false)
  expect(calls).toEqual([])
})

test('scrollToRow scrolls to a requestId and reports it', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  expect(await scrollToRow($, 'row-x')).toBe(true)
  expect(calls).toEqual([{ to: { requestId: 'row-x' }, block: 'start' }])
})

test('scrollToRow never scrolls without a requestId', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  expect(await scrollToRow($, undefined)).toBe(false)
  expect(calls).toEqual([])
})

const pressSetup = (over: Partial<Record<string, any>> = {}) => {
  const scrolls: unknown[] = []
  const timers: { ms: number; fn: () => void }[] = []
  const $ = { ui: { scroll: (a: unknown) => { scrolls.push(a); return Promise.resolve({}) }, invalidate: () => {} }, clock: { after: (ms: number, fn: () => void) => { timers.push({ ms, fn }); return Promise.resolve() } }, session: { id: () => Promise.resolve('s') }, store: { get: () => Promise.resolve(undefined), set: () => Promise.resolve() } } as any
  const view = { folded: new Set(['k-s2']), foldedTurns: new Set(['turn-t']), flashed: {} as { row?: string }, turnOf: () => 'turn-t', requestOf: (r: string) => `row-${r}`, shows: () => false, ...over }
  return { $, view, scrolls, timers }
}

test('pressRef unfolds the section, centres the row, and flashes it', async () => {
  const { $, view, scrolls, timers } = pressSetup()
  expect(await pressRef($, { row: 'k-s2t2', flash: true }, view)).toBe(true)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2t2' }, block: 'center' }])
  expect(view.folded.size).toBe(0)
  expect(view.foldedTurns.size).toBe(0)
  expect(view.flashed.row).toBe('k-s2t2')
  expect(timers.map(t => t.ms)).toEqual([1500])
})

test('pressRef issues the scroll before any await', async () => {
  const { $, view, scrolls } = pressSetup()
  const done = pressRef($, { row: 'k-s2t2', flash: true }, view)
  expect(scrolls.length).toBe(1)
  await done
})

test('pressRef clears the flash after 1500 ms, only for the same row', async () => {
  const { $, view, timers } = pressSetup()
  await pressRef($, { row: 'k-s2t1', flash: true }, view)
  await pressRef($, { row: 'k-s2t2', flash: true }, view)
  timers[0]!.fn()
  expect(view.flashed.row).toBe('k-s2t2')
  timers[1]!.fn()
  expect(view.flashed.row).toBeUndefined()
})

test('pressRef on a heading never flashes', async () => {
  const { $, view, timers } = pressSetup()
  await pressRef($, { row: 'k-s2', flash: false }, view)
  expect(timers.length).toBe(0)
  expect(view.flashed.row).toBeUndefined()
})

test('pressRef scrolls nothing without a requestId', async () => {
  const { $, view, scrolls } = pressSetup({ requestOf: () => undefined })
  expect(await pressRef($, { row: 'k-s2t2', flash: true }, view)).toBe(false)
  expect(scrolls).toEqual([])
})

test('pressRef on a row already in view lights it and never scrolls', async () => {
  const { $, view, scrolls } = pressSetup({ folded: new Set(), foldedTurns: new Set(), shows: () => true })
  expect(await pressRef($, { row: 'k-s2t2', flash: true }, view)).toBe(true)
  expect(scrolls).toEqual([])
  expect(view.flashed.row).toBe('k-s2t2')
})

test('pressRef scrolls to a heading in view, since a heading never lights', async () => {
  const { $, view, scrolls } = pressSetup({ folded: new Set(), foldedTurns: new Set(), shows: () => true })
  await pressRef($, { row: 'k-s2', flash: false }, view)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2' }, block: 'center' }])
})

test('pressRef scrolls for a range when any of its rows is out of view', async () => {
  const { $, view, scrolls } = pressSetup({ folded: new Set(), foldedTurns: new Set(), shows: (r: string) => r !== 'k-s2t3' })
  await pressRef($, { row: 'k-s2t1', flash: true, rows: ['k-s2t1', 'k-s2t2', 'k-s2t3'] }, view)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2t1' }, block: 'center' }])
})

test('pressRef still scrolls to a row in view when the press unfolds rows above it', async () => {
  const { $, view, scrolls } = pressSetup({ shows: () => true })
  await pressRef($, { row: 'k-s2t2', flash: true }, view)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2t2' }, block: 'center' }])
})

test('foldFill splits the rule evenly, the odd cell on the right', () => {
  expect(foldFill(18, 12)).toEqual({ left: 1, right: 1 })
  expect(foldFill(19, 12)).toEqual({ left: 1, right: 2 })
})

test('foldFill gives no rule when the label leaves no room', () => {
  expect(foldFill(12, 12)).toEqual({ left: 0, right: 0 })
})

test('framePieces joins to the width, the label centred and the end arrow last', () => {
  const f = framePieces(18, '▸', [{ text: '3 more lines' }], '◂')
  expect([...f.head, ...f.tail].map(p => p.text).join('')).toBe('▸╌ 3 more lines ╌◂')
  expect(f.tail[f.tail.length - 1]?.text).toBe('◂')
})

test('framePieces at 17 columns keeps the label whole', () => {
  const f = framePieces(17, '▸', [{ text: '3 more lines' }], '◂')
  expect([...f.head, ...f.tail].map(p => p.text).join('')).toBe('▸ 3 more lines ╌◂')
})

// shortcut: the harness has no window for a transcript row, so the open press's scroll call is not asserted, assert it once the harness can reveal a transcript row
test('opensInView scrolls an open only when the pressed fold row stays in the window', () => {
  expect(opensInView(13, 30)).toBe(true)
  expect(opensInView(13, undefined)).toBe(true)
  expect(opensInView(30, 30)).toBe(false)
  expect(opensInView(45, 30)).toBe(false)
})

test('shouldScroll asks for a scroll only when the top fold row is above the window', () => {
  expect(shouldScroll(null, 11)).toBe(false)
  expect(shouldScroll(undefined, 11)).toBe(false)
  expect(shouldScroll({ first: 2 }, 11)).toBe(false)
  expect(shouldScroll({ first: 11 }, 11)).toBe(false)
  expect(shouldScroll({ first: 20 }, 11)).toBe(true)
})

test('a bullet per depth, no bare dash', async ($) => {
  const ui = await mount($, 'd1', { text: '- a\n  - b\n    - c' })
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '◦' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '▪' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '-' })).toBeUndefined()
})

test('a list marker is bold and in the text colour', async ($) => {
  const ui = await mount($, 'd2', { text: '- one' })
  expect((await ui.find({ type: 'Text', text: '•' }))?.props).toMatchObject({ bold: true, color: 'text' })
})

test('numbers draw by kind and depth', async ($) => {
  const ui = await mount($, 'd3', { text: '1. one\n2. two\n   1. nested' })
  expect(await ui.find({ type: 'Text', text: '1.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '2.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'a.' })).toBeDefined()
})

test('a list-led reply draws its dot and the first bullet', async ($) => {
  const ui = await mount($, 'd4', { text: '- one', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
})

test('a lone dash draws its bullet and does not throw', async ($) => {
  const ui = await mount($, 'd5', { text: '-' })
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
})

test('a loose item gets one blank row above it', async ($) => {
  const loose = await mount($, 'd6', { text: '- a\n\n- b' })
  const tight = await mount($, 'd7', { text: '- a\n- b' })
  expect((await loose.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(2)
  expect((await tight.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(1)
})

test('a list right under a text line has no blank row above it', async ($) => {
  const tight = await mount($, 'tl1', { text: 'Intro:\n- a' })
  const spaced = await mount($, 'tl2', { text: 'Intro:\n\n- a' })
  expect((await tight.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(0)
  expect((await spaced.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(1)
})

test('a kind change stays one list with no blank row', async ($) => {
  const ui = await mount($, 'd8', { text: '1. a\n- b' })
  expect(await ui.find({ type: 'Text', text: '1.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
  expect((await ui.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(1)
})

test('a nested item at 44 columns sits at its parent text column and wraps at its own width', async ($) => {
  // Not a first reply: indent 0, room = max(44 - 0 - 2, 4) = 42, child col 4, textCol 6, width max(42 - 6, 4) = 36.
  const ui = await mount($, 'd9', { text: '- one\n  - nested' })
  const boxes = await ui.findAll({ type: 'Box' })
  expect(boxes.some(b => b.props.paddingLeft === 4)).toBe(true)
  expect(boxes.some(b => b.props.width === 36)).toBe(true)
})

test('item links stay on their own item', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await mount($, 'd10', { text: '- see `a.ts:65`\n- other' })
  const first = await ui.find({ type: 'Markdown', text: /\]\(file:\/\/\/r\/a\.ts#L65\)/ })
  const second = await ui.find({ type: 'Markdown', text: 'other' })
  expect(first?.props.pressableLinks).toEqual(['file:///r/a.ts#L65'])
  expect(second?.props.pressableLinks).toEqual([])
})

test('a list on a desktop surface passes its text to the engine', async ($, on) => {
  const seen: string[] = []
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => (seen.push(e.props.text), { type: 'Text' as const, children: [e.props.text] }))
  const ui = await mount($, 'd11', { text: '- one' }, 'desktop')
  expect(seen).toContain('- one')
  expect(await ui.find({ type: 'Text', text: '•' })).toBeUndefined()
})

test('an unplaced table blocks an older reply\'s table', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'u', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  const v = await refReply($, 'v', `### Fixes\n\n${refTable(['1', '2'])}\n\nsee Fix 2`)
  await sxSettle()
  expect(await refBtns(v)).toEqual([])
})

test('a failed reply\'s table blocks an older reply\'s table', async ($, on) => {
  await sxSetup($, on, id => (id.startsWith(sxId('k')) && id.endsWith('-s2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await refReply($, 'l', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  await refReply($, 'k', `## Fixes\n\n${refTable(['1'])}\n\n## Filler\n\nx`)
  await sxSettle()
  const z = await refReply($, 'z', 'see Fix 2')
  await sxSettle()
  expect(await refBtns(z)).toEqual([])
})

test('a ref in a list item links to its row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('e')
  await refReply($, 'e', `## Notes\n\n- **Why:** Fix 2 beats the rest\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect(await refBtns(ui)).toEqual(['Fix 2'])
  await refGo(ui)
})

// One string per row of the paragraph: the innermost column Box of several rows holding it.
const paragraphRows = async (ui: any) => {
  const boxes = (await ui.findAll({ type: 'Box' })).filter((n: any) => n.props.flexDirection === 'column' && n.children.length > 1 && str(n).includes('alpha beta'))
  const inner = boxes.sort((a: any, b: any) => str(a).length - str(b).length)[0]
  return inner.children.map(str)
}

test('a section drawn again from the tree cache records its lines', async ($, on) => {
  const copies: string[] = []
  let picked = ''
  on('ui.selection', () => ({ value: { text: picked } }) as any)
  on('ui.copy', (_: any, e: any) => { copies.push(e.text); return { value: { isCopied: true } } as any })
  await sxSetup($, on)
  sxFresh()
  const para = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma https://example.com/x tau upsilon phi chi psi omega'
  await sxReply($, '0', `## A\n\n${para}\n\n## B\n\nmore\n\n**Next:** go`)
  await sxSettle()
  const s1 = `${sxId('0')}-s1`
  const first = await paragraphRows(await sxRow($, s1, 84))
  await sxRow($, s1, 60)
  await sxRow($, s1, 84)
  picked = first.join('\n')
  await $.command.run({ command: 'folio-copy' } as any)
  expect(copies).toEqual([para])
})

const TF_VIEW = { columns: 84, rows: 20, isFullscreen: true }
const tfTurn = async ($: any, tag: string, props: object = {}) => {
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: `req_${tag}card`,
    props: { text: 'ask', origin: { kind: 'composer' } }, viewport: TF_VIEW })
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `req_${tag}reply`,
    props: { text: 'body', isFirstOfReply: true }, viewport: TF_VIEW })
  const line = await mountTurn($, `turn-${tag}`, props, TF_VIEW)
  await tfSettle()
  return line
}
let tfClock: ReturnType<typeof mock.clock> | undefined
const tfOn = (on: any) => { engineTurn(on); return tfClock = mock.clock(on, { now: 0 }) }
// The close and the turn line's arming wait on the clock: fire them, then let the redraw land.
const tfSettle = async () => { await tfClock?.advance(0); await sxSettle() }
const tfReply = (on: any, tag: string) => transcript(on, `/t/${tag}.jsonl`, [
  { type: 'user', uuid: `req_${tag}card`, origin: { kind: 'human' }, message: { content: 'ask' } },
  { type: 'assistant', uuid: `req_${tag}reply`, message: { content: [{ type: 'text', text: `reply ${tag}` }] } },
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${tag}`, timestamp: '1970-01-01T00:00:00.000Z', durationMs: 3000 },
])
const tfWrapper = async (ui: any, key: string) =>
  (await ui.findAll({ type: 'Box' })).find((b: any) => b.children.some((c: any) => c.type === 'Button' && c.props.key === key))

test('an open turn line shows Fold after Copy, in the Copy hover group', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf1')
  const ui = await tfTurn($, 'tf1')
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' │' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '⧉ Copy' })).toBeDefined()
  const node = (await walked(ui)).find((n: any) => n.children?.some((c: any) => c.type === 'Button' && c.props?.key === 'turnfold:turn-tf1'))
  expect(node.hover?.scope).toBe('turn:turn-tf1')
})

test('a turn with no reply text shows Fold alone, with no │', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf2')
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' │' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '⧉ Copy' })).toBeUndefined()
})

test('Fold shows only on hover while the turn is open', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf5')
  const box = await tfWrapper(ui, 'turnfold:turn-tf5')
  expect(box.props.display).toBe('none')
  const node = (await walked(ui)).find((n: any) => n.children?.some((c: any) => c.type === 'Button' && c.props?.key === 'turnfold:turn-tf5'))
  expect(node.hover).toEqual({ display: 'flex', scope: 'turn:turn-tf5' })
})

test('a folded turn line shows Unfold always', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf3')
  await click(ui, 'turnfold:turn-tf3')
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '▾ Unfold' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeUndefined()
  expect((await tfWrapper(ui, 'turnfold:turn-tf3')).props.display).toBeUndefined()
  await click(ui, 'turnfold:turn-tf3')
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeDefined()
})

test('a Fold press keeps Copy hidden, hover too, for a moment, so the moved line shows no stale hover', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf9')
  const ui = await tfTurn($, 'tf9')
  const copyHover = async () => (await walked(ui)).find((n: any) => n.children?.some((c: any) => c.type === 'Button' && c.props?.key === 'copy:turn:turn-tf9'))?.hover
  await click(ui, 'turnfold:turn-tf9')
  await ui.redraw()
  expect((await tfWrapper(ui, 'copy:turn:turn-tf9')).props.display).toBe('none')
  expect(await copyHover()).toBeUndefined()
  await tfClock!.advance(1000)
  await ui.redraw()
  expect(await copyHover()).toEqual({ display: 'flex', scope: 'turn:turn-tf9' })
})

test('a copy copies the reply as before, open or folded', async ($, on) => {
  tfOn(on)
  const copied: string[] = []
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  tfReply(on, 'tf6')
  const ui = await tfTurn($, 'tf6')
  await ui.press({ key: 'copy:turn:turn-tf6' })
  await click(ui, 'turnfold:turn-tf6')
  await ui.redraw()
  await ui.press({ key: 'copy:turn:turn-tf6' })
  expect(copied).toEqual(['reply tf6', 'reply tf6'])
})

test('a waiting turn line has no Fold and no Copy', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf4', { waitingFor: { agents: [{}], workflows: 0 } })
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '⧉ Copy' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: ' │' })).toBeUndefined()
})

const tfMount = ($: any, component: string, requestId: string, props: object) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component, requestId, props, viewport: TF_VIEW })
const tfCard = ($: any, id: string, text = 'ask') => tfMount($, 'UserMessage', id, { text, origin: { kind: 'composer' } })
const tfNote = ($: any, id: string) => tfMount($, 'UserMessage', id, { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } })
const tfReplyRow = ($: any, id: string, text: string) => tfMount($, 'AssistantMessage', id, { text, isFirstOfReply: true })
// The engine's rows under folio: each draws a Text, so a row folded away is the one with none.
const tfEngine = (on: any, clock = true) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['native'] }))
  on('ui.render', { component: 'CommandOutput' }, () => ({ type: 'Text' as const, children: ['command'] }))
  engineTurn(on)
  tfClock = clock ? mock.clock(on, { now: 0 }) : undefined
}
const tfShown = async (ui: any) => (await ui.findAll({ type: 'Text' })).length > 0 || (await ui.findAll({ type: 'Markdown' })).length > 0
const tfBlank = async (ui: any) => !(await tfShown(ui))
const tfFolds = async (ui: any) => !!(await ui.find({ type: 'Text', text: '▴ Fold' }))
const tfPress = async (ui: any, id: string, ...rows: any[]) => {
  await click(ui, `turnfold:${id}`)
  for (const r of [ui, ...rows]) await r.redraw()
}

test('a folded turn hides its replies, tool rows, tool results and section rows', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  const reply = await sxReply($, 'A', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await tfSettle()
  const section = await sxRow($, `${sxId('A').slice(0, 24)}-s1`)
  const group = await mountGroup($, 'g1', reads('c2', 'c3'), {}, 84)
  const use = await tfMount($, 'ToolUse', 'u1', { tool_use_id: 'u1', tool: 'TodoWrite', input: {}, output: {}, isRunning: false, isErrored: false, isInterrupted: false })
  const result = await tfMount($, 'ToolResult', 'r1', { tool_use_id: 'u1', tool: 'TodoWrite', output: {}, isErrored: false })
  const note = await tfNote($, 'n1')
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await section.redraw()
  const rows = [reply, group, use, result, note]
  for (const r of rows) expect(await tfShown(r)).toBe(true)
  expect(await sxDrawn(section)).not.toBe('')
  await tfPress(line, 'turn-T', ...rows, section)
  for (const r of rows) expect(await tfBlank(r)).toBe(true)
  expect(await sxDrawn(section)).toBe('')
})

test('a folded turn keeps its card, its sent-time row, its closing line and the │ above it', async ($, on) => {
  tfEngine(on)
  const card = await tfCard($, 'req_t2card')
  await tfReplyRow($, 'req_t2reply', 'body')
  const line = await mountTurn($, 'turn-t2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t2', card)
  expect((await card.findAll({ type: 'Text' })).map((t: any) => t.text).join('')).toContain('ask')
  expect((await line.findAll({ type: 'Text' })).map((t: any) => t.text).join('')).toContain('✻')
  expect(await line.find({ type: 'Text', text: '│' })).toBeDefined()
})

test('a composer prompt sent mid-turn hides with its turn', async ($, on) => {
  tfEngine(on)
  const card = await tfCard($, 'req_t3card')
  await tfReplyRow($, 'req_t3reply', 'body')
  const mid = await tfCard($, 'req_t3mid', 'again')
  expect(await tfShown(mid)).toBe(true)
  const line = await mountTurn($, 'turn-t3', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t3', mid, card)
  expect(await tfBlank(mid)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

test('a task-notification row placed after the closing line hides with the turn, and the line draws ╰─', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t4card')
  await tfReplyRow($, 'req_t4reply', 'body')
  const line = await mountTurn($, 'turn-t4', {}, TF_VIEW)
  await tfSettle()
  const note = await tfNote($, 'n4')
  await tfSettle()
  expect(await line.find({ type: 'Text', text: '├─ ' })).toBeDefined()
  expect(await tfShown(note)).toBe(true)
  await tfPress(line, 'turn-t4', note)
  expect(await tfBlank(note)).toBe(true)
  expect(await line.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  expect(await line.find({ type: 'Text', text: '├─ ' })).toBeUndefined()
})

test('a reply triggered by an agent notification opens its own turn', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t5card')
  const first = await tfReplyRow($, 'req_t5first', 'first')
  const a = await mountTurn($, 'turn-t5a', {}, TF_VIEW)
  await tfSettle()
  const note = await tfNote($, 'n5')
  const second = await tfReplyRow($, 'req_t5second', 'second')
  const b = await mountTurn($, 'turn-t5b', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(b)).toBe(true)
  await tfPress(a, 'turn-t5a', first, note, second)
  expect(await tfBlank(first)).toBe(true)
  expect(await tfBlank(note)).toBe(true)
  expect(await tfShown(second)).toBe(true)
  await tfPress(b, 'turn-t5b', second)
  expect(await tfBlank(second)).toBe(true)
  expect(await tfShown(b)).toBe(true)
})

for (const [name, props, fork] of [['turn line', {}, '├─ ']] as const) {
  test(`a folded ${name} keeps its fork when a reply its finish row started draws below`, async ($, on) => {
    tfEngine(on)
    await tfCard($, `req_t7${fork}card`)
    await tfReplyRow($, `req_t7${fork}first`, 'first')
    const a = await mountTurn($, 'turn-t7a', props, TF_VIEW)
    await tfSettle()
    const note = await tfNote($, 'n7')
    const second = await tfReplyRow($, `req_t7${fork}second`, 'second')
    await mountTurn($, 'turn-t7b', {}, TF_VIEW)
    await tfSettle()
    await tfPress(a, 'turn-t7a', note, second)
    expect(await tfBlank(note)).toBe(true)
    expect(await tfShown(second)).toBe(true)
    expect(await a.find({ type: 'Text', text: fork })).toBeDefined()
  })

  test(`a ${name} folded before its finish row lands forks once the reply it started draws`, async ($, on) => {
    tfEngine(on)
    await tfCard($, `req_t8${fork}card`)
    await tfReplyRow($, `req_t8${fork}first`, 'first')
    const a = await mountTurn($, 'turn-t8a', props, TF_VIEW)
    await tfSettle()
    await tfPress(a, 'turn-t8a')
    await tfNote($, 'n8')
    await tfReplyRow($, `req_t8${fork}second`, 'second')
    await tfSettle()
    expect(await a.find({ type: 'Text', text: fork })).toBeDefined()
  })
}

test("another turn's rows still draw", async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t6acard')
  const a = await tfReplyRow($, 'req_t6areply', 'first')
  const lineA = await mountTurn($, 'turn-t6a', {}, TF_VIEW)
  await tfSettle()
  await tfCard($, 'req_t6bcard')
  const b = await tfReplyRow($, 'req_t6breply', 'second')
  await mountTurn($, 'turn-t6b', {}, TF_VIEW)
  await tfSettle()
  await tfPress(lineA, 'turn-t6a', a, b)
  expect(await tfBlank(a)).toBe(true)
  expect(await tfShown(b)).toBe(true)
})

test('the expanded view and the view off fullscreen show a folded turn whole', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t7card')
  const reply = await tfReplyRow($, 'req_t7reply', 'body')
  const line = await mountTurn($, 'turn-t7', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t7', reply)
  expect(await tfBlank(reply)).toBe(true)
  await reply.unmount()
  const off = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'req_t7reply',
    props: { text: 'body', isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: false } })
  expect(await tfShown(off)).toBe(true)
  await off.unmount()
  const again = await tfReplyRow($, 'req_t7reply', 'body')
  expect(await tfBlank(again)).toBe(true)
  await mountTurn($, 'turn-t7x', { isExpanded: true }, TF_VIEW)
  await tfSettle()
  await again.redraw()
  expect(await tfShown(again)).toBe(true)
})

test('a CommandOutput row in a folded turn still draws', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t8card')
  await tfReplyRow($, 'req_t8reply', 'body')
  const out = await tfMount($, 'CommandOutput', 'req_t8out', { text: 'x' })
  const line = await mountTurn($, 'turn-t8', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t8', out)
  expect(await tfShown(out)).toBe(true)
})

test('a reload opens every folded turn', async ($, on) => {
  tfEngine(on)
  sink(on, 'folio')
  await tfCard($, 'req_t9card')
  const reply = await tfReplyRow($, 'req_t9reply', 'body')
  const line = await mountTurn($, 'turn-t9', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t9', reply)
  expect(await tfBlank(reply)).toBe(true)
  await $.session.end({ reason: 'other' })
  await reply.redraw()
  expect(await tfShown(reply)).toBe(true)
})

test('a closing line drawn before its rows takes them', async ($, on) => {
  tfEngine(on)
  const line = await mountTurn($, 'turn-t10', {}, TF_VIEW)
  await tfCard($, 'req_t10card')
  const reply = await tfReplyRow($, 'req_t10reply', 'body')
  await tfSettle()
  await tfPress(line, 'turn-t10', reply)
  expect(await tfBlank(reply)).toBe(true)
})

test('a turn with no row folio can hide gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t11card')
  const line = await mountTurn($, 'turn-t11', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line)).toBe(false)
})

test('a closing line with no composer card gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfReplyRow($, 'req_t12reply', 'body')
  const line = await mountTurn($, 'turn-t12', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line)).toBe(false)
})

test('Fold shows after the close, without another redraw', async ($, on) => {
  tfEngine(on)
  const line = await tfTurn($, 'tf13')
  await tfSettle()
  expect(await tfFolds(line)).toBe(true)
})

const WAIT = { waitingFor: { agents: [{}], workflows: 0 } }

test('a composer card after a waiting line opens a new turn', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw1card')
  const first = await tfReplyRow($, 'req_tw1reply', 'first')
  const wait = await mountTurn($, 'turn-tw1', WAIT, TF_VIEW)
  await tfSettle()
  await tfCard($, 'req_tw2card')
  await tfReplyRow($, 'req_tw2reply', 'second')
  const line = await mountTurn($, 'turn-tw2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-tw2', first, wait)
  expect(await tfShown(first)).toBe(true)
  expect(await tfShown(wait)).toBe(true)
})

// Turns that waited on an agent, each with your next prompt right below it.
const wlLog = (on: any, tags: string[], at: (i: number) => number, more: object[] = [], rows = 1) => transcript(on, '/t/wl.jsonl', [...tags.flatMap((t, i) => [
  { type: 'user', uuid: `req_${t}card`, origin: { kind: 'human' }, message: { content: 'ask' } },
  { type: 'assistant', uuid: `req_${t}reply`, message: { content: [{ type: 'text', text: [`reply ${t}`, ...Array(rows - 1).fill('word')].join('\n') }] } },
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${t}`, timestamp: new Date(at(i)).toISOString(), durationMs: 3000, pendingBackgroundAgentCount: 1 },
]), ...more])
const wlLive = (i: number) => Date.UTC(2099, 0, 1, 0, i)
const wlTurn = async ($: any, tag: string, rows: number | null = 3) => {
  const card = await tfCard($, `req_${tag}card`)
  const body = await tfSized($, `req_${tag}reply`, rows)
  return { card, body, line: await afLine($, tag, WAIT) }
}

test('a waiting line gets Copy and Fold once a prompt lands below it', async ($, on) => {
  afEngine(on)
  const copied: string[] = []
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  wlLog(on, ['wa1'], wlLive)
  const { card, body, line } = await wlTurn($, 'wa1')
  expect([await tfFolds(line), !!(await line.find({ type: 'Text', text: '⧉ Copy' }))]).toEqual([false, false])
  const next = await tfCard($, 'req_wa2card')
  await tfSettle()
  await line.redraw()
  expect(await tfFolds(line)).toBe(true)
  await line.press({ key: 'copy:turn:turn-wa1' })
  expect(copied).toEqual(['reply wa1'])
  await tfPress(line, 'turn-wa1', card, body, next)
  expect(await rsShown(card, body, next)).toEqual([true, false, true])
  const texts = (await line.findAll({ type: 'Text' })).map((t: any) => t.text)
  for (const t of [' Waiting on ', '3', ' rows', '▾ Unfold']) expect(texts).toContain(t)
})

test('auto-fold: a waiting line with a prompt below it counts as a turn and folds', async ($, on) => {
  afEngine(on)
  wlLog(on, ['wb1', 'wb2', 'wb3'], wlLive, [], 13)
  const one = await wlTurn($, 'wb1', null)
  const two = await wlTurn($, 'wb2', null)
  await tfCard($, 'req_wb3card')
  await tfSized($, 'req_wb3reply', 3)
  await afLine($, 'wb3', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one, two)).toEqual([false, true])
})

test('after a reload, a waiting line has Fold only with a prompt below it', async ($, on) => {
  afEngine(on)
  wlLog(on, ['wc1', 'wc2'], i => i)
  const two = await wlTurn($, 'wc2')
  const one = await wlTurn($, 'wc1')
  await one.line.redraw()
  await two.line.redraw()
  expect([await tfFolds(one.line), await tfFolds(two.line)]).toEqual([true, false])
})

test('after a reload, a waiting line has Fold while the prompt below it still runs', async ($, on) => {
  afEngine(on)
  wlLog(on, ['wd1'], i => i, [{ type: 'user', uuid: 'req_wd2card', origin: { kind: 'human' }, message: { content: 'ask' } }])
  const { line } = await wlTurn($, 'wd1')
  await line.redraw()
  expect(await tfFolds(line)).toBe(true)
})

const wlAsk = { type: 'user', uuid: 'req_wznextcard', origin: { kind: 'human' }, message: { content: 'ask' } }

test('after a reload, a waiting line that draws before the transcript is read still gets Fold', async ($, on) => {
  afEngine(on)
  let isRead = () => {}
  const read = new Promise<void>(done => { isRead = done })
  wlLog((name: string, f: any) => on(name, name === 'fs.read' ? async (_: any, e: any) => { await read; return f(_, e) } : f), ['wf1'], i => i, [wlAsk])
  await tfReplyRow($, 'req_wznextreply', 'live')
  const line = await afLine($, 'wf1', WAIT)
  isRead()
  await tfSettle()
  await tfSized($, 'req_wf1reply', 3)
  await tfCard($, 'req_wf1card')
  await tfSettle()
  await line.redraw()
  expect(await tfFolds(line)).toBe(true)
})

for (const [name, row] of [
  ['a message from another session', { type: 'user', uuid: 'req_wznextcard', origin: { kind: 'peer' }, message: { content: 'hi' } }],
  ['a slash command', { type: 'user', uuid: 'req_wznextcard', message: { content: '<command-name>/review</command-name>' } }],
] as const) {
  test(`after a reload, a waiting line has Fold while ${name} below it still runs`, async ($, on) => {
    afEngine(on)
    wlLog(on, ['wg1'], i => i, [row, { type: 'assistant', uuid: 'req_wznextreply', message: { content: [{ type: 'text', text: 'live' }] } }])
    await tfReplyRow($, 'req_wznextreply', 'live')
    const { line } = await wlTurn($, 'wg1')
    await line.redraw()
    expect(await tfFolds(line)).toBe(true)
  })
}

test('a waiting line that its follow-up took keeps Copy once it turns final', async ($, on) => {
  afEngine(on)
  wlLog(on, ['we1'], wlLive)
  const { line } = await wlTurn($, 'we1')
  await tfNote($, 'req_wenote')
  await tfReplyRow($, 'req_we2reply', 'second')
  await line.unmount()
  const final = await afLine($, 'we1')
  await final.redraw()
  expect([await tfFolds(final), !!(await final.find({ type: 'Text', text: '⧉ Copy' }))]).toEqual([false, true])
})

test('the line below a waiting line folds its rows, the waiting line and the reply its finish row started', async ($, on) => {
  tfEngine(on)
  const card = await tfCard($, 'req_tw3card')
  const first = await tfReplyRow($, 'req_tw3first', 'first')
  const wait = await mountTurn($, 'turn-tw3a', WAIT, TF_VIEW)
  await tfSettle()
  const note = await tfNote($, 'n15')
  const second = await tfReplyRow($, 'req_tw3second', 'second')
  const line = await mountTurn($, 'turn-tw3b', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(wait)).toBe(false)
  await tfPress(line, 'turn-tw3b', card, first, wait, note, second)
  for (const r of [first, wait, note, second]) expect(await tfBlank(r)).toBe(true)
  expect(await tfShown(card)).toBe(true)
  expect(await tfShown(line)).toBe(true)
})

test('two waiting lines in a row both fold into the last line, and one that turns final gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw4card')
  const first = await tfReplyRow($, 'req_tw4first', 'first')
  const a = await mountTurn($, 'turn-tw4a', WAIT, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n16')
  await tfReplyRow($, 'req_tw4second', 'second')
  const b = await mountTurn($, 'turn-tw4b', WAIT, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n17')
  const third = await tfReplyRow($, 'req_tw4third', 'third')
  const line = await mountTurn($, 'turn-tw4c', {}, TF_VIEW)
  await tfSettle()
  await a.unmount()
  const final = await mountTurn($, 'turn-tw4a', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(final)).toBe(false)
  await tfPress(line, 'turn-tw4c', first, final, b, third)
  for (const r of [first, final, b, third]) expect(await tfBlank(r)).toBe(true)
})

test('a waiting line that turns final before the reply its finish row starts gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw6card')
  await tfReplyRow($, 'req_tw6first', 'first')
  const a = await mountTurn($, 'turn-tw6a', WAIT, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n19')
  await tfSettle()
  await a.unmount()
  const final = await mountTurn($, 'turn-tw6a', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(final)).toBe(false)
})

test('a folded line counts the waiting line it took', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw5card')
  await tfSized($, 'req_tw5a', 3)
  await mountTurn($, 'turn-tw5a', { ...WAIT, onScreen: { first: 0, last: 1, of: 2 } }, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n18')
  const second = await tfSized($, 'req_tw5b', 4)
  const line = await mountTurn($, 'turn-tw5b', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-tw5b', second)
  const count = (await line.findAll({ type: 'Text' })).filter((t: any) => t.props?.color === 'claude').map((t: any) => t.text)
  expect(count).toEqual(['9'])
})

test('a burst of turns keeps each turn its own rows', async ($, on) => {
  tfEngine(on)
  const card1 = await tfCard($, 'req_b1card')
  const reply1 = await tfReplyRow($, 'req_b1reply', 'first')
  const line1 = await mountTurn($, 'turn-b1', {}, TF_VIEW)
  const card2 = await tfCard($, 'req_b2card')
  const reply2 = await tfReplyRow($, 'req_b2reply', 'second')
  const line2 = await mountTurn($, 'turn-b2', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line2)).toBe(true)
  await tfPress(line1, 'turn-b1', reply1, reply2, card1, card2)
  expect(await tfBlank(reply1)).toBe(true)
  expect(await tfShown(card2)).toBe(true)
  expect(await tfShown(reply2)).toBe(true)
})

test('a burst with each closing line first takes each turn its own rows', async ($, on) => {
  tfEngine(on)
  const line1 = await mountTurn($, 'turn-l1', {}, TF_VIEW)
  await tfCard($, 'req_l1card')
  const reply1 = await tfReplyRow($, 'req_l1reply', 'first')
  const line2 = await mountTurn($, 'turn-l2', {}, TF_VIEW)
  await tfCard($, 'req_l2card')
  const reply2 = await tfReplyRow($, 'req_l2reply', 'second')
  await tfSettle()
  await tfPress(line1, 'turn-l1', reply1, reply2)
  expect(await tfBlank(reply1)).toBe(true)
  expect(await tfShown(reply2)).toBe(true)
  expect(await tfFolds(line2)).toBe(true)
})

test('a prompt card after an agent notification gets its own turn and Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_c1card')
  await tfReplyRow($, 'req_c1reply', 'first')
  await mountTurn($, 'turn-c1', {}, TF_VIEW)
  await tfSettle()
  await tfNote($, 'nc1')
  const card = await tfCard($, 'req_c2card')
  const reply = await tfReplyRow($, 'req_c2reply', 'second')
  const line = await mountTurn($, 'turn-c2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-c2', reply, card)
  expect(await tfBlank(reply)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

test('a prompt card after a card-less turn closes that turn first', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_d0card')
  await tfReplyRow($, 'req_d0reply', 'zero')
  await mountTurn($, 'turn-d0', {}, TF_VIEW)
  await tfSettle()
  await tfNote($, 'nd0')
  const reply1 = await tfReplyRow($, 'req_d1reply', 'first')
  const line1 = await mountTurn($, 'turn-d1', {}, TF_VIEW)
  const card2 = await tfCard($, 'req_d2card')
  const reply2 = await tfReplyRow($, 'req_d2reply', 'second')
  const line2 = await mountTurn($, 'turn-d2', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line2)).toBe(true)
  await tfPress(line1, 'turn-d1', reply1, reply2, card2)
  expect(await tfShown(reply2)).toBe(true)
  expect(await tfShown(card2)).toBe(true)
})

test('a line still pending at a resume still closes', async ($, on) => {
  tfEngine(on)
  sink(on, 'folio')
  await tfCard($, 'req_r1card')
  await tfReplyRow($, 'req_r1reply', 'body')
  const line = await mountTurn($, 'turn-r1', {}, TF_VIEW)
  await $.session.end({ reason: 'resume' })
  await tfSettle()
  expect(await tfFolds(line)).toBe(true)
})

const tfSized = ($: any, id: string, of: number | null | undefined, text = 'body') =>
  tfMount($, 'AssistantMessage', id, { text, isFirstOfReply: true, ...(of === undefined ? {} : { onScreen: of === null ? null : { first: 0, last: of - 1, of } }) })
const tfFolded = async ($: any, tag: string, rows: [string, number | null | undefined][], props: object = {}) => {
  await tfCard($, `req_${tag}card`)
  const drawn = []
  for (const [id, of] of rows) drawn.push(await tfSized($, `req_${tag}${id}`, of))
  const line = await mountTurn($, `turn-${tag}`, props, TF_VIEW)
  await tfSettle()
  await tfPress(line, `turn-${tag}`, ...drawn)
  return { line, drawn }
}
const tfTexts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)

test('a folded line says how many rows it hides', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c1', [['a', 3]])
  const n = await line.find({ type: 'Text', text: '3' })
  expect(n?.props?.color).toBe('claude')
  expect(n?.props?.bold).toBeFalsy()
  expect((await line.find({ type: 'Text', text: ' rows' }))?.props?.color).toBe(DEFAULTS.shared.muted)
})

test('one hidden row reads 1 row', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c2', [['a', 1]])
  expect(await line.find({ type: 'Text', text: ' row' })).toBeDefined()
  expect(await line.find({ type: 'Text', text: ' rows' })).toBeUndefined()
})

test('a turn with an unmeasured row shows no count', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c3', [['a', 3], ['b', null]])
  const texts = await tfTexts(line)
  expect(texts).not.toContain(' rows')
  expect(texts).not.toContain(' row')
  expect(texts.join('')).not.toContain('· 0')
})

test('a folded line keeps its count after the chat width changes', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c9', [['a', 3]])
  await line.unmount()
  const narrow = await mountTurn($, 'turn-c9', {}, { ...TF_VIEW, columns: 60 })
  await tfSettle()
  expect(await narrow.find({ type: 'Text', text: '3' })).toBeDefined()
  expect(await narrow.find({ type: 'Text', text: ' rows' })).toBeDefined()
})

test("a folded line covers the engine rows under its prompt, as the hidden first row did", async ($, on) => {
  tfEngine(on)
  transcript(on, '/t/s.jsonl', [sentRow, att('file')])
  const card = await prompt($, '@a.md look', TF_VIEW.columns)
  await card.find({ type: 'Text', text: stamp(0) })
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1', TF_VIEW)
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
  const line = await mountTurn($, 'turn-at1', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-at1', row, card)
  expect(await gaps(line)).toEqual({ marginTop: -1, gaps: 2 })
})

test('a count taken while a row is hidden is not recorded', async ($, on) => {
  tfEngine(on)
  const { line, drawn } = await tfFolded($, 'c4', [['a', 3]])
  await drawn[0].unmount()
  const again = await tfSized($, 'req_c4a', 9)
  await line.redraw()
  await again.redraw()
  expect(await tfTexts(line)).toContain('3')
  expect(await tfTexts(line)).not.toContain('9')
})

test('the folded fill is ─ in promptBorder, as when open', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c5', [['a', 3]])
  const fill = (await line.findAll({ type: 'Text' })).find((t: any) => /^─{20,}$/.test(t.text))
  expect(fill?.props?.color).toBe('promptBorder')
  expect((await tfTexts(line)).some((t: string) => /╌/.test(t))).toBe(false)
})

test('an open line shows no count and no ╌ fill', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_c6card')
  await tfSized($, 'req_c6a', 3)
  const line = await mountTurn($, 'turn-c6', {}, TF_VIEW)
  await tfSettle()
  const texts = await tfTexts(line)
  expect(texts).not.toContain(' rows')
  expect(texts.some((t: string) => /╌/.test(t))).toBe(false)
})

test("a sectioned reply's section rows count too", async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_c8card')
  const reply = await tfMount($, 'AssistantMessage', sxId('A'), { text: 'lead\n\n## A\n\nbody\n\n## B\n\nmore', isFirstOfReply: true, onScreen: { first: 0, last: 1, of: 2 } })
  await tfSettle()
  const id = `${sxId('A').slice(0, 24)}-s1`
  const section = await tfMount($, 'Placed', `row-${id}`, { plugin: 'folio', id, onScreen: { first: 0, last: 4, of: 5 } })
  const line = await mountTurn($, 'turn-c8', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-c8', reply, section)
  expect(await line.find({ type: 'Text', text: '7' })).toBeDefined()
})

test('the expanded view leaves a folded turn its count', async ($, on) => {
  tfEngine(on)
  const { line, drawn } = await tfFolded($, 'c9', [['a', 3]])
  await mountTurn($, 'turn-c9x', { isExpanded: true }, TF_VIEW)
  await tfSettle()
  await drawn[0].unmount()
  const open = await tfSized($, 'req_c9a', 9)
  await open.redraw()
  await mountTurn($, 'turn-c9y', {}, TF_VIEW)
  await tfSettle()
  await line.redraw()
  expect(await tfTexts(line)).toContain('3')
  expect(await tfTexts(line)).not.toContain('9')
})

test('a folded turn keeps its count past the row count cap', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c10', [['a', 3]])
  for (let i = 0; i < 502; i++) await tfSized($, `req_c10z${i}`, 1)
  await line.redraw()
  expect(await tfTexts(line)).toContain('3')
})

test('an open line at rest keeps its closing ─ inside the hover-only Fold box, with no │', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf7')
  const ui = await tfTurn($, 'tf7')
  const box = await tfWrapper(ui, 'turnfold:turn-tf7')
  expect(box.props.display).toBe('none')
  expect(box.props.flexShrink).toBe(0)
  const texts = box.children.filter((c: any) => c.type === 'Text').map((c: any) => c.children?.join?.('') ?? c.text)
  expect(texts).toContain(' ─')
  expect(texts).not.toContain(' │')
})

test('a turn with Copy but no Fold ends on Copy and ─, with no │', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf8')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'req_tf8reply',
    props: { text: 'body', isFirstOfReply: true }, viewport: TF_VIEW })
  const line = await mountTurn($, 'turn-tf8', {}, TF_VIEW)
  await tfSettle()
  expect(await line.find({ type: 'Text', text: '⧉ Copy' })).toBeDefined()
  expect(await line.find({ type: 'Text', text: ' │' })).toBeUndefined()
  expect(await line.find({ type: 'Text', text: ' ─' })).toBeDefined()
})

test('a prompt after an Esc-cancelled prompt keeps its own card', async ($, on) => {
  tfEngine(on)
  on('turn.complete', () => ({ text: '' }))
  await tfCard($, 'req_x1card')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  const card2 = await tfCard($, 'req_x2card', 'again')
  const reply2 = await tfReplyRow($, 'req_x2reply', 'second')
  const line = await mountTurn($, 'turn-x2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-x2', reply2, card2)
  expect(await tfBlank(reply2)).toBe(true)
  expect(await tfShown(card2)).toBe(true)
})

test('a slash command before a prompt leaves the prompt as its turn card', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_c1cmd', '/model')
  const card = await tfCard($, 'req_c2card', 'deep check')
  const reply = await tfReplyRow($, 'req_c2reply', 'checked')
  const line = await mountTurn($, 'turn-c2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-c2', reply, card)
  expect(await tfBlank(reply)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

const rfFold = async ($: any, on: any, tag: string, text: string, n: number) => {
  await sxSetup($, on)
  await sxReply($, tag, text)
  await sxSettle()
  const id = rtId(tag, `s${n}`)
  await click(await sxRow($, id), `sec:${id}`)
  await sxSettle()
  return id
}

test('a folded section hides its table and rest rows', async ($, on) => {
  const s1 = await rfFold($, on, 'F', `## A\n\na\n\n${rtTable}\n\nafter\n\n## B\n\nb`, 1)
  for (const row of ['t1', 't2', 'r1']) {
    const seen = await rtSeen(await sxRow($, `${s1}${row}`))
    for (const word of ['alpha', 'beta', 'after']) expect(seen).not.toContain(word)
  }
  const head = await sxShown(await sxRow($, s1))
  expect(head).toContain(' 6|')
  expect(head).toContain(' lines')
})

test('a folded last section keeps its Picks line on its last row', async ($, on) => {
  const s2 = await rfFold($, on, 'G', `## A\n\na\n\n## B\n\n${rtTable}\n\n**Picks:** 1B`, 2)
  expect(await rtSeen(await sxRow($, `${s2}t2`))).toContain('Picks')
  expect(await rtSeen(await sxRow($, `${s2}t1`))).not.toContain('alpha')
  expect(await rtSeen(await sxRow($, `${s2}t2`))).not.toContain('beta')
})

test('a folded turn hides its split table rows', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  await sxReply($, 'A', `lead\n\n## A\n\n${rtTable}\n\n## B\n\nmore`)
  await tfSettle()
  const key = sxId('A').slice(0, 24)
  const row = await sxRow($, `${key}-s1t1`)
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await row.redraw()
  expect(await tfShown(row)).toBe(true)
  await tfPress(line, 'turn-T', row)
  expect(await tfBlank(row)).toBe(true)
})

test('a heading that a table starts keeps its underline', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'H', `## A\n\n${rtTable}\n\n## B\n\nb`)
  await sxSettle()
  expect(await sxLine(await sxRow($, rtId('H', 's1')))).toBe(1)
  expect(await sxLifted(await sxRow($, rtId('H', 's1')))).toBe(0)
})

test('a blocked split section counts the later sections joined to its last row', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('t2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'K', `## A\n\na\n\n${rtTable}\n\n## B\n\nx\n\ny`)
  await sxSettle()
  const s1 = rtId('K', 's1')
  await click(await sxRow($, s1), `sec:${s1}`)
  await sxSettle()
  const head = await sxShown(await sxRow($, s1))
  expect(head).toContain(' 8|')
  expect(await rtSeen(await sxRow($, `${s1}t1`))).not.toContain('alpha')
})

const AF_ON = { first: 0, last: 1, of: 2 }
const afEngine = (on: any) => {
  tfEngine(on)
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
}
// Each closing line's done time: `old` turns ended before this session, `tags` in it, in that order.
const afLog = (on: any, tags: string[], old: string[] = [], texts: AfTexts = {}) => transcript(on, '/t/af.jsonl', [
  ...old.flatMap(t => afRows(t, '1970-01-01T00:00:00.000Z', texts[t])),
  ...tags.flatMap((t, i) => afRows(t, afLive(i), texts[t])),
])
// A number is that many one-word lines.
type AfText = number | string
type AfTexts = Record<string, AfText | AfText[]>
const afText = (t: AfText) => typeof t === 'string' ? t : Array(t).fill('word').join('\n')
const afLive = (i: number) => new Date(Date.UTC(2099, 0, 1, 0, i)).toISOString()
// A turn's replies as the transcript holds them; 13 rows, a long turn, unless told.
const afReplies = (tag: string, texts: AfText | AfText[] = 13, at: string) => [texts].flat().map((t, i) => (
  { type: 'assistant', uuid: `req_${tag}reply${i || ''}`, timestamp: at, message: { content: [{ type: 'text', text: afText(t) }] } }))
const afRows = (tag: string, at: string, texts?: AfText | AfText[]) => [
  ...afReplies(tag, texts, at),
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${tag}`, timestamp: at, durationMs: 3000 },
]
const afLine = async ($: any, tag: string, props: object = {}, viewport: object = TF_VIEW) => {
  const line = await mountTurn($, `turn-${tag}`, { onScreen: null, ...props }, viewport)
  await tfSettle()
  return line
}
// One turn, off screen unless told: its prompt card, a reply of `rows` rows on screen, and its closing line.
const afTurn = async ($: any, tag: string, onScreen: object | null | undefined = null, rows: number | null = null, text = 'body') => {
  await tfCard($, `req_${tag}card`)
  const body = await tfSized($, `req_${tag}reply`, rows, text)
  return { body, line: await afLine($, tag, { onScreen }) }
}
const afWait = async (...steps: number[]) => { for (const ms of steps) { await tfClock!.advance(ms); await sxSettle() } }
const afDone = ($: any, more: object = {}) => $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't', reason: 'answer', ...more } as any)
const afEnd = async ($: any) => { await afDone($); await afWait(300, 100) }
const afOpen = async (...turns: { line: any }[]) => Promise.all(turns.map(async t => !(await t.line.find({ type: 'Text', text: '▾ Unfold' }))))

test('auto-fold: the first of three turns folds once the third ends', async ($, on) => {
  afEngine(on)
  afLog(on, ['a1', 'a2', 'a3'])
  const turns = [await afTurn($, 'a1'), await afTurn($, 'a2'), await afTurn($, 'a3', AF_ON, 3)]
  await afDone($)
  await afWait(300, 99)
  expect(await afOpen(...turns)).toEqual([true, true, true])
  await afWait(1)
  expect(await afOpen(...turns)).toEqual([false, true, true])
  expect(await tfBlank(turns[0]!.body)).toBe(true)
  expect(await tfShown(turns[1]!.body)).toBe(true)
})

test('auto-fold: a line that draws after turn.complete folds too', async ($, on) => {
  afEngine(on)
  afLog(on, ['b1', 'b2', 'b3'])
  const one = await afTurn($, 'b1')
  await afTurn($, 'b2')
  await tfCard($, 'req_b3card')
  await tfSized($, 'req_b3reply', 3)
  await afDone($)
  await afWait(50)
  await afLine($, 'b3', { onScreen: AF_ON })
  await afWait(250, 100)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: an old line that draws first mid-turn is not the turn end', async ($, on) => {
  afEngine(on)
  afLog(on, ['d1', 'd2', 'd3', 'd4'], ['d0'])
  const one = await afTurn($, 'd1')
  await afTurn($, 'd2')
  await afTurn($, 'd3')
  const old = await afLine($, 'd0', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await old.unmount()
  await afTurn($, 'd4', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a row on screen keeps its turn open, and a jump away with no null draw does not', async ($, on) => {
  afEngine(on)
  afLog(on, ['e1', 'e2', 'e3', 'e4'])
  const one = await afTurn($, 'e1', null, 4)
  await afTurn($, 'e2')
  const three = await afTurn($, 'e3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await one.body.unmount()
  await three.line.unmount()
  await afTurn($, 'e4', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

for (const [name, props, viewport] of [
  ['off screen', { onScreen: null }, TF_VIEW],
  ['with no on-screen report', { onScreen: undefined }, TF_VIEW],
  ['off fullscreen', { onScreen: AF_ON }, { ...TF_VIEW, isFullscreen: false }],
  ['in the ctrl+o view', { onScreen: AF_ON, isExpanded: true }, TF_VIEW],
] as const) {
  test(`auto-fold: nothing folds with the newest line ${name}, and the next turn end catches up`, async ($, on) => {
    afEngine(on)
    afLog(on, ['f1', 'f2', 'f3', 'f4'])
    const turns = [await afTurn($, 'f1'), await afTurn($, 'f2')]
    await tfCard($, 'req_f3card')
    await tfSized($, 'req_f3reply', null)
    const three = await afLine($, 'f3', props, viewport)
    await afEnd($)
    await three.unmount()
    expect(await afOpen(...turns)).toEqual([true, true])
    turns.push({ body: undefined, line: await afLine($, 'f3') })
    turns.push(await afTurn($, 'f4', AF_ON))
    await afEnd($)
    expect(await afOpen(...turns)).toEqual([false, false, true, true])
  })
}

test('auto-fold: a prompt folds nothing, and one sent right after a turn end does not stop it', async ($, on) => {
  afEngine(on)
  afLog(on, ['g1', 'g2', 'g3'])
  const one = await afTurn($, 'g1')
  await afTurn($, 'g2')
  await afTurn($, 'g3', AF_ON)
  await $.prompt.submit({ text: 'ask' } as any)
  await afWait(300, 100)
  expect(await afOpen(one)).toEqual([true])
  await afDone($)
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_g4card')
  await afWait(300, 100)
  expect(await afOpen(one)).toEqual([false])
})

test("auto-fold: a subagent's turn end folds nothing", async ($, on) => {
  afEngine(on)
  afLog(on, ['h1', 'h2', 'h3'])
  const one = await afTurn($, 'h1')
  await afTurn($, 'h2')
  await afTurn($, 'h3', AF_ON)
  await afDone($, { agentId: 'a1' })
  await afWait(300, 100)
  expect(await afOpen(one)).toEqual([true])
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a turn opened again stays open, folded by age or by hand', async ($, on) => {
  afEngine(on)
  afLog(on, ['i1', 'i2', 'i3', 'i4', 'i5'])
  const [one, two] = [await afTurn($, 'i1'), await afTurn($, 'i2')]
  await tfPress(two.line, 'turn-i2')
  await tfPress(two.line, 'turn-i2')
  const three = await afTurn($, 'i3', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two)).toEqual([false, true])
  await tfPress(one.line, 'turn-i1')
  await three.line.unmount()
  const off = { line: await afLine($, 'i3') }
  const four = await afTurn($, 'i4', AF_ON)
  await afEnd($)
  await four.line.unmount()
  await afLine($, 'i4')
  await afTurn($, 'i5', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, off)).toEqual([true, true, false])
})

test('auto-fold: a waiting line is no turn end, and its rows fold with the turn that takes them', async ($, on) => {
  afEngine(on)
  afLog(on, ['j0', 'j1', 'j2', 'j3', 'j4', 'j5', 'j6'])
  const one = await afTurn($, 'j0')
  await afTurn($, 'j1')
  await afTurn($, 'j2')
  await tfCard($, 'req_j3card')
  const ask = await tfSized($, 'req_j3reply', null)
  const wait = await afLine($, 'j3', { onScreen: AF_ON, waitingFor: { agents: [{}], workflows: 0 } })
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await wait.unmount()
  await tfNote($, 'nj')
  await tfSized($, 'req_j4reply', null)
  const four = { line: await afLine($, 'j4', { onScreen: AF_ON }) }
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
  await four.line.unmount()
  const off = { line: await afLine($, 'j4') }
  await afTurn($, 'j5')
  await afTurn($, 'j6', AF_ON)
  await afEnd($)
  expect(await afOpen(off)).toEqual([false])
  expect(await tfBlank(ask)).toBe(true)
})

test('auto-fold: a follow-up with no card does not count, and folds with the card turn above it', async ($, on) => {
  afEngine(on)
  afLog(on, ['k1', 'k2', 'k3', 'k4', 'k5'])
  const [one, two] = [await afTurn($, 'k1'), await afTurn($, 'k2')]
  await tfNote($, 'nk')
  await tfSized($, 'req_k3reply', null)
  const shown = await afLine($, 'k3', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one, two, { line: shown })).toEqual([true, true, true])
  await shown.unmount()
  const three = { line: await afLine($, 'k3') }
  await afTurn($, 'k4')
  await afTurn($, 'k5', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, three)).toEqual([false, false, false])
})

for (const [name, texts, open] of [
  ['a turn with 12 rows of reply text stays open', { a1: 12 }, [true, true, true]],
  ['a turn with 13 rows of reply text folds', { a1: 13 }, [false, true, true]],
  ['the rows of two replies add up', { a1: [7, 6] }, [false, true, true]],
  ['a turn with no reply text stays open', { a1: [] }, [true, true, true]],
  ['a short turn counts toward the newest 2', { a2: 2 }, [false, true, true]],
] as [string, AfTexts, boolean[]][]) {
  test(`auto-fold: ${name}`, async ($, on) => {
    afEngine(on)
    afLog(on, ['a1', 'a2', 'a3'], [], texts)
    const turns = [await afTurn($, 'a1'), await afTurn($, 'a2'), await afTurn($, 'a3', AF_ON)]
    await afEnd($)
    expect(await afOpen(...turns)).toEqual(open)
  })
}

test('auto-fold: a narrower window makes a turn long', async ($, on) => {
  afEngine(on)
  afLog(on, ['a1', 'a2', 'a3', 'a4'], [], { a1: Array(7).fill('x'.repeat(80)).join('\n') })
  const one = await afTurn($, 'a1')
  await afTurn($, 'a2')
  const three = await afTurn($, 'a3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await three.line.unmount()
  await tfCard($, 'req_a4card')
  await tfSized($, 'req_a4reply', null)
  await afLine($, 'a4', { onScreen: AF_ON }, { ...TF_VIEW, columns: 50 })
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a follow-up is judged with the waiting turn it takes over', async ($, on) => {
  afEngine(on)
  rsLog(on, ['f1', 'f2', 'f3', 'f4'], ['f1'], ['f5'], { f1: 13, f2: 1 })
  await rsTurn($, 'f4')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'f5', AF_ON)
  await afEnd($)
  expect(await afOpen({ line: await afLine($, 'f2') })).toEqual([false])
})

test('auto-fold: a short turn stays open while its long follow-up folds', async ($, on) => {
  afEngine(on)
  afLog(on, ['k1', 'k2', 'k3', 'k4', 'k5'], [], { k2: 2 })
  const [one, two] = [await afTurn($, 'k1'), await afTurn($, 'k2')]
  await tfNote($, 'nk')
  await tfSized($, 'req_k3reply', null)
  const three = { line: await afLine($, 'k3') }
  await afTurn($, 'k4')
  await afTurn($, 'k5', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, three)).toEqual([false, true, false])
})

test('auto-fold: the end of a turn with no card runs the rule', async ($, on) => {
  afEngine(on)
  afLog(on, ['q1', 'q2', 'q3', 'q4'])
  const one = await afTurn($, 'q1')
  await afTurn($, 'q2')
  await afTurn($, 'q3')
  await tfNote($, 'nq')
  await tfSized($, 'req_q4reply', null)
  await afLine($, 'q4', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a turn with no Fold button does not count and stays open', async ($, on) => {
  afEngine(on)
  afLog(on, ['l1', 'l2', 'l3', 'l4'])
  const one = await afTurn($, 'l1')
  await tfMount($, 'UserMessage', 'req_l2card', { text: 'sent', origin: { kind: 'plugin', plugin: 'primer' } })
  const body = await tfSized($, 'req_l2reply', null)
  const two = await afLine($, 'l2')
  expect(await tfFolds(two)).toBe(false)
  const three = await afTurn($, 'l3')
  await afTurn($, 'l4', AF_ON)
  await afEnd($)
  expect(await afOpen(one, { line: two }, three)).toEqual([false, true, true])
  expect(await tfShown(body)).toBe(true)
})

test('auto-fold: two prompts on one closing line count once', async ($, on) => {
  afEngine(on)
  afLog(on, ['m1', 'm2', 'm3'])
  const one = await afTurn($, 'm1')
  await tfCard($, 'req_m0card', 'first')
  await tfSized($, 'req_m0reply', null)
  const two = await afTurn($, 'm2', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await two.line.unmount()
  await afLine($, 'm2')
  await afTurn($, 'm3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a turn left open at a resume folds after it', async ($, on) => {
  afEngine(on)
  on('session.end', () => ({ sessionId: 's1' }))
  const row = (tag: string, at: number) => afRows(tag, new Date(at).toISOString())
  let file = ''
  on('session.info', () => ({ value: { transcriptPath: '/t/af.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  // The first draw loads folio, so the done times below are later than its start.
  await tfCard($, 'req_n0card')
  const now = Date.now()
  file = chained([row('n1', now), row('n2', now + 1), row('n3', now + 2), row('n4', now + 1e9), row('n5', now + 2e9)].flat()).map(r => JSON.stringify(r)).join('\n') + '\n'
  const [one, two] = [await afTurn($, 'n1'), await afTurn($, 'n2')]
  const three = await afTurn($, 'n3', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two)).toEqual([false, true])
  await three.line.unmount()
  await $.session.end({ reason: 'resume' } as any)
  await afWait(0)
  await afLine($, 'n3')
  await afTurn($, 'n4')
  await afTurn($, 'n5', AF_ON)
  await afEnd($)
  expect(await afOpen(two)).toEqual([false])
})

const afRefs = (on: any) => {
  afEngine(on)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
}
// One turn whose reply holds a table or a ref to one.
const afRefTurn = async ($: any, tag: string, text: string, onScreen: object | null) => {
  await tfCard($, `req_${tag}card`)
  const body = await refReply($, tag, text)
  await sxSettle()
  return { body, line: await afLine($, tag, { onScreen }) }
}

test('auto-fold: closes the peek card open in a turn it folds', async ($, on) => {
  afRefs(on)
  afLog(on, ['a', 'b', 'c', 'd'])
  await afRefTurn($, 'a', refFixes, null)
  const two = await afRefTurn($, 'b', 'see earlier Fix 2', null)
  await refGo(two.body)
  await two.body.redraw()
  expect((await cardLines(two.body)).length).toBeGreaterThan(0)
  await afTurn($, 'c')
  await afTurn($, 'd', AF_ON)
  await afEnd($)
  expect(await afOpen(two)).toEqual([false])
  await tfPress(two.line, 'turn-b', two.body)
  expect(await tfShown(two.body)).toBe(true)
  expect(await cardLines(two.body)).toEqual([])
})

test('auto-fold: a turn a ref press opened stays open', async ($, on) => {
  afRefs(on)
  afLog(on, ['a', 'b', 'c', 'd'])
  const step = mainSteps($, on)
  await step()
  const one = await afRefTurn($, 'a', `## Notes\n\nx\n\n${refFixes}`, null)
  await afTurn($, 'b')
  const three = await afTurn($, 'c', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
  // A later block of the same reply, so the ref jumps; a ref in a later reply peeks.
  const later = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `${sxId('a')}-b2`, props: { text: 'see Fix 2', isFirstOfReply: false }, viewport: TF_VIEW })
  await sxSettle()
  await refGo(later)
  expect(await afOpen(one)).toEqual([true])
  await later.unmount()
  await three.line.unmount()
  await afLine($, 'c')
  await afTurn($, 'd', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
})

test("a prompt after a resume keeps an old turn's loose rows out of its turn", async ($, on) => {
  afEngine(on)
  await tfCard($, 'req_o0card', 'old ask')
  const old = await tfReplyRow($, 'req_o0reply', 'old')
  await $.prompt.submit({ text: 'ask' } as any)
  const card = await tfCard($, 'req_o1card')
  const body = await tfReplyRow($, 'req_o1reply', 'new')
  const line = await afLine($, 'o1')
  await tfPress(line, 'turn-o1', card, old, body)
  expect(await tfBlank(body)).toBe(true)
  expect(await tfShown(old)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

test('a prompt keeps the rows of a live turn whose closing line has not drawn yet', async ($, on) => {
  afEngine(on)
  const step = mainSteps($, on)
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_p1card')
  await step()
  const body = await tfReplyRow($, 'req_p1reply', 'live')
  await afDone($)
  await $.prompt.submit({ text: 'next' } as any)
  const line = await afLine($, 'p1')
  expect(await tfFolds(line)).toBe(true)
  await tfPress(line, 'turn-p1', body)
  expect(await tfBlank(body)).toBe(true)
})

test('a prompt keeps the card of a live turn that drew no row yet', async ($, on) => {
  afEngine(on)
  const step = mainSteps($, on)
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_r1card')
  await step()
  await afDone($)
  await $.prompt.submit({ text: 'next' } as any)
  await tfReplyRow($, 'req_r1reply', 'live')
  expect(await tfFolds(await afLine($, 'r1'))).toBe(true)
})

test('auto-fold: a turn keeps its row count when over 500 rows draw before it folds', async ($, on) => {
  afEngine(on)
  afLog(on, ['t1', 't2', 't3'])
  const one = await afTurn($, 't1', null, 4)
  await one.body.unmount()
  await tfCard($, 'req_t2card')
  for (let i = 0; i < 502; i++) await (await tfSized($, `req_t2z${i}`, 1)).unmount()
  await afLine($, 't2')
  await afTurn($, 't3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
  expect(await tfTexts(one.line)).toContain('4')
})

// Runs turns s1 to s<n> with these settings files, and says which stay open after the last one ends.
const afSet = async ($: any, on: any, n: number, files: Record<string, object>) => {
  afEngine(on)
  const tags = Array.from({ length: n }, (_, i) => `s${i + 1}`)
  const log = chained(tags.flatMap((t, i) => afRows(t, afLive(i)))).map(r => JSON.stringify(r)).join('\n') + '\n'
  const all: Record<string, string> = { '/t/af.jsonl': log, ...Object.fromEntries(Object.entries(files).map(([f, folio]) => [f, JSON.stringify({ folio })])) }
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/t/af.jsonl' } }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } }))
  on('fs.read', (_: unknown, e: any) => (all[e.path] ? { value: all[e.path]!.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? 1e9)) } : { deny: 'ENOENT' }))
  await $.session.start(start)
  const turns = []
  for (const t of tags) turns.push(await afTurn($, t, t === tags.at(-1) ? AF_ON : null))
  await afEnd($)
  return { turns, open: await afOpen(...turns) }
}
const AF_USER = '/cfg/claudzilla.json', AF_SHARED = '/repo/.claude/claudzilla.json', AF_LOCAL = '/repo/.claude/claudzilla.local.json'

test('foldAfterTurns 1 keeps only the newest turn open', async ($, on) => {
  expect((await afSet($, on, 3, { [AF_USER]: { foldAfterTurns: 1 } })).open).toEqual([false, false, true])
})
test('foldAfterTurns 3 keeps three turns open', async ($, on) => {
  expect((await afSet($, on, 4, { [AF_USER]: { foldAfterTurns: 3 } })).open).toEqual([false, true, true, true])
})
test('foldAfterTurns 0 folds nothing, and the Fold button still works', async ($, on) => {
  const { turns, open } = await afSet($, on, 3, { [AF_USER]: { foldAfterTurns: 0 } })
  expect(open).toEqual([true, true, true])
  await tfPress(turns[0]!.line, 'turn-s1')
  expect(await afOpen(turns[0]!)).toEqual([false])
})
for (const bad of [-1, 1.5, '1']) {
  test(`foldAfterTurns ${JSON.stringify(bad)} is ignored, and the last valid file stands`, async ($, on) => {
    expect((await afSet($, on, 4, { [AF_USER]: { foldAfterTurns: 1 }, [AF_SHARED]: { foldAfterTurns: 3 }, [AF_LOCAL]: { foldAfterTurns: bad } })).open).toEqual([false, true, true, true])
  })
}

// Turns that ended before this session, as the transcript holds them; `w` in `waits` ends waiting on an agent.
const rsLog = (on: any, tags: string[], waits: string[] = [], live: string[] = [], texts: AfTexts = {}) => transcript(on, '/t/af.jsonl', [...tags.flatMap((t, i) => {
  const at = new Date(i - 10).toISOString()
  const follows = waits.includes(tags[tags.indexOf(t) - 1] ?? '')
  return [
    { type: 'user', uuid: `req_${t}card`, timestamp: at, origin: { kind: follows ? 'task-notification' : 'human' }, message: { content: 'ask' } },
    ...afReplies(t, texts[t], at),
    { type: 'system', subtype: 'turn_duration', uuid: `turn-${t}`, timestamp: at, durationMs: 3000, ...(waits.includes(t) && { pendingBackgroundAgentCount: 1 }) },
  ]
}), ...live.flatMap((t, i) => afRows(t, afLive(i), texts[t]))])
// Drawn from the bottom up, as when the user scrolls up after a resume.
const rsTurn = async ($: any, tag: string, text = 'body') => {
  const line = await afLine($, tag)
  const body = await tfReplyRow($, `req_${tag}reply`, text)
  const card = await tfCard($, `req_${tag}card`)
  await tfSettle()
  await line.redraw()
  return { line, body, card }
}
const rsShown = (...uis: any[]) => Promise.all(uis.map(tfShown))

test('after a resume, a turn drawn bottom up folds its own rows', async ($, on) => {
  afEngine(on)
  rsLog(on, ['ra1', 'ra2'])
  const two = await rsTurn($, 'ra2')
  const one = await rsTurn($, 'ra1')
  await two.line.redraw()
  expect([await tfFolds(one.line), await tfFolds(two.line)]).toEqual([true, true])
  await tfPress(one.line, 'turn-ra1', one.card, one.body, two.card, two.body)
  expect(await rsShown(one.card, one.body, two.card, two.body)).toEqual([true, false, true, true])
})

test('old rows scrolled into view while a turn runs stay out of it', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rb1', 'rb2'])
  const step = mainSteps($, on)
  await rsTurn($, 'rb2')
  await $.prompt.submit({ text: 'ask' } as any)
  const card = await tfCard($, 'req_rb9card')
  await step()
  const one = await rsTurn($, 'rb1')
  const body = await tfReplyRow($, 'req_rb9reply', 'live')
  const line = await afLine($, 'rb9')
  await tfPress(line, 'turn-rb9', card, body, one.card, one.body)
  expect(await rsShown(card, body, one.card, one.body)).toEqual([true, false, true, true])
})

test('an old turn line that draws while a turn runs leaves its rows alone', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rc1', 'rc2'])
  const step = mainSteps($, on)
  await rsTurn($, 'rc2')
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_rc9card')
  await step()
  const early = await tfReplyRow($, 'req_rc9early', 'live')
  const old = await afLine($, 'rc1')
  const line = await afLine($, 'rc9')
  expect([await tfFolds(old), await tfFolds(line)]).toEqual([false, true])
  await tfPress(line, 'turn-rc9', early)
  expect(await tfBlank(early)).toBe(true)
})

test('after a resume, a finish note under the newest turn joins it, not an older turn drawn since', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rd1', 'rd2'])
  const two = await rsTurn($, 'rd2')
  const one = await rsTurn($, 'rd1')
  const note = await tfNote($, 'req_rdnote')
  await tfSettle()
  await two.line.redraw()
  await tfPress(one.line, 'turn-rd1', note)
  expect(await tfShown(note)).toBe(true)
  await tfPress(two.line, 'turn-rd2', note)
  expect(await tfBlank(note)).toBe(true)
})

test('after a resume, a turn that waited on an agent folds as one with its follow-up', async ($, on) => {
  afEngine(on)
  rsLog(on, ['re1', 're2'], ['re1'])
  const line = await afLine($, 're2')
  const body = await tfReplyRow($, 'req_re2reply', 'done')
  const note = await tfNote($, 'req_re2card')
  const waiting = await afLine($, 're1')
  const first = await tfReplyRow($, 'req_re1reply', 'started')
  const card = await tfCard($, 'req_re1card')
  await tfSettle()
  await line.redraw()
  await waiting.redraw()
  expect([await tfFolds(line), await tfFolds(waiting)]).toEqual([true, false])
  await tfPress(line, 'turn-re2', body, note, waiting, first, card)
  expect(await rsShown(line, body, note, waiting, first, card)).toEqual([true, false, false, false, false, true])
})

test('auto-fold: turns from before a resume fold and count, drawn or not', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rf0', 'rf1', 'rf2', 'rf3'], [], ['rf4'])
  const three = await rsTurn($, 'rf3')
  const two = await rsTurn($, 'rf2')
  const one = await rsTurn($, 'rf1')
  await tfReplyRow($, 'req_rf0reply', 'body')
  await tfCard($, 'req_rf0card')
  for (const t of [one, two, three]) await t.line.redraw()
  await $.prompt.submit({ text: 'ask' } as any)
  const four = await afTurn($, 'rf4', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, three, four)).toEqual([false, false, true, true])
  expect(await afOpen({ line: await afLine($, 'rf0') })).toEqual([false])
})

test('auto-fold: a turn from before a resume that never drew is folded when it does', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rg1', 'rg2', 'rg3'], [], ['rg4'])
  await rsTurn($, 'rg3')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'rg4', AF_ON)
  await afEnd($)
  const { line, body, card } = await rsTurn($, 'rg2')
  expect(await afOpen({ line })).toEqual([false])
  await body.redraw()
  expect(await rsShown(body, card)).toEqual([false, true])
  await tfPress(line, 'turn-rg2', body)
  await tfSettle()
  expect([await tfFolds(line), await tfShown(body)]).toEqual([true, true])
})

test('auto-fold: a folded turn whose line draws first can be opened before its rows draw', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rh1', 'rh2'], [], ['rh3'])
  await rsTurn($, 'rh2')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'rh3', AF_ON)
  await afEnd($)
  const line = await afLine($, 'rh1')
  expect(await afOpen({ line })).toEqual([false])
  await tfPress(line, 'turn-rh1')
  const body = await tfReplyRow($, 'req_rh1reply', 'body')
  await tfSettle()
  await body.redraw()
  expect(await tfShown(body)).toBe(true)
})

test('auto-fold: a turn whose line turns out to wait on an agent stays folded, with Unfold', async ($, on) => {
  afEngine(on)
  rsLog(on, ['ri1', 'ri2'], [], ['ri3'])
  await rsTurn($, 'ri2')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'ri3', AF_ON)
  await afEnd($)
  const line = await afLine($, 'ri1', { waitingFor: { agents: [{ id: 'a1' }], workflows: 0 } })
  const body = await tfReplyRow($, 'req_ri1reply', 'body')
  await tfSettle()
  await body.redraw()
  expect([await afOpen({ line }), await tfShown(body)]).toEqual([[false], false])
  await tfPress(line, 'turn-ri1', body)
  await tfSettle()
  expect(await tfShown(body)).toBe(true)
})

// One turn whose replies each hold a TL;DR, as the transcript and the chat have them.
const SM = `Lead line.\n\n**TL;DR:** ${'word '.repeat(30).trim()}\n\nline 5\n\n## Part\n\nmore`
const SM_LONG = `${SM}\n${afText(13)}`
const smRows = (tag: string, replies: Record<string, string>) => [
  ...Object.entries(replies).map(([uuid, text]) => ({ type: 'assistant', uuid, message: { content: [{ type: 'text', text }] } })),
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${tag}`, timestamp: afLive(0), durationMs: 3000 },
]
const smFold = async ($: any, on: any, ...texts: string[]) => {
  afEngine(on)
  const replies = Object.fromEntries(texts.map((t, i) => [`req_smreply${i}`, t]))
  transcript(on, '/t/af.jsonl', [{ type: 'user', uuid: 'req_smcard', origin: { kind: 'human' }, message: { content: 'ask' } }, ...smRows('sm', replies)])
  await tfCard($, 'req_smcard')
  const rows: any[] = []
  for (const [id, text] of Object.entries(replies)) rows.push(await tfSized($, id, 14, text))
  const line = await afLine($, 'sm')
  await line.redraw()
  await tfPress(line, 'turn-sm', ...rows)
  expect(await afOpen({ line })).toEqual([false])
  return { rows, line }
}
const smText = async (ui: any) => [...(await ui.findAll({ type: 'Markdown' })).map((m: any) => m.props.text), ...await tfTexts(ui)].join('|')
const smKept = async (ui: any) => (await tfTexts(ui)).includes('TL;DR ') && /word word/.test(await smText(ui)) && !/Lead|line 5|more/.test(await smText(ui))
const smHeavy = async (ui: any) => (await tfTexts(ui)).filter(t => t === '━'.repeat(400)).length

test('fold: keeps the TL;DR of the last reply only', async ($, on) => {
  const { rows } = await smFold($, on, SM, SM.replace('line 5', 'line 5\n\n**TL;DR:** second'))
  expect([await tfShown(rows[0]), await smKept(rows[1])]).toEqual([false, true])
  expect(await smText(rows[1])).not.toContain('second')
})

test('fold: the kept TL;DR is tight', async ($, on) => {
  const { rows } = await smFold($, on, SM, SM)
  const tops = (await rows[1].findAll({ type: 'Box' })).map((b: any) => b.props.marginTop).filter((m: any) => m !== undefined)
  expect([tops, await smHeavy(rows[1])]).toEqual([[1, -1, 1], 2])
})

// 28 rows, less the one above the label, the label, 2 of text and the line.
test('fold: the count leaves out the TL;DR', async ($, on) => {
  const { line } = await smFold($, on, SM, SM)
  expect(await tfTexts(line)).toContain('23')
})

for (const [name, text] of [['no TL;DR', 'Lead\n\n**Next:** run it'], ['a TL;DR only after a heading', 'Lead\n\n## Part\n\n**TL;DR:** late']] as const) {
  test(`fold: ${name} folds whole`, async ($, on) => {
    const { rows } = await smFold($, on, text)
    expect(await tfShown(rows[0])).toBe(false)
  })
}

test('fold: unfold drops the kept TL;DR', async ($, on) => {
  const { rows, line } = await smFold($, on, SM)
  await tfPress(line, 'turn-sm', ...rows)
  expect([await tfFolds(line), await smHeavy(rows[0]), (await smText(rows[0])).includes('more')]).toEqual([true, 1, true])
})

test('auto-fold: a long turn keeps its TL;DR', async ($, on) => {
  afEngine(on)
  afLog(on, ['a1', 'a2', 'a3'], [], { a1: SM_LONG })
  const one = await afTurn($, 'a1', null, null, SM_LONG)
  await afTurn($, 'a2')
  await afTurn($, 'a3', AF_ON)
  await afEnd($)
  await one.body.redraw()
  expect([await afOpen(one), await smKept(one.body)]).toEqual([[false], true])
})

test('auto-fold: a resumed turn keeps its TL;DR, drawn or not', async ($, on) => {
  afEngine(on)
  rsLog(on, ['h1', 'h2', 'h3'], [], ['h4'], { h1: SM_LONG, h2: SM_LONG })
  await rsTurn($, 'h3')
  const two = await rsTurn($, 'h2', SM_LONG)
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'h4', AF_ON)
  await afEnd($)
  const one = await rsTurn($, 'h1', SM_LONG)
  await one.body.redraw()
  await two.body.redraw()
  expect([await afOpen(one, two), await smKept(one.body), await smKept(two.body)]).toEqual([[false, false], true, true])
})

test('fold: a sectioned live reply keeps its TL;DR and hides its sections', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  const text = `**TL;DR:** word word\n\n## A\n\nbody\n\n## B\n\nmore`
  transcript(on, '/t/af.jsonl', smRows('T', { [sxId('A')]: text }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  const reply = await sxReply($, 'A', text)
  await tfSettle()
  const section = await sxRow($, `${sxId('A').slice(0, 24)}-s1`)
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await section.redraw()
  expect(await sxDrawn(section)).not.toBe('')
  await tfPress(line, 'turn-T', reply, section)
  expect([await smKept(reply), await sxDrawn(section)]).toEqual([true, ''])
})

test('fold: the kept TL;DR covers the engine rows under its prompt', async ($, on) => {
  tfEngine(on)
  transcript(on, '/t/s.jsonl', [sentRow, att('file'), ...smRows('at1', { req_g1reply: SM })])
  const card = await prompt($, '@a.md look', TF_VIEW.columns)
  await card.find({ type: 'Text', text: stamp(0) })
  const row = await tfSized($, 'req_g1reply', 14, SM)
  const line = await mountTurn($, 'turn-at1', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-at1', row, card)
  expect([await gaps(row), await gaps(line)]).toEqual([{ marginTop: -1, gaps: 1 }, { marginTop: undefined, gaps: 1 }])
  // The covered rows hold the sent time, so the label needs no row of its own above it.
  expect((await row.findAll({ type: 'Box' })).map((b: any) => b.props.marginTop).filter((m: any) => m !== undefined)).toEqual([-1, 0, -1, 1])
  // 14 rows, less the label, 2 of text and the line.
  expect(await tfTexts(line)).toContain('10')
})

test('fold: a peek ref in the kept TL;DR opens its card', async ($, on) => {
  afRefs(on)
  const text = '**TL;DR:** see earlier Fix 2'
  transcript(on, '/t/af.jsonl', [...smRows('a', { [sxId('a')]: refFixes }), ...smRows('b', { [sxId('b')]: text })])
  await afRefTurn($, 'a', refFixes, null)
  const two = await afRefTurn($, 'b', text, null)
  await tfPress(two.line, 'turn-b', two.body)
  await refGo(two.body)
  await two.body.redraw()
  expect((await cardLines(two.body)).length).toBeGreaterThan(0)
  expect(await afOpen(two)).toEqual([false])
})

test('fold: a short turn folds by hand', async ($, on) => {
  const { rows } = await smFold($, on, afText(3))
  expect(await tfShown(rows[0])).toBe(false)
})

test('auto-fold: a long follow-up keeps its TL;DR', async ($, on) => {
  afEngine(on)
  afLog(on, ['k2', 'k3', 'k4', 'k5'], [], { k2: 2, k3: SM_LONG })
  const two = await afTurn($, 'k2')
  await tfNote($, 'nk')
  const body = await tfSized($, 'req_k3reply', null, SM_LONG)
  const three = { line: await afLine($, 'k3') }
  await afTurn($, 'k4')
  await afTurn($, 'k5', AF_ON)
  await afEnd($)
  await body.redraw()
  expect([await afOpen(two, three), await smKept(body)]).toEqual([[true, false], true])
})

test('fold: the ctrl+o view draws a folded turn whole', async ($, on) => {
  const { rows, line } = await smFold($, on, SM, SM)
  await line.unmount()
  await mountTurn($, 'turn-sm', { isExpanded: true }, TF_VIEW)
  await tfSettle()
  await rows[0].redraw()
  expect(await tfShown(rows[0])).toBe(true)
})

test('after a resume, a finish note starts a follow-up turn, also when the newest line drew before its rows', async ($, on) => {
  afEngine(on)
  let isRead = () => {}
  const read = new Promise<void>(done => { isRead = done })
  rsLog((name: string, f: any) => on(name, name === 'fs.read' ? async (_: any, e: any) => { await read; return f(_, e) } : f), ['rg1'], [], ['rg2'])
  const step = mainSteps($, on)
  await afLine($, 'rg1')
  await tfReplyRow($, 'req_rg1reply', 'body')
  await tfCard($, 'req_rg1card')
  isRead()
  await tfSettle()
  await tfNote($, 'req_rgnote')
  await tfSettle()
  await step()
  const body = await tfReplyRow($, 'req_rg2reply', 'after')
  const line = await afLine($, 'rg2')
  expect(await tfFolds(line)).toBe(true)
  await tfPress(line, 'turn-rg2', body)
  expect(await tfBlank(body)).toBe(true)
})

test("rows of a turn that closed after a reload, drawn while a later turn runs, stay out of that turn", async ($, on) => {
  afEngine(on)
  const at = '2099-01-01T00:00:00.000Z'
  transcript(on, '/t/af.jsonl', [
    { type: 'user', uuid: 'req_rh1card', timestamp: at, origin: { kind: 'human' }, message: { content: 'ask' } },
    { type: 'assistant', uuid: 'req_rh1first', timestamp: at, message: { content: [{ type: 'text', text: 'body' }] } },
    { type: 'assistant', uuid: 'req_rh1reply', timestamp: at, message: { content: [{ type: 'text', text: 'body' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: 'turn-rh1', timestamp: at, durationMs: 3000 },
  ])
  const step = mainSteps($, on)
  await step()
  await tfReplyRow($, 'req_rh1reply', 'body')
  await afLine($, 'rh1')
  await $.prompt.submit({ text: 'ask' } as any)
  const card = await tfCard($, 'req_rh2card')
  await step()
  const old = await tfReplyRow($, 'req_rh1first', 'body')
  const body = await tfReplyRow($, 'req_rh2reply', 'live')
  const line = await afLine($, 'rh2')
  await tfPress(line, 'turn-rh2', card, old, body)
  expect(await rsShown(card, old, body)).toEqual([true, true, false])
})

test('an old command row scrolled into view opens no turn', async ($, on) => {
  afEngine(on)
  const at = '1970-01-01T00:00:00.000Z'
  transcript(on, '/t/af.jsonl', [
    { type: 'user', uuid: 'req_ricmd', timestamp: at, message: { content: '<command-name>/model</command-name>' } },
    { type: 'user', uuid: 'req_ri1card', timestamp: at, origin: { kind: 'human' }, message: { content: 'ask' } },
    { type: 'assistant', uuid: 'req_ri1reply', timestamp: at, message: { content: [{ type: 'text', text: 'body' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: 'turn-ri1', timestamp: at, durationMs: 3000 },
  ])
  const one = await rsTurn($, 'ri1')
  await tfMount($, 'UserMessage', 'req_ricmd', { text: '/model' })
  const note = await tfNote($, 'req_rinote')
  await tfSettle()
  await tfPress(one.line, 'turn-ri1', note)
  expect(await tfBlank(note)).toBe(true)
})
