import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { asLink, handoffPaths, linkAfter, markOpened, readLink, resetLinks, takeOpening, writeLink } from '../hooks/note-link'
import type { NoteLink } from '../hooks/note-link'
import { clock, disk, props, runs, store, textOf, waitFor } from './explorer-helpers'
import { handoffs, linkStore, notesFiles, notesPane, recordWrites } from './notes-helpers'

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

type Body = Parameters<Parameters<typeof test>[1]>
const PLAN = '/repo/.claude/notes/plan.md'
const OTHER = '/repo/.claude/notes/other.md'
const TRASHED = '/repo/.claude/notes/.trash/20261201-101010 plan.md'

// A margin on repo `/repo` whose tool calls answer `result`, with the stored links and the toasts.
const session = async ($: Body[0], on: Body[1], files: Record<string, { text: string; mtimeMs: number }> = {}, result: unknown = { result: { stdout: '', stderr: '' } }, opts: { unplaced?: boolean } = {}) => {
  on('tool.call', () => result as any)
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as any).text)), { value: undefined }))
  const kept = linkStore(on)
  const ui = await notesFiles($, on, files, { ...props, isFocused: true, bodyColumns: 64 }, '/repo', { cards: true, ...opts })
  const call = (tool: string, path: string, extra: object = {}) => $.tool.call({ tool, file_path: path, ...extra } as any).catch(() => undefined)
  return { ui, call, toasts, link: () => kept.get('noteLink:chat-1') }
}
const plan = { 'plan.md': { text: 'p', mtimeMs: 1 } }

test('write: a new note links the session and toasts once', async ($, on) => {
  const { call, toasts, link } = await session($, on)
  await call('Write', PLAN)
  expect(link()).toEqual({ path: PLAN, by: 'write' })
  expect(toasts).toEqual(['Note linked: plan'])
})

test('write: an update of a note links with no toast', async ($, on) => {
  const { call, toasts, link } = await session($, on, plan)
  await call('Write', PLAN)
  expect(link()).toEqual({ path: PLAN, by: 'write' })
  expect(toasts).toEqual([])
})

test('write: a second created note replaces the link and toasts again', async ($, on) => {
  const { call, toasts, link } = await session($, on)
  await call('Write', PLAN)
  await call('Write', OTHER)
  expect(link()).toEqual({ path: OTHER, by: 'write' })
  expect(toasts).toEqual(['Note linked: plan', 'Note linked: other'])
})

const nothing = (title: string, tool: string, path: string, result?: unknown, extra?: object) =>
  test(title, async ($, on) => {
    const { call, toasts, link } = await session($, on, {}, result)
    await call(tool, path, extra)
    expect(link()).toBeUndefined()
    expect(toasts).toEqual([])
  })
nothing('write: a denied write links nothing', 'Write', PLAN, { deny: 'no' })
nothing('write: a failed write links nothing', 'Write', PLAN, { isError: true, result: { stdout: '', stderr: 'no' } })
nothing("write: a subagent's write links nothing", 'Write', PLAN, undefined, { agentId: 'a1' })
nothing('write: a note in the trash never becomes the link', 'Write', TRASHED)
nothing('write: a write outside the notes folder links nothing', 'Write', '/repo/src/x.md')

test('edit: an edit of a note links, with no toast', async ($, on) => {
  const { call, toasts, link } = await session($, on, plan)
  await call('Edit', PLAN)
  expect(link()).toEqual({ path: PLAN, by: 'write' })
  expect(toasts).toEqual([])
})

test('toast: the toast shows with the margin closed', async ($, on) => {
  const { call, toasts } = await session($, on, {}, undefined, { unplaced: true })
  await call('Write', PLAN)
  expect(toasts).toEqual(['Note linked: plan'])
})

test('toast: a name longer than 40 characters is cut with …', async ($, on) => {
  const { call, toasts } = await session($, on)
  await call('Write', `/repo/.claude/notes/${'a'.repeat(60)}.md`)
  expect(toasts).toEqual([`Note linked: ${'a'.repeat(39)}…`])
})

type Ui = Awaited<ReturnType<typeof notesFiles>>
const viewed = async (ui: Ui) => {
  const title = textOf(await ui.find({ key: 'notes:title' }))
  return title && title !== 'Notes' ? title : undefined
}
const arrive = async (ui: Ui) => {
  store.set('tab', 'Git')
  await ui.redraw()
  await ui.redraw()
  await ui.press({ key: 'wide:Notes' })
  await ui.redraw()
  await clock.advance(1)
  for (let i = 0; i < 3; i++) await ui.redraw()
}

