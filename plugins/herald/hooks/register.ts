import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

import { tracer } from './trace'
import { traceIo } from './trace-io'
import { askOf, chainName, freeName, isNote, isSkip, numbered, pickName, pickTask, projectTag } from './names'
import { DEFAULTS, readPalette } from './palette'
import { drawRule } from './rule'

const t = tracer('herald')

// One line per update event, appended by claude/hooks/claudzilla-update.sh: `<epoch s>\t<kind>\t<text>`.
export type Event = { at: number; kind: 'start' | 'live' | 'fail'; text: string }

const KINDS = ['start', 'live', 'fail']
export const CHECK_MS = 15 * 60 * 1000
let checks: { cancel: () => void } | undefined
// The update hook is linked into ~/.claude from the claudzilla clone; the mod itself runs from the plugin cache.
// No link, no lookup: a git -C on an empty path would find the session's own repo.
export const FIND = 'f=$(readlink -f "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/hooks/claudzilla-update.sh") && [ -f "$f" ] && git -C "${f%/*}" rev-parse --show-toplevel --absolute-git-dir'

export function parse(line: string): Event | undefined {
  const [at = '', kind = '', ...text] = line.split('\t')
  if (!/^\d+$/.test(at) || !KINDS.includes(kind)) return undefined
  return { at: Number(at), kind: kind as Event['kind'], text: text.join('\t') }
}

// start lines belong to the session that began within 30 s of them, so an open session never takes a newer one's;
// live lines get 5 s of grace, as the SessionStart hook's job may write before the mod reads its clock.
export function due(ev: Event, startedS: number): boolean {
  return ev.kind === 'start' ? Math.abs(ev.at - startedS) <= 30 : ev.at >= startedS - 5
}

export async function watch($: EngineInterface, startedS: number, onFail: (note: string) => void, ms: () => Promise<number>): Promise<void> {
  const found = await $.process.run(['sh', '-c', FIND])
  const [repo, gd] = found.exitCode === 0 ? found.stdout.trim().split('\n') : []
  t.event('update.watch', { found: !!repo && !!gd, exitCode: found.exitCode }, repo && gd ? 'info' : 'debug')
  if (!repo || !gd) return
  // The hook fetches at most hourly per clone, so every session checking often only makes the toast come sooner.
  // A second session.start in this module replaces the timer instead of adding one.
  checks?.cancel()
  try {
    checks = $.clock.every(CHECK_MS, () => {
      void $.process.run(['env', 'CLAUDZILLA_UPDATE_TIMER=1', 'sh', `${repo}/claude/hooks/claudzilla-update.sh`]).catch(err => t.error('update.check.failed', err))
    })
  } catch (err) {
    t.error('update.check.failed', err)
  }
  let rest = ''
  // tail -F reads a trimmed file again from the top.
  const shown = new Set<string>()
  for await (const { stream, text } of $.process.spawn({ argv: ['tail', '-n', '20', '-F', `${gd}/claudzilla-update.events`] })) {
    if (stream !== 'stdout') continue
    const lines = (rest + text).split('\n')
    rest = lines.pop() ?? ''
    for (const raw of lines) {
      const ev = parse(raw)
      const skip = !ev ? 'unparsed' : !due(ev, startedS) ? 'not due' : shown.has(raw) ? 'repeat' : ''
      if (!ev || skip) {
        t.event('update.line', { kind: ev?.kind, toast: false, skip }, 'debug')
        continue
      }
      t.event('update.line', { kind: ev.kind, toast: true, at: ev.at })
      shown.add(raw)
      const timeoutMs = await ms()
      if (timeoutMs) $.ui.toast(ev.text, { timeoutMs })
      if (ev.kind === 'fail') {
        // The hook names its target, the newest release tag: retry to that, not the branch tip.
        const to = /auto-update to (\S+) failed/.exec(ev.text)?.[1] ?? '@{u}'
        onFail(`${ev.text}. Only if the user asks, read the log, fix the cause, then run: git -C ${repo} merge --ff-only ${to} && ${repo}/install.sh - then report the result.`)
      }
    }
  }
}

const POINTS = [50, 75, 90]
const WINDOWS: Record<string, string> = { five_hour: '5-hour', seven_day: 'weekly' }
// The highest point toasted in a window, and the window's reset time.
export type Mark = { resetsAt?: string; at: number }

function resetIn(resetsAt: string, nowMs: number): string {
  const left = Math.max(0, Math.floor((Date.parse(resetsAt) - nowMs) / 60000))
  const h = Math.floor(left / 60)
  return h >= 24 ? `${Math.floor(h / 24)}d${h % 24}h` : `${h}h${left % 60}m`
}

// Toasts each window's highest newly crossed point; marks come back only when they changed.
export function crossed(limits: SessionRateLimit[], marks: Record<string, Mark>, nowMs: number): { toasts: string[]; marks?: Record<string, Mark> } {
  const toasts: string[] = []
  let next: Record<string, Mark> | undefined
  for (const { kind, percentUsed, resetsAt } of limits) {
    const name = WINDOWS[kind]
    // A reset time that is past or unreadable is a stale reading, not a new window.
    if (!name || (resetsAt && !(Date.parse(resetsAt) > nowMs))) continue
    const old = marks[kind]
    // The reset time may shift a little within one window, so a window is new only once the old one has reset.
    const same = !!old && (old.resetsAt ? Date.parse(old.resetsAt) > nowMs : percentUsed >= old.at)
    const point = Math.max(0, ...POINTS.filter(p => p <= percentUsed && p > (same ? old.at : 0)))
    if ((same || !old) && !point) continue
    next = { ...(next ?? marks), [kind]: { resetsAt, at: point } }
    if (point) toasts.push(`${name} usage ${percentUsed}%` + (resetsAt ? ` · resets in ${resetIn(resetsAt, nowMs)}` : ''))
  }
  return next ? { toasts, marks: next } : { toasts }
}

const DEFAULT_BASE = 150000
export const EVERY_MS = 30 * 60 * 1000
// The highest compactNudge level toasted (1x, 2x, 4x as 1 to 3) and when the last context toast showed.
export type Ctx = { level: number; at: number }

// The HUD shows the size; the toast says how strongly to act, as the reply line's label does (rules-guard compactMsg).
const TIERS = ['optional', 'suggest', 'recommend']
const contextText = (level: number) => `Compact — ${TIERS[level - 1]}: /claudzilla compact, ${HANDOFF}, or /clear for new work`

