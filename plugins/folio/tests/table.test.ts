import { expect, test } from 'claude-code/testing'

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
