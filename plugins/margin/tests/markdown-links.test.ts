import { expect, test } from 'claude-code/testing'

import { cellsOf } from '../hooks/explorer-layout'
import { linkCells, mdRows, rowCells } from '../hooks/markdown'

const rows = (md: string, width = 40) => mdRows(md, width, {}, cellsOf, cellsOf)
const links = (md: string, width = 40) => linkCells(rows(md, width), cellsOf)
const at = (md: string) => links(md).map(({ row, col, width }) => [row, col, width])

test('linkCells: one link gives its column after the leading space', () => {
  expect(at('see [docs](/a/b.md) now')).toEqual([[0, 5, 4]])
  expect(links('see [docs](/a/b.md) now')[0]!.span.file).toBe('/a/b.md')
})

test('linkCells: bold text before a link counts its cells', () => {
  expect(at('**big** [x](/y.md)')).toEqual([[0, 1 + 3 + 1, 1]])
})

test('linkCells: a quote shifts the column by two cells', () => {
  expect(at('> see [x](/y.md)')).toEqual([[0, 1 + 2 + 4, 1]])
})

test('linkCells: a link wrapped onto the next row gives one cell on each row', () => {
  const all = rows('- [alpha beta gamma](/y.md)', 14)
  const got = linkCells(all, cellsOf)
  expect(got.map(c => c.row)).toEqual([0, 1])
  expect(got.map(c => c.span.file)).toEqual(['/y.md', '/y.md'])
  const next = all[1] as { indent: number }
  expect(next.indent > 0).toBe(true)
  expect(got[1]!.col).toBe(1 + next.indent)
})

test('linkCells: a wide character before a link counts two cells', () => {
  expect(at('日本 [x](/y.md)')).toEqual([[0, 1 + 4 + 1, 1]])
})

test('linkCells: a web link gives href and no file', () => {
  const [c] = links('[x](https://a.io)')
  expect(c!.span.href).toBe('https://a.io')
  expect(c!.span.file).toBeUndefined()
})

test('linkCells: a link in a heading gives one cell at col 1', () => {
  expect(at('# [x](/y.md)')).toEqual([[0, 1, 1]])
})

test('linkCells: a link in a table cell counts the padded cells before it', () => {
  expect(at('| a | b |\n|---|---|\n| long | [x](/y.md) |')).toEqual([[2, 1 + 4 + 3, 1]])
})

test('linkCells: a rule row gives no cell', () => {
  const all = rows('a\n\n---\n\n| a | b |\n|---|---|\n| c | d |')
  const ruled = all.flatMap(r => ('line' in r && r.line ? [{ ...r, spans: r.spans.map(s => ({ ...s, file: '/y.md' })) }] : []))
  expect(ruled.length).toBe(2)
  expect(linkCells(ruled, cellsOf)).toEqual([])
})

test('rowCells: a code row is 0', () => {
  expect(rowCells(rows('```\nabc\n```')[1]!, cellsOf)).toBe(0)
})

test('rowCells: the drawn width of a row is its prefix plus its spans', () => {
  expect(rowCells(rows('> ab [x](/y.md)')[0]!, cellsOf)).toBe(1 + 2 + 4)
  expect(rowCells(rows('日本')[0]!, cellsOf)).toBe(1 + 4)
  // A rule draws one dash per character of its spans.
  expect(rowCells(rows('---', 10)[0]!, cellsOf)).toBe(1 + 10)
})
