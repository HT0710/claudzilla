import type { Register } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { remember, visit, navStart } from '../hooks/explorer-nav'
import { clock, disk, explorer, lines, open, pathText, setup, mountPane, textOf, tree } from './explorer-helpers'

// Drawn as Markdown: the heading text without the source row.
const md = async (ui: any) => !!(await ui.find({ type: 'Text', text: 'Title' })) && !(await ui.find({ key: 'row:1' }))
const doc = '# Title\n\n- item one'
const wheelBy = async ($: any, ui: any, by: number) => {
  await $.ui.scroll({ component: 'Pane', requestId: 'margin', offset: 0, by, bodyRows: 19, contentRows: 19, origin: { kind: 'person' }, pointer: { column: 0, row: 6 } })
  await ui.redraw()
}
const flip = async (ui: any) => {
  await ui.press({ key: 'explorer:markdown' })
  await ui.redraw()
}
const edit = { name: 'edit', register: (on => { on('command.run', { command: 'show-edit' }, async ($, e) => (await ($ as any).margin.show(JSON.parse((e as any).args)), {})) }) as Register }
const hostOk = (on: any) => on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)

test('a .md file shows the switch', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  expect(await ui.find({ key: 'explorer:markdown' })).toBeDefined()
})

test('a .ts file has no switch', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.ts' }, doc)
  expect(await ui.find({ key: 'explorer:markdown' })).toBeUndefined()
})

test('basic glyphs show M', async ($, on) => {
  on('fs.exists', (_, e) => ({ value: String((e as any).path ?? '').endsWith('.claudzilla-basic-glyphs') }))
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  expect(textOf(await ui.find({ key: 'explorer:markdown' }))).toBe(' M ')
})

test('a .md file opens drawn, and the switch flips to source and back', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  expect(await md(ui)).toBe(true)
  await flip(ui)
  expect(await ui.find({ key: 'row:1' })).toBeDefined()
  await flip(ui)
  expect(await md(ui)).toBe(true)
})

test('Markdown wraps to the full width, with no line-number column', async ($, on) => {
  // 44 columns less the 4-column rail, a pad cell each side, the scroll bar and the lead space.
  const ui = await explorer($, on, { path: '/repo/a.md' }, 'x'.repeat(100))
  expect(await ui.find({ type: 'Text', text: 'x'.repeat(36) })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'x'.repeat(37) })).toBeUndefined()
})

test('an unreadable .md shows the note and no switch', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, 'ab\0cd')
  expect(await ui.find({ type: 'Text', text: "Can't show this file" })).toBeDefined()
  expect(await ui.find({ key: 'explorer:markdown' })).toBeUndefined()
})

test('an empty .md shows no note and the switch', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '')
  expect(await ui.find({ type: 'Text', text: "Can't show this file" })).toBeUndefined()
  expect(await ui.find({ key: 'explorer:markdown' })).toBeDefined()
})

test('CRLF text draws as Markdown', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '# Title\r\n\r\n- item one\r\n')
  expect(await md(ui)).toBe(true)
})

test('the header path is 3 cells shorter for .md than .ts when cut', async ($, on) => {
  const dir = '/home/me/' + 'd'.repeat(90)
  const ui = await explorer($, on, { path: `${dir}/ab.ts` }, doc)
  const ts = await pathText(ui)
  disk.set(`${dir}/ab.md`, { text: doc, mtimeMs: 1 })
  open({ path: `${dir}/ab.md` })
  await ui.redraw()
  expect((await pathText(ui)).length).toBe(ts.length - 3)
})

test('a reload keeps the Markdown view and its top', async ($, on) => {
  hostOk(on)
  const big = '# Title\n\n' + Array.from({ length: 200 }, (_, i) => `- item ${i}`).join('\n')
  const ui = await explorer($, on, { path: '/repo/a.md' }, big)
  for (let i = 0; i < 10; i++) await wheelBy($, ui, 10)
  expect(await ui.find({ type: 'Text', text: 'item 100' })).toBeDefined()
  disk.set('/repo/a.md', { text: big.replace('item 100', 'item 100x'), mtimeMs: 2 })
  await $.tool.call({ tool: 'Bash', command: 'sed -i s/100/100x/ a.md' } as any)
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: 'item 100x' })).toBeDefined()
  expect(await ui.find({ key: 'row:102' })).toBeUndefined()
})