export const coldText = (level: number, tokens: number) =>
  `Cache cold · ${TIERS[level - 1]}: ${HANDOFF} starts fresh with a note, or send to re-read ${Math.round(tokens / 1000)}k`

// Toasts each level once and again 30 min after the last toast; dropping below 1x (a compact or clear) starts over.
export function contextToast(tokens: number, base: number, ctx: Ctx, nowMs: number): { text?: string; ctx: Ctx } {
  if (base <= 0) return { ctx }
  if (tokens < base) return { ctx: { level: 0, at: 0 } }
  const level = tokens >= 4 * base ? 3 : tokens >= 2 * base ? 2 : 1
  if (level <= ctx.level && nowMs - ctx.at < EVERY_MS) return { ctx }
  const top = Math.max(level, ctx.level)
  return { text: contextText(top), ctx: { level: top, at: nowMs } }
}

// One line per waiting event in the shared file: `<epoch s>\t<session id>\t<kind>\t<name>\t<branch>\t<detail>`.
export type Wait = { at: number; session: string; kind: 'done' | 'wait'; name: string; branch: string; detail: string }

const flat = (s: string) => s.replace(/[\t\n]/g, ' ')

export function formatWait(w: Wait): string {
  return [w.at, w.session, w.kind, flat(w.name), flat(w.branch), w.detail].join('\t')
}

export function parseWait(line: string): Wait | undefined {
  const [at = '', session = '', kind = '', name = '', branch = '', ...detail] = line.split('\t')
  if (!/^\d+$/.test(at) || (kind !== 'done' && kind !== 'wait') || !detail.length) return undefined
  return { at: Number(at), session, kind, name, branch, detail: detail.join('\t') }
}

export function waitToast(w: Wait): string {
  const where = w.branch ? ` · ⎇ ${w.branch}` : ''
  return w.kind === 'wait' ? `! ${w.name} waits on you · ${w.detail}${where}` : `✓ ${w.name} done${where}`
}

// A run of permission prompts toasts once: the key leaves the detail out.
export function waitRepeat(seen: Map<string, number>, w: Wait, nowMs: number): boolean {
  const key = `${w.session}\t${w.kind}`
  const last = seen.get(key)
  if (last !== undefined && nowMs - last < 30_000) return false
  seen.set(key, nowMs)
  return true
}

// tail -F reads a trimmed file again from the top, so only fresh lines count.
export function isOtherWait(w: Wait, ownId: string, nowMs: number): boolean {
  return w.session !== ownId && nowMs - w.at * 1000 <= 10_000
}

// Outside any one profile, so sessions under every config dir see each other.
// Empty without HOME, so nothing lands in the session's folder.
const waitPath = async ($: EngineInterface) => {
  const home = await $.env.get('HOME').catch(() => undefined)
  return home ? `${home}/.cache/claudzilla/waiting.events` : ''
}

// Built-in toast seconds per herald kind.
export const TOASTS = { update: 10, usage: 10, context: 10, cacheCold: 60, waiting: 10 }
type Kind = keyof typeof TOASTS
type Toasts = Record<Kind, number>

// Toast ms per kind from each file's herald object, a later file winning per key: own key, then default, then built-in. 0 = off.
export function toastTimes(heralds: unknown[]): Toasts {
  const kinds = Object.keys(TOASTS) as Kind[]
  const set: Record<string, number> = {}
  for (const h of heralds) {
    if (!h || typeof h !== 'object') continue
    for (const k of ['default', ...kinds]) {
      const v = (h as any)[k]
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) set[k] = Math.min(v, 60)
      // The old on/off switch: false is off, true the kind's built-in time.
      else if (typeof v === 'boolean' && k !== 'default') set[k] = v ? TOASTS[k as Kind] : 0
    }
  }
  return Object.fromEntries(kinds.map(k => [k, (set[k] ?? set.default ?? TOASTS[k]) * 1000])) as Toasts
}

// rules-guard's compactNudge and coldCompact, and the herald toast times and names, from the same files in the same order (loadConfig in claude/hooks/rules-guard.mjs).
async function config($: EngineInterface, cwd: string): Promise<Config> {
  const dir = (await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) || `${(await $.env.get('HOME').catch(() => undefined)) ?? ''}/.claude`
  const top = await $.process.run(['git', '-C', cwd, 'rev-parse', '--show-toplevel']).then(r => (r.exitCode === 0 ? r.stdout.trim() : ''), () => '')
  const cfg: Config = { dir, base: DEFAULT_BASE, cold: DEFAULT_COLD, toasts: toastTimes([]), names: 'task' }
  const heralds: unknown[] = []
  for (const f of [`${dir}/claudzilla.json`, ...(top ? [`${top}/.claude/claudzilla.json`, `${top}/.claude/claudzilla.local.json`] : [])]) {
    const json: any = await $.fs.read(f).then(text => JSON.parse(text)).catch(() => undefined)
    const rg = json?.rulesGuard
    heralds.push(json?.herald)
    if (['nickname', 'task', 'off'].includes(json?.herald?.names)) cfg.names = json.herald.names
    if (Number.isInteger(rg?.compactNudge) && rg.compactNudge >= 0) cfg.base = rg.compactNudge
    if (typeof rg?.coldCompact === 'number' && rg.coldCompact >= 0) cfg.cold = rg.coldCompact
  }
  cfg.toasts = toastTimes(heralds)
  return cfg
}

// The prompt cache's 1h TTL. A 5m one is cold long before a stage could run.
export const HOUR = 3_600_000
export const FILL_MS = HOUR - 15 * 60_000
export const AUTO_MS = HOUR - 5 * 60_000
// The auto compact comes at this many times compactNudge (0 = never); the fill at 1x.
const DEFAULT_COLD = 2
const FILL = '/claudzilla compact'
export const HANDOFF = '/claudzilla handoff'
const isHandoff = (text = '') => text === HANDOFF || text.startsWith(`${HANDOFF} `)
// The handoff a cold cache offers: the reply's last suggestion as its ask, a handoff line as it is; another slash command, such as the compact line, gets none.
export function handoffOf(suggested = ''): string {
  const s = suggested.trim()
  if (isHandoff(s)) return s
  return !s || s.startsWith('/') ? HANDOFF : `${HANDOFF} ${s}`
}
type Config = { dir: string; base: number; cold: number; toasts: Toasts; names: 'nickname' | 'task' | 'off' }

