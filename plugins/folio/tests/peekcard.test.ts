import { expect, test } from 'claude-code/testing'

import { cardText, layCard, locate, settle, sliceShows, type Located } from '../hooks/peekcard'
import { cells } from '../hooks/prompt'

const COLS = 84
const id = `req_${'p'.repeat(20)}`
const table = (cells: string[]) => `| # | what |\n|---|---|\n${cells.map(c => `| ${c} | x |`).join('\n')}`
const long = 'alpha bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike '

// Draws `body` as section row 1 of a reply whose second section holds the cited table.
async function row($: any, on: any, body: string) {
  on('clock.after', () => new Promise(() => {}))
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text: `## Notes\n\n${body}\n\n## Fixes\n\n${table(['1', '2'])}`, isFirstOfReply: true }, viewport: { columns: COLS, rows: 20, isFullscreen: true } })
  await new Promise(r => (globalThis as any).setTimeout(r, 20))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'Placed', requestId: `row-${id}-s1`,
    props: { id: `${id}-s1`, plugin: 'folio', onScreen: null }, viewport: { columns: COLS, rows: 20, isFullscreen: true } })
  return ui
}

// Draws `body` as a later reply with no sections, so folio draws its tables in the reply row.
async function reply($: any, on: any, body: string) {
  await row($, on, 'x')
  return $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `req_${'q'.repeat(20)}`,
    props: { text: body, isFirstOfReply: true }, viewport: { columns: COLS, rows: 20, isFullscreen: true } })
}

async function found(ui: any) {
  const refs = (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key).startsWith('ref:'))
  expect(refs).toHaveLength(1)
  return locate(await ui.drawn(), refs[0].props.key, COLS)
}

const exact = (line: number, mid: number, height: number, o: Partial<Located> = {}) => ({ line, mid, height, fuzzyAbove: false, fuzzyBelow: false, unknown: false, ...o })

const sections: [string, string, Located][] = [
  ['the 1st line of a paragraph under a section heading', 'see Fix 2', exact(3, 8, 4)],
  ['the 3rd wrapped line of a paragraph', `${long}${long}see Fix 2`, exact(5, 4, 6)],
  ['the 2nd item of a list', '- one\n- see Fix 2', exact(4, 11, 5, { fuzzyAbove: true })],
  ['a paragraph after a fenced code card', '```text\na\nb\n```\n\nsee Fix 2', exact(8, 8, 9)],
  ['a paragraph after an engine Markdown paragraph', '```text\na\nb\n```\n\nplain paragraph\n\nsee Fix 2', exact(10, 8, 11, { fuzzyAbove: true })],
]
for (const [name, body, want] of sections) {
  test(`locate: a ref in ${name}`, async ($, on) => {
    expect(await found(await row($, on, body))).toEqual(want)
  })
}

const head = '| # | what |\n|---|---|\n'
const cell = 'kilo lima mike november oscar papa'
const many = ['#', 'alpha', 'bravo', 'charlie', 'delta', 'echo']
const stacked = `| ${many.join(' | ')} |\n|${'---|'.repeat(6)}\n| 1 | ${Array(5).fill(cell).join(' | ')} |\n| 2 | see earlier Fix 2 | ${Array(4).fill(cell).join(' | ')} |`

test('locate: a ref in body row 2 of a grid table', async ($, on) => {
  expect(await found(await reply($, on, `${head}| 1 | a |\n| 2 | see earlier Fix 2 |`))).toEqual(exact(5, 26, 7))
})

test('locate: a ref in a stacked table', async ($, on) => {
  expect(await found(await reply($, on, stacked))).toEqual(exact(9, 26, 14))
})

const button = { type: 'Button', props: { key: 'ref:x', label: 'Fix 2', plain: true } }
const column = (...children: unknown[]) => ({ type: 'Box', props: { flexDirection: 'column' }, children })

test('locate: an engine node before the ref is unknown and fuzzy', () => {
  expect(locate(column({ type: 'engine' }, button), 'ref:x', COLS)).toEqual(exact(0, 2, 1, { fuzzyAbove: true, unknown: true }))
})

test('locate: a wrapped Text after the ref is fuzzy below', () => {
  expect(locate(column(button, { type: 'Text', children: ['aaaa bbbb'] }), 'ref:x', 5)).toEqual(exact(0, 2, 3, { fuzzyBelow: true }))
})

test('locate: a key not in the tree has no line, and a fuzzy count sets both flags', () => {
  const tree = column({ type: 'Markdown', props: { text: 'a' } }, button)
  expect(locate(tree, 'ref:none', COLS)).toEqual({ height: 2, line: undefined, fuzzyAbove: true, fuzzyBelow: true, unknown: false })
})

test('locate: an empty root takes no lines', () => {
  for (const tree of [null, false, undefined]) expect(locate(tree, 'ref:x', COLS)).toEqual({ height: 0, line: undefined, fuzzyAbove: false, fuzzyBelow: false, unknown: false })
})

