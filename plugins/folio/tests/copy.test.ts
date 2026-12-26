import { expect, test, type TestBody } from 'claude-code/testing'

import { mdRows } from '../hooks/markdown'
import { cells } from '../hooks/prompt'
import { cleanSelection, forgetLines, quoteFill, setLines } from '../hooks/quote'

const ends = (md: string, width: number, prose?: typeof cells) => mdRows(md, width, {}, undefined, prose).map(r => ('spans' in r ? r.end : 'card'))

test('a word-gap wrap ends wrap, the last row has no end', () => {
  expect(ends('alpha beta gamma', 9)).toEqual(['wrap', 'wrap', undefined])
})

test('a word wider than the row ends cut', () => {
  expect(ends('abcdefghij', 4)).toEqual(['cut', 'cut', undefined])
})

test('a hard break ends break', () => {
  expect(ends('one  \ntwo', 40)).toEqual(['break', undefined])
})

test('a CJK word cut by cells ends cut and keeps its text', () => {
  const text = (md: string) => mdRows(md, 6, {}, undefined, cells).map(r => ('spans' in r ? r.spans.map(s => s.text).join('') : ''))
  expect(text('中文字符串测试')).toEqual(['中文字', '符串测', '试'])
  expect(ends('中文字符串测试', 6, cells)).toEqual(['cut', 'cut', undefined])
})

// What piecesOf records for a paragraph drawn at this width.
const screen = (md: string, width: number) =>
  mdRows(md, width, {}, undefined, cells).flatMap(r => ('spans' in r ? [{ text: r.spans.map(s => s.text).join(''), end: r.end }] : []))

test('two screen lines of one paragraph join into one line', () => {
  forgetLines()
  setLines('r1', [{ text: 'alpha beta', end: 'wrap' }, { text: 'gamma' }])
  expect(cleanSelection('alpha beta\ngamma')).toBe('alpha beta gamma')
})

test('a cut line joins with no space', () => {
  forgetLines()
  setLines('r1', [{ text: 'https://example.com/a/very/', end: 'cut' }, { text: 'long/path' }])
  expect(cleanSelection('https://example.com/a/very/\nlong/path')).toBe('https://example.com/a/very/long/path')
})

test('a hard break keeps its line break', () => {
  forgetLines()
  setLines('r1', [{ text: 'one', end: 'break' }, { text: 'two' }])
  expect(cleanSelection('one\ntwo')).toBe('one\ntwo')
})

test('list item lines join, two items stay apart', () => {
  forgetLines()
  setLines('r1', [{ text: 'first wrapped', end: 'wrap' }, { text: 'more' }, { text: 'second' }])
  expect(cleanSelection('│ • first wrapped\n│   more\n│ • second')).toBe('- first wrapped more\n- second')
})

test('a lettered nested list marker joins its wrapped line', () => {
  forgetLines()
  setLines('r1', [{ text: 'first wrapped', end: 'wrap' }, { text: 'more' }])
  expect(cleanSelection('a. first wrapped\n   more')).toBe('a. first wrapped more')
})

test('a drag ending at the next row start still joins a cut last line', () => {
  forgetLines()
  setLines('r1', [{ text: 'first wrapped words', end: 'wrap' }, { text: 'second part' }])
  expect(cleanSelection('rapped words\nsecond\n')).toBe('rapped words second')
})

test('two adjacent paragraphs from mdRows join inside each, never across', () => {
  forgetLines()
  setLines('r1', [...screen('alpha beta gamma', 9), ...screen('delta epsilon', 9)])
  expect(cleanSelection('alpha\nbeta\ngamma\ndelta\nepsilon')).toBe('alpha beta gamma\ndelta epsilon')
})

test('a selection across two rows joins each row and keeps the break', () => {
  forgetLines()
  setLines('r1', [{ text: 'alpha beta', end: 'wrap' }, { text: 'gamma' }])
  setLines('r2', [{ text: 'delta epsilon', end: 'wrap' }, { text: 'zeta' }])
  expect(cleanSelection('alpha beta\ngamma\ndelta epsilon\nzeta')).toBe('alpha beta gamma\ndelta epsilon zeta')
})

test('a drag cut partway through the first and last line still joins', () => {
  forgetLines()
  setLines('r1', [{ text: 'first wrapped words', end: 'wrap' }, { text: 'second part' }])
  expect(cleanSelection('rapped words\nsecond')).toBe('rapped words second')
})

test('text with no record stays as lines', () => {
  forgetLines()
  expect(cleanSelection('x\ny')).toBe('x\ny')
})

test("a code card's lines never join, because nothing records them", () => {
  forgetLines()
  setLines('r1', screen('```\necho one\necho two\n```', 40))
  expect(cleanSelection('│ │ echo one   │\n│ │ echo two   │')).toBe('echo one\necho two')
})

