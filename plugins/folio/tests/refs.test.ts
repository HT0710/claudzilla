import { expect, test } from 'claude-code/testing'

import { findRefs, linkRefs, resolveRef, tablesOf } from '../hooks/refs'

const t = (name: string, cells: string[], row: string) => ({ name, cells, row })

test('findRefs: word and pick refs by number 1 to 99, no lone letters', () => {
  expect(findRefs('Fix 2, Group 2 and 1B. Fix 100 fix 2 A and B')).toEqual([
    { text: 'Fix 2', word: 'Fix', cell: '2' },
    { text: 'Group 2', word: 'Group', cell: '2' },
    { text: '1B', word: 'Decision 1', cell: 'B' },
  ])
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