// The TTL the newest main-chat cache write chose, as hud.pl reads it; a pure cache read keeps it.
export function ttlOf(tail: string): number | undefined {
  for (const line of tail.split('\n').reverse()) {
    if (!line.includes('"assistant"')) continue
    let e: any
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    const c = e?.message?.usage?.cache_creation
    if (e?.type !== 'assistant' || e.isSidechain || !c) continue
    if (c.ephemeral_1h_input_tokens > 0) return HOUR
    if (c.ephemeral_5m_input_tokens > 0) return 300_000
  }
  return undefined
}

// The newest main-chat reply: when it landed (any reply, a cache read too, restarts the cache's hour) and the context it read.
// None past a compact, whose summary replaced that context.
export function lastReply(tail: string): { at: number; tokens: number } | undefined {
  for (const line of tail.split('\n').reverse()) {
    if (!line.includes('"assistant"') && !line.includes('compact_boundary')) continue
    let e: any
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (e?.subtype === 'compact_boundary') return undefined
    const u = e?.message?.usage
    if (e?.type !== 'assistant' || e.isSidechain || !u) continue
    const tokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
    // A synthetic line (an API error, a usage limit) carries all-zero usage: it never reached the cache.
    if (!tokens) continue
    const at = Date.parse(e.timestamp)
    return Number.isNaN(at) ? undefined : { at, tokens }
  }
  return undefined
}

async function tailOf($: EngineInterface, dir: string): Promise<string> {
  // -H: projects/ may be a link (a second config dir sharing one), and find skips a linked start point without it.
  const found = await $.process.run(['find', '-H', `${dir}/projects`, '-maxdepth', '2', '-name', `${await $.session.id()}.jsonl`])
  const path = found.stdout.split('\n')[0]
  // shortcut: the last 1 MB only; a newer main-chat line past that (one huge tool result) reads as no TTL, so no stage runs.
  return path ? (await $.process.run(['tail', '-c', '1000000', path])).stdout : ''
}

// Why a stage skips: not a 1h cache, or already cold (a timer that slept with the machine fires late).
async function skip($: EngineInterface, dir: string, late = true, tail?: string): Promise<string | undefined> {
  tail ??= await tailOf($, dir)
  if (ttlOf(tail) !== HOUR) return 'ttl'
  const at = lastReply(tail)?.at
  if (late && at !== undefined && (await $.clock.now()) - at >= HOUR) return 'cold'
  return undefined
}

// Stage 1, 15 min before the cache goes cold: the person can still compact on the warm cache.
// A handoff the reply picked replaces the compact: its note needs no model call, so a warm cache saves it nothing.
async function coldFill($: EngineInterface, dir: string, auto: boolean, timeoutMs: number, live: Live) {
  const why = await skip($, dir)
  if (why) return t.event('cold.fill', { skip: why }, 'debug')
  const line = live.suggested?.trim()
  const text = isHandoff(line) ? line! : FILL
  const box = await $.prompt.read()
  const filled = !box.text.trim() && (await $.prompt.fill({ text }).catch(() => ({ isFilled: false }))).isFilled
  t.event('cold.fill', { filled, handoff: text !== FILL })
  const enter = text === FILL ? 'press Enter to draft a compact' : 'press Enter to hand off'
  if (timeoutMs) $.ui.toast(`Cache goes cold in 15 min: ${filled ? enter : text}${auto && filled && text === FILL ? ', or it compacts itself in 10 min' : ''}`, { timeoutMs })
}

// Stage 2, past coldCompact times compactNudge: still away 5 min before cold, compact on the warm cache with the generic summary.
async function coldCompact($: EngineInterface, dir: string, live: Live) {
  if (isHandoff(live.suggested?.trim())) return t.event('cold.compact', { skip: 'handoff' })
  const why = await skip($, dir)
  if (why) return t.event('cold.compact', { skip: why }, 'debug')
  const box = (await $.prompt.read()).text.trim()
  // Typed text means someone is there.
  if (box && box !== FILL) return t.event('cold.compact', { skip: 'typed' })
  // Rejects while a turn runs.
  const done = await $.session.compact().catch(() => undefined)
  t.event('cold.compact', { compacted: !!done && !done.skip })
  if (!done || done.skip) return
  // The mod's own compact passes its session.compact hook by.
  stopIdle($, live, true)
  await clearFill($)
}

// Stage 3, at the hour: the cache is cold (late is fine), so offer a handoff over an empty box or the unsent compact fill.
async function coldHandoff($: EngineInterface, dir: string, live: Live) {
  const why = await skip($, dir, false)
  if (why) return t.event('cold.handoff', { skip: why }, 'debug')
  const text = handoffOf(live.suggested)
  const box = (await $.prompt.read()).text.trim()
  if (box && box !== FILL && box !== text) return t.event('cold.handoff', { skip: 'typed' })
  t.event('cold.handoff', { filled: (await $.prompt.fill({ text }).catch(() => ({ isFilled: false }))).isFilled, carried: text !== HANDOFF })
}

// The first key back after an hour away: the cache is cold, so say what a send costs and the way around it.
async function coldStatus($: EngineInterface, live: Live, cfg: Promise<Config>) {
  const { dir, base } = await cfg
  let tail: string | undefined
  // A resumed session has had no measure yet: its transcript tells the context and when the cache was last read.
  if (!live.seeded) {
    live.seeded = true
    const turns = live.turns
    tail = await tailOf($, dir)
    const last = lastReply(tail)
    if (last && live.turns === turns && !live.tokens) Object.assign(live, { tokens: last.tokens, endAt: last.at })
  }
  const now = await $.clock.now()
  const tokens = live.tokens
  // Re-checked after the awaits: a second key may have run the same check meanwhile.
  if (live.coldShown || base <= 0 || tokens < base || now - live.endAt < HOUR) return
  live.coldShown = true
  const why = await skip($, dir, false, tail)
  if (why) return t.event('cold.status', { skip: why }, 'debug')
  // A prompt sent meanwhile has cleared the line already.
  if (live.tokens !== tokens) return
  const level = tokens >= 4 * base ? 3 : tokens >= 2 * base ? 2 : 1
  t.event('cold.status', { level })
  $.ui.status(coldText(level, tokens))
  live.pinned = live.coldLine = true
  // The key that brought the line may have emptied the box before the line was up.
  const box = await $.prompt.read()
  // A send during the read has taken the line down.
  if (live.coldLine && !box.text.trim()) t.event('cold.suggest', { shown: (await $.prompt.suggest({ text: handoffOf(live.suggested) })).isShown })
}