test('the wheel scrolls the Markdown view', async ($, on) => {
  const wheel = async (ui: any, by: number) => {
    await $.ui.scroll({ component: 'Pane', requestId: 'margin', offset: 0, by, bodyRows: 19, contentRows: 19, origin: { kind: 'person' }, pointer: { column: 0, row: 6 } })
    await ui.redraw()
  }
  const long = '# Title\n\n' + Array.from({ length: 200 }, (_, i) => `- item ${i}`).join('\n')
  const ui = await explorer($, on, { path: '/repo/a.md' }, long)
  for (let i = 0; i < 60; i++) await wheel(ui, 10)
  expect(await ui.find({ type: 'Text', text: 'item 199' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'item 185' })).toBeDefined()
  expect(await ui.find({ key: 'row:1' })).toBeUndefined()
  expect(await ui.find({ key: 'row:200' })).toBeUndefined()
})

test('a short Markdown file keeps its top after a wheel tick', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  await $.ui.scroll({ component: 'Pane', requestId: 'margin', offset: 0, by: 3, bodyRows: 19, contentRows: 19, origin: { kind: 'person' }, pointer: { column: 0, row: 6 } })
  await ui.redraw()
  expect(await md(ui)).toBe(true)
})

test('a line open shows source, a later plain open shows Markdown', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md', line: 2 }, doc)
  expect(await ui.find({ key: 'row:2' })).toBeDefined()
  expect(await md(ui)).toBe(false)
  disk.set('/repo/b.md', { text: doc, mtimeMs: 1 })
  open({ path: '/repo/b.md' })
  await ui.redraw()
  expect(await md(ui)).toBe(true)
})

test('the view is per file', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  await flip(ui)
  disk.set('/repo/b.md', { text: doc, mtimeMs: 1 })
  open({ path: '/repo/b.md' })
  await ui.redraw()
  expect(await md(ui)).toBe(true)
})

test('back and forward keep each entry its view', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  await flip(ui)
  disk.set('/repo/b.ts', { text: lines(3), mtimeMs: 1 })
  open({ path: '/repo/b.ts' })
  await ui.redraw()
  await ui.press({ key: 'back' })
  await ui.redraw()
  expect(await ui.find({ key: 'row:1' })).toBeDefined()
  await ui.press({ key: 'forward' })
  await ui.redraw()
  expect(await pathText(ui)).toBe('repo/b.ts')
})

test('back to a file left in Markdown view shows Markdown', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  disk.set('/repo/b.ts', { text: lines(3), mtimeMs: 1 })
  open({ path: '/repo/b.ts' })
  await ui.redraw()
  await ui.press({ key: 'back' })
  await ui.redraw()
  expect(await md(ui)).toBe(true)
})

test('an edit press on the shown .md file shows source', { plugins: [edit] }, async ($, on) => {
  on('ui.panes', () => ({ value: [{ id: 'margin', isPlaced: true }] }))
  await setup($, on)
  disk.set('/repo/a.md', { text: doc, mtimeMs: 1 })
  open({ path: '/repo/a.md' })
  const ui = await mountPane($)
  expect(await md(ui)).toBe(true)
  await $.command.run({ command: 'show-edit', args: JSON.stringify({ path: '/repo/a.md', diff: '@@ -3 +3 @@\n-item\n+item one' }), origin: { kind: 'composer' } } as any)
  await ui.redraw()
  expect(await ui.find({ key: 'row:1' })).toBeDefined()
})

test('opening find shows source and hides the switch', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  expect(await md(ui)).toBe(true)
  await ui.press({ key: 'explorer:search' })
  await ui.redraw()
  expect(await ui.find({ key: 'row:1' })).toBeDefined()
  expect(await ui.find({ key: 'explorer:markdown' })).toBeUndefined()
})

test('a plain re-open of a .md left in source starts at the top', async ($, on) => {
  const wheel = async (ui: any, by: number) => {
    await $.ui.scroll({ component: 'Pane', requestId: 'margin', offset: 0, by, bodyRows: 19, contentRows: 19, origin: { kind: 'person' }, pointer: { column: 0, row: 6 } })
    await ui.redraw()
  }
  const long = '# Title\n\n' + Array.from({ length: 200 }, (_, i) => `- item ${i}`).join('\n')
  const ui = await explorer($, on, { path: '/repo/a.md' }, long)
  for (let i = 0; i < 20; i++) await wheel(ui, 10)
  await flip(ui)
  for (let i = 0; i < 20; i++) await wheel(ui, 10)
  disk.set('/repo/b.ts', { text: 'x', mtimeMs: 1 })
  open({ path: '/repo/b.ts' })
  await ui.redraw()
  open({ path: '/repo/a.md' })
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: 'item 0' })).toBeDefined()
  expect(await md(ui)).toBe(true)
})

