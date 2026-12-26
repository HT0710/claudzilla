import { expect, test } from 'claude-code/testing'

import { cellsOf } from '../hooks/explorer-layout'
import { PAD, TABLE_FIT } from '../hooks/kit'
import { mdRows } from '../hooks/markdown'
import type { MdRow } from '../hooks/markdown'
import { RAIL_COLUMNS } from '../hooks/register'
import { clock, disk, keyMatching, props, textOf, tree, waitFor } from './explorer-helpers'
import { notesFiles, recordWrites } from './notes-helpers'
import { FOLDER } from './memory-helpers'

type Args = Parameters<Parameters<typeof test>[1]>
type Ui = Awaited<ReturnType<typeof notesFiles>>

const COLUMNS = 44
const W = COLUMNS - RAIL_COLUMNS - 2 * PAD
const ROWS = 19
// One body row goes to the pane itself.
const ROOM = ROWS - 5
const MD = '/repo/.claude/notes/a.md'

const pane = async ($: Args[0], on: Args[1], text: string, name = 'a.md', shown: typeof props = { ...props, isFocused: true }) => {
  on('settings.read', () => ({ value: {} }) as any)
  return notesFiles($, on, { [name]: { text, mtimeMs: 1 } }, shown)
}
const press = async (ui: Ui, key: string) => (await ui.press({ key }), await ui.redraw())
const until = async (ok: () => Promise<boolean>, ui: Ui) => {
  for (let i = 0; i < 40 && !(await ok()); i++) await ui.redraw()
}
const fieldKey = (ui: Ui) => keyMatching(ui, /^notes:field:\d+$/)
const rowOf = async (ui: Ui, i = 0) => textOf(await ui.find({ key: `notes:row:${i}` })).trimEnd()
const keysOf = async (ui: Ui, re: RegExp) => (await ui.findAll({})).map(n => n.key ?? '').filter(k => re.test(k))
const links = (ui: Ui) => keysOf(ui, /^notes:link:\d+:\d+$/)
const overlays = async (ui: Ui) => Promise.all((await keysOf(ui, /^notes:(over|code):/)).map(async key => (await ui.find({ key }))!.props as any))
const items = (n: number, at: number, item: string) => Array.from({ length: n }, (_, i) => (i === at ? `- ${item}` : `- line ${i}`)).join('\n')
// What the Memory reader draws for a row, without its lead space.
const drawn = (r: MdRow) =>
  'code' in r ? '' : ('▎ '.repeat(r.quote ?? 0) + ' '.repeat(r.indent) + (r.line && r.line !== 'head' ? '─'.repeat(r.spans.reduce((n, s) => n + s.text.length, 0)) : r.spans.map(s => s.text).join(''))).trimEnd()

test('md note: a press on text opens the editor', async ($, on) => {
  const ui = await pane($, on, 'hello')
  await press(ui, 'notes:text')
  expect(await fieldKey(ui)).toBeDefined()
})

test('md note: a save over a newer file is refused', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as any).text)), { value: undefined }))
  recordWrites(on)
  const ui = await pane($, on, 'disk')
  await press(ui, 'notes:text')
  disk.set(MD, { text: 'newer', mtimeMs: 5 })
  await ui.input({ key: (await fieldKey(ui))!, text: 'mine', kind: 'submit' })
  await waitFor(() => toasts.length > 0)
  expect(disk.get(MD)!.text).toBe('newer')
})

test('md note: an empty note opens in the editor', async ($, on) => {
  const ui = await pane($, on, '')
  expect(await fieldKey(ui)).toBeDefined()
})

test('txt note: its drawn rows are unchanged', async ($, on) => {
  const ui = await pane($, on, '# head\n[x](/y.md) **b**', 'a.txt')
  expect(textOf(await ui.find({ key: 'notes:row:0' }))).toBe('# head'.padEnd(W))
  expect(textOf(await ui.find({ key: 'notes:row:1' }))).toBe('[x](/y.md) **b**'.padEnd(W))
  expect(await links(ui)).toEqual([])
})