// A compact takes a while: whoever came back meanwhile keeps what they typed.
async function clearFill($: EngineInterface) {
  const text = (await $.prompt.read()).text.trim()
  if (text === FILL || isHandoff(text)) await $.prompt.fill({ text: '' }).catch(() => undefined)
}

type Timer = { cancel: () => void }
// seeded: the transcript was read, or a turn or reset made it stale; turns: prompts sent, so a read that a send overtook is dropped.
// suggested: the last dim suggestion since the last send, byPlugin when a plugin proposed it.
type Live = { ctx: Ctx; idle?: Timer; cold: Timer[]; pinned: boolean; coldLine?: boolean; endAt: number; tokens: number; coldShown: boolean; seeded: boolean; turns: number; suggested?: string; byPlugin?: boolean }

// A turn is no idle time; a compact or /clear drops the context the levels were counted on.
function stopIdle($: EngineInterface, live: Live, reset: boolean) {
  live.idle?.cancel()
  live.idle = undefined
  for (const timer of live.cold) timer.cancel()
  live.cold = []
  if (live.pinned) $.ui.status(undefined)
  live.pinned = live.coldLine = false
  if (reset) {
    live.ctx = { level: 0, at: 0 }
    live.tokens = 0
    live.seeded = true
  }
}

// Module state, not per register: one tail per process.
const waitSeen = new Map<string, number>()
let tailing = false

// Toasts other sessions' fresh waiting lines; the own id is read per line, as /clear changes it.
async function watchWaiting($: EngineInterface): Promise<void> {
  if (tailing) return
  tailing = true
  try {
    const timeoutMs = (await config($, await $.session.cwd())).toasts.waiting
    // A probe session's screen can end up in a public picture: no other session's name or branch on it.
    if (!timeoutMs || (await $.env.get('CLAUDZILLA_PROBE').catch(() => undefined))) return
    const path = await waitPath($)
    if (!path) return
    // shortcut: a line appended during the trim is lost, a few lines at most, only at session start; upgrade to a lock if it shows up
    // Owner-only at every start, so a folder or file an older herald made readable is fixed; umask 077 covers the trimmed copy.
    await $.process.run(['sh', '-c', 'umask 077; chmod 700 "${1%/*}" 2>/dev/null; chmod 600 "$1" 2>/dev/null; [ "$(wc -l < "$1")" -gt "$2" ] && tail -n "$3" "$1" > "$1.$$" && mv "$1.$$" "$1"', 'sh', path, '400', '200']).catch(() => undefined)
    let rest = ''
    for await (const { stream, text } of $.process.spawn({ argv: ['tail', '-n', '0', '-F', path] })) {
      if (stream !== 'stdout') continue
      const lines = (rest + text).split('\n')
      rest = lines.pop() ?? ''
      for (const raw of lines) {
        const w = parseWait(raw)
        const now = await $.clock.now()
        const skip = !w ? 'unparsed' : !isOtherWait(w, await $.session.id(), now) ? 'own or old' : !waitRepeat(waitSeen, w, now) ? 'repeat' : ''
        t.event('waiting.line', { kind: w?.kind, toast: !skip, skip }, skip ? 'debug' : 'info')
        if (w && !skip) $.ui.toast(waitToast(w), { timeoutMs })
      }
    }
  } finally {
    tailing = false
  }
}

// What announce needs from the module: the session's mode and config, and the found names.
type WaitCtx = { interactive: boolean; cfg: Promise<Config>; names: Map<string, string> }

// Every parsed sessions/*.json; unreadable or half-written files are skipped.
async function sessionFiles($: EngineInterface, dir: string): Promise<any[]> {
  const out: any[] = []
  for (const f of await $.fs.list(`${dir}/sessions`).catch(() => [])) {
    if (!f.name.endsWith('.json')) continue
    const s: any = await $.fs.read(`${dir}/sessions/${f.name}`).then(text => JSON.parse(text)).catch(() => undefined)
    if (s && typeof s === 'object') out.push(s)
  }
  return out
}

async function nameOf($: EngineInterface, names: Map<string, string>, dir: string, id: string): Promise<string | undefined> {
  if (names.has(id)) return names.get(id)
  const s = (await sessionFiles($, dir)).find(f => f.sessionId === id && typeof f.name === 'string')
  if (s) names.set(id, s.name)
  return s?.name
}

// title: a picked name waiting for the next prompt, picked at prompt count `at`; rule: its row's id; held: the row waits for the session to go idle; later: it waits for a turn end with no background work.
type Naming = { skips: number; pending: boolean; stopped: boolean; byHand: boolean; title?: string; at?: number; rule?: string; held?: boolean; later?: boolean }
// hidden: rule ids whose name never applied; turns: prompts sent so far; hookRan: the classic prompt hook has run once; sent: names herald ran /rename with; background: the last turn end left background work running.
type NameCtx = { cfg: Promise<Config>; names: Map<string, string>; given: Map<string, string>; stateOf: (id: string) => Naming; hidden: Set<string>; turns: () => number; hookRan: () => boolean; sent: Set<string>; background: () => boolean }

