import { expect, mock, test } from 'claude-code/testing'

import { runText, split } from '../hooks/register'
import { format } from '../hooks/stream-format.mjs'
import {
  LINE, click, colored, configured, fenced, files, forge, leafText, mount, refReply, refTable, rows, ruleLines,
  shell, sink, start, str, sxFresh, sxId, sxLifted, sxLine, sxReply, sxRow, sxSettle, sxSetup, textOf, walked,
} from './folio-helpers'

const text = '━━━━\n\n**TL;DR** x\n\n──\n\n## H\n\n┈┈\n\nmore\n\n```text\n━━━━\n```\n\n━━━━'
const props = { text, isFirstOfReply: true }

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

test('traces the split decision', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm9', props, viewport: { columns: 44, rows: 20 } })
  await $.session.end({ reason: 'other' })
  expect(rows().find(r => r.event === 'folio.split')?.data).toMatchObject({ rules: 4, split: true })
})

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
  // ctrl+o comes from a TurnDuration row, since an AssistantMessage has no isExpanded.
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