test('rows without an end never join', () => {
  forgetLines()
  setLines('r1', [{ text: 'Mode │ Level' }, { text: 'a │ b' }])
  expect(cleanSelection('Mode │ Level\na │ b')).toBe('Mode │ Level\na │ b')
})

test('a redraw replaces the row\'s lines', () => {
  forgetLines()
  setLines('r1', [{ text: 'alpha beta', end: 'wrap' }, { text: 'gamma' }])
  setLines('r1', [{ text: 'alpha', end: 'wrap' }, { text: 'beta gamma' }])
  expect(cleanSelection('alpha beta\ngamma')).toBe('alpha beta\ngamma')
})

test('the newest 500 rows keep their joins', () => {
  forgetLines()
  for (let i = 0; i <= 500; i++) setLines(`r${i}`, [{ text: `a${i} x`, end: 'wrap' }, { text: `b${i}` }])
  expect(cleanSelection('a0 x\nb0')).toBe('a0 x\nb0')
  expect(cleanSelection('a500 x\nb500')).toBe('a500 x b500')
})

test('alt+q quotes a wrapped paragraph as one line', () => {
  forgetLines()
  setLines('r1', [{ text: 'alpha beta', end: 'wrap' }, { text: 'gamma' }])
  expect(quoteFill('', 'alpha beta\ngamma')).toBe('> alpha beta gamma\n\n')
})

test('a CJK paragraph wrapped by cells joins back with no space', () => {
  forgetLines()
  setLines('r1', screen('中文字符串测试', 6))
  expect(cleanSelection('中文字\n符串测\n试')).toBe('中文字符串测试')
})

test('the reply bullet before a paragraph line does not block its join', () => {
  forgetLines()
  setLines('r1', [{ text: 'alpha beta', end: 'wrap' }, { text: 'gamma' }])
  expect(cleanSelection('● alpha beta\ngamma')).toBe('● alpha beta gamma')
})

test('a blank selected row never joins', () => {
  forgetLines()
  setLines('r1', [{ text: 'alpha beta', end: 'wrap' }, { text: 'gamma' }])
  expect(cleanSelection('alpha beta\n')).toBe('alpha beta')
})

// The person's selection; a copy the host refuses carries the reason.
function host(on: Parameters<TestBody>[1], picked: string | undefined, copied = true) {
  const seen = { copies: [] as string[], toasts: [] as string[] }
  on('ui.selection', () => ({ value: picked === undefined ? undefined : { text: picked } }) as any)
  on('ui.copy', (_, e: any) => { seen.copies.push(e.text); return { value: copied ? { isCopied: true } : { isCopied: false, reason: 'no clipboard' } } as any })
  on('ui.toast', (_, e: any) => { seen.toasts.push(e.text); return { value: undefined } as any })
  return seen
}
const runCopy = ($: Parameters<TestBody>[0]) => $.command.run({ command: 'folio-copy' } as any)

test('/folio-copy copies the cleaned selection and says copied', async ($, on) => {
  forgetLines()
  const seen = host(on, '│ alpha beta\n│ gamma')
  await runCopy($)
  expect(seen.copies).toEqual(['alpha beta\ngamma'])
  expect(seen.toasts).toEqual(['folio: copied'])
})

test('/folio-copy with nothing selected copies nothing', async ($, on) => {
  forgetLines()
  const seen = host(on, undefined)
  await runCopy($)
  expect(seen.copies).toEqual([])
  expect(seen.toasts).toEqual(['folio: select chat text first'])
})

test('/folio-copy says why when the copy is refused', async ($, on) => {
  forgetLines()
  const seen = host(on, 'a', false)
  await runCopy($)
  expect(seen.toasts).toEqual(['folio: copy failed (no clipboard)'])
})

test('a bullet inside a card stays, as it is code', () => {
  forgetLines()
  expect(cleanSelection('│ • item\n│ ╭─ txt ───╮\n│ │ • keep   │\n│ │   ◦ too  │\n│ ╰─────────╯')).toBe('- item\n• keep\n  ◦ too')
})

test("a ref's peek marker is not copied, and its wrapped row still joins", () => {
  forgetLines()
  expect(cleanSelection('see ▸ Finding 2, ▾ 1B and Fixes 1, ▸ 2')).toBe('see Finding 2, 1B and Fixes 1, 2')
  expect(cleanSelection('go ▸ next')).toBe('go ▸ next')
  setLines('r1', [{ text: 'see ▸ Finding 2 and', end: 'wrap' }, { text: 'more' }])
  expect(cleanSelection('see ▾ Finding 2 and\nmore')).toBe('see Finding 2 and more')
  setLines('r1', [{ text: 'see Fixes 1,', end: 'wrap' }, { text: '▸ 2 and more' }])
  expect(cleanSelection('│ see Fixes 1,\n│ ▸ 2 and more')).toBe('see Fixes 1, 2 and more')
  forgetLines()
})
