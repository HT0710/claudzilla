import { expect, test } from 'claude-code/testing'

import { findRefs, linkRefs, refParts, resolveRef, tablesOf } from '../hooks/refs'

const t = (name: string, cells: string[], row: string) => ({ name, cells, row })

test('findRefs: word and pick refs by number 1 to 99, no lone letters', () => {
  expect(findRefs('Fix 2, Group 2 and 1B. Fix 100 fix 2 A and B')).toEqual([
    { text: 'Fix 2', word: 'Fix', cell: '2' },
    { text: 'Group 2', word: 'Group', cell: '2' },
    { text: '1B', word: 'Decision 1', cell: 'B' },
  ])
})

test('refParts: each number listed after a word ref is its own ref, with the character on each side', () => {
  expect(refParts('Findings 1, 6 and 7 fail. Fixes 2, 3, and 5.')).toEqual([
    { text: 'Findings 1', word: 'Findings', cell: '1' },
    ',',
    { text: ' 6 ', word: 'Findings', cell: '6', pad: [1, 1] },
    'and',
    { text: ' 7 ', word: 'Findings', cell: '7', pad: [1, 1] },
    'fail. ',
    { text: 'Fixes 2', word: 'Fixes', cell: '2' },
    ',',
    { text: ' 3,', word: 'Fixes', cell: '3', pad: [1, 1] },
    ' and',
    { text: ' 5.', word: 'Fixes', cell: '5', pad: [1, 1] },
  ])
  expect(refParts('Finding 4, 5')).toEqual([{ text: 'Finding 4', word: 'Finding', cell: '4' }, ',', { text: ' 5', word: 'Finding', cell: '5', pad: [1, 0] }])
  expect(refParts('Fix 2 and 1B, 3 items')).toEqual([{ text: 'Fix 2', word: 'Fix', cell: '2' }, ' and ', { text: '1B', word: 'Decision 1', cell: 'B' }, ', 3 items'])
})

test('refParts: a range names its first and last cell, alone or listed', () => {
  expect(findRefs('Fixes 1–3 and Findings 2, 4-6.')).toEqual([
    { text: 'Fixes 1–3', word: 'Fixes', cell: '1', to: '3' },
    { text: 'Findings 2', word: 'Findings', cell: '2' },
    { text: ' 4-6.', word: 'Findings', cell: '4', to: '6', pad: [1, 1] },
  ])
  expect(findRefs('Fix 2-step')).toEqual([{ text: 'Fix 2', word: 'Fix', cell: '2' }])
})

test('linkRefs: a listed number links only its digits', () => {
  expect(linkRefs('Fixes 1, 2.', r => `x:${r.cell}`)).toBe('[Fixes 1](x:1), [2](x:2).')
})

test('findRefs: code spans, fences, links and URLs stay plain', () => {
  expect(findRefs('`Fix 2` [Fix 2](file:///a) https://x/Fix 2\n\n```\n1B\n```')).toEqual([])
})

test('tablesOf: tables under their heading, # column or not; fenced tables skipped', () => {
  expect(tablesOf('### Fixes\n\n| # | fix |\n|---|---|\n| **2** | x |')).toEqual([{ name: 'Fixes', cells: ['2'] }])
  expect(tablesOf('### Fixes\n\n| n | fix |\n|---|---|\n| 2 | x |\n\n```\n### Ghost\n| # | a |\n|---|---|\n| 3 | x |\n```')).toEqual([{ name: 'Fixes', cells: ['2'] }])
  expect(tablesOf('### Decision 1 — retry\n\n| **#** | **option** |\n|---|---|\n| **A** | no |\n| **B** | yes |')).toEqual([
    { name: 'Decision 1', cells: ['A', 'B'] },
  ])
})

test('resolveRef: plural, group, pick; missing row or table gets nothing', () => {
  expect(resolveRef({ text: 'Fix 2', word: 'Fix', cell: '2' }, [[t('Fixes', ['1', '2'], 's2')]])?.row).toBe('s2')
  expect(resolveRef({ text: 'Finding 2', word: 'Finding', cell: '2' }, [[t('Findings', ['2'], 'f')]])?.row).toBe('f')
  expect(resolveRef({ text: 'Group 2', word: 'Group', cell: '2' }, [[t('Overview', ['2'], 'o')]])?.row).toBe('o')
  expect(resolveRef({ text: '1B', word: 'Decision 1', cell: 'B' }, [[t('Decision 1', ['A', 'B'], 'd')]])?.row).toBe('d')
  expect(resolveRef({ text: 'Fix 9', word: 'Fix', cell: '9' }, [[t('Fixes', ['1', '2'], 's2')]])).toBeUndefined()
  expect(resolveRef({ text: 'Fix 2', word: 'Fix', cell: '2' }, [[t('Findings', ['2'], 'f')]])).toBeUndefined()
})

test('resolveRef: own reply first, then earlier replies newest first', () => {
  const ref = { text: 'Fix 2', word: 'Fix', cell: '2' }
  expect(resolveRef(ref, [[t('Fixes', ['2'], 'own')], [t('Fixes', ['2'], 'old')]])?.row).toBe('own')
  expect(resolveRef(ref, [[t('Findings', ['2'], 'own')], [t('Fixes', ['2'], 'newer')], [t('Fixes', ['2'], 'older')]])?.row).toBe('newer')
})

test('resolveRef: the newest same-name table decides, with no fallback to an older one', () => {
  const ref = { text: 'Fix 2', word: 'Fix', cell: '2' }
  expect(resolveRef(ref, [[t('Fixes', ['2'], 'first'), t('Fixes', ['1'], 'second')]])).toBeUndefined()
  expect(resolveRef(ref, [[t('Fixes', ['1'], 'first'), t('Fixes', ['2'], 'second')]])?.row).toBe('second')
})

test('resolveRef: a newer reply with the name and no such row blocks an older row', () => {
  const r4 = [t('Fixes', ['1', '2'], 'r4')]
  const r2 = [t('Fixes', ['1', '2', '3', '4', '5'], 'r2')]
  expect(resolveRef({ text: 'Fix 4', word: 'Fix', cell: '4' }, [[], r4, r2])).toBeUndefined()
  expect(resolveRef({ text: 'Fix 2', word: 'Fix', cell: '2' }, [[], r4, r2])?.row).toBe('r4')
})

test('linkRefs: links the refs the callback answers, not code', () => {
  const href = (ref: { text: string }) => (ref.text === 'Fix 2' ? 'file:///x' : undefined)
  expect(linkRefs('see Fix 2 and Fix 9 `Fix 2`', href)).toBe('see [Fix 2](file:///x) and Fix 9 `Fix 2`')
})

test('tablesOf: an unnamed heading ends the earlier name', () => {
  expect(tablesOf('## Findings\n\n### 2 things\n\n| # | fix |\n|---|---|\n| 2 | x |')).toEqual([])
})

test('tablesOf: a bold heading names its table', () => {
  expect(tablesOf('### **Fixes**\n\n| # | fix |\n|---|---|\n| 1 | x |')).toEqual([{ name: 'Fixes', cells: ['1'] }])
})
