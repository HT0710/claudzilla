import { expect, test } from 'claude-code/testing'

import { ICON } from '../hooks/kit'
import { cellsOf } from '../hooks/explorer-layout'
import { clock, disk, keyMatching, props, textOf, tree } from './explorer-helpers'
import { recordFs, recordWrites } from './notes-helpers'
import { FOLDER, mem, memoryPane } from './memory-helpers'

type Ui = Awaited<ReturnType<typeof memoryPane>>

const cardKeys = async (ui: Ui) => (await ui.findAll({})).map(n => n.key).filter((k): k is string => !!k && /^memory:card:[^:]+$/.test(k))
const cardRow = (text: string, i: number) => text.split('\n')[i]!
const until = async (ok: () => Promise<boolean>, ui: Ui) => {
  for (let i = 0; i < 40 && !(await ok()); i++) await ui.redraw()
}
const press = async (ui: Ui, key: string) => (await ui.press({ key }), await ui.redraw())
const find = async (ui: Ui, text: string) => {
  if (!(await keyMatching(ui, /^memory:search:\d+$/))) await press(ui, 'memory:search-open')
  await ui.input({ key: (await keyMatching(ui, /^memory:search:\d+$/))!, text, kind: 'change' })
  await ui.redraw()
}

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 12)
const at = { now: NOW }
const three = {
  'old-rule': mem('old-rule', 'An old rule', 'feedback', 'body one', NOW - 3 * DAY),
  'mid-fact': mem('mid-fact', 'A project fact', 'project', 'body two', NOW - 2 * DAY),
  'new-tip': mem('new-tip', 'A newer tip', 'feedback', 'body three', NOW - 3_600_000),
}

test('the rail draws the brain icon for the Memory tab', async ($, on) => {
  const ui = await memoryPane($, on, three, undefined, at)
  expect(ICON.Memory).toBe('\u{F09D1}')
  expect(textOf(await ui.find({ key: 'tab:Memory' }))).toContain(ICON.Memory)
})

test('basic glyphs draw m for the Memory tab', async ($, on) => {
  on('fs.exists', (_, e) => ({ value: String((e as any).path ?? '').endsWith('.claudzilla-basic-glyphs') }))
  const ui = await memoryPane($, on, three, undefined, at)
  expect(textOf(await ui.find({ key: 'tab:Memory' })).trim()).toBe('m')
})

test('the cards list the folder newest first, each keyed by file name, with its type tag and age', async ($, on) => {
  const ui = await memoryPane($, on, three, undefined, at)
  expect(await cardKeys(ui)).toEqual(['memory:card:new-tip', 'memory:card:mid-fact', 'memory:card:old-rule'])
  expect(cardRow(textOf(await ui.find({ key: 'memory:card:mid-fact' })), 1)).toContain('project  2d')
  expect(cardRow(textOf(await ui.find({ key: 'memory:card:old-rule' })), 1)).toContain('feedback  3d')
  expect(await ui.find({ key: 'memory:new' })).toBeUndefined()
})

test('a long CJK name is cut before its tag', async ($, on) => {
  const name = '漢'.repeat(80)
  const ui = await memoryPane($, on, { long: mem(name, 'd', 'user', 'b', NOW) })
  const row = cardRow(textOf(await ui.find({ key: 'memory:card:long' })), 1)
  expect(row).toMatch(/…\s+user \S+ │$/)
  expect(cellsOf(row.slice(2, -2))).toBeLessThanOrEqual(props.bodyColumns - 6)
})

test('typing a type lists the memories of that type', async ($, on) => {
  const ui = await memoryPane($, on, three, undefined, at)
  await find(ui, 'feedback')
  expect(textOf(await ui.drawn())).toContain('memories with')
  expect(await cardKeys(ui)).toEqual(['memory:card:new-tip', 'memory:card:old-rule'])
  expect(cardRow(textOf(await ui.find({ key: 'memory:card:new-tip' })), 2)).toContain('A newer tip')
  expect(cardRow(textOf(await ui.find({ key: 'memory:card:old-rule' })), 2)).toContain('An old rule')
})

test('a search that matches only the body shows the matching line as the preview', async ($, on) => {
  const ui = await memoryPane($, on, { a: mem('a', 'plain', 'user', 'first\nthe needle is here', NOW) })
  await find(ui, 'NEEDLE')
  expect(await cardKeys(ui)).toEqual(['memory:card:a'])
  expect(cardRow(textOf(await ui.find({ key: 'memory:card:a' })), 2)).toContain('the needle is here')
})

test('the name sort orders by the shown name, A to Z', async ($, on) => {
  const ui = await memoryPane($, on, { 'new-file': mem('zulu', 'd', 'user', 'b', NOW - 1000), 'old-file': mem('alpha', 'd', 'user', 'b', NOW - 2000) })
  expect(await cardKeys(ui)).toEqual(['memory:card:new-file', 'memory:card:old-file'])
  await press(ui, 'memory:sort-key')
  expect(await cardKeys(ui)).toEqual(['memory:card:old-file', 'memory:card:new-file'])
})

test("a card's bottom edge holds @ alone, with no trash", async ($, on) => {
  const ui = await memoryPane($, on, three, undefined, at)
  expect(await ui.find({ key: 'memory:card:new-tip:at' })).toBeDefined()
  expect(await ui.find({ key: 'memory:card:new-tip:trash' })).toBeUndefined()
})

test("the @ fills the memory's path into the prompt", async ($, on) => {
  const filled: Array<{ text: string; mode: string }> = []
  on('prompt.fill', (_, e) => (filled.push(e as any), { isFilled: true }) as any)
  const ui = await memoryPane($, on, three, undefined, at)
  await ui.press({ key: 'memory:card:new-tip:at' })
  const until2 = Date.now() + 2000
  while (!filled.length && Date.now() < until2) await ui.redraw()
  expect(filled[0]).toMatchObject({ text: `@${FOLDER}/new-tip.md`, mode: 'append' })
})

test('the empty card shows with no folder', async ($, on) => {
  const ui = await memoryPane($, on, {}, undefined, { noFolder: true })
  expect(tree.has(FOLDER)).toBe(false)
  expect(textOf(await ui.drawn())).toContain('No memories yet')
  expect(textOf(await ui.drawn())).toContain('Claude saves what it learns here.')
  expect(await keyMatching(ui, /^memory:search/)).toBeUndefined()
})

test('the tab writes and removes nothing under the memory folder', async ($, on) => {
  const writes = recordWrites(on)
  const fs = recordFs(on)
  const ui = await memoryPane($, on, three, undefined, at)
  await find(ui, 'feedback')
  const under = (p: string) => p.startsWith(FOLDER)
  expect(writes.filter(w => under(w.path))).toEqual([])
  expect(fs.removes.filter(r => under(r.path))).toEqual([])
  expect(fs.renames.filter(r => under(r.from) || under(r.to))).toEqual([])
})

test('the tick lists a new memory without a restart', async ($, on) => {
  const ui = await memoryPane($, on, three, undefined, at)
  disk.set(`${FOLDER}/fresh.md`, mem('fresh', 'd', 'user', 'b', NOW))
  tree.set(FOLDER, [...tree.get(FOLDER)!, { name: 'fresh.md', kind: 'file' } as never])
  await clock.advance(5000)
  await until(async () => (await cardKeys(ui)).includes('memory:card:fresh'), ui)
  expect((await cardKeys(ui))[0]).toBe('memory:card:fresh')
})