test('a same-file open keeps the source view', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  await flip(ui)
  open({ path: '/repo/a.md' })
  await ui.redraw()
  expect(await ui.find({ key: 'row:1' })).toBeDefined()
})

const long = '# Title\n\n' + Array.from({ length: 200 }, (_, i) => `- item ${i}`).join('\n')

test('find on a .md already in source keeps its scroll', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, long)
  await flip(ui)
  for (let i = 0; i < 10; i++) {
    await $.ui.scroll({ component: 'Pane', requestId: 'margin', offset: 0, by: 10, bodyRows: 19, contentRows: 19, origin: { kind: 'person' }, pointer: { column: 0, row: 6 } })
    await ui.redraw()
  }
  expect(await ui.find({ key: 'row:1' })).toBeUndefined()
  await ui.press({ key: 'explorer:search' })
  await ui.redraw()
  expect(await ui.find({ key: 'row:1' })).toBeUndefined()
})

test('an edit press on a .md already in source keeps find open', { plugins: [edit] }, async ($, on) => {
  on('ui.panes', () => ({ value: [{ id: 'margin', isPlaced: true }] }))
  const ui = await explorer($, on, { path: '/repo/a.md' }, doc)
  await flip(ui)
  await ui.press({ key: 'explorer:search' })
  await ui.redraw()
  expect(await ui.find({ key: 'explorer:find' })).toBeDefined()
  await $.command.run({ command: 'show-edit', args: JSON.stringify({ path: '/repo/a.md', diff: '@@ -3 +3 @@\n-item\n+item one' }), origin: { kind: 'composer' } } as any)
  await ui.redraw()
  expect(await ui.find({ key: 'explorer:find' })).toBeDefined()
})

test('flipping the view starts at the left', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, `${'x'.repeat(300)}END\n`)
  await flip(ui)
  await $.ui.scroll({ component: 'Pane', requestId: 'margin', offset: 0, by: 1, bodyRows: 19, contentRows: 19, origin: { kind: 'person' }, pointer: { column: 8, row: 18 } })
  await ui.redraw()
  expect((await ui.find({ key: 'explorer:hbar' }))?.props.props.top).toBe(4)
  await flip(ui)
  await flip(ui)
  expect((await ui.find({ key: 'explorer:hbar' }))?.props.props.top).toBe(0)
})

test('an edit flip from Markdown to source drops the Markdown top', () => {
  let nav = navStart('/repo')
  nav = visit(nav, { kind: 'file', path: '/repo/a.md' })
  nav = remember(nav, 150)
  nav = visit(nav, { kind: 'file', path: '/repo/a.md', md: false })
  expect(nav.entries.at(-1)).toEqual({ kind: 'file', path: '/repo/a.md', md: false })
})

test('flipping the view keeps the top source line', async ($, on) => {
  const big = '# Title\n\n' + Array.from({ length: 200 }, (_, i) => `- item ${i}`).join('\n')
  const ui = await explorer($, on, { path: '/repo/a.md' }, big)
  for (let i = 0; i < 10; i++) await wheelBy($, ui, 10)
  expect(await ui.find({ type: 'Text', text: 'item 100' })).toBeDefined()
  await flip(ui)
  expect(await ui.find({ key: 'row:103' })).toBeDefined()
  expect(await ui.find({ key: 'row:1' })).toBeUndefined()
  await flip(ui)
  expect(await ui.find({ type: 'Text', text: 'item 100' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Title' })).toBeUndefined()
})

const wide = '| # | item | note |\n|---|---|---|\n| 1 | ' + 'x'.repeat(60) + ' | ' + 'y'.repeat(60) + ' |'

test('a table too wide for the pane draws stacked, a bold label per field, with no bar', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, wide)
  expect(await ui.find({ key: 'explorer:tbar:0' })).toBeUndefined()
  expect((await ui.findAll({ type: 'Text' })).filter((t: any) => t.props.bold && /^(#|item|note):$/.test(t.text)).map((t: any) => t.text)).toEqual(['#:', 'item:', 'note:'])
})

test('a table draws a promptBorder rule under its header, with no column bar', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '| a | b |\n|---|---|\n| 1 | 2 |')
  expect((await ui.find({ type: 'Text', text: /^─{8}$/ }))?.props.color).toBe('promptBorder')
  expect(await ui.find({ type: 'Text', text: ' │ ' })).toBeUndefined()
})
test('a wrapped body row adds one tableLine rule as wide as the table', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '| a | b |\n|---|---|\n| 1 | alpha beta gamma delta epsilon zeta eta theta |\n| 2 | short |')
  const rules = (await ui.findAll({ type: 'Text' })).filter((t: any) => t.props.color === '#263240' && /^─+$/.test(t.text))
  expect(rules.map((t: any) => t.text)).toEqual(['─'.repeat(36)])
})
test('a table with no wrapped row adds no tableLine rule', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '| a | b |\n|---|---|\n| 1 | 2 |')
  expect((await ui.findAll({ type: 'Text' })).filter((t: any) => t.props.color === '#263240' && /^─+$/.test(t.text))).toEqual([])
})

