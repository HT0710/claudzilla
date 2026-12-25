import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { asLink, handoffPaths, linkAfter, markOpened, readLink, resetLinks, takeOpening, writeLink } from '../hooks/note-link'
import type { NoteLink } from '../hooks/note-link'
import { linkStore, notesFiles } from './notes-helpers'

const A = '/repo/.claude/notes/a.md'
const B = '/repo/.claude/notes/b.md'
const C = '/repo/.claude/notes/c.md'
const HEAD = "Short-term notes, read the ones on your ask's topic before starting:"

// The test's own `$` has no store or session calls, so readLink and writeLink take this one.
const engine = (kept: Map<string, unknown>, id = () => 'chat-1') =>
  ({
    session: { id: async () => id() },
    store: { get: async (key: string) => kept.get(key), set: async (key: string, value: unknown) => void kept.set(key, value) },
  }) as unknown as EngineInterface

test('linkAfter: a write replaces any link', () => {
  expect(linkAfter({ path: A, by: 'read' }, 'write', B)).toEqual({ path: B, by: 'write' })
  expect(linkAfter({ path: A, by: 'write' }, 'write', B)).toEqual({ path: B, by: 'write' })
})

test('linkAfter: a read never replaces a write', () => {
  const link: NoteLink = { path: A, by: 'write' }
  expect(linkAfter(link, 'read', B)).toBe(link)
})

test('linkAfter: a read replaces a read, and a read with no link links it', () => {
  expect(linkAfter({ path: A, by: 'read' }, 'read', B)).toEqual({ path: B, by: 'read' })
  expect(linkAfter(undefined, 'read', B)).toEqual({ path: B, by: 'read' })
})

test('linkAfter: a write of the linked note keeps the same link', () => {
  const link: NoteLink = { path: A, by: 'write' }
  expect(linkAfter(link, 'write', A)).toBe(link)
})

test('handoffPaths: lists the short-term notes under the last Paths section', () => {
  const note = `## Paths\n\n${HEAD}\n- ${A}\n\n## Chain\n\n- 1 x\n\n## Paths\n\n${HEAD}\n- ${B}\n- ${C}\nWritten:\n- /repo/x.ts\n\n## How to dig\n\ntext\n`
  expect(handoffPaths(note)).toEqual([B, C])
})

test('handoffPaths: items under another label are not short-term notes', () => {
  expect(handoffPaths(`## Paths\n\nWritten:\n- ${A}\n`)).toEqual([])
})

test('handoffPaths: a note without a Paths section lists none', () => {
  expect(handoffPaths(`## Chain\n\n${HEAD}\n- ${A}\n`)).toEqual([])
})

test('takeOpening: X, then Y, then X again gives true, true, false', () => {
  resetLinks()
  const x: NoteLink = { path: A, by: 'write' }
  const y: NoteLink = { path: B, by: 'write' }
  expect([takeOpening('s', x), takeOpening('s', y), takeOpening('s', x)]).toEqual([true, true, false])
})

test('takeOpening: the same path in another session is its own opening', () => {
  resetLinks()
  const link: NoteLink = { path: A, by: 'read' }
  expect([takeOpening('s', link), takeOpening('t', link)]).toEqual([true, true])
})

test('markOpened: a marked link is not taken', () => {
  resetLinks()
  markOpened('s', { path: A, by: 'write' })
  expect(takeOpening('s', { path: A, by: 'read' })).toBe(false)
})

test('readLink: reads the key noteLink:<session id>, so another session has its own link or none', async () => {
  let id = 'chat-1'
  const $ = engine(new Map([['noteLink:chat-1', { path: A, by: 'write' }]]), () => id)
  expect(await readLink($)).toEqual({ path: A, by: 'write' })
  id = 'chat-2'
  expect(await readLink($)).toBeUndefined()
})

test('readLink: a stored value of the wrong shape reads as no link', async () => {
  expect(await readLink(engine(new Map([['noteLink:chat-1', 'x']])))).toBeUndefined()
  for (const bad of [null, {}, { path: A }, { path: 1, by: 'read' }, { path: '', by: 'read' }, { path: A, by: 'open' }]) expect(asLink(bad)).toBeUndefined()
})

test('writeLink then readLink returns the same link', async () => {
  const $ = engine(new Map())
  await writeLink($, { path: A, by: 'read' })
  expect(await readLink($)).toEqual({ path: A, by: 'read' })
})

test('pruneLinks: keeps the newest 50 sessions and leaves midTurn keys alone', async ($, on) => {
  const kept = linkStore(on)
  kept.set('midTurn:s0', ['x'])
  for (let i = 0; i < 60; i++) kept.set(`noteLink:s${i}`, { path: A, by: 'read' })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // Session start is where the plugin prunes.
  await $.session.start({ cwd: '/proj', surface: null, isInteractive: false })
  expect([...kept.keys()]).toEqual(['midTurn:s0', ...Array.from({ length: 50 }, (_, i) => `noteLink:s${i + 10}`)])
})

test('card list: the linked mark uses ⇄ with Nerd glyphs off', async ($, on) => {
  on('fs.exists', (_, e) => ({ value: String((e as any).path ?? '').endsWith('.claudzilla-basic-glyphs') }))
  linkStore(on).set('noteLink:chat-1', { path: A, by: 'write' })
  const ui = await notesFiles($, on, { 'a.md': { text: 'a', mtimeMs: 1 } }, undefined, undefined, { cards: true })
  await ui.redraw()
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain(' ⇄ linked ')
  expect(drawn).not.toContain('\uEB15')
})
