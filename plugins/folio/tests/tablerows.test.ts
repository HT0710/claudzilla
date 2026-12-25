import { expect, test } from 'claude-code/testing'

import { type Cut, cutTables, rowKey, sectionIdOf, tableGrid } from '../hooks/tablerows'

const table = (cells: string[], head = '| # | what |') => [head, '|---|---|', ...cells.map(c => `| ${c} | x |`)].join('\n')
const show = (cuts: Cut[]) => cuts.map(c => ('text' in c ? c.text : `body ${c.body}`))

test('cutTables: a ref table cuts the text, one piece per body row, then the rest', () => {
  expect(show(cutTables(`## Fixes\n\nintro\n\n${table(['1', '2'])}\n\nafter`, 80))).toEqual(['## Fixes\n\nintro', 'body 0', 'body 1', 'after'])
})
test('cutTables: two ref tables in one section', () => {
  expect(show(cutTables(`## A\n\n${table(['1'])}\n\nbetween\n\n${table(['B'])}\n\nafter`, 80))).toEqual(['## A', 'body 0', 'between', 'body 0', 'after'])
})
test('cutTables: a bold # column splits, a non-ref first column stays text', () => {
  expect(show(cutTables(`## A\n\n| **#** | what |\n|---|---|\n| **1** | a |\n\nafter`, 80))).toEqual(['## A', 'body 0', 'after'])
  const plain = `## A\n\n| name | what |\n|---|---|\n| Foo | x |\n\nafter`
  expect(show(cutTables(plain, 80))).toEqual([plain])
})
test('cutTables: 41 body rows stay text, 40 split', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => String((i % 9) + 1))
  expect(show(cutTables(`## A\n\n${table(rows(41))}\n\nafter`, 80))).toHaveLength(1)
  expect(show(cutTables(`## A\n\n${table(rows(40))}\n\nafter`, 80))).toHaveLength(42)
})
test('cutTables: a table that draws stacked at the room stays text', () => {
  const wide = `| # | what |\n|---|---|\n| 1 | ${'word '.repeat(40)} |`
  expect(tableGrid(wide, 16).asGrid).toBe(false)
  expect(show(cutTables(`## A\n\n${wide}\n\nafter`, 20))).toHaveLength(1)
})
test('cutTables: a table still streaming at the end of the text stays text', () => {
  const section = `## A\n\n${table(['1'])}`
  expect(show(cutTables(section, 80))).toEqual([section])
})
// The end lines sit in cut.end, outside the section text, so `complete` stands for them here.
test('cutTables: a table at a section end with end lines after it splits when complete', () => {
  const section = `## A\n\n${table(['1'])}`
  expect(show(cutTables(section, 80, true))).toEqual(['## A', 'body 0'])
})
// The draw splits off only a table whose header line starts with `|`, so a cut one would draw it all once per row.
test('cutTables: a table the draw keeps as text stays uncut', () => {
  const indented = `## A\n\n- item\n\n  ${table(['1', '2']).replace(/\n/g, '\n  ')}\n\nafter`
  const bare = `## A\n\n# | what\n---|---\n1 | x\n2 | x\n\nafter`
  const barehead = `## A\n\n# | what |\n|---|---|\n| 1 | x |\n\nafter`
  for (const section of [indented, bare, barehead]) expect(show(cutTables(section, 80))).toEqual([section])
})
test('cutTables: a fenced table stays text', () => {
  const section = `## A\n\n\`\`\`\n${table(['1'])}\n\`\`\`\n\nafter`
  expect(show(cutTables(section, 80))).toEqual([section])
})
test('cutTables: every body piece of one table carries the same table text', () => {
  const tables = cutTables(`## A\n\n${table(['1', '2'])}\n\nafter`, 80).flatMap(c => ('table' in c ? [c.table] : []))
  expect(tables).toHaveLength(2)
  expect(tables[0]).toBe(tables[1])
})
test('rowKey and sectionIdOf map each row id to its reply and section', () => {
  expect(rowKey('k-s2')).toBe('k')
  expect(rowKey('k-s2t3')).toBe('k')
  expect(rowKey('k-s2r1')).toBe('k')
  expect(rowKey('k-e')).toBe('k')
  expect(sectionIdOf('k-s2t3')).toBe('k-s2')
  expect(sectionIdOf('k-s2r1')).toBe('k-s2')
  expect(sectionIdOf('k-s12')).toBe('k-s12')
})
test('cutTables: offsets locate each piece in the section', () => {
  const section = `## A\n\nintro\n\n${table(['1'])}\n\nafter`
  const cuts = cutTables(section, 80)
  const t = cuts.find(c => 'table' in c)!
  expect(section.slice(t.at, t.end)).toBe(table(['1']))
  expect(section.slice(cuts[cuts.length - 1]!.at).trim()).toBe('after')
})
test('cutTables: a line that opens with inline code opens no fence', () => {
  const lead = '## A\n\n```a``` is code'
  expect(show(cutTables(`${lead}\n\n${table(['1'])}\n\nafter`, 80))).toEqual([lead, 'body 0', 'after'])
})
test('cutTables: an emoji table stays text and the next one splits, while a CJK table splits', () => {
  const emoji = `## A\n\n| # | what |\n|---|---|\n| 1 | ok 😀 |\n| 2 | x |`
  expect(show(cutTables(`${emoji}\n\n${table(['1'])}\n\nafter`, 80))).toEqual([emoji, 'body 0', 'after'])
  const cjk = `## A\n\n| # | what |\n|---|---|\n| 1 | 日本 |\n| 2 | x |`
  expect(show(cutTables(`${cjk}\n\n${table(['1'])}\n\nafter`, 80))).toEqual(['## A', 'body 0', 'body 1', 'body 0', 'after'])
})
