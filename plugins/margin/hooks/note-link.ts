import type { EngineInterface } from 'claude-code'

// The note a session is tied to: the one it wrote, else the one it read.
export type NoteLink = { path: string; by: 'write' | 'read' }

const PREFIX = 'noteLink:'
// The store caps at 4 MiB.
const SESSIONS = 50

export const linkKey = (id: string): string => `${PREFIX}${id}`

export function asLink(value: unknown): NoteLink | undefined {
  const { path, by } = (value ?? {}) as { path?: unknown; by?: unknown }
  return typeof path === 'string' && path && (by === 'write' || by === 'read') ? { path, by } : undefined
}

export function handoffPaths(note: string): string[] {
  // The LAST section: a compact summary inside a handoff can quote an older one.
  const section = note.split(/^## /m).filter(part => part.startsWith('Paths\n')).at(-1) ?? ''
  const items = /^Short-term notes.*\n((?:- .*(?:\n|$))*)/m.exec(section)?.[1] ?? ''
  return items.split('\n').filter(Boolean).map(line => line.slice(2))
}

export function linkAfter(link: NoteLink | undefined, by: NoteLink['by'], path: string): NoteLink {
  if (by === 'read' && link?.by === 'write') return link
  return link?.path === path && link.by === by ? link : { path, by }
}

// Per run of the plugin: a reload opens the linked note once more.
const opened = new Set<string>()
const opening = (session: string, link: NoteLink) => `${session}\n${link.path}`

export function takeOpening(session: string, link: NoteLink): boolean {
  if (opened.has(opening(session, link))) return false
  markOpened(session, link)
  return true
}

export function markOpened(session: string, link: NoteLink): void {
  opened.add(opening(session, link))
}

export function resetLinks(): void {
  opened.clear()
}

export async function readLink($: EngineInterface): Promise<NoteLink | undefined> {
  return asLink(await $.store.get(linkKey(await $.session.id())).catch(() => undefined))
}

export async function writeLink($: EngineInterface, link: NoteLink): Promise<void> {
  await $.store.set(linkKey(await $.session.id()), link).catch(() => undefined)
}

// One update at a time: parallel tool calls would each write over what the other one read.
let queue: Promise<unknown> = Promise.resolve()

// Stores what `change` makes of the current link; undefined when it kept that link.
export function relink($: EngineInterface, change: (link: NoteLink | undefined) => NoteLink | undefined): Promise<NoteLink | undefined> {
  const run = queue.then(async () => {
    const prev = await readLink($)
    const link = change(prev)
    if (!link || link === prev) return undefined
    await writeLink($, link)
    return link
  })
  queue = run.catch(() => undefined)
  return run
}

export async function pruneLinks($: EngineInterface): Promise<void> {
  // Keys come back in the order first set: the oldest sessions' links go.
  const keys = (await $.store.keys().catch(() => [])).filter(key => key.startsWith(PREFIX))
  await Promise.all(keys.slice(0, -SESSIONS).map(key => $.store.delete(key).catch(() => undefined)))
}