const leaf = (all: any[], text: string) => all.find((t: any) => t.text === text)

test('H1 and H2 draw lilac, H3 in the default colour; numbers in H2 stay lilac', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '# Title\n\n### Sub\n\n## Step 2')
  expect((leaf(await ui.findAll({ type: 'Text' }), 'Title'))?.props.color).toBe('#a396d2')
  expect(leaf(await ui.findAll({ type: 'Text' }), 'Sub')).toBeDefined()
  expect((leaf(await ui.findAll({ type: 'Text' }), 'Sub'))?.props.color).toBeUndefined()
  expect((leaf(await ui.findAll({ type: 'Text' }), 'Step 2'))?.props.color).toBe('#a396d2')
})

test('a thematic break draws in tableLine, the same width as the H1 rule', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '---\n\n# T')
  const rules = (await ui.findAll({ type: 'Text' })).filter((t: any) => /^─+$/.test(t.text))
  const lined = rules.filter((t: any) => t.props.color === '#263240')
  expect(lined.map((t: any) => t.text.length)).toEqual([lined[0]!.text.length, lined[0]!.text.length])
  expect(rules.some((t: any) => t.props.color === 'promptBorder' && t.text.length === lined[0]!.text.length)).toBe(false)
})

test('a quote bar draws in faint, its text italic but not its heading, and a task box leads its item', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '> ## Q\n> quoted\n\n- [x] done')
  expect(leaf(await ui.findAll({ type: 'Text' }), 'Q')).toBeDefined()
  expect((leaf(await ui.findAll({ type: 'Text' }), 'Q'))?.props.italic).toBeFalsy()
  expect((leaf(await ui.findAll({ type: 'Text' }), '▎ '))?.props.color).toBe('#4f5c68')
  expect((leaf(await ui.findAll({ type: 'Text' }), 'quoted'))?.props.italic).toBe(true)
  expect(leaf(await ui.findAll({ type: 'Text' }), '☑ ')).toBeDefined()
})

test('a link in an H2 draws lilac', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '## [Docs 2](https://a.b)')
  expect(leaf(await ui.findAll({ type: 'Text' }), 'Docs 2')?.props.color).toBe('#a396d2')
})

const CURL = 'curl -fsSL https://raw.githubusercontent.com/HT0710/claudzilla/main/install.sh | bash -s -- --add hud'
const readme = `# Install\n\n\`\`\`bash\n${CURL}\n\n--add hud\n\`\`\`\n`
const sources = async (ui: any) => (await ui.findAll({ type: 'Code' })).map((c: any) => c.props.source)

test('a fence draws a framed card that wraps its long lines, nothing cut', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, readme)
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts).toContain('╭─ ')
  expect(texts).toContain('╰')
  const got = await sources(ui)
  expect(got.slice(0, -2).join('')).toBe(CURL)
  expect(got.slice(-2)).toEqual([' ', '--add hud'])
  expect(Math.max(...got.map((s: string) => s.length))).toBeLessThanOrEqual(32)
})

// The drawn nodes, flattened.
const flat = (n: any): any[] => (!n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(flat) : [n, ...flat([n.children, n.props?.children])])
// The Box holding a Copy button: hidden until its scope is hovered, or shown while it says Copied.
const copyBox = async (ui: any, key: string) => {
  const walk = (n: any, up: any[] = []): any => (!n || typeof n !== 'object' ? undefined : Array.isArray(n) ? n.map(x => walk(x, up)).find(Boolean) : n.props?.key === key ? up.at(-1) : walk([n.children, n.props?.children], [...up, n]))
  return walk(await ui.drawn())
}

