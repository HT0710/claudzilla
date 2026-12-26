import { expect, test } from 'claude-code/testing'

import { findRefs, linkRefs, peekLines, refParts, resolveRef, tablesOf } from '../hooks/refs'

const t = (name: string, cells: string[], row: string) => ({ name, heading: name, cells, head: [] as string[], body: [] as string[][], row })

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
  expect(refParts('Findings 4, 5')).toEqual([{ text: 'Findings 4', word: 'Findings', cell: '4' }, ',', { text: ' 5', word: 'Findings', cell: '5', pad: [1, 0] }])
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
  expect(tablesOf('### Fixes\n\n| # | fix |\n|---|---|\n| **2** | x |')).toEqual([{ name: 'Fixes', heading: 'Fixes', cells: ['2'], head: ['#', 'fix'], body: [['**2**', 'x']] }])
  expect(tablesOf('### Fixes\n\n| n | fix |\n|---|---|\n| 2 | x |\n\n```\n### Ghost\n| # | a |\n|---|---|\n| 3 | x |\n```')).toEqual([{ name: 'Fixes', heading: 'Fixes', cells: ['2'], head: ['n', 'fix'], body: [['2', 'x']] }])
  expect(tablesOf('### Decision 1 — retry\n\n| **#** | **option** |\n|---|---|\n| **A** | no |\n| **B** | yes |')).toEqual([
    { name: 'Decision 1', heading: 'Decision 1 — retry', cells: ['A', 'B'], head: ['#', 'option'], body: [['**A**', 'no'], ['**B**', 'yes']] },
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
  expect(tablesOf('### **Fixes**\n\n| # | fix |\n|---|---|\n| 1 | x |')).toEqual([{ name: 'Fixes', heading: 'Fixes', cells: ['1'], head: ['#', 'fix'], body: [['1', 'x']] }])
})

test('refParts: earlier before a ref marks it and leaves the word plain', () => {
  expect(refParts('see earlier Fix 2 and Fix 2')).toEqual([
    'see ', 'earlier ', { text: 'Fix 2', word: 'Fix', cell: '2', earlier: true }, ' and ', { text: 'Fix 2', word: 'Fix', cell: '2' },
  ])
})
test('findRefs: Earlier before a pick ref', () => {
  expect(findRefs('Earlier 1B')).toEqual([{ text: '1B', word: 'Decision 1', cell: 'B', earlier: true }])
})
test('findRefs: earlier in a code span stays plain', () => {
  expect(findRefs('`earlier Fix 2`')).toEqual([])
})
test('refParts: earlier marks every number in a list', () => {
  expect(findRefs('earlier Findings 1 and 2')).toEqual([
    { text: 'Findings 1', word: 'Findings', cell: '1', earlier: true },
    { text: ' 2', word: 'Findings', cell: '2', pad: [1, 0], earlier: true },
  ])
})
test('refParts: earlier before a range keeps its end', () => {
  expect(findRefs('earlier Fixes 1–3')).toEqual([{ text: 'Fixes 1–3', word: 'Fixes', cell: '1', to: '3', earlier: true }])
})
test('resolveRef: an earlier ref skips its own reply', () => {
  const ref = { text: 'Fix 2', word: 'Fix', cell: '2', earlier: true as const }
  expect(resolveRef(ref, [[t('Fixes', ['2'], 'own')], [t('Fixes', ['2'], 'old')]])?.row).toBe('old')
})
test('resolveRef: an earlier ref with only its own reply gets nothing', () => {
  const ref = { text: 'Fix 2', word: 'Fix', cell: '2', earlier: true as const }
  expect(resolveRef(ref, [[t('Fixes', ['2'], 'own')]])).toBeUndefined()
})

