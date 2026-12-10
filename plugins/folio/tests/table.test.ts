import { expect, test } from 'claude-code/testing'

import { split } from '../hooks/register'
import { alignNumeric } from '../hooks/table'

test('a numeric column aligns right, a placeholder included', () => {
  expect(alignNumeric('| # | n |\n|---|---|\n| **1** | 12 |\n| **2** | — |'))
    .toBe('| # | n |\n|---:|---:|\n| **1** | 12 |\n| **2** | — |')
})

test('a column with a word stays left, and a header number does not count', () => {
  expect(alignNumeric('| 2026 | w |\n|---|---|\n| x | 3 |')).toBe('| 2026 | w |\n|---|---:|\n| x | 3 |')
})

test('a column with no number stays left, and a column marked :--- stays left', () => {
  expect(alignNumeric('| n |\n|---|\n| — |\n| - |')).toBe('| n |\n|---|\n| — |\n| - |')
  expect(alignNumeric('| n | m |\n|:---|---|\n| 12 | 3 |')).toBe('| n | m |\n|:---|---:|\n| 12 | 3 |')
})

test('signs, currency, separators, units and a space before a unit count as numbers', () => {
  expect(alignNumeric('| v |\n|---|\n| ~1,200 |\n| +3.5% |\n| $4k |\n| -2 |\n| 12ms |\n| 1.5x |\n| 3 min |'))
    .toBe('| v |\n|---:|\n| ~1,200 |\n| +3.5% |\n| $4k |\n| -2 |\n| 12ms |\n| 1.5x |\n| 3 min |')
})

test('an escaped pipe is one cell', () => {
  expect(alignNumeric('| k | n |\n|---|---|\n| x \\| y | 3 |')).toBe('| k | n |\n|---|---:|\n| x \\| y | 3 |')
})

test('a top-level table is a table part', () => {
  expect(split('Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |')).toEqual([
    { text: 'Intro' }, { table: '| a | b |\n|---|---|\n| 1 | 2 |' }])
})

test('a table inside a fence stays code', () => {
  expect(split('```md\n| a |\n|---|\n```')).toEqual([{ code: { lang: 'md', body: '| a |\n|---|' } }])
})

test('an indented or quoted table stays text', () => {
  expect(split('- item\n\n  | a |\n  |---|\n  | 1 |')).toEqual([{ text: '- item\n\n  | a |\n  |---|\n  | 1 |' }])
  expect(split('> | a |\n> |---|\n> | 1 |')).toEqual([{ text: '> | a |\n> |---|\n> | 1 |' }])
})

test('a table with a CJK character, ✅, 🚀 or ❤️ stays text', () => {
  for (const t of ['| 中文 | b |\n|---|---|\n| 1 | 2 |', '| ✅ | b |\n|---|---|\n| 1 | 2 |', '| 🚀 | b |\n|---|---|\n| 1 | 2 |', '| ❤️ | b |\n|---|---|\n| 1 | 2 |'])
    expect(split(t)).toEqual([{ text: t }])
})

test('a table with ✓ or ✗ is a table part', () => {
  expect(split('| ✓ | b |\n|---|---|\n| ✗ | 2 |')).toEqual([{ table: '| ✓ | b |\n|---|---|\n| ✗ | 2 |' }])
})

test('a table is a table part once its delimiter line exists, partial last row included', () => {
  expect(split('| a | b |')).toEqual([{ text: '| a | b |' }])
  expect(split('| a | b |\n|---|---|')).toEqual([{ table: '| a | b |\n|---|---|' }])
  expect(split('| a | b |\n|---|---|\n| 1 | 2')).toEqual([{ table: '| a | b |\n|---|---|\n| 1 | 2' }])
})

test('a text line right under a table, with no blank line, is text', () => {
  expect(split('| a |\n|---|\n| 1 |\nafter')).toEqual([{ table: '| a |\n|---|\n| 1 |' }, { text: 'after' }])
})

test('a fence line right under a table ends it', () => {
  expect(split('| a |\n|---|\n| 1 |\n```ts | x\nlet a\n```')).toEqual([{ table: '| a |\n|---|\n| 1 |' }, { code: { lang: 'ts', body: 'let a' } }])
})
