import type { EngineInterface, Register, ToolCallInput, ToolCallResult } from 'claude-code'

import { tracer } from './trace'
import { traceIo } from './trace-io'

const t = tracer('ledger')

// Long enough to cover a task in progress, short enough that a finished session stops pausing others.
const WINDOW = 30 * 60_000

type Edits = Record<string, { session: string; at: number }>

// Files this session was paused on once; the retry goes through (module state: a hot reload pauses again, harmless).
const paused = new Set<string>()

// The store is one file every session shares; the key is the path the file lands at, so ~/.claude links match the clone.
const where = async ($: EngineInterface, path: string) =>
  (await $.fs.stat(path, { resolve: true }).catch(() => undefined))?.realPath ?? path

// shortcut: read-modify-write across sessions, so two sessions writing at once can lose one entry; fine for a warning, use a lock file if misses show up.
const record = async ($: EngineInterface, key: string, session: string, now: number) => {
  const edits = ((await $.store.get('edits')) ?? {}) as Edits
  const kept = Object.fromEntries(Object.entries(edits).filter(([, v]) => now - v.at < WINDOW))
  await $.store.set('edits', { ...kept, [key]: { session, at: now } })
  t.event('ledger.record', { pruned: Object.keys(edits).length - Object.keys(kept).length })
}

// The session's name as ListAgents shows it, so the paused session can ask it; undefined when its sessions/*.json is gone.
const nameOf = async ($: EngineInterface, id: string) => {
  const dir = (await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) || `${(await $.env.get('HOME').catch(() => undefined)) ?? ''}/.claude`
  for (const f of await $.fs.list(`${dir}/sessions`).catch(() => [])) {
    if (!f.name.endsWith('.json')) continue
    const s: any = await $.fs.read(`${dir}/sessions/${f.name}`).then(text => JSON.parse(text)).catch(() => undefined)
    if (s?.sessionId === id && typeof s.name === 'string') return s.name as string
  }
}

const guard = async <E extends ToolCallInput>($: EngineInterface, e: E, next: (e: E) => Promise<ToolCallResult>, path: string) => {
  const [key, me, now] = await Promise.all([where($, path), $.session.id(), $.clock.now()])
  // A broken store never blocks an edit: skip the check or the record, trace why.
  const hit = await $.store.get('edits').then(v => ((v ?? {}) as Edits)[key], err => void t.error('ledger.failed', err, { at: 'check' }))
  if (hit && hit.session !== me && now - hit.at < WINDOW && !paused.has(key)) {
    const ago = `${Math.max(1, Math.round((now - hit.at) / 60_000))} min ago`
    const sent = await $.session.send({
      to: { sessionId: hit.session },
      text: `ledger: another session is about to edit ${path}${key === path ? '' : ` (${key})`}, which you edited ${ago}. If you are still changing it, reply to that session with what you are changing; if you are done with it, do not reply to this notice, but answer that session if it asks you something. When committing, stage only your own hunks.`,
    }).catch(() => ({ isDelivered: false }))
    t.event('ledger.pause', { delivered: sent.isDelivered })
    if (sent.isDelivered) {
      paused.add(key)
      const name = await nameOf($, hit.session)
      const ask = name ? `ask it first with SendMessage to "${name}" and edit after it answers` : 'ask the user first'
      $.ui.log(`paused an edit of ${path}; told ${name ? `session "${name}"` : 'the session'} that edited it ${ago}`)
      return {
        deny: `ledger: ${path} was edited by another session ${ago}, maybe still in progress. That session has been told and replies only if it is still changing the file. Re-read the file and run git diff on it: uncommitted lines you did not write are likely that session's; if the file is untracked or outside git, treat every line you did not write as that session's. If your change touches them, ${ask}. The retry goes through. When committing, stage only your own hunks. Add one italic line at the end of the reply, right above **Next:** if it has one, such as \`*ledger: paused my first edit of ${path}, another session edited it ${ago}; my change touched other lines.*\``,
      }
    }
  }
  const r = await next(e)
  // Resolved again: a Write that created the file had no realPath before it ran.
  if (r.deny === undefined && !r.isError) await record($, await where($, path), me, now).catch(err => t.error('ledger.failed', err, { at: 'record' }))
  return r
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await t.start(traceIo($))
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    t.turn()
    void t.flush(traceIo($))
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    try {
      const me = await $.session.id()
      const edits = ((await $.store.get('edits')) ?? {}) as Edits
      const kept = Object.fromEntries(Object.entries(edits).filter(([, v]) => v.session !== me))
      await $.store.set('edits', kept)
      t.event('ledger.end', { dropped: Object.keys(edits).length - Object.keys(kept).length })
    } catch (err) {
      t.error('ledger.failed', err, { at: 'end' })
    }
    await t.flush(traceIo($))
    return next(e)
  })

  on('tool.call', { tool: 'Edit' }, ($, e, next) => guard($, e, next, e.file_path))
  on('tool.call', { tool: 'Write' }, ($, e, next) => guard($, e, next, e.file_path))
  on('tool.call', { tool: 'NotebookEdit' }, ($, e, next) => guard($, e, next, e.notebook_path))
}
