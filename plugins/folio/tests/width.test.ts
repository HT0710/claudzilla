import { expect, test } from 'claude-code/testing'

import { mdRows } from '../hooks/markdown'
import { cells } from '../hooks/prompt'

// The text of each row of a paragraph.
const lines = (md: string, width: number) => mdRows(md, width, {}, undefined, cells).map(r => ('spans' in r ? r.spans.map(s => s.text).join('') : r.code))

test('folio cells counts CJK and a one-unit wide emoji as two cells', () => {
  expect(cells('a中✅')).toBe(5)
})

test('a CJK paragraph wraps so every row fits the width in cells', () => {
  const md = '中文字符串测试'.repeat(3)
  expect(lines(md, 10).every(r => cells(r) <= 10)).toBe(true)
  expect(lines(md, 10).join('')).toBe(md)
})

test('a one-unit wide emoji paragraph wraps by cells: three ✅ a row at width six', () => {
  expect(lines('✅'.repeat(7), 6)).toHaveLength(3)
})

test('an odd remainder flushes instead of looping', () => {
  expect(lines('中中中', 3)).toEqual(['中', '中', '中'])
})

test('a character wider than the row still draws, one a row', () => {
  expect(lines('中中', 1)).toEqual(['中', '中'])
})