test('tablesOf: keeps the header and every body row', () => {
  expect(tablesOf('### Fixes\n\n| **#** | fix |\n|---|---|\n| **1** | a `x` |\n| 2 | b |')).toEqual([
    { name: 'Fixes', heading: 'Fixes', cells: ['1', '2'], head: ['#', 'fix'], body: [['**1**', 'a `x`'], ['2', 'b']] },
  ])
})
test('tablesOf keeps the full heading beside the short name', () => {
  expect(tablesOf('### **Decision 1 — retry on flaky wifi**\n\n| # | option |\n|---|---|\n| A | no |')[0]).toMatchObject({ name: 'Decision 1', heading: 'Decision 1 — retry on flaky wifi' })
})
test('tablesOf keeps an escaped pipe inside its cell', () => {
  expect(tablesOf('### Fixes\n\n| # | fix |\n|---|---|\n| 1 | a \\| b |')[0]?.body).toEqual([['1', 'a \\| b']])
})
test('tablesOf keeps a trailing escaped pipe in its cell', () => {
  expect(tablesOf('### Fixes\n\n| # | fix |\n|---|---|\n| 1 | a \\|')[0]?.body).toEqual([['1', 'a \\|']])
})

test('peekLines: one markdown line per cell, labelled by its header', () => {
  expect(peekLines({ head: ['#', 'what'], body: [['2', 'a `x`']] }, 0)).toEqual(['**#:** 2', '**what:** a `x`'])
  expect(peekLines({ head: ['#', 'what'], body: [['2', 'a \\| b']] }, 0)).toEqual(['**#:** 2', '**what:** a | b'])
})

test('tablesOf keeps a star in a body cell', () => {
  expect(tablesOf('### Fixes\n\n| # | file |\n|---|---|\n| 1 | `tests/*.sh` |')[0]).toMatchObject({ cells: ['1'], body: [['1', '`tests/*.sh`']] })
})

test('tablesOf, resolveRef: a second table under one heading keeps the first one’s rows', () => {
  const two = tablesOf('### Fixes\n\n| # | a |\n|---|---|\n| 1 | x |\n| 2 | y |\n\ntext\n\n| # | b |\n|---|---|\n| 7 | z |')
  expect(resolveRef(findRefs('Fix 2')[0]!, [two])?.head).toEqual(['#', 'a'])
  expect(resolveRef(findRefs('Fix 7')[0]!, [two])?.head).toEqual(['#', 'b'])
  // The newest heading of that name still decides.
  const again = tablesOf('### Fixes\n\n| # | a |\n|---|---|\n| 2 | y |\n\n### Notes\n\nn\n\n### Fixes\n\n| # | b |\n|---|---|\n| 1 | z |')
  expect(resolveRef(findRefs('Fix 2')[0]!, [again])).toBeUndefined()
})

test('refParts: a NUL never throws and never becomes a ref', () => {
  expect(refParts('a\0b Fix 2').map(p => (typeof p === 'string' ? p : p.text)).join('')).toBe('ab Fix 2')
  expect(findRefs('a\0b Fix 2').length).toBe(1)
})

test('tablesOf: a line that opens with inline code opens no fence', () => {
  expect(tablesOf('```a``` is code\n\n### Fixes\n\n| # | a |\n|---|---|\n| 1 | x |').length).toBe(1)
  expect(tablesOf('~~~ a`b\n### Fixes\n| # | a |\n|---|---|\n| 1 | x |\n~~~').length).toBe(0)
})

test('refParts: an emoji after a listed number stays whole', () => {
  expect(refParts('Fixes 1, 2😀 done').at(-1)).toBe('😀 done')
})

test('tablesOf: a heading of any other level ends the section above it', () => {
  const table = '| # | a |\n|---|---|\n| 1 | x |'
  expect(tablesOf(`### Findings\n\n${table}\n\n#### Other\n\n${table}`).map(t => t.name)).toEqual(['Findings'])
  expect(tablesOf(`### Fixes\n\ntext\n\n# Appendix\n\n${table}`)).toEqual([])
})

test('findRefs: a comma after a singular word starts no list', () => {
  expect(findRefs('After Fix 1, 2 files changed').map(r => r.cell)).toEqual(['1'])
  expect(findRefs('Fix 1 and 2, or Fix 3, and 4').map(r => r.cell)).toEqual(['1', '2', '3', '4'])
  expect(findRefs('Fix 1, 2 and 3').map(r => r.cell)).toEqual(['1', '2', '3'])
  expect(findRefs('Fix 1 and 2, 3 files changed').map(r => r.cell)).toEqual(['1', '2'])
})
