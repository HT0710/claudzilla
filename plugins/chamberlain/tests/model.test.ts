import { expect, test } from 'claude-code/testing'

import { DESCRIBE, EXPERIMENTAL } from './fixtures'
import { focusPathFor, resolve, rowsFrom, SMALL_TABLE, valid } from '../hooks/model'
import type { Layer, Row } from '../hooks/model'

const row = (path: string) => {
  const r = rowsFrom(DESCRIBE, EXPERIMENTAL).find(x => x.path === path)
  if (!r) throw new Error(path)
  return r as Row
}
const layers = (o: Partial<Record<Layer, unknown>>) => ({ machine: {}, shared: {}, local: {}, ...o }) as Record<Layer, unknown>

test('local beats shared beats machine', () => {
  const l = layers({ shared: { rulesGuard: { subjectMax: 40 } }, local: { rulesGuard: { subjectMax: 60 } }, machine: { rulesGuard: { subjectMax: 80 } } })
  expect(resolve(row('rulesGuard.subjectMax'), l)).toEqual({ value: 60, from: 'local' })
})
test('invalid counts as absent', () => {
  const l = layers({ shared: { rulesGuard: { subjectMax: 40 } }, local: { rulesGuard: { subjectMax: 0 } } })
  expect(resolve(row('rulesGuard.subjectMax'), l)).toEqual({ value: 40, from: 'shared' })
})
test('machine-only rows ignore local', () => {
  expect(resolve(row('experimental.steward'), layers({ local: { experimental: { steward: false } } }))).toEqual({ value: true, from: 'default' })
})
test('herald default fills a toast row without its own key', () => {
  const update = row('herald.update')
  expect(resolve(update, layers({ shared: { herald: { default: 30 } } }))).toEqual({ value: 30, from: 'shared' })
  expect(resolve(update, layers({ shared: { herald: { default: 30 } }, local: { herald: { update: 5 } } }))).toEqual({ value: 5, from: 'local' })
})
test('herald.names is read from local', () => {
  expect(resolve(row('herald.names'), layers({ local: { herald: { names: 'off' } } }))).toEqual({ value: 'off', from: 'local' })
})
test('herald booleans', () => {
  const update = row('herald.update')
  expect(resolve(update, layers({ local: { herald: { update: false } } }))).toEqual({ value: 0, from: 'local' })
  expect(resolve(update, layers({ local: { herald: { default: true } } }))).toEqual({ value: 10, from: 'default' })
  expect(valid(update, true)).toBe(true)
})
test('herald.default boolean is absent', () => {
  expect(resolve(row('herald.cacheCold'), layers({ local: { herald: { default: true } } }))).toEqual({ value: 60, from: 'default' })
})
test('list and number validity', () => {
  expect(valid(row('rulesGuard.commitTypes'), ['feat', 'Fix'])).toBe(false)
  expect(valid(row('rulesGuard.commitTypes'), ['feat'])).toBe(true)
  expect(valid(row('rulesGuard.keywords.debug'), [' '])).toBe(false)
  expect(valid(row('rulesGuard.compactNudge'), 0)).toBe(true)
  expect(valid(row('rulesGuard.compactNudge'), 1.5)).toBe(false)
  expect(valid(row('rulesGuard.coldCompact'), 0.5)).toBe(true)
})
test('rowsFrom: counts and section order', () => {
  const exp = EXPERIMENTAL
  const rows = rowsFrom(DESCRIBE, exp)
  expect(rows.filter(r => r.section === 'RULES GUARD')).toHaveLength(38)
  const e = rows.filter(r => r.section === 'EXPERIMENTAL')
  expect(e).toHaveLength(exp.length)
  expect(e.every(r => r.machineOnly)).toBe(true)
  expect(SMALL_TABLE.every(s => rows.some(r => r.path === s.path && r.section === s.section))).toBe(true)
  expect([...new Set(rows.map(r => r.section))]).toEqual(['STATUS LINE', 'EXPERIMENTAL', 'HERALD', 'FOLIO', 'BALLOT', 'RULES GUARD'])
  const b = rows.find(r => r.path === 'ballot.suggestion')
  expect(b).toMatchObject({ section: 'BALLOT', kind: 'choice', choices: ['ballot', 'both', 'claude'], default: 'ballot', machineOnly: true })
})
test('rowsFrom: stage from the current release', () => {
  const stage = (release: string) => Object.fromEntries(rowsFrom(DESCRIBE, EXPERIMENTAL, release).filter(r => r.section === 'EXPERIMENTAL').map(r => [r.path.slice(13), r.stage?.word]))
  expect(stage('v1.11.0')).toEqual({ baton: 'trial', bursar: 'new', chancery: 'proven', steward: 'proven', stylus: 'trial', vigil: 'trial' })
  expect(stage('v1.12.3')).toEqual({ baton: 'trial', bursar: 'trial', chancery: 'proven', steward: 'proven', stylus: 'trial', vigil: 'new' })
  // Turned on by default in this release: proven at once.
  expect(stage('v1.13.0')).toMatchObject({ baton: 'proven' })
  // 1.10 sorts after 1.9 by number, not by text.
  expect(stage('v1.10.0')).toMatchObject({ baton: 'new', chancery: 'new', steward: 'proven' })
  expect(rowsFrom(DESCRIBE, EXPERIMENTAL, '').every(r => r.stage === undefined)).toBe(true)
  expect(row('experimental.steward').stage).toBeUndefined()
})

test('focusPathFor: exact path, else the first row under the prefix, else none', () => {
  const rows = rowsFrom(DESCRIBE, EXPERIMENTAL)
  expect(focusPathFor(rows, 'experimental.chancery')).toBe('experimental.chancery')
  expect(focusPathFor(rows, 'experimental')).toBe('experimental.baton')
  expect(focusPathFor(rows, 'experimental.nosuch')).toBeUndefined()
})

test('folio.toolRows is a choice under FOLIO', () => {
  expect(SMALL_TABLE.find(s => s.path === 'folio.toolRows')).toMatchObject({ section: 'FOLIO', kind: 'choice', choices: ['simple', 'detailed'], default: 'simple', applies: 'next session', machineOnly: false })
})
test('folio.foldAfterTurns is a number row under FOLIO, default 2', () => {
  expect(SMALL_TABLE.find(s => s.path === 'folio.foldAfterTurns')).toMatchObject({ section: 'FOLIO', kind: 'number', range: { min: 0, max: 50, step: 1 }, default: 2, applies: 'next session', machineOnly: false })
})
test('valid: foldAfterTurns takes whole numbers of 0 or more', () => {
  const row = SMALL_TABLE.find(s => s.path === 'folio.foldAfterTurns')!
  expect([0, 3, 1.5, -1, '2'].map(v => valid(row, v))).toEqual([true, true, false, false, false])
})