test('md note: a press on a file link opens that file, not the editor', async ($, on) => {
  tree.set(FOLDER, [])
  const ui = await pane($, on, `see [x](${FOLDER}/memo.md)`)
  tree.set(FOLDER, [{ name: 'memo.md', kind: 'file' }])
  disk.set(`${FOLDER}/memo.md`, { text: '---\nname: memo\n---\nbody', mtimeMs: 1 })
  await press(ui, (await links(ui))[0]!)
  // The Memory tab opens a wanted file on the next clock tick.
  await clock.advance(10)
  await until(async () => textOf(await ui.find({ key: 'memory:title' })).trim() === 'memo', ui)
  expect(textOf(await ui.find({ key: 'memory:title' })).trim()).toBe('memo')
  expect(await fieldKey(ui)).toBeUndefined()
})

test('md note: a press on a web link does not edit', async ($, on) => {
  const ui = await pane($, on, 'see [x](https://a.io)')
  const [over] = await overlays(ui)
  expect(over).toMatchObject({ position: 'absolute', top: 0, left: PAD + 5, width: 1 })
  // The engine Link takes the press; no Button sits on it, and the absolute box keeps it off the text Button.
  expect(await links(ui)).toEqual([])
  expect((await ui.findAll({ type: 'Link' })).length).toBe(1)
  expect(await fieldKey(ui)).toBeUndefined()
})

test('md note: the drawn rows match the Memory reader', async ($, on) => {
  const text = '# Title\n\n- one [x](/y.md)\n> quoted\n\n| a | b |\n|---|---|\n| c | d |\n\n```js\nlet a = 1\n```\n\nend'
  const ui = await pane($, on, text)
  const want = mdRows(text, W - 1, TABLE_FIT, cellsOf, cellsOf)
  expect(want.some(r => 'code' in r)).toBe(true)
  for (let i = 0; i < ROOM; i++) {
    const key = i < want.length ? `notes:row:${i}` : `notes:fill:${i}`
    const got = textOf(await ui.find({ key }))
    expect(got.slice(1).trimEnd()).toBe(i < want.length ? drawn(want[i]!) : '')
    expect(cellsOf(got)).toBe(W)
  }
  const code = await keysOf(ui, /^notes:code:/)
  expect(code.length).toBe(want.filter(r => 'code' in r).length)
})

test('md note: a link wrapped onto two rows gets a Button on each row', async ($, on) => {
  const ui = await pane($, on, `[${'word '.repeat(12).trim()}](/y.md)`)
  expect(await links(ui)).toEqual(['notes:link:0:0', 'notes:link:1:1'])
})

test('md note: a link scrolled above the view has no Button', async ($, on) => {
  const ui = await pane($, on, items(40, 0, '[x](/y.md)'))
  expect((await links(ui)).length).toBe(1)
  await press(ui, 'notes:down')
  expect(await links(ui)).toEqual([])
})

test('md note: a link on the last visible row has a Button, and the row below has none', async ($, on) => {
  const ui = await pane($, on, items(40, ROOM - 1, '[x](/y.md)'))
  expect(await links(ui)).toEqual([`notes:link:${ROOM - 1}:0`])
  disk.set(MD, { text: items(40, ROOM, '[x](/y.md)'), mtimeMs: 2 })
  await clock.advance(5000)
  await until(async () => (await links(ui)).length === 0, ui)
  expect(await links(ui)).toEqual([])
})

test('md note: a narrow pane keeps every link inside the text width', async ($, on) => {
  const columns = 20
  const width = columns - RAIL_COLUMNS - 2 * PAD
  const ui = await pane($, on, '- > [alpha-beta-gamma-delta](/y.md) [e](https://a.io)\n\n| a | b |\n|---|---|\n| longlonglong | [cell link text](/z.md) |\n\n```\nabc\n```', 'a.md', { ...props, isFocused: true, bodyColumns: columns })
  const all = await overlays(ui)
  expect(all.length).toBeGreaterThan(2)
  for (const o of all) expect(o.left + o.width).toBeLessThanOrEqual(PAD + width)
})

test('md note: links that wide table cells push right stay inside the text width', async ($, on) => {
  const columns = 40
  const width = columns - RAIL_COLUMNS - 2 * PAD
  const ui = await pane($, on, `| a | b |\n|---|---|\n| ${'✅'.repeat(12)} | [link text](/z.md) |`, 'a.md', { ...props, isFocused: true, bodyColumns: columns })
  const all = await overlays(ui)
  expect(all.length).toBe(1)
  for (const o of all) {
    expect(o.left).toBeLessThan(PAD + width)
    expect(o.left + o.width).toBeLessThanOrEqual(PAD + width)
  }
})