test('a card shows Copy only on hover, and a press copies the whole unwrapped body', async ($, on) => {
  const copied: string[] = []
  on('ui.copy', (_, e) => (copied.push(e.text), { value: { isCopied: true } }) as any)
  const ui = await explorer($, on, { path: '/repo/a.md' }, readme)
  const key = 'm:code:2'
  expect(await copyBox(ui, key)).toMatchObject({ props: { display: 'none' }, hover: { scope: key, display: 'flex' } })
  expect(textOf(await ui.find({ key }))).toBe('⧉ Copy')
  await ui.press({ key })
  await ui.redraw()
  expect(copied).toEqual([`${CURL}\n\n--add hud`])
  expect(textOf(await ui.find({ key }))).toBe('✓ Copied')
  expect((await ui.find({ type: 'Text', text: '✓ Copied' }))?.props.color).toBe('success')
  expect((await copyBox(ui, key)).props.display).toBe('flex')
  await clock.advance(2000)
  await ui.redraw()
  expect(textOf(await ui.find({ key }))).toBe('⧉ Copy')
  expect((await copyBox(ui, key)).props.display).toBe('none')
})

test('every row of a card is a hover scope named by its Copy key', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, readme)
  // Top edge, the line in four pieces, a blank row, one more line, bottom edge.
  expect(flat(await ui.drawn()).filter(n => n.hover?.scope === 'm:code:2' && !n.hover.display).length).toBe(8)
})

test('front matter stays unframed', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/a.md' }, '---\nname: a\n---\n\nbody')
  expect(await sources(ui)).toEqual(['---', 'name: a', '---'])
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
  expect(texts.some((t: string) => /[╭╰]/.test(t))).toBe(false)
})

// The pressable link buttons of the drawn page, by key.
const linkKeys = async (ui: any) => {
  const keys: string[] = []
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (typeof n.props?.key === 'string' && n.props.key.includes(':link:')) keys.push(n.props.key)
    walk([n.children, n.props?.children])
  }
  walk(await ui.drawn())
  return keys
}
const pressLink = async (ui: any) => {
  await ui.press({ key: (await linkKeys(ui))[0]! })
  await ui.redraw()
}

test('pressing a relative file link opens that file in Explorer', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/docs/a.md' }, '[up](../b.md)')
  disk.set('/repo/b.md', { text: doc, mtimeMs: 1 })
  await pressLink(ui)
  expect(await pathText(ui)).toBe('repo/b.md')
})

test('a #L65 part opens the file at that line, lit', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/docs/a.md' }, '[x](b.ts#L65)')
  disk.set('/repo/docs/b.ts', { text: lines(200), mtimeMs: 1 })
  await pressLink(ui)
  expect(await pathText(ui)).toBe('repo/docs/b.ts')
  expect((await ui.find({ key: 'row:65' }))?.props.backgroundColor).toBe('#0f1c28')
})

test('a percent-encoded link opens the file with that name', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/docs/a.md' }, '[x](my%20file.md)')
  disk.set('/repo/docs/my file.md', { text: doc, mtimeMs: 1 })
  await pressLink(ui)
  expect(await pathText(ui)).toMatch(/my file\.md$/)
})

test('a link to a folder opens the folder', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/docs/a.md' }, '[d](sub)')
  tree.set('/repo/docs/sub', [{ name: 'z.ts', kind: 'file' }])
  await pressLink(ui)
  expect(await pathText(ui)).toBe('repo/docs/sub')
})

test('a link to a missing file toasts and stays on the page', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as any).text)), { value: undefined }))
  const ui = await explorer($, on, { path: '/repo/docs/a.md' }, '# Title\n\n[x](gone.md)')
  await pressLink(ui)
  expect(toasts).toEqual(['No such file: /repo/docs/gone.md'])
  expect(await pathText(ui)).toMatch(/docs\/a\.md$/)
})

test('a link wrapped over two rows draws two buttons that both open it', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/docs/a.md' }, '[alpha beta gamma delta epsilon zeta eta theta](c.md)')
  disk.set('/repo/docs/c.md', { text: doc, mtimeMs: 1 })
  expect((await linkKeys(ui)).length).toBe(2)
  await ui.press({ key: (await linkKeys(ui))[1]! })
  await ui.redraw()
  expect(await pathText(ui)).toMatch(/docs\/c\.md$/)
})

test('a #L65-L70 range opens the file at its first line', async ($, on) => {
  const ui = await explorer($, on, { path: '/repo/docs/a.md' }, '[x](b.ts#L65-L70)')
  disk.set('/repo/docs/b.ts', { text: lines(200), mtimeMs: 1 })
  await pressLink(ui)
  expect((await ui.find({ key: 'row:65' }))?.props.backgroundColor).toBe('#0f1c28')
})