test('link made on screen opens nothing on the next arrival', async ($, on) => {
  const { ui, call, link } = await session($, on, plan)
  await call('Write', PLAN)
  expect(link()).toEqual({ path: PLAN, by: 'write' })
  await arrive(ui)
  expect(await viewed(ui)).toBeUndefined()
})

test('link made on screen leaves an open note open', async ($, on) => {
  const { ui, call } = await session($, on, { 'other.md': { text: 'o', mtimeMs: 1 } })
  await ui.press({ key: 'notes:card:other.md' })
  await ui.redraw()
  await call('Write', PLAN)
  await ui.redraw()
  await clock.advance(1)
  await ui.redraw()
  expect(await viewed(ui)).toBe('other')
})

test('a note created in the tab links nothing and shows no toast', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => (toasts.push(String((e as any).text)), { value: undefined }))
  const writes = recordWrites(on)
  const kept = linkStore(on)
  const ui = await notesPane($, on, null)
  await ui.press({ key: 'notes:new' })
  await ui.redraw()
  const key = (await ui.findAll({})).map(n => n.key).find(k => /^notes:field:\d+$/.test(k ?? ''))!
  await ui.input({ key, text: 'hello', kind: 'change' })
  await clock.advance(2000)
  expect(writes.at(-1)?.text).toBe('hello')
  expect(kept.get('noteLink:chat-1')).toBeUndefined()
  expect(toasts).toEqual([])
})

test('read: a note the handoff lists links with no toast, and a read never replaces a write', async ($, on) => {
  const { call, toasts, link } = await session($, on, { ...plan, 'other.md': { text: 'o', mtimeMs: 2 } })
  handoffs([PLAN])
  await call('Read', PLAN)
  expect(link()).toEqual({ path: PLAN, by: 'read' })
  expect(toasts).toEqual([])
  await call('Write', OTHER)
  await call('Read', PLAN)
  expect(link()).toEqual({ path: OTHER, by: 'write' })
})

const noRead = (title: string, lists: string[][], result?: unknown, extra?: object) =>
  test(title, async ($, on) => {
    const { call, toasts, link } = await session($, on, plan, result)
    handoffs(...lists)
    await call('Read', PLAN, extra)
    expect(link()).toBeUndefined()
    expect(toasts).toEqual([])
  })
noRead('read: a note the handoff does not list links nothing', [[OTHER]])
noRead('read: only the newest handoff counts', [[PLAN], [OTHER]])
noRead('read: a failed read links nothing', [[PLAN]], { isError: true, result: { stdout: '', stderr: 'no' } })
noRead("read: a subagent's read links nothing", [[PLAN]], undefined, { agentId: 'a1' })

// The Read's first store call of this kind waits until the Write has had its turn.
const overlapped = (op: 'get' | 'set') =>
  test(`parallel calls: a read whose store ${op} is held never replaces a write`, async ($, on) => {
    const kept = new Map<string, unknown>()
    let release: (() => void) | undefined
    // Armed after the mount: the card list reads the link too.
    let armed = false
    const held = async (now: 'get' | 'set') => {
      if (now !== op || !armed) return
      armed = false
      await new Promise<void>(done => (release = done))
    }
    on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
    on('ui.toast', () => ({ value: undefined }))
    // Both answers are taken before the hold, as a slow reply carries what the store held then.
    on('store.get', (async (_: unknown, e: any) => {
      const value = kept.get(e.key)
      if (e.key === 'noteLink:chat-1') await held('get')
      return { value }
    }) as any)
    on('store.set', (async (_: unknown, e: any) => {
      if (e.key === 'noteLink:chat-1') await held('set')
      kept.set(e.key, e.value)
      return { value: undefined }
    }) as any)
    await notesFiles($, on, plan, undefined, '/repo', { cards: true })
    handoffs([PLAN])
    armed = true
    const reading = $.tool.call({ tool: 'Read', file_path: PLAN } as any)
    await waitFor(() => !!release)
    const writing = $.tool.call({ tool: 'Write', file_path: OTHER } as any)
    // Long enough for an unqueued write to finish; a queued one is still waiting.
    for (let i = 0; i < 50; i++) await new Promise(done => setTimeout(done, 0))
    release!()
    await Promise.all([reading, writing])
    expect(kept.get('noteLink:chat-1')).toEqual({ path: OTHER, by: 'write' })
  })
overlapped('get')
overlapped('set')

test('read: the chat file is not searched when the link is a write or already this note', async ($, on) => {
  const { call } = await session($, on, plan)
  handoffs([PLAN])
  const searches = () => runs.filter(argv => argv.includes('"asUser":true')).length
  await call('Read', PLAN)
  const first = searches()
  await call('Read', PLAN)
  expect(searches()).toBe(first)
  await call('Write', OTHER)
  await call('Read', PLAN)
  expect(searches()).toBe(first)
})