test('locate: an array root counts as a column', () => {
  expect(locate([{ type: 'Text', children: ['a'] }, button], 'ref:x', COLS)).toEqual(exact(1, 2, 2))
})

test('locate: a fixed height keeps the doubt above the ref', () => {
  const tree = { type: 'Box', props: { flexDirection: 'column', height: 4 }, children: [{ type: 'Markdown', props: { text: 'a' } }, button] }
  expect(locate(tree, 'ref:x', COLS)).toEqual(exact(1, 2, 4, { fuzzyAbove: true }))
})

test('locate: the middle column counts margins, borders and neighbours in a row', () => {
  const line = (props: object, ...children: unknown[]) => ({ type: 'Box', props, children })
  const ref = line({ marginLeft: 2 }, { type: 'Text', children: ['ten cells '] }, button)
  expect(locate(ref, 'ref:x', COLS).mid).toBe(14)
  expect(locate(line({ flexDirection: 'column', borderStyle: 'round', paddingLeft: 1 }, 'a wide line above', ref), 'ref:x', COLS).mid).toBe(16)
  expect(locate(line({}, line({ width: 20 }, 'cell'), ref), 'ref:x', COLS).mid).toBe(34)
})

const S = (from: number, count: number, top: number) => ({ from, count, top })

test('layCard: under the ref, above it, else grows', () => {
  expect(layCard([20], 0, 3, 5)).toEqual({ slices: [S(0, 5, 4)], grow: 0 })
  expect(layCard([6, 2, 9, 3], 0, 3, 5)).toEqual({ slices: [S(0, 2, 4), S(2, 2, 0), S(4, 1, 0), undefined], grow: 0 })
  expect(layCard([6, 0, 9], 0, 3, 5)).toEqual({ slices: [S(0, 2, 4), undefined, S(2, 3, 0)], grow: 0 })
  expect(layCard([4, 3, 3], 2, 1, 5)).toEqual({ slices: [S(0, 1, 3), S(1, 3, 0), S(4, 1, 0)], grow: 0 })
  expect(layCard([5], 0, 2, 6)).toEqual({ slices: [S(0, 6, 3)], grow: 4 })
  expect(layCard([3, 2, 0], 0, 1, 6)).toEqual({ slices: [S(0, 1, 2), S(1, 5, 0), undefined], grow: 3 })
})

test('layCard: grows when a row above has an unknown height', () => {
  expect(layCard([undefined, 4, 2], 1, 3, 6)).toEqual({ slices: [undefined, undefined, S(0, 6, 0)], grow: 4 })
  expect(layCard([undefined, 9, 2], 1, 7, 6)).toEqual({ slices: [undefined, S(0, 6, 1), undefined], grow: 0 })
})

test('sliceShows: only a slice with a line in the window counts', () => {
  const on = (first: number, last: number) => ({ first, last, of: 20 })
  expect(sliceShows(S(0, 4, 5), on(0, 5), 0)).toBe(true)
  expect(sliceShows(S(0, 4, 5), on(8, 19), 0)).toBe(true)
  expect(sliceShows(S(0, 4, 5), on(0, 4), 0)).toBe(false)
  expect(sliceShows(S(0, 4, 5), on(9, 19), 0)).toBe(false)
  expect(sliceShows(S(0, 4, 5), on(9, 19), 1)).toBe(true)
  expect(sliceShows(S(0, 4, 5), null, 0)).toBe(false)
  expect(sliceShows(undefined, on(0, 19), 0)).toBe(false)
  // A surface that does not report its window counts as showing it.
  expect(sliceShows(S(0, 4, 5), undefined, 0)).toBe(true)
})

test('layCard: an unknown height blocks only when the card reaches it', () => {
  expect(layCard([6, undefined], 0, 3, 5)).toBeUndefined()
  expect(layCard([9, undefined], 0, 3, 5)).toEqual({ slices: [S(0, 5, 4), undefined], grow: 0 })
})

test('settle: the measured height moves the line only when the doubt is above it', () => {
  const at = (o: Partial<Located>) => ({ height: 9, line: 5, fuzzyAbove: false, fuzzyBelow: false, unknown: false, ...o })
  expect(settle(at({ fuzzyAbove: true }), 10)).toEqual({ height: 10, line: 6 })
  expect(settle(at({ fuzzyBelow: true }), 10)).toEqual({ height: 10, line: 5 })
  expect(settle(at({ fuzzyAbove: true, fuzzyBelow: true }), 10)).toEqual({ height: 10, line: 5 })
  expect(settle(at({ fuzzyAbove: true }))).toEqual({ height: 9, line: 5 })
  expect(settle(at({ unknown: true, fuzzyBelow: true }))).toBeUndefined()
})

const hitOf = (head: string[], body: string[][], js = [0]) => ({ table: { name: 'Fixes', heading: 'Fixes', cells: body.map(r => r[0]!), head, body }, js })
const text = (spans: { text: string }[]) => spans.map(s => s.text).join('')