test('md note: rewritten on disk while open shows the new text', async ($, on) => {
  const ui = await pane($, on, '**one**')
  disk.set(MD, { text: '**two**', mtimeMs: 2 })
  await clock.advance(5000)
  await until(async () => (await rowOf(ui)) === ' two', ui)
  expect(await rowOf(ui)).toBe(' two')
})

test('md note: the up and down cues and the kept scroll position work as for text, and Enter saves and returns to the same top row', async ($, on) => {
  recordWrites(on)
  const text = items(40, -1, '')
  const ui = await pane($, on, text)
  expect(await ui.find({ key: 'notes:up' })).toBeUndefined()
  await press(ui, 'notes:down')
  const top = await rowOf(ui)
  expect(top).toBe(`  • line ${ROOM}`)
  expect(await ui.find({ key: 'notes:up' })).toBeDefined()
  await press(ui, 'notes:text')
  await ui.input({ key: (await fieldKey(ui))!, text, kind: 'submit' })
  await ui.redraw()
  expect(await fieldKey(ui)).toBeUndefined()
  expect(await rowOf(ui)).toBe(top)
})

test('md note: an all-code note opens the editor with Enter on the focused text Button', async ($, on) => {
  on('ui.focus', () => ({ value: {} }) as any)
  const ui = await pane($, on, `\`\`\`\n${'x\n'.repeat(ROOM)}\`\`\``)
  expect((await keysOf(ui, /^notes:code:/)).length).toBe(ROOM)
  await $.ui.focus({ component: 'Pane', requestId: 'margin', element: 'notes:text', origin: { kind: 'person' } } as any)
  await press(ui, 'notes:text')
  expect(await fieldKey(ui)).toBeDefined()
})

test('md note: a press on a code block does nothing', async ($, on) => {
  const ui = await pane($, on, '```\nabc\n```')
  const boxes = await overlays(ui)
  expect(boxes.length).toBeGreaterThan(0)
  // An absolute box blocks the Buttons under it, and holds none itself.
  for (const b of boxes) expect(b).toMatchObject({ position: 'absolute', left: PAD, width: W, height: 1 })
  for (const key of await keysOf(ui, /^notes:code:/)) expect((await ui.find({ key }))!.children.some((c: any) => c.type === 'Button')).toBe(false)
})

const trashed = async ($: Args[0], on: Args[1], text: string) => {
  on('settings.read', () => ({ value: {} }) as any)
  const ui = await notesFiles($, on, {}, undefined, undefined, { cards: true, trash: { '20261220-211218 old.md': { text, mtimeMs: 1 } } })
  await ui.redraw()
  await press(ui, 'notes:trash')
  await press(ui, 'notes:card:20261220-211218 old.md')
  return ui
}

test('md note: a trashed .md note draws its rows and stays read-only', async ($, on) => {
  const ui = await trashed($, on, '**bold**')
  expect(await rowOf(ui)).toBe(' bold')
  await press(ui, 'notes:trashed-text')
  expect(await fieldKey(ui)).toBeUndefined()
})

test('md note: a relative link in a trashed note resolves from the notes folder', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as any).text)), { value: undefined }))
  const ui = await trashed($, on, '[x](gone.md)')
  await ui.press({ key: (await links(ui))[0]! })
  await waitFor(() => toasts.length > 0)
  expect(toasts).toEqual(['No such file: /repo/.claude/notes/gone.md'])
})

test('md note: a draft with no path draws as Markdown', async ($, on) => {
  on('fs.write', () => ({ deny: 'EIO' }) as any)
  const ui = await pane($, on, 'one')
  await press(ui, 'notes:back')
  await press(ui, 'notes:new')
  await ui.input({ key: (await fieldKey(ui))!, text: '**b**', kind: 'submit' })
  await ui.redraw()
  expect(await rowOf(ui)).toBe(' b')
})

test('md note: a .md and a .txt note with the same text each draw their own way', async ($, on) => {
  on('settings.read', () => ({ value: {} }) as any)
  const ui = await notesFiles($, on, { 'a.md': { text: '**b**', mtimeMs: 2 }, 'c.txt': { text: '**b**', mtimeMs: 1 } })
  expect(await rowOf(ui)).toBe(' b')
  await press(ui, 'notes:back')
  await press(ui, 'notes:card:c.txt')
  expect(await rowOf(ui)).toBe('**b**')
  await press(ui, 'notes:back')
  await press(ui, 'notes:card:a.md')
  expect(await rowOf(ui)).toBe(' b')
})