// The name rides in its rule row's id, so the row draws again after /reload-plugins. An id takes letters, digits, `-` and `_` only.
export const ruleId = (name: string) => `name-${name.replace(/[^a-z0-9-]/gi, ch => `_${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)}`
const ruleName = (id: string) => id.slice(5).replace(/_([0-9a-f]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))

// A random start letter breaks Haiku's habit of giving the same topic the same name, which would clash.
const LETTERS = 'bcdfghjklmnprstw'
// A task title has no start letter: one would bend the task words.
const namePrompt = (talk: string, tag: string, taken: string[] = [], task = false) =>
  `${task ? 'Give this session a short title that says what its task is: 2 to 4 lowercase words joined by hyphens, letters and digits only and at most 32 characters, such as fix-flaky-test. Reply with the title only.' : `Give this session a short, catchy one-word nickname that starts with the letter ${LETTERS[Math.floor(Math.random() * LETTERS.length)]}, whose sound or meaning nods to its topic. A made-up word is fine. Reply with the name only.`} Reply SKIP only when there is no topic yet, such as a bare greeting; any real question or task has a topic.${taken.length ? ` Already used, pick another: ${taken.join(', ')}.` : ''}\nProject: ${tag}\n\n${talk}`

// Appends one line to the shared file every session tails; $.fs.write would replace the whole file.
async function announce($: EngineInterface, c: WaitCtx, kind: Wait['kind'], detail: string): Promise<void> {
  // A throwaway test session (tmux probe) would toast every real session.
  if (!c.interactive || (await $.env.get('CLAUDZILLA_PROBE').catch(() => undefined))) return
  const { dir, toasts } = await c.cfg
  if (!toasts.waiting) return
  const path = await waitPath($)
  if (!path) return
  const id = await $.session.id()
  // The sessions file, not classic.SessionStart's session_title: cc-plugin-sec-default runs first and skips other plugins' classic.SessionStart.
  const name = (await nameOf($, c.names, dir, id)) || id.slice(0, 8)
  const git = await $.process.run(['git', '-C', await $.session.cwd(), 'branch', '--show-current']).catch(() => undefined)
  const branch = git?.exitCode === 0 ? git.stdout.trim() : ''
  const at = Math.floor((await $.clock.now()) / 1000)
  // Path and line ride as arguments, never in the script text. Owner-only: lines name sessions and branches, and chmod fixes a file made before.
  const r = await $.process.run(['sh', '-c', 'umask 077; mkdir -p "${1%/*}" && printf \'%s\\n\' "$2" >> "$1" && chmod 600 "$1"', 'sh', path, formatWait({ at, session: id, kind, name, branch, detail })])
  if (r.exitCode !== 0) throw new Error(`append exited ${r.exitCode}: ${r.stderr.trim()}`)
}

// The waiting name also sits in the store, which /reload-plugins keeps; one key per session id, so sessions never write the same key.
// shortcut: a session closed before its next prompt leaves its key, about 60 bytes; prune by age if the store grows.
const waitKey = (id: string) => `title:${id}`

// The engine's own title, herald's to replace: older Claude Code marks it 'derived', newer 'auto'.
// Claude Code 2.1.341 titles a branch "<first prompt> (Branch)" or "(Branch N)" and marks it 'user', as if the person typed it.
const engineNamed = (f: any) => f?.nameSource === 'derived' || f?.nameSource === 'auto' || (f?.nameSource === 'user' && / \(Branch(?: \d+)?\)$/.test(f?.name ?? ''))

// The waiting name, from module memory or, after /reload-plugins, from the store.
async function waitingTitle($: EngineInterface, given: Map<string, string>, st: Naming, id: string, turns: number, dir: string): Promise<string | undefined> {
  if (st.title || st.stopped || st.byHand) return st.title
  const kept = await $.store.get(waitKey(id)).catch(() => undefined)
  if (typeof kept !== 'string') return undefined
  // A rename made while the module was gone still wins: the store key may have outlived it.
  const own = (await sessionFiles($, dir)).find(f => f.sessionId === id)
  if (!engineNamed(own)) return undefined
  Object.assign(st, { title: kept, at: turns, rule: ruleId(kept) })
  given.set(kept, id)
  return st.title
}

function hide($: EngineInterface, hidden: Set<string>, rule: string) {
  hidden.add(rule)
  $.ui.invalidate('ui.render')
}

export const HOLD_MS = 2000

// A row placed while a turn runs lands inside it, such as between an agent's report row and the answer, so a session not idle holds it and looks again every HOLD_MS.
// A poll, not a session.state hook: Claude Code 2.1.326 has no such event, and one unknown event stops the whole module loading.
// shortcut: held and later live in module memory, so /reload-plugins while a rule waits drops the rule (the name still applies); keep it in $.store if that shows up.
async function placeRule($: EngineInterface, st: Naming, id: string, hidden: Set<string>, background: () => boolean): Promise<void> {
  const rule = st.rule
  // A /clear since the pick: the rule belongs to the old chat.
  if (!rule || hidden.has(rule) || (await $.session.id()) !== id) {
    st.held = st.later = false
    return
  }
  // A background shell leaves the session idle, and its end starts another turn under the same answer; nameSession tries again at the next turn end.
  if (background()) {
    if (!st.later) t.event('name.place', { later: true })
    st.held = false
    st.later = true
    return
  }
  st.later = false
  const was = st.held
  const status = (await $.session.info().catch(() => undefined))?.state?.status
  st.held = status !== undefined && status !== 'idle'
  if (st.held) {
    try {
      $.clock.after(HOLD_MS, () => void (st.held && placeRule($, st, id, hidden, background).catch(err => t.error('name.place.failed', err))))
      if (!was) t.event('name.place', { held: true })
      return
    } catch {
      st.held = false
    }
  }
  const placed = await $.ui.place({ id: rule }).catch(() => undefined)
  t.event('name.place', { isPlaced: !!placed?.isPlaced })
}

// The per-user private dir that rules-guard.mjs and folio use; sh makes and checks it, as $.fs can't see owner or mode. Undefined when the check fails.
async function stateDir($: EngineInterface): Promise<string | undefined> {
  try {
    const r = await $.process.run(['sh', '-c', 'd="$1/claudzilla-rules-$(id -u)"; mkdir -m 700 -p "$d" 2>/dev/null; [ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ] && case "$(ls -ld "$d")" in d???--[-S]--[-T]*) printf %s "$d" ;; *) exit 1 ;; esac', 'sh', (await $.env.get('TMPDIR')) || '/tmp'])
    return r.exitCode === 0 && r.stdout ? r.stdout : undefined
  } catch {
    return undefined
  }
}

// rules-guard sends this file's name as the session title with the next prompt, which shows no chat row. False when the dir check or the write fails.
async function handTitle($: EngineInterface, id: string, title: string): Promise<boolean> {
  const dir = await stateDir($)
  if (!dir) return false
  return $.fs.write(`${dir}/title-${String(id).replace(/[^\w-]/g, '')}`, title).then(() => true, () => false)
}

// The old way, with the engine's `/rename` row in the chat. A refusal stops naming, unless the caller retries a turn later.
async function renameTo($: EngineInterface, c: NameCtx, st: Naming, id: string, full: string, retry = false): Promise<boolean> {
  st.title = undefined
  await $.store.delete(waitKey(id)).catch(() => undefined)
  // Before the run: its output row can draw before the run resolves. A rule row already placed shows the name, so the row stays the engine's.
  if (st.rule !== ruleId(full)) c.sent.add(full)
  try {
    await $.command.run({ command: 'rename', args: full })
  } catch (err) {
    c.sent.delete(full)
    t.error('name.rename.failed', err)
    if (retry) return false
    st.stopped = true
    if (st.rule) hide($, c.hidden, st.rule)
    return false
  }
  if (!st.byHand) c.names.set(id, full)
  return true
}

const takenNames = (files: any[]) => new Set(files.map(f => (typeof f.name === 'string' ? f.name.toLowerCase() : '')).filter(Boolean))

// A handoff carries on its parent's work: the name /clear left stays, the person's too, numbered by the session's place in the chain.
// Runs on the note's own prompt, so a session of one prompt gets its number, and needs no memory of who gave the name.
async function numberHandoff($: EngineInterface, c: NameCtx, note: string): Promise<void> {
  const id = await $.session.id()
  const st = c.stateOf(id)
  if (st.pending || st.stopped || st.byHand || st.title) return
  const { dir, names } = await c.cfg
  if (names === 'off') return
  const files = await sessionFiles($, dir)
  const own = files.find(f => f.sessionId === id && typeof f.name === 'string')
  // A parent with no name yet leaves the engine's title: nameSession names it from the ask.
  if (!own || engineNamed(own)) return
  const name = chainName(own.name, note)
  const taken = takenNames(files)
  const full = taken.has(name.toLowerCase()) ? numbered(name, taken) : name
  // rules-guard or the classic hook applies the title with this prompt, whichever runs; the rule row waits for the turn's end.
  Object.assign(st, { title: full, at: c.turns(), rule: ruleId(full), later: true })
  c.hidden.delete(ruleId(full))
  // A name the person set stays theirs with its number, so a later /clear keeps it.
  if (c.given.has(own.name)) c.given.set(full, id)
  t.event('name.pick', { source: 'chain', handed: await handTitle($, id, full) })
}

// At most one naming attempt at a time per session; the model call runs detached from the turn.
// The name goes out with the next prompt (classic.UserPromptSubmit), so no `/rename` row shows; a rule row under this answer says it.
async function nameSession($: EngineInterface, c: NameCtx): Promise<void> {
  const { cfg, given } = c
  const id = await $.session.id()
  const st = c.stateOf(id)
  // Once the name applied, naming stops but a rule that waits on background work still places.
  if (st.later) await placeRule($, st, id, c.hidden, c.background)
  if (st.pending || st.stopped || st.byHand) return
  st.pending = true
  try {
    const { dir, names } = await cfg
    if (names === 'off') return
    const task = names === 'task'
    const title = await waitingTitle($, given, st, id, c.turns(), dir)
    // A turn with no prompt since the pick, such as an agent's report: the name waits on.
    if (title && st.at === c.turns()) return
    // A prompt went by and the name still waits: a guard plugin skipped the prompt hook.
    if (title) {
      // rules-guard applies the title it was handed; the sessions file shows it.
      const own = (await sessionFiles($, dir)).find(f => f.sessionId === id)
      if (own?.name === title) {
        st.title = undefined
        await $.store.delete(waitKey(id)).catch(() => undefined)
        st.stopped = true
        c.names.set(id, title)
        t.event('name.apply', { via: 'guard' })
        return
      }
      t.event('name.apply', { via: 'rename' })
      await renameTo($, c, st, id, title)
      return
    }
    const pick = (reply: string) => (task ? pickTask(reply, tag) : pickName(reply))
    // Read fresh each time: only the engine's own title is herald's to replace, and a rename by anyone changes it.
    const own = (await sessionFiles($, dir)).find(f => f.sessionId === id && typeof f.name === 'string')
    // A /rename marks herald's own name as the user's; under a new id (/clear, handoff) it is still herald's to replace.
    const ours = typeof own?.name === 'string' && given.has(own.name) && given.get(own.name) !== id
    if (!engineNamed(own) && !ours) {
      if (own) st.stopped = true
      return
    }
    const msgs = await $.session.messages().catch(() => undefined)
    if (!msgs) return
    const takenSet = async () => takenNames(await sessionFiles($, dir))
    // The pick waits for the next prompt under a rule row.
    const apply = async (full: string, data: Record<string, unknown>) => {
      t.event('name.pick', data)
      if (st.byHand) return
      given.set(full, id)
      // A prompt went by and the classic hook never ran: a guard skips it, so a waiting title would only apply a turn late.
      // A refused /rename, such as right after the person stopped a turn, falls through: the rule shows the name and the next turn renames.
      if (c.turns() > 0 && !c.hookRan()) {
        // The title goes through rules-guard, a command hook the guard doesn't skip; /rename stays the fallback without it.
        if (await handTitle($, id, full)) t.event('name.title', { hook: 'skipped' })
        else {
          t.event('name.apply', { via: 'rename', hook: 'skipped' })
          if (await renameTo($, c, st, id, full, true)) return
        }
      }
      st.title = full
      st.at = c.turns()
      st.rule = ruleId(full)
      c.hidden.delete(st.rule)
      // shortcut: an id past 64 characters (a name of many non-ASCII letters) is refused, so no rule shows; keep such names in module memory if they show up.
      await $.store.set(waitKey(id), full).catch(() => undefined)
      await placeRule($, st, id, c.hidden, c.background)
    }
    // A handoff note's head is the old session's state: only the user's ask after it, if any, says what this one is about.
    const said = msgs.flatMap(m => {
      const text = m.text && askOf(m.text)
      return text ? [{ role: m.role, text }] : []
    })
    const talk = said.map(m => `${m.role}: ${m.text}`).join('\n').slice(0, 2000)
    if (!talk) return
    const tag = projectTag(await $.session.root())
    if (!tag) return
    let callWhy: string | undefined
    const ask = async (taken: string[] = []): Promise<string | undefined> => {
      callWhy = undefined
      const r = await $.model.complete({ model: 'haiku', prompt: namePrompt(talk, tag, taken, task), effort: 'low', maxTokens: 32, timeoutMs: 15_000 }).catch(() => undefined)
      if (!r) callWhy = 'call:threw'
      else if (!r.isAnswered) callWhy = `call:${r.reason}`
      return r?.isAnswered ? r.text : undefined
    }
    const rejected = (r: string | undefined) => callWhy ?? (r !== undefined && isSkip(r) ? 'skips' : `reply:${r?.trim().length}`)
    let why = ''
    let source: 'haiku' | 'fallback' = 'haiku'
    let full: string | undefined
    // A greeting has no topic yet: skip the model rather than trust it to answer SKIP.
    const short = said.filter(m => m.role === 'user').map(m => m.text).join(' ').split(/\s+/).filter(Boolean).length < 3
    const reply = short ? 'SKIP' : await ask()
    if (reply !== undefined && isSkip(reply) && ++st.skips < 3) {
      t.event('name.skip', { reason: short ? 'short' : 'unclear', skips: st.skips })
      return
    }
    const first = reply !== undefined && !isSkip(reply) ? pick(reply) : undefined
    let taken = await takenSet()
    let second: string | undefined
    if (first && !taken.has(`${tag}-${first}`)) full = `${tag}-${first}`
    else if (!first && (reply === undefined || isSkip(reply))) why = rejected(reply)
    // A clash or an unusable reply gets one more ask; a nickname gets a new start letter.
    else {
      const again = await ask([...taken].filter(n => n.startsWith(`${tag}-`)))
      taken = await takenSet()
      second = again !== undefined && !isSkip(again) ? pick(again) : undefined
      if (second && !taken.has(`${tag}-${second}`)) full = `${tag}-${second}`
      else why = second ? 'clash' : rejected(again)
    }
    if (!full) {
      // Two sessions on the same task ask the same title: a number keeps the task in it.
      const title = task ? (second ?? first) : undefined
      // A fallback name stays for the session, so a failed pick waits for more talk, sharing the 3 turns SKIP gets.
      if (!title && ++st.skips < 3) {
        t.event('name.skip', { reason: why, skips: st.skips })
        return
      }
      source = 'fallback'
      full = title ? numbered(`${tag}-${title}`, taken) : freeName(tag, taken)
    }
    if (!full) {
      st.stopped = true
      t.event('name.skip', { reason: 'no free name' })
      return
    }
    await apply(full, source === 'fallback' ? { source, why, chars: talk.length } : { source, chars: talk.length })
  } finally {
    st.pending = false
  }
}

export const register: Register = on => {
  let note: string | undefined
  let interactive = false
  let cfg: Promise<Config> = Promise.resolve({ dir: '', base: 0, cold: 0, toasts: toastTimes([]), names: 'task' })
  // Session id to the name in its sessions file; found names only, so a file written later is still found.
  const names = new Map<string, string>()
  // Name herald picked to the session id it picked it for. Module memory lasts across /clear but not /reload-plugins, after which herald keeps the name.
  const given = new Map<string, string>()
  const naming = new Map<string, Naming>()
  // shortcut: module memory, so /reload-plugins draws a hidden rule again; keep it in $.store if that shows up.
  const hidden = new Set<string>()
  // shortcut: module memory, so after /reload-plugins herald's /rename output row draws as the engine's again; keep it in $.store if that shows up.
  const sent = new Set<string>()
  // cc-plugin-sec-default skips a user plugin's classic.UserPromptSubmit on some sign-ins, so the hook may never run.
  let hookRan = false
  // From the Stop hook, which runs before turn.complete; a skipped Stop hook leaves it false, so the rule places as before.
  let background = false
  let colors = DEFAULTS.shared
  const stateOf = (id: string): Naming => {
    let st = naming.get(id)
    if (!st) naming.set(id, (st = { skips: 0, pending: false, stopped: false, byHand: false }))
    return st
  }
  const wrote = (err: unknown) => t.error('waiting.write.failed', err)
  const ctx = (): WaitCtx => ({ interactive, cfg, names })
  const nameCtx = (): NameCtx => ({ cfg, names, given, stateOf, hidden, turns: () => live.turns, hookRan: () => hookRan, sent, background: () => background })
  // Module memory, not $.store: the store is shared by every open session, and context is this session's own.
  const live: Live = { ctx: { level: 0, at: 0 }, cold: [], pinned: false, endAt: 0, tokens: 0, coldShown: false, seeded: false, turns: 0 }

  on('session.start', async ($, e, next) => {
    await t.start(traceIo($))
    const started = await next(e)
    t.event('update.start', { interactive: !!e.isInteractive })
    interactive = !!e.isInteractive
    if (!e.isInteractive) return started
    // A hot reload starts a fresh module that never pinned the old instance's reminder, so it would stay up.
    $.ui.status(undefined)
    live.pinned = live.coldLine = false
    cfg = config($, e.cwd)
    void readPalette($).then(p => (colors = p.palette.shared), () => undefined)
    const startedS = Math.floor((await $.clock.now()) / 1000)
    // session.start is awaited before the first prompt: the watch runs on detached, for the module's life.
    void watch($, startedS, text => (note = text), async () => (await cfg).toasts.update).catch(err => t.error('update.watch.failed', err))
    void watchWaiting($).catch(err => t.error('waiting.watch.failed', err))
    return started
  })

  // A background agent's report starts another main turn, so done and naming wait for the last one. A plugin's or a nested agent reports to no main turn.
  on('turn.complete', ($, e, next) => {
    // A new main-chat reply makes the last suggestion stale, even with no send (a background agent's report);
    // ballot suggests after its own next, so this clear comes first.
    if (!e.agentId) Object.assign(live, { suggested: undefined, byPlugin: false })
    if (e.reason === 'answer' && !e.agentId)
      void $.agent
        .list()
        .catch(() => [])
        .then(agents => {
          if (agents.some(a => !a.spawnedBy && !a.parentId && ['pending', 'running', 'waiting'].includes(a.status))) return
          if (interactive) void nameSession($, nameCtx()).catch(err => t.error('name.failed', err))
          return announce($, ctx(), 'done', '')
        })
        .catch(wrote)
    return next(e)
  })

  on('classic.Stop', ($, e, next) => {
    background = !!e.background_tasks?.length
    return next(e)
  })

  // A rename from anyone but herald is the person's and stays. A plugin's own call skips its own hooks, so nameSession checks byHand itself.
  on('command.run', { command: 'rename' }, async ($, e, next) => {
    if (e.origin.kind === 'plugin' && e.origin.name === 'herald') return next(e)
    const id = await $.session.id()
    const st = stateOf(id)
    st.byHand = true
    // A name still waiting is dropped, and its rule with it; an applied name's rule stays as the record, unless it was never placed.
    if (st.title && st.rule) hide($, hidden, st.rule)
    st.held = st.later = false
    st.title = undefined
    void $.store.delete(waitKey(id)).catch(() => undefined)
    // $.fs has no delete: an empty file is none, so rules-guard can't overwrite the person's name.
    await handTitle($, id, '')
    // The person may /rename to herald's own name to keep it.
    if (typeof e.args === 'string') given.delete(e.args.trim())
    t.event('name.hand', { origin: e.origin.kind })
    const r = await next(e)
    names.delete(id)
    return r
  })

  // A subagent's prompt blocks on the user too. AskUserQuestion is written by its tool call.
  on('classic.PermissionRequest', ($, e, next) => {
    if (e.tool_name !== 'AskUserQuestion') void announce($, ctx(), 'wait', `${e.tool_name} permission`).catch(wrote)
    return next(e)
  })

  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) => {
    void announce($, ctx(), 'wait', 'question').catch(wrote)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    stopIdle($, live, false)
    live.tokens = 0
    live.coldShown = false
    live.seeded = true
    live.suggested = undefined
    live.byPlugin = false
    live.turns++
    t.turn()
    void t.flush(traceIo($))
    if (interactive && isNote(e.text)) await numberHandoff($, nameCtx(), e.text).catch(err => t.error('name.failed', err))
    if (note === undefined) return next(e)
    t.event('update.note', { injected: true })
    const context = [...(e.context ?? []), note]
    note = undefined
    return next({ ...e, context })
  })

  // A hook's session title shows no row in the chat, where /rename shows its echo. A blocked prompt applies no title.
  on('classic.UserPromptSubmit', async ($, e, next) => {
    hookRan = true
    const r = await next(e)
    // Only an interactive session gets a name.
    if (!interactive) return r
    const id = await $.session.id()
    const st = stateOf(id)
    const title = await waitingTitle($, given, st, id, live.turns, (await cfg).dir)
    if (!title || r.block) return r
    st.title = undefined
    void $.store.delete(waitKey(id)).catch(() => undefined)
    // The sessions file may lag the title: herald is done with this id either way.
    st.stopped = true
    names.set(id, title)
    t.event('name.apply', { via: 'hook' })
    return { ...r, sessionTitle: title }
  })

  // Both rule hooks run next even when they replace the row: plugins beneath still track it, as folio spaces the row under the rule.
  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    const { id, plugin } = e.props
    const native = await next(e)
    return plugin === 'herald' && e.surface === 'terminal' && id.startsWith('name-') && !hidden.has(id) ? drawRule($, e, ruleName(id), colors) : native
  })

  // Herald's own /rename shows the rule in place of the engine's `Session renamed to:` row. The echo row above it reaches no plugin hook.
  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    const { command, args, isErrored } = e.props
    const native = await next(e)
    return command === 'rename' && !isErrored && e.surface === 'terminal' && sent.has(args) ? drawRule($, e, args, colors) : native
  })

  on('session.measure', async ($, e, next) => {
    // A headless run would spend the point where nobody sees the toast.
    if (interactive && e.changed.includes('rateLimits')) {
      const { toasts, marks } = crossed(e.rateLimits, ((await $.store.get('usage')) ?? {}) as Record<string, Mark>, await $.clock.now())
      if (marks) await $.store.set('usage', marks)
      const timeoutMs = (await cfg).toasts.usage
      for (const text of toasts) {
        t.event('usage.toast', { text })
        if (timeoutMs) $.ui.toast(text, { timeoutMs })
      }
    }
    const tokens = e.context.tokens
    if (interactive && e.changed.includes('context') && tokens) {
      const { dir, base: b, cold, toasts } = await cfg
      const shown = contextToast(tokens, b, live.ctx, await $.clock.now())
      live.ctx = shown.ctx
      live.endAt = await $.clock.now()
      live.tokens = tokens
      live.seeded = true
      if (shown.text) {
        t.event('context.toast', { level: live.ctx.level, idle: false })
        if (toasts.context) $.ui.toast(shown.text, { timeoutMs: toasts.context })
      }
      stopIdle($, live, false)
      // session.measure comes only after a turn: away from the keyboard, a timer pins the reminder under the prompt
      // until the next turn, as a toast lasts 60 s at most.
      if (b > 0 && tokens >= b) {
        try {
          live.idle = $.clock.after(EVERY_MS, () => {
            t.event('context.toast', { level: live.ctx.level, idle: true })
            $.ui.status(contextText(live.ctx.level))
            live.pinned = true
            void $.clock.now().then(at => (live.ctx = { ...live.ctx, at }))
          })
        } catch {
          live.idle = undefined
        }
        const auto = cold > 0 && tokens >= cold * b
        try {
          live.cold = [$.clock.after(FILL_MS, () => void coldFill($, dir, auto, toasts.cacheCold, live).catch(err => t.error('cold.fill.failed', err)))]
          if (auto) live.cold.push($.clock.after(AUTO_MS, () => void coldCompact($, dir, live).catch(err => t.error('cold.compact.failed', err))))
          // A compact sent once the cache is cold reads it all back: past the hour the offer is a handoff.
          live.cold.push($.clock.after(HOUR, () => void coldHandoff($, dir, live).catch(err => t.error('cold.handoff.failed', err))))
        } catch {
          live.cold = []
        }
      }
    }
    return next(e)
  })

  on('prompt.edit', ($, e, next) => {
    // No await before this check: a key never waits on a read.
    if (interactive && !live.coldShown && (live.tokens > 0 || !live.seeded)) void coldStatus($, live, cfg).catch(err => t.error('cold.status.failed', err))
    const box = next(e)
    // Cold line still up and the box emptied: offer the handoff again, dim, Tab to take.
    if (live.coldLine)
      void Promise.resolve(box)
        .then(async b => b.text.trim() || t.event('cold.suggest', { shown: (await $.prompt.suggest({ text: handoffOf(live.suggested) })).isShown }))
        .catch(err => t.error('cold.suggest.failed', err))
    return box
  })

  // The reply's next step, for a cold handoff to carry. A plugin's text (ballot's) beats the engine's own guess,
  // which ballot may rewrite in a hook after this one. Herald's own suggestions skip its own hook.
  on('prompt.suggest', ($, e, next) => {
    const kept = e.origin.kind === 'plugin' || !live.byPlugin
    if (kept) Object.assign(live, { suggested: e.text, byPlugin: e.origin.kind === 'plugin' })
    t.event('cold.carry', { origin: e.origin.kind === 'plugin' ? e.origin.name : e.origin.kind, kept, handoff: isHandoff(e.text.trim()) }, kept ? 'info' : 'debug')
    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    // A precompute installs nothing, and a subagent's compact leaves the main context as it was.
    if (e.trigger !== 'precompute' && !e.agentId && !result.skip) {
      stopIdle($, live, true)
      await clearFill($)
    }
    return result
  })

  on('session.end', async ($, e, next) => {
    stopIdle($, live, true)
    await t.flush(traceIo($))
    return next(e)
  })
}
