import { expect, test } from 'claude-code/testing'

import { mdRows } from '../hooks/markdown'
import { cells } from '../hooks/prompt'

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