test('cardText: a 2-cell row is as wide as its longest line, at least 24', () => {
  const short = cardText(hitOf(['#', 'fix'], [['2', 'x']]), '22:37', true, 84)
  expect({ width: short.width, time: short.time, jump: short.jump, title: text(short.title) }).toEqual({ width: 31, time: '22:37', jump: true, title: 'Fixes' })
  expect(short.body.map(text)).toEqual(['#: 2', 'fix: x'])
  expect(short.body[0]![0]!.bold).toBe(true)
  expect(cardText(hitOf(['#', 'fix'], [['2', 'x']]), undefined, false, 84).width).toBe(24)
  expect(cardText(hitOf(['#', 'fix'], [['2', 'Retry the PUT once on timeout']]), undefined, false, 84).width).toBe(38)
})

test('cardText: a long cell is cut to columns - 6 with …', () => {
  const card = cardText(hitOf(['#', 'fix'], [['2', 'y'.repeat(200)]]), undefined, false, 60)
  expect(card.width).toBe(54)
  expect(cells(text(card.body[1]!))).toBe(50)
  expect(text(card.body[1]!).endsWith('…')).toBe(true)
})

test('cardText: a wrapped long cell keeps the card width and hangs 2 cells in', () => {
  const words = Array.from({ length: 20 }, (_, n) => `word${n}`).join(' ')
  const hit = hitOf(['#', 'fix'], [['2', words]])
  const [shut, open] = [false, true].map(w => cardText(hit, undefined, false, 60, w))
  expect([shut!.cut, open!.cut, open!.width]).toEqual([true, true, shut!.width])
  const lines = open!.body.map(text)
  expect(lines[0]).toBe('#: 2')
  expect(lines[1]).toMatch(/^fix: word0 /)
  expect(lines.length).toBeGreaterThan(3)
  for (const l of lines.slice(2)) expect(l).toMatch(/^ {2}\S/)
  for (const l of lines) expect(cells(l)).toBeLessThanOrEqual(50)
  expect(lines.slice(1).map(l => l.trim()).join(' ')).toBe(`fix: ${words}`)
  expect(cardText(hitOf(['#', 'fix'], [['2', 'x']]), undefined, false, 60, true).cut).toBe(false)
})

test('layCard: a card that fits below when cut stays there wrapped, and the row grows', () => {
  expect(layCard([20], 0, 15, 4)).toEqual({ slices: [{ from: 0, count: 4, top: 16 }], grow: 0 })
  expect(layCard([20], 0, 15, 7, 4)).toEqual({ slices: [{ from: 0, count: 7, top: 16 }], grow: 3 })
  // Cut, it had no room below, so it stands above.
  expect(layCard([20], 0, 15, 7, 5)).toEqual({ slices: [{ from: 0, count: 7, top: 8 }], grow: 0 })
})

test('cardText: a line that fits stays whole when another wraps', () => {
  const fits = `${'a'.repeat(22)} ${'b'.repeat(22)}`
  const card = cardText(hitOf(['fix', 'why'], [[fits, 'y'.repeat(80)]]), undefined, false, 60, true)
  expect(text(card.body[0]!)).toBe(`fix: ${fits}`)
})

test('cardText: wrapped lines count toward the 12', () => {
  const card = cardText(hitOf(['#', 'fix'], [['2', 'y'.repeat(2000)]]), undefined, false, 60, true)
  expect(card.body).toHaveLength(12)
  expect(text(card.body[11]!)).toMatch(/^… \d+ more lines$/)
})

test('cardText: a 5-row range of 3 cells gives 11 lines and a count of the rest', () => {
  const rows = [1, 2, 3, 4, 5].map(n => [String(n), `a${n}`, `b${n}`])
  const card = cardText(hitOf(['#', 'fix', 'file'], rows, [0, 1, 2, 3, 4]), undefined, false, 84)
  expect(card.body).toHaveLength(12)
  expect(text(card.body[11]!)).toBe('… 4 more lines')
  expect(card.body[11]![0]!.muted).toBe(true)
  expect(text(card.body[10]!)).toBe('fix: a4')
})

test('cardText: wide characters are measured by cells', () => {
  const card = cardText(hitOf(['#', 'fix'], [['2', '日本語'.repeat(30)]]), undefined, false, 40)
  for (const line of card.body) expect(cells(text(line))).toBeLessThanOrEqual(card.width - 4)
  expect(cells(text(card.body[1]!))).toBeGreaterThanOrEqual(card.width - 5)
})

test('cardText: the heading is cut to 8 cells, then the time goes, then the jump', () => {
  const hit = { table: { name: 'Fixes', heading: 'Decision 1 — retry on flaky wifi', cells: ['A'], head: ['#'], body: [['A']] }, js: [0] }
  const at = (columns: number) => {
    const c = cardText(hit, '17:14', true, columns)
    return [text(c.title), c.time, c.jump]
  }
  expect(at(46)).toEqual(['Decision 1 — …', '17:14', true])
  expect(at(38)).toEqual(['Decision 1 — …', undefined, true])
  expect(at(24)).toEqual(['Decision…', undefined, false])
})
