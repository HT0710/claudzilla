import { expect, mock, test } from 'claude-code/testing'

import type { On } from 'claude-code'

import { AUTO_MS, CHECK_MS, coldText, contextToast, crossed, due, EVERY_MS, FILL_MS, FIND, HANDOFF, handoffOf, HOLD_MS, HOUR, formatWait, isOtherWait, parse, parseWait, ruleId, toastTimes, ttlOf, waitRepeat, waitToast } from '../hooks/register'
import type { Wait } from '../hooks/register'
import { NAMES, askOf, chainName, freeName, isSkip, numbered, pickName, pickTask, projectTag } from '../hooks/names'

const S = 1_000_000
const ran = (exitCode: number, stdout: string) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
const FOUND = ran(0, '/repo\n/repo/.git\n')
const line = (at: number, kind: string, text: string) => `${at}\t${kind}\t${text}\n`
const FAIL = 'claudzilla: auto-update to v1.3.0 failed - ask Claude to debug it (log: /repo/.git/claudzilla-update.log)'

type Piece = { stream: 'stdout' | 'stderr'; text: string }
// The module types carry no timers; the test runner has them.
const tick = () => new Promise(resolve => (globalThis as any).setTimeout(resolve, 5))
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await tick()
}

// The test's `$` has no `process`, so the watch is driven the way a session drives it: through session.start.
// The update FIND gets `found`; other runs (git, the waiting append and trim) are recorded and answer `main`.
// Spawns route by path: the waiting tail takes `wait`, any other the update `pieces`.
function session(on: On, pieces: Piece[], opts: { found?: ReturnType<typeof ran>; wait?: (Piece | Promise<unknown>)[]; append?: ReturnType<typeof ran>; noState?: boolean } = {}) {
  const seen = { toasts: [] as string[], argv: [] as readonly string[], ran: false, spawned: false, runs: [] as (readonly string[])[], waitSpawns: 0, id: 's1', timeouts: [] as unknown[] }
  on('clock.now', () => ({ value: S * 1000 }))
  on('process.run', (_, e) => {
    if (e.argv[2] === FIND) {
      seen.ran = true
      return opts.found ?? FOUND
    }
    // The private state dir check, as folio and herald run it.
    if (e.argv[0] === 'sh' && e.argv[2]?.includes('claudzilla-rules-')) return opts.noState ? ran(1, '') : ran(0, '/state')
    seen.runs.push(e.argv)
    if (opts.append && e.argv[0] === 'sh' && e.argv.at(-2)?.endsWith('waiting.events')) return opts.append
    return ran(0, 'main\n')
  })
  on('process.spawn', async function* (_, e) {
    if (e.argv.some(a => a.endsWith('waiting.events'))) {
      seen.waitSpawns++
      for (const piece of opts.wait ?? []) if (piece instanceof Promise) await piece
        else yield piece
      return { value: { code: 0, signal: null } }
    }
    seen.spawned = true
    seen.argv = e.argv
    for (const piece of pieces) yield piece
    return { value: { code: 0, signal: null } }
  })
  on('ui.toast', (_, e) => {
    seen.toasts.push(e.text)
    seen.timeouts.push(e.timeoutMs)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  return seen
}
const start = { cwd: '/proj', surface: 'terminal' as const, isInteractive: true }
const END = line(S, 'live', 'end')

test('parse reads epoch, kind and text', () => {
  expect(parse(`${S}\tlive\tclaudzilla: updating to v1.2.0`)).toEqual({ at: S, kind: 'live', text: 'claudzilla: updating to v1.2.0' })
})

test('parse refuses a malformed line', () => {
  expect(parse('x\tlive\ttext')).toBeUndefined()
  expect(parse(`${S}\tother\ttext`)).toBeUndefined()
  expect(parse('')).toBeUndefined()
})

const W: Wait = { at: S, session: 's1', kind: 'wait', name: 'claudzilla-35', branch: 'main', detail: 'Bash permission' }

test('formatWait writes six tab fields and flattens tabs and newlines in name and branch', () => {
  expect(formatWait(W)).toBe(`${S}\ts1\twait\tclaudzilla-35\tmain\tBash permission`)
  expect(formatWait({ ...W, name: 'a\tb\nc', branch: 'x\ty' }).split('\t')).toEqual([`${S}`, 's1', 'wait', 'a b c', 'x y', 'Bash permission'])
})

test('parseWait reads formatWait back and refuses malformed lines', () => {
  expect(parseWait(formatWait(W))).toEqual(W)
  expect(parseWait(formatWait({ ...W, detail: 'a\tb' }))).toEqual({ ...W, detail: 'a\tb' })
  expect(parseWait(`${S}\ts1\tother\tn\tb\td`)).toBeUndefined()
  expect(parseWait(`x\ts1\twait\tn\tb\td`)).toBeUndefined()
  expect(parseWait(`${S}\ts1\twait\tn\tb`)).toBeUndefined()
})

test('waitToast names the session, reason and branch', () => {
  expect(waitToast(W)).toBe('! claudzilla-35 waits on you · Bash permission · ⎇ main')
  expect(waitToast({ ...W, kind: 'done', detail: '' })).toBe('✓ claudzilla-35 done · ⎇ main')
  expect(waitToast({ ...W, kind: 'done', name: 'n', branch: '', detail: '' })).toBe('✓ n done')
})

test('waitRepeat: one toast per session and kind per 30 s, whatever the detail', () => {
  const T = S * 1000
  const seen = new Map<string, number>()
  expect(waitRepeat(seen, W, T)).toBe(true)
  expect(waitRepeat(seen, { ...W, detail: 'Edit permission' }, T + 1000)).toBe(false)
  expect(waitRepeat(seen, { ...W, kind: 'done' }, T + 1000)).toBe(true)
  expect(waitRepeat(seen, { ...W, session: 's2' }, T + 1000)).toBe(true)
  expect(waitRepeat(seen, W, T + 29_999)).toBe(false)
  expect(waitRepeat(seen, W, T + 30_000)).toBe(true)
})

test('isOtherWait skips the own session and lines over 10 s old', () => {
  const now = S * 1000
  expect(isOtherWait(W, 's1', now)).toBe(false)
  expect(isOtherWait({ ...W, session: 's2', at: S - 11 }, 's1', now)).toBe(false)
  expect(isOtherWait({ ...W, session: 's2', at: S - 10 }, 's1', now)).toBe(true)
  expect(isOtherWait({ ...W, session: 's2' }, 's1', now)).toBe(true)
})

test('due: start lines within 30 s of the session start', () => {
  expect(due({ at: S - 30, kind: 'start', text: '' }, S)).toBe(true)
  expect(due({ at: S + 30, kind: 'start', text: '' }, S)).toBe(true)
  expect(due({ at: S - 31, kind: 'start', text: '' }, S)).toBe(false)
  expect(due({ at: S + 31, kind: 'start', text: '' }, S)).toBe(false)
})

test('due: live and fail lines from the session start on', () => {
  expect(due({ at: S, kind: 'live', text: '' }, S)).toBe(true)
  expect(due({ at: S + 600, kind: 'fail', text: '' }, S)).toBe(true)
  expect(due({ at: S - 6, kind: 'live', text: '' }, S)).toBe(false)
})

// The SessionStart hook's job may write before the mod reads its clock.
test('due: live lines up to 5 s before the session start', () => {
  expect(due({ at: S - 5, kind: 'live', text: '' }, S)).toBe(true)
})

test('toasts due lines and skips the rest', async ($, on) => {
  const seen = session(on, [
    { stream: 'stdout', text: line(S - 100, 'live', 'old') + line(S, 'start', 'claudzilla: update available') },
    { stream: 'stdout', text: line(S + 5, 'live', 'claudzilla: updating to v1.2.0') + END },
  ])
  await $.session.start(start)
  await until(() => seen.toasts.includes('end'))
  expect(seen.argv).toEqual(['tail', '-n', '20', '-F', '/repo/.git/claudzilla-update.events'])
  expect(seen.toasts).toEqual(['claudzilla: update available', 'claudzilla: updating to v1.2.0', 'end'])
})

test('joins a line split across pieces', async ($, on) => {
  const seen = session(on, [
    { stream: 'stdout', text: `${S}\tlive\tclaudzilla: upd` },
    { stream: 'stdout', text: 'ated to v1.2.0 - restart Claude to apply\n' + END },
  ])
  await $.session.start(start)
  await until(() => seen.toasts.includes('end'))
  expect(seen.toasts).toEqual(['claudzilla: updated to v1.2.0 - restart Claude to apply', 'end'])
})

test('a line tail re-reads after a trim toasts once', async ($, on) => {
  const again = line(S + 5, 'live', 'claudzilla: updated to v1.2.0 - restart Claude to apply')
  const seen = session(on, [{ stream: 'stdout', text: again }, { stream: 'stdout', text: again + END }])
  await $.session.start(start)
  await until(() => seen.toasts.includes('end'))
  expect(seen.toasts).toEqual(['claudzilla: updated to v1.2.0 - restart Claude to apply', 'end'])
})

test('re-runs the update hook in timer mode every CHECK_MS', async ($, on) => {
  const runs: (readonly string[])[] = []
  const clock = mock.clock(on, { now: S * 1000 })
  on('process.run', (_, e) => {
    runs.push(e.argv)
    return FOUND
  })
  on('process.spawn', async function* () {
    return { value: { code: 0, signal: null } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const hook = ['env', 'CLAUDZILLA_UPDATE_TIMER=1', 'sh', '/repo/claude/hooks/claudzilla-update.sh']
  const hooks = () => runs.filter(argv => argv[0] === 'env')
  await $.session.start(start)
  await until(() => runs.some(argv => argv[0] === 'sh'))
  await tick()
  expect(hooks()).toEqual([])
  await clock.advance(CHECK_MS)
  expect(hooks()).toEqual([hook])
  await clock.advance(CHECK_MS)
  expect(hooks()).toEqual([hook, hook])
  // A second session.start in the same module keeps one timer.
  const finds = runs.filter(argv => argv[0] === 'sh').length
  await $.session.start(start)
  await until(() => runs.filter(argv => argv[0] === 'sh').length > finds)
  await tick()
  await clock.advance(CHECK_MS)
  expect(hooks()).toHaveLength(3)
})

test('ignores stderr, such as tail waiting for a missing file', async ($, on) => {
  const seen = session(on, [
    { stream: 'stderr', text: line(S, 'live', 'not a toast') },
    { stream: 'stdout', text: END },
  ])
  await $.session.start(start)
  await until(() => seen.toasts.includes('end'))
  expect(seen.toasts).toEqual(['end'])
})

test('does nothing when the repo is not found', async ($, on) => {
  const seen = session(on, [{ stream: 'stdout', text: END }], { found: ran(1, '') })
  await $.session.start(start)
  await until(() => seen.ran)
  for (let i = 0; i < 10; i++) await tick()
  expect(seen.spawned).toBe(false)
  expect(seen.toasts).toEqual([])
})

test('a fail line reaches the next prompt once, with the log and retry command', async ($, on) => {
  const seen = session(on, [{ stream: 'stdout', text: line(S, 'fail', FAIL) }])
  await $.session.start(start)
  await until(() => seen.toasts.length > 0)
  const first = await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  const second = await $.prompt.submit({ text: 'again', wait: false, origin: { kind: 'composer' } })
  const note = 'context' in first ? first.context?.find(c => c.includes('claudzilla-update.log')) : undefined
  expect(note).toContain('/repo/.git/claudzilla-update.log')
  expect(note).toContain('git -C /repo merge --ff-only v1.3.0 && /repo/install.sh')
  expect('context' in second && second.context?.some(c => c.includes('claudzilla-update.log'))).not.toBe(true)
})

test('a fail line without a target retries to the upstream branch', async ($, on) => {
  const seen = session(on, [{ stream: 'stdout', text: line(S, 'fail', 'claudzilla: auto-update failed - ask Claude to debug it (log: /repo/.git/claudzilla-update.log)') }])
  await $.session.start(start)
  await until(() => seen.toasts.length > 0)
  const first = await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  expect('context' in first && first.context?.some(c => c.includes('git -C /repo merge --ff-only @{u} && /repo/install.sh'))).toBe(true)
})

test('a non-interactive session starts no watch', async ($, on) => {
  const seen = session(on, [{ stream: 'stdout', text: END }])
  await $.session.start({ cwd: '/proj', surface: null, isInteractive: false })
  for (let i = 0; i < 10; i++) await tick()
  expect(seen.ran).toBe(false)
})

// The tracer writes through fs.write; the harness has no fs, so these answer beneath the mod and keep what it writes.
function sink(on: any, part: string) {
  const files = new Map<string, string>()
  on('env.get', (_: any, e: any) => ({ value: ({ CLAUDE_CONFIG_DIR: '/cfg', HOME: '/home/u' } as Record<string, string>)[e.name] }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.read', (_: any, e: any) => (e.path.endsWith('.off') ? { deny: 'no marker' } : { value: '' }))
  on('fs.write', (_: any, e: any) => { files.set(e.path, e.text); return { value: undefined } })
  on('session.end', () => ({ sessionId: 's1' }))
  return (): any[] => (files.get(`/cfg/claudzilla-trace/s1.${part}.jsonl`) ?? '').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
}

test('traces the toast shown', async ($, on) => {
  const seen = session(on, [{ stream: 'stdout', text: line(S, 'live', 'claudzilla: updating to v1.2.0') + END }])
  const rows = sink(on, 'herald')
  await $.session.start(start)
  await until(() => seen.toasts.includes('end'))
  await $.session.end({ reason: 'other' })
  expect(rows().find(r => r.event === 'update.line' && r.data.kind === 'live')?.data).toMatchObject({ toast: true })
})

const NOW = Date.parse('2026-10-21T10:00:00Z')
const IN_2H = '2026-10-21T12:10:00Z'
const lim = (kind: string, percentUsed: number, resetsAt = IN_2H) => ({ kind, percentUsed, resetsAt })

test('crossed: toasts the highest new point once per window', () => {
  const first = crossed([lim('five_hour', 77)], {}, NOW)
  expect(first.toasts).toEqual(['5-hour usage 77% · resets in 2h10m'])
  expect(first.marks).toEqual({ five_hour: { resetsAt: IN_2H, at: 75 } })
  expect(crossed([lim('five_hour', 80)], first.marks!, NOW)).toEqual({ toasts: [] })
  expect(crossed([lim('five_hour', 91)], first.marks!, NOW).toasts).toEqual(['5-hour usage 91% · resets in 2h10m'])
})

test('crossed: below 50 or an unknown window toasts nothing', () => {
  expect(crossed([lim('five_hour', 49.9), lim('spend_limit', 99)], {}, NOW)).toEqual({ toasts: [] })
})

test('crossed: the weekly window counts in days', () => {
  expect(crossed([lim('seven_day', 50, '2026-10-24T13:00:00Z')], {}, NOW).toasts).toEqual(['weekly usage 50% · resets in 3d3h'])
})

test('crossed: a past reset starts a new window', () => {
  const old = { five_hour: { resetsAt: '2026-10-21T09:00:00Z', at: 90 } }
  expect(crossed([lim('five_hour', 55)], old, NOW).toasts).toEqual(['5-hour usage 55% · resets in 2h10m'])
})

// A window keeps its reset time, give or take the API's rounding.
test('crossed: a moved reset time inside the same window is no new window', () => {
  const marks = { five_hour: { resetsAt: '2026-10-21T12:09:59Z', at: 75 } }
  expect(crossed([lim('five_hour', 80)], marks, NOW)).toEqual({ toasts: [] })
})

test('crossed: with no reset time, usage falling below the mark is a new window', () => {
  const marks = { five_hour: { at: 90 } }
  expect(crossed([{ kind: 'five_hour', percentUsed: 95 }], marks, NOW)).toEqual({ toasts: [] })
  const reset = crossed([{ kind: 'five_hour', percentUsed: 20 }], marks, NOW)
  expect(reset).toEqual({ toasts: [], marks: { five_hour: { at: 0 } } })
  expect(crossed([{ kind: 'five_hour', percentUsed: 52 }], reset.marks!, NOW).toasts).toEqual(['5-hour usage 52%'])
})

// A stale or malformed reading must not open a new window.
test('crossed: skips a reading whose reset time is past or unreadable', () => {
  expect(crossed([lim('five_hour', 95, '2026-10-21T09:00:00Z'), lim('seven_day', 95, 'soon')], {}, NOW)).toEqual({ toasts: [] })
})

function measured(on: On) {
  const store = new Map<string, unknown>()
  const toasts: string[] = []
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('clock.now', () => ({ value: NOW }))
  on('ui.toast', (_, e) => { toasts.push(e.text); return { value: undefined } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  return { store, toasts }
}
const measure = ($: any, rateLimits: object[], changed = ['rateLimits']) => $.session.measure({ context: { window: 200000 }, rateLimits, changed })

test('a measure toasts once across measures, through the store', async ($, on) => {
  const { toasts } = measured(on)
  await $.session.start({ ...start, isInteractive: true })
  await measure($, [lim('five_hour', 60)])
  await measure($, [lim('five_hour', 61)])
  await measure($, [lim('five_hour', 95), lim('seven_day', 50)], ['context'])
  await measure($, [lim('five_hour', 95), lim('seven_day', 50)])
  expect(toasts).toEqual(['5-hour usage 60% · resets in 2h10m', '5-hour usage 95% · resets in 2h10m', 'weekly usage 50% · resets in 2h10m'])
})

// A headless run would spend the point where nobody sees it.
test('a non-interactive session neither toasts nor marks usage', async ($, on) => {
  const { store, toasts } = measured(on)
  await $.session.start({ cwd: '/proj', surface: null, isInteractive: false })
  await measure($, [lim('five_hour', 80)])
  expect(toasts).toEqual([])
  expect(store.size).toBe(0)
})

const CT = 'Compact — suggest: /claudzilla compact, /claudzilla handoff, or /clear for new work'

test('contextToast: once per level crossed', () => {
  expect(contextToast(149_000, 150_000, { level: 0, at: 0 }, NOW)).toEqual({ ctx: { level: 0, at: 0 } })
  expect(contextToast(320_000, 150_000, { level: 0, at: 0 }, NOW)).toEqual({ text: CT, ctx: { level: 2, at: NOW } })
  expect(contextToast(330_000, 150_000, { level: 2, at: NOW }, NOW + 60_000).text).toBeUndefined()
  expect(contextToast(610_000, 150_000, { level: 2, at: NOW }, NOW + 60_000)).toEqual({ text: CT.replace('suggest', 'recommend'), ctx: { level: 3, at: NOW + 60_000 } })
})

test('contextToast: repeats 30 min after the last toast', () => {
  expect(EVERY_MS).toBe(30 * 60 * 1000)
  expect(contextToast(330_000, 150_000, { level: 2, at: NOW }, NOW + EVERY_MS - 1).text).toBeUndefined()
  expect(contextToast(330_000, 150_000, { level: 2, at: NOW }, NOW + EVERY_MS)).toEqual({ text: CT, ctx: { level: 2, at: NOW + EVERY_MS } })
})

test('contextToast: below 1x resets; base 0 is off', () => {
  expect(contextToast(20_000, 150_000, { level: 3, at: NOW }, NOW)).toEqual({ ctx: { level: 0, at: 0 } })
  expect(contextToast(900_000, 0, { level: 1, at: 5 }, NOW)).toEqual({ ctx: { level: 1, at: 5 } })
})

const ctxMeasure = ($: any, tokens: number) => $.session.measure({ context: { tokens, window: 1_000_000 }, rateLimits: [], changed: ['context'] })

test('a context measure toasts once per level and arms the 30-min idle timer while past 1x', async ($, on) => {
  const { toasts } = measured(on)
  const timers: number[] = []
  on('clock.after', (_, e: any) => { if (e.ms === EVERY_MS) timers.push(e.ms); return { value: undefined } as any })
  await $.session.start(start)
  await ctxMeasure($, 160_000)
  await ctxMeasure($, 170_000)
  expect(toasts).toEqual(['Compact — optional: /claudzilla compact, /claudzilla handoff, or /clear for new work'])
  expect(timers).toEqual([EVERY_MS, EVERY_MS])
  await ctxMeasure($, 10_000)
  expect(timers).toHaveLength(2)
})

test('compactNudge 0 in the repo config: no context toast', async ($, on) => {
  const { toasts } = measured(on)
  on('env.get', (_, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }) as any)
  on('process.run', (_, e: any) => (e.argv[0] === 'git' ? ran(0, '/proj\n') : ran(1, '')) as any)
  on('fs.read', (_, e: any) => (e.path === '/proj/.claude/claudzilla.local.json' ? { value: '{"rulesGuard":{"compactNudge":0}}' } : { deny: 'ENOENT' }) as any)
  await $.session.start(start)
  await ctxMeasure($, 900_000)
  expect(toasts).toEqual([])
})

test('a non-interactive session shows no context toast', async ($, on) => {
  const { toasts } = measured(on)
  await $.session.start({ cwd: '/proj', surface: null, isInteractive: false })
  await ctxMeasure($, 900_000)
  expect(toasts).toEqual([])
})

function clocked(on: On) {
  const toasts: [string, number | undefined][] = []
  const status: (string | undefined)[] = []
  const compacts: (string | undefined)[] = []
  const clock = mock.clock(on, { now: NOW })
  on('ui.toast', (_, e) => { toasts.push([e.text, e.timeoutMs]); return { value: undefined } })
  on('ui.status', (_, e) => { status.push(e.text); return { value: undefined } })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('prompt.submit', (_, e: any) => ({ text: e.text }) as any)
  const during = { compact: () => {} }
  on('session.compact', (_, e: any) => { compacts.push(e.instructions); during.compact(); return { messages: e.messages ?? [{ role: 'user', text: 'summary', toolUses: [] }] } as any })
  on('session.end', () => ({ sessionId: 's1' }) as any)
  return { clock, toasts, status, compacts, during }
}
const T160 = 'Compact — optional: /claudzilla compact, /claudzilla handoff, or /clear for new work'

test('30 idle minutes past 1x pin the reminder under the prompt until the next turn', async ($, on) => {
  const { clock, toasts, status } = clocked(on)
  await $.session.start(start)
  await ctxMeasure($, 160_000)
  await clock.advance(EVERY_MS)
  expect(toasts.filter(([text]) => text === T160)).toEqual([[T160, 10000]])
  expect(status).toEqual([undefined, T160])
  await $.prompt.submit({ text: 'back', wait: false, origin: { kind: 'composer' } } as any)
  expect(status).toEqual([undefined, T160, undefined])
})

test("a session start clears herald's status line",async ($, on) => {
  const { status } = clocked(on)
  await $.session.start(start)
  expect(status).toEqual([undefined])
})

test('a turn cancels the idle toast', async ($, on) => {
  const { clock, status } = clocked(on)
  await $.session.start(start)
  await ctxMeasure($, 160_000)
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as any)
  await clock.advance(EVERY_MS)
  expect(status).toEqual([undefined])
})

for (const [name, drop] of [
  ['/clear', ($: any) => $.session.end({ reason: 'clear' })],
  ['a compact', ($: any) => $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'summary', toolUses: [] }] })],
] as const) {
  test(`${name} cancels the idle toast and starts the levels over`, async ($, on) => {
    const { clock, toasts, status } = clocked(on)
    await $.session.start(start)
    await ctxMeasure($, 160_000)
    await drop($)
    await clock.advance(EVERY_MS)
    expect(status).toEqual([undefined])
    await ctxMeasure($, 160_000)
    expect(toasts.filter(([text]) => text === T160)).toHaveLength(2)
  })
}

const reply = (cache: { ephemeral_1h_input_tokens: number; ephemeral_5m_input_tokens: number }, extra = {}) =>
  JSON.stringify({ type: 'assistant', ...extra, message: { usage: { input_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 9, cache_creation: cache } } })
const H1 = { ephemeral_1h_input_tokens: 9, ephemeral_5m_input_tokens: 0 }
const M5 = { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 9 }
const READ = { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 }

test('ttlOf: the TTL of the newest main-chat cache write', () => {
  expect(ttlOf([reply(M5), reply(H1), reply(READ)].join('\n'))).toBe(3_600_000)
  expect(ttlOf([reply(H1), reply(M5)].join('\n'))).toBe(300_000)
  expect(ttlOf([reply(M5), reply(H1, { isSidechain: true })].join('\n'))).toBe(300_000)
  expect(ttlOf('{"type":"user"}\nnot json')).toBeUndefined()
})

// A session idle after a reply: its transcript, prompt box, and what the mod filled.
function idle(on: On, { transcript = reply(H1), box = '', cfg = '', hold = Promise.resolve() } = {}) {
  const seen = clocked(on)
  const fills: string[] = []
  const prompt = { text: box }
  on('session.id', () => ({ value: 's1' }) as any)
  on('env.get', (_, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }) as any)
  on('fs.read', (_, e: any) => (cfg && e.path === '/cfg/claudzilla.json' ? { value: cfg } : { deny: 'ENOENT' }) as any)
  // projects/ as a link, as a second config dir sharing one has it: find without -H skips it.
  on('process.run', async (_, e: any) =>
    (e.argv[0] === 'find' && e.argv[1] === '-H' && e.argv[2] === '/cfg/projects' ? ran(0, '/cfg/projects/p/s1.jsonl\n') : e.argv[0] === 'tail' && e.argv.at(-1) === '/cfg/projects/p/s1.jsonl' ? (await hold, ran(0, transcript + '\n')) : ran(1, '')) as any)
  on('prompt.read', () => ({ value: { text: prompt.text, cursor: 0 } }) as any)
  on('prompt.fill', (_, e: any) => { fills.push(e.text); return { isFilled: true } as any })
  return { ...seen, fills, box: prompt }
}
const COLD = 'Cache goes cold in 15 min: press Enter to draft a compact'
const AUTO = `${COLD}, or it compacts itself in 10 min`
// The fill comes at 1x compactNudge (150k by default), the compact at coldCompact times it (2x by default).
const L1 = 150_000
const L2 = 300_000
const cold = (toasts: [string, number | undefined][]) => toasts.filter(([text]) => text.startsWith('Cache goes cold'))

test('15 min before a 1h cache goes cold, past 1x: toast and fill /claudzilla compact', async ($, on) => {
  const { clock, toasts, fills } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS - 1)
  expect(fills).toEqual([])
  await clock.advance(1)
  expect(fills).toEqual(['/claudzilla compact'])
  expect(cold(toasts)).toEqual([[COLD, 60000]])
})

for (const [cfg, want] of [['{"herald":{"cacheCold":20}}', [[COLD, 20000]]], ['{"herald":{"default":0}}', []]] as const) {
  test(`${cfg}: the cold fill keeps its prompt, the toast follows the config`, async ($, on) => {
    const { clock, toasts, fills } = idle(on, { cfg })
    await $.session.start(start)
    await ctxMeasure($, L1)
    await clock.advance(FILL_MS)
    expect(fills).toEqual(['/claudzilla compact'])
    expect(cold(toasts)).toEqual(want)
  })
}

for (const [name, opts, tokens] of [
  ['a 5m TTL', { transcript: reply(M5) }, L2],
  ['context under 1x compactNudge', {}, L1 - 1],
  ['compactNudge 0', { cfg: '{"rulesGuard":{"compactNudge":0}}' }, 900_000],
] as const) {
  test(`${name}: no cold-cache fill or compact`, async ($, on) => {
    const { clock, toasts, fills, compacts } = idle(on, opts)
    await $.session.start(start)
    await ctxMeasure($, tokens)
    await clock.advance(AUTO_MS)
    expect(fills).toEqual([])
    expect(compacts).toEqual([])
    expect(cold(toasts)).toEqual([])
  })
}

test('text in the prompt box stays: toast only', async ($, on) => {
  const { clock, toasts, fills } = idle(on, { box: 'half typed' })
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS)
  expect(fills).toEqual([])
  expect(cold(toasts)).toEqual([['Cache goes cold in 15 min: /claudzilla compact', 60000]])
})

test('a turn or a new reply restarts the cold-cache clock', async ($, on) => {
  const { clock, fills } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS - 10)
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as any)
  await clock.advance(FILL_MS - 10)
  expect(fills).toEqual([])
  await ctxMeasure($, L1 + 1000)
  await clock.advance(FILL_MS)
  expect(fills).toEqual(['/claudzilla compact'])
})

test('a non-interactive session arms no cold-cache fill', async ($, on) => {
  const { clock, fills } = idle(on)
  await $.session.start({ cwd: '/proj', surface: null, isInteractive: false })
  await ctxMeasure($, L2)
  await clock.advance(AUTO_MS)
  expect(fills).toEqual([])
})

test('past 2x by default: 5 min before cold, still away, compacts and clears the filled box', async ($, on) => {
  const { clock, toasts, fills, compacts, box } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L2)
  await clock.advance(FILL_MS)
  expect(cold(toasts)).toEqual([[AUTO, 60000]])
  box.text = '/claudzilla compact'
  await clock.advance(AUTO_MS - FILL_MS)
  expect(compacts).toEqual([undefined])
  expect(fills).toEqual(['/claudzilla compact', ''])
})

test('a reply with a timestamp still warm gets the fill', async ($, on) => {
  const { clock, fills } = idle(on, { transcript: reply(H1, { timestamp: new Date(NOW).toISOString() }) })
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS)
  expect(fills).toEqual(['/claudzilla compact'])
})

test('a synthetic line, such as an API error, does not count as a reply', async ($, on) => {
  const synthetic = JSON.stringify({ type: 'assistant', timestamp: new Date(NOW).toISOString(), message: { model: '<synthetic>', content: [] } })
  const { clock, fills } = idle(on, { transcript: [reply(H1, { timestamp: new Date(NOW - 20 * 60_000).toISOString() }), synthetic].join('\n') })
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS)
  expect(fills).toEqual([])
})

test('a stage that fires once the cache is cold, as after sleep, fills and compacts nothing', async ($, on) => {
  const { clock, toasts, fills, compacts } = idle(on, { transcript: reply(H1, { timestamp: new Date(NOW - 20 * 60_000).toISOString() }) })
  await $.session.start(start)
  await ctxMeasure($, L2)
  await clock.advance(AUTO_MS)
  expect(fills).toEqual([])
  expect(compacts).toEqual([])
  expect(cold(toasts)).toEqual([])
})

test('a compact fill still unsent at cold becomes /claudzilla handoff', async ($, on) => {
  const { clock, fills, box } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS)
  box.text = '/claudzilla compact'
  await clock.advance(HOUR - FILL_MS)
  expect(fills).toEqual(['/claudzilla compact', '/claudzilla handoff'])
})

test('the handoff fill still lands when the hour timer fires late', async ($, on) => {
  const { clock, fills } = idle(on, { transcript: reply(H1, { timestamp: new Date(NOW - 20 * 60_000).toISOString() }) })
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills.at(-1)).toBe('/claudzilla handoff')
})

test('an empty box at cold gets /claudzilla handoff', async ($, on) => {
  const { clock, fills } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills.at(-1)).toBe('/claudzilla handoff')
})

test('typed text at cold stays', async ($, on) => {
  const { clock, fills } = idle(on, { box: 'half typed' })
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills).toEqual([])
})

test('a 5m TTL gets no handoff fill', async ($, on) => {
  const { clock, fills } = idle(on, { transcript: reply(M5) })
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills).toEqual([])
})

test('a compact before cold: no handoff fill', async ($, on) => {
  const { clock, fills, compacts } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L2)
  await clock.advance(AUTO_MS)
  expect(compacts.length).toBe(1)
  const before = fills.length
  await clock.advance(HOUR - AUTO_MS)
  expect(fills.slice(before)).toEqual([])
})

test('under 2x by default: fill, no compact', async ($, on) => {
  const { clock, toasts, compacts } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L2 - 1)
  await clock.advance(AUTO_MS)
  expect(cold(toasts)).toEqual([[COLD, 60000]])
  expect(compacts).toEqual([])
})

for (const [n, tokens, compacted] of [
  [1, L1, true],
  [4, 4 * L1 - 1, false],
  [4, 4 * L1, true],
  [0, 900_000, false],
] as const) {
  test(`coldCompact ${n} at ${tokens}: ${compacted ? 'compacts' : 'no compact'}`, async ($, on) => {
    const { clock, compacts, fills } = idle(on, { cfg: `{"rulesGuard":{"coldCompact":${n}}}` })
    await $.session.start(start)
    await ctxMeasure($, tokens)
    await clock.advance(AUTO_MS)
    expect(compacts).toHaveLength(compacted ? 1 : 0)
    expect(fills[0]).toBe('/claudzilla compact')
  })
}

test('text typed in the box means someone is there, no compact', async ($, on) => {
  const { clock, compacts } = idle(on, { box: 'half typed' })
  await $.session.start(start)
  await ctxMeasure($, L2)
  await clock.advance(AUTO_MS)
  expect(compacts).toEqual([])
})

test('its own compact starts the context levels over', async ($, on) => {
  const { clock, toasts } = idle(on, { cfg: '{"rulesGuard":{"coldCompact":1}}' })
  await $.session.start(start)
  await ctxMeasure($, 160_000)
  await clock.advance(AUTO_MS)
  await ctxMeasure($, 160_000)
  expect(toasts.filter(([text]) => text === T160)).toHaveLength(2)
})

test('text typed while the compact runs stays', async ($, on) => {
  const { clock, fills, box, during } = idle(on)
  during.compact = () => (box.text = 'back already')
  await $.session.start(start)
  await ctxMeasure($, L2)
  await clock.advance(FILL_MS)
  box.text = '/claudzilla compact'
  await clock.advance(AUTO_MS - FILL_MS)
  expect(fills).toEqual(['/claudzilla compact'])
})

test("the engine's own compact clears the filled box, typed text stays", async ($, on) => {
  const { clock, fills, box } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS)
  box.text = '/claudzilla compact'
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'hi', toolUses: [] }] } as any)
  expect(fills).toEqual(['/claudzilla compact', ''])
  box.text = 'typed'
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'hi', toolUses: [] }] } as any)
  expect(fills).toEqual(['/claudzilla compact', ''])
})

test('with text in the box, the toast promises no compact', async ($, on) => {
  const { clock, toasts } = idle(on, { box: 'half typed' })
  await $.session.start(start)
  await ctxMeasure($, L2)
  await clock.advance(FILL_MS)
  expect(cold(toasts)).toEqual([['Cache goes cold in 15 min: /claudzilla compact', 60000]])
})

for (const [name, e] of [
  ['a precompute', { trigger: 'precompute', messages: [{ role: 'user', text: 'hi', toolUses: [] }] }],
  ["a subagent's compact", { trigger: 'auto', agentId: 'a1', messages: [{ role: 'user', text: 'hi', toolUses: [] }] }],
] as const) {
  test(`${name} keeps the cold-cache timers`, async ($, on) => {
    const { clock, fills } = idle(on)
    await $.session.start(start)
    await ctxMeasure($, L1)
    await $.session.compact(e as any)
    await clock.advance(FILL_MS)
    expect(fills).toEqual(['/claudzilla compact'])
  })
}

const key = ($: any, inputText = 'a') => $.prompt.edit({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText })
const keyed = (on: On) => on('prompt.edit', (_, e: any) => ({ text: e.inputText, cursor: 1 }) as any)
const cs = (status: (string | undefined)[]) => status.filter(s => s?.startsWith('Cache cold'))

test('coldText: tier word and tokens', () => {
  expect(coldText(2, 312_400)).toBe('Cache cold · suggest: /claudzilla handoff starts fresh with a note, or send to re-read 312k')
})

test('the first key after an hour away, past 1x, shows the cold status once', async ($, on) => {
  const { clock, status } = idle(on)
  keyed(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  await key($)
  await key($)
  await until(() => cs(status).length > 0)
  await tick()
  expect(cs(status)).toEqual([coldText(1, L1)])
})

const suggested = (on: On) => {
  const s: string[] = []
  on('prompt.suggest', (_, e: any) => { s.push(e.text); return { isShown: true } as any })
  return s
}

test('emptying the box after the cold status suggests /claudzilla handoff', async ($, on) => {
  const { clock, status, box } = idle(on)
  keyed(on)
  const s = suggested(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  box.text = 'x'
  await key($, 'x')
  await until(() => cs(status).length > 0)
  await tick()
  expect(s).toEqual([])
  await key($, '')
  await until(() => s.length > 0)
  expect(s).toEqual(['/claudzilla handoff'])
})

test('a first key that empties the filled box suggests /claudzilla handoff', async ($, on) => {
  const { clock, status, box } = idle(on, { box: '/claudzilla compact' })
  keyed(on)
  const s = suggested(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  box.text = ''
  await key($, '')
  await until(() => cs(status).length > 0)
  await tick()
  expect(s).toEqual(['/claudzilla handoff'])
})

test('emptying the box before the cache is cold suggests nothing', async ($, on) => {
  const { clock } = idle(on)
  keyed(on)
  const s = suggested(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR - 1)
  await key($, '')
  await tick()
  expect(s).toEqual([])
})

test('handoffOf: the last suggestion as the handoff ask', () => {
  expect(handoffOf(undefined)).toBe(HANDOFF)
  expect(handoffOf('   ')).toBe(HANDOFF)
  expect(handoffOf('run blueprint')).toBe('/claudzilla handoff run blueprint')
  expect(handoffOf('1B, 2A, fixes 1–3, then apply them')).toBe('/claudzilla handoff 1B, 2A, fixes 1–3, then apply them')
  expect(handoffOf('/claudzilla handoff finish #120')).toBe('/claudzilla handoff finish #120')
  expect(handoffOf('/claudzilla compact keep the plan')).toBe(HANDOFF)
})

const offer = ($: any, text: string, origin: object = { kind: 'plugin', name: 'ballot' }) => $.prompt.suggest({ text, origin } as any)

test("an empty box at cold carries the reply's suggestion into the handoff", async ($, on) => {
  const { clock, fills } = idle(on)
  suggested(on)
  await $.session.start(start)
  await offer($, 'B: retry')
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills.at(-1)).toBe('/claudzilla handoff B: retry')
})

test("a plugin's suggestion beats the engine's later guess", async ($, on) => {
  const { clock, fills } = idle(on)
  suggested(on)
  await $.session.start(start)
  await offer($, 'run blueprint')
  await offer($, 'looks good', { kind: 'suggestion' })
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills.at(-1)).toBe('/claudzilla handoff run blueprint')
})

test("the engine's own guess carries when no plugin suggested", async ($, on) => {
  const { clock, fills } = idle(on)
  suggested(on)
  await $.session.start(start)
  await offer($, 'run the tests', { kind: 'suggestion' })
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills.at(-1)).toBe('/claudzilla handoff run the tests')
})

test('a sent prompt drops the carried suggestion', async ($, on) => {
  const { clock, fills } = idle(on)
  suggested(on)
  await $.session.start(start)
  await offer($, 'run blueprint')
  await $.prompt.submit({ text: 'go', wait: false, origin: { kind: 'composer' } } as any)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills.at(-1)).toBe('/claudzilla handoff')
})

test("a new reply drops the last one's suggestion, even with no send", async ($, on) => {
  const { clock, fills } = idle(on)
  suggested(on)
  on('turn.complete', () => ({ text: '' }))
  await $.session.start(start)
  await offer($, 'run blueprint')
  await done($)
  await offer($, 'run the tests', { kind: 'suggestion' })
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(fills.at(-1)).toBe('/claudzilla handoff run the tests')
})

test('a carried handoff line fills at 45 min instead of the compact, and nothing compacts', async ($, on) => {
  const { clock, toasts, fills, compacts } = idle(on)
  suggested(on)
  await $.session.start(start)
  await offer($, '/claudzilla handoff finish #120')
  await ctxMeasure($, L2)
  await clock.advance(AUTO_MS)
  expect(fills).toEqual(['/claudzilla handoff finish #120'])
  expect(compacts).toEqual([])
  expect(cold(toasts)).toEqual([['Cache goes cold in 15 min: press Enter to hand off', 60000]])
})

test('emptying the box after the cold status re-offers the carried handoff', async ($, on) => {
  const { clock, status, box } = idle(on)
  keyed(on)
  const s = suggested(on)
  await $.session.start(start)
  await offer($, 'run blueprint')
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  box.text = 'x'
  await key($, 'x')
  await until(() => cs(status).length > 0)
  await tick()
  await key($, '')
  await until(() => s.length > 1)
  expect(s.at(-1)).toBe('/claudzilla handoff run blueprint')
})

test("the engine's own compact clears a carried handoff fill", async ($, on) => {
  const { clock, fills, box } = idle(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(FILL_MS)
  box.text = '/claudzilla handoff run blueprint'
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'hi', toolUses: [] }] } as any)
  expect(fills.at(-1)).toBe('')
})

test('the key passes through unchanged', async ($, on) => {
  const { clock } = idle(on)
  keyed(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  expect(await key($, 'x')).toEqual({ text: 'x', cursor: 1 })
})

for (const [name, opts, tokens, wait] of [
  ['a key before the hour', {}, L1, HOUR - 1],
  ['context under 1x', {}, L1 - 1, HOUR],
  ['a 5m TTL', { transcript: reply(M5) }, L1, HOUR],
  ['compactNudge 0', { cfg: '{"rulesGuard":{"compactNudge":0}}' }, 900_000, HOUR],
] as const) {
  test(`${name} shows nothing`, async ($, on) => {
    const { clock, status } = idle(on, opts)
    keyed(on)
    await $.session.start(start)
    await ctxMeasure($, tokens)
    await clock.advance(wait)
    await key($)
    await tick()
    expect(cs(status)).toEqual([])
  })
}

// A resumed session: no measure yet, only the transcript's last reply.
const last = (tokens: number, ago: number) =>
  [reply(H1), JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - ago).toISOString(), message: { usage: { input_tokens: 1, cache_read_input_tokens: tokens - 1, cache_creation_input_tokens: 0 } } })].join('\n')

test('after a resume, the first key shows the cold status from the transcript', async ($, on) => {
  const { status } = idle(on, { transcript: last(L1, HOUR) })
  keyed(on)
  await $.session.start(start)
  await key($)
  await until(() => cs(status).length > 0)
  expect(cs(status)).toEqual([coldText(1, L1)])
})

const SYNTHETIC = JSON.stringify({ type: 'assistant', timestamp: new Date(NOW - 60_000).toISOString(), message: { usage: { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })

test('after a resume, an API error line after the last reply still shows the cold status', async ($, on) => {
  const { status } = idle(on, { transcript: [last(L1, HOUR), SYNTHETIC].join('\n') })
  keyed(on)
  await $.session.start(start)
  await key($)
  await until(() => cs(status).length > 0)
  expect(cs(status)).toEqual([coldText(1, L1)])
})

test('a prompt sent while the transcript is read drops what it read', async ($, on) => {
  let release = () => {}
  const { status } = idle(on, { transcript: last(L1, HOUR), hold: new Promise<void>(r => (release = r)) })
  keyed(on)
  await $.session.start(start)
  await key($)
  await $.prompt.submit({ text: 'back', wait: false, origin: { kind: 'composer' } } as any)
  release()
  await tick()
  await tick()
  expect(cs(status)).toEqual([])
})

for (const [name, transcript] of [
  ['a reply under an hour ago', last(L1, HOUR - 1)],
  ['context under 1x', last(L1 - 1, HOUR)],
  ['a compact after the last reply', [last(L1, HOUR), JSON.stringify({ type: 'system', subtype: 'compact_boundary' })].join('\n')],
] as const) {
  test(`after a resume with ${name}, a key shows nothing`, async ($, on) => {
    const { status } = idle(on, { transcript })
    keyed(on)
    await $.session.start(start)
    await key($)
    await tick()
    expect(cs(status)).toEqual([])
  })
}

test('a key during the next turn shows nothing', async ($, on) => {
  const { clock, status } = idle(on)
  keyed(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  await $.prompt.submit({ text: 'back', wait: false, origin: { kind: 'composer' } } as any)
  await key($)
  await tick()
  expect(cs(status)).toEqual([])
})

test('a sent prompt clears the cold status and arms it again', async ($, on) => {
  const { clock, status } = idle(on)
  keyed(on)
  await $.session.start(start)
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  await key($)
  await until(() => cs(status).length > 0)
  await $.prompt.submit({ text: 'back', wait: false, origin: { kind: 'composer' } } as any)
  expect(status.at(-1)).toBeUndefined()
  await ctxMeasure($, L1)
  await clock.advance(HOUR)
  await key($)
  await until(() => cs(status).length > 1)
  expect(cs(status)).toHaveLength(2)
})

for (const [name, drop] of [
  ['/clear', ($: any) => $.session.end({ reason: 'clear' })],
  ['a compact', ($: any) => $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'summary', toolUses: [] }] })],
] as const) {
  test(`after ${name}, a key shows nothing`, async ($, on) => {
    const { clock, status } = idle(on)
    keyed(on)
    await $.session.start(start)
    await ctxMeasure($, L1)
    await drop($)
    await clock.advance(HOUR)
    await key($)
    await tick()
    expect(cs(status)).toEqual([])
  })
}

// Waiting lines: a session with config dir /cfg, HOME /home/u, cwd /proj and the given files.
const SESS = { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"claudzilla-35"}' }
function waitSession(on: On, files: Record<string, string> = { ...SESS }, opts: { wait?: (Piece | Promise<unknown>)[]; pieces?: Piece[]; home?: string; probe?: string; noState?: boolean } = {}) {
  const seen = session(on, opts.pieces ?? [], opts)
  let lists = 0
  on('env.get', (_, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : e.name === 'HOME' ? ('home' in opts ? opts.home : '/home/u') : e.name === 'CLAUDZILLA_PROBE' ? opts.probe : undefined }) as any)
  on('session.id', () => ({ value: seen.id }) as any)
  on('session.cwd', () => ({ value: '/proj' }) as any)
  on('fs.read', (_, e: any) => (e.path in files ? { value: files[e.path] } : { deny: 'ENOENT' }) as any)
  on('fs.list', (_, e: any) => {
    lists++
    const names = Object.keys(files).filter(f => f.startsWith(`${e.path}/`)).map(f => f.slice(e.path.length + 1))
    return (names.length ? { value: names.map(name => ({ name, kind: 'file', size: 0, mtimeMs: 0, isLink: false })) } : { deny: 'ENOENT' }) as any
  })
  on('turn.complete', () => ({ text: '' }))
  on('classic.PermissionRequest', () => ({}) as any)
  on('tool.call', () => ({ result: '' }) as any)
  return { ...seen, seen, lists: () => lists }
}
const appended = (seen: { runs: (readonly string[])[] }) => seen.runs.filter(a => a[0] === 'sh' && a.at(-2) === '/home/u/.cache/claudzilla/waiting.events').map(a => a.at(-1))
const done = ($: any, extra = {}) => $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't', reason: 'answer', ...extra })
const perm = ($: any, tool = 'Bash', extra = {}) => $.classic.PermissionRequest({ hook_event_name: 'PermissionRequest', session_id: 's1', transcript_path: '', cwd: '/proj', tool_name: tool, tool_input: {}, ...extra })
const ask = ($: any) => $.tool.call({ tool: 'AskUserQuestion', questions: [] })
const DONE = `${S}\ts1\tdone\tclaudzilla-35\tmain\t`
const WAIT = (detail: string) => `${S}\ts1\twait\tclaudzilla-35\tmain\t${detail}`

test('a finished answer appends a done line', async ($, on) => {
  const w = waitSession(on)
  await $.session.start(start)
  await done($)
  await until(() => appended(w.seen).length > 0)
  expect(appended(w.seen)).toEqual([DONE])
})

test('a probe session appends nothing', async ($, on) => {
  const w = waitSession(on, undefined, { probe: '1' })
  await $.session.start(start)
  await done($)
  await perm($)
  for (let i = 0; i < 5; i++) await tick()
  expect(appended(w.seen)).toEqual([])
})

test('a subagent turn end and an aborted turn append nothing', async ($, on) => {
  const w = waitSession(on)
  await $.session.start(start)
  await done($, { agentId: 'a1' })
  await done($, { reason: 'aborted', isAborted: true })
  await done($)
  await until(() => appended(w.seen).length > 0)
  for (let i = 0; i < 5; i++) await tick()
  expect(appended(w.seen)).toEqual([DONE])
})

test('a turn end while a model-spawned agent runs appends nothing', async ($, on) => {
  const w = waitSession(on)
  let agents: any[] = [{ id: 'a1', status: 'running' }, { id: 'p1', status: 'running', spawnedBy: 'primer' }]
  on('agent.list', () => ({ value: agents }) as any)
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(appended(w.seen)).toEqual([])
  agents = [{ id: 'a1', status: 'completed' }, { id: 'p1', status: 'running', spawnedBy: 'primer' }, { id: 'n1', status: 'running', parentId: 'a1' }]
  await done($)
  await until(() => appended(w.seen).length > 0)
  expect(appended(w.seen)).toEqual([DONE])
})

test('a failing agent list still appends a done line', async ($, on) => {
  const w = waitSession(on)
  on('agent.list', () => {
    throw new Error('no list')
  })
  await $.session.start(start)
  await done($)
  await until(() => appended(w.seen).length > 0)
  expect(appended(w.seen)).toEqual([DONE])
})

test('a permission request appends a wait line, a subagent one too', async ($, on) => {
  const w = waitSession(on)
  await $.session.start(start)
  await perm($)
  await perm($, 'Edit', { agent_id: 'a1' })
  await until(() => appended(w.seen).length > 1)
  expect(appended(w.seen)).toEqual([WAIT('Bash permission'), WAIT('Edit permission')])
})

test('a question appends once: its permission request is skipped', async ($, on) => {
  const w = waitSession(on)
  await $.session.start(start)
  await perm($, 'AskUserQuestion')
  await ask($)
  await until(() => appended(w.seen).length > 0)
  for (let i = 0; i < 5; i++) await tick()
  expect(appended(w.seen)).toEqual([WAIT('question')])
})

test('a headless session appends nothing', async ($, on) => {
  const w = waitSession(on)
  await $.session.start({ ...start, isInteractive: false })
  await done($)
  await $.session.start(start)
  await done($)
  await until(() => appended(w.seen).length > 0)
  for (let i = 0; i < 5; i++) await tick()
  expect(appended(w.seen)).toEqual([DONE])
})

test('herald.waiting false appends nothing until it is on again', async ($, on) => {
  const files: Record<string, string> = { ...SESS, '/cfg/claudzilla.json': '{"herald":{"waiting":false}}' }
  const w = waitSession(on, files)
  await $.session.start(start)
  await done($)
  files['/cfg/claudzilla.json'] = '{"herald":{"waiting":true}}'
  await $.session.start(start)
  await done($)
  await until(() => appended(w.seen).length > 0)
  for (let i = 0; i < 5; i++) await tick()
  expect(appended(w.seen)).toEqual([DONE])
})

for (const bad of ['{"herald":{"waiting":"false"}}', '{not json']) {
  test(`a bad herald.waiting (${bad}) keeps it on`, async ($, on) => {
    const w = waitSession(on, { ...SESS, '/cfg/claudzilla.json': bad })
    await $.session.start(start)
      await done($)
    await until(() => appended(w.seen).length > 0)
    expect(appended(w.seen)).toEqual([DONE])
  })
}

test('the name comes from the matching sessions file, read once', async ($, on) => {
  const w = waitSession(on, { '/cfg/sessions/x.json': '{"sessionId":"s1","name":"claudzilla-35"}', '/cfg/sessions/y.json': '{"sessionId":"s9","name":"other"}' })
  await $.session.start(start)
  await done($)
  await until(() => appended(w.seen).length > 0)
  await perm($)
  await until(() => appended(w.seen).length > 1)
  expect(appended(w.seen)).toEqual([DONE, WAIT('Bash permission')])
  // one read for the naming gate, one for nameOf; the permission line reads nothing
  await until(() => w.lists() === 2)
  expect(w.lists()).toBe(2)
})

test('no sessions file: the name is the id prefix', async ($, on) => {
  const w = waitSession(on, {})
  w.seen.id = 'abcdef1234'
  await $.session.start(start)
  await done($)
  await until(() => appended(w.seen).length > 0)
  expect(appended(w.seen)).toEqual([`${S}\tabcdef1234\tdone\tabcdef12\tmain\t`])
})

const other = (at: number, session = 's2', kind = 'wait', detail = 'Bash permission') => ({ stream: 'stdout' as const, text: formatWait({ at, session, kind: kind as Wait['kind'], name: 'claudzilla-35', branch: 'main', detail }) + '\n' })
const SENT = '✓ claudzilla-35 done · ⎇ main'
const sentinel = other(S, 's9', 'done', '')
const gate = () => {
  let open = () => {}
  const shut = new Promise<void>(resolve => (open = resolve))
  return { shut, open }
}

test('another session\'s wait line toasts for 10 s', async ($, on) => {
  const w = waitSession(on, {}, { wait: [other(S)] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  expect(w.seen.toasts).toEqual(['! claudzilla-35 waits on you · Bash permission · ⎇ main'])
  expect(w.seen.timeouts).toEqual([10000])
})

test('herald.waiting in seconds sets the wait toast time', async ($, on) => {
  const w = waitSession(on, { '/cfg/claudzilla.json': '{"herald":{"waiting":8}}' }, { wait: [other(S)] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  expect(w.seen.timeouts).toEqual([8000])
})

test('a probe session starts no waiting tail', async ($, on) => {
  const w = waitSession(on, {}, { wait: [other(S)], pieces: [{ stream: 'stdout', text: END }], probe: '1' })
  await $.session.start(start)
  await until(() => w.seen.toasts.includes('end'))
  expect(w.seen.waitSpawns).toBe(0)
  expect(w.seen.toasts).toEqual(['end'])
})

test('herald.waiting 0 starts no waiting tail', async ($, on) => {
  const w = waitSession(on, { '/cfg/claudzilla.json': '{"herald":{"waiting":0}}' }, { wait: [sentinel], pieces: [{ stream: 'stdout', text: END }] })
  await $.session.start(start)
  await until(() => w.seen.toasts.includes('end'))
  expect(w.seen.waitSpawns).toBe(0)
})

test('a line from the own session is skipped', async ($, on) => {
  const w = waitSession(on, {}, { wait: [other(S, 's1'), sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.seen.toasts).toEqual([SENT])
})

test('a line over 10 s old is skipped, one at 10 s toasts', async ($, on) => {
  const w = waitSession(on, {}, { wait: [other(S - 11, 's2'), other(S - 10, 's9', 'done', '')] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.seen.toasts).toEqual([SENT])
})

test('a re-read of old lines after a trim toasts nothing', async ($, on) => {
  const w = waitSession(on, {}, { wait: [other(S - 60, 's2'), other(S - 60, 's3', 'done', ''), other(S - 60, 's4'), sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.seen.toasts).toEqual([SENT])
})

test('the own id is read per line, so a /clear does not toast its own lines', async ($, on) => {
  const g = gate()
  const w = waitSession(on, {}, { wait: [other(S, 's9', 'wait'), g.shut, other(S, 's2'), sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  w.seen.id = 's2'
  g.open()
  await until(() => w.seen.toasts.length > 1)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.seen.toasts).toEqual(['! claudzilla-35 waits on you · Bash permission · ⎇ main', SENT])
})

test('the same session and kind toasts once in 30 s', async ($, on) => {
  const w = waitSession(on, {}, { wait: [other(S), other(S, 's2', 'wait', 'Edit permission'), sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 1)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.seen.toasts).toEqual(['! claudzilla-35 waits on you · Bash permission · ⎇ main', SENT])
})

test('a waiting line split across pieces toasts once', async ($, on) => {
  const { text } = other(S)
  const w = waitSession(on, {}, { wait: [{ stream: 'stdout', text: text.slice(0, 9) }, { stream: 'stdout', text: text.slice(9) }, sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 1)
  expect(w.seen.toasts).toEqual(['! claudzilla-35 waits on you · Bash permission · ⎇ main', SENT])
})

test('a junk line is skipped', async ($, on) => {
  const w = waitSession(on, {}, { wait: [{ stream: 'stdout', text: 'junk\n' }, sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  expect(w.seen.toasts).toEqual([SENT])
})

test('the file is trimmed once at start, only past 400 lines, to 200', async ($, on) => {
  const w = waitSession(on, {}, { wait: [sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  const trims = w.seen.runs.filter(a => a[0] === 'sh' && a.includes('/home/u/.cache/claudzilla/waiting.events') && a.includes('400'))
  expect(trims).toHaveLength(1)
  expect(trims[0]!.slice(-3)).toEqual(['/home/u/.cache/claudzilla/waiting.events', '400', '200'])
})

test('the waiting file stays owner-only through append and trim', async ($, on) => {
  const w = waitSession(on, {}, { wait: [sentinel] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  await done($)
  await until(() => appended(w.seen).length > 0)
  // The trim takes the path third from the end, the append second.
  const script = (at: number) => w.seen.runs.find(a => a[0] === 'sh' && a.at(at) === '/home/u/.cache/claudzilla/waiting.events')![2]
  expect(script(-3)).toMatch(/^umask 077; chmod 700 "\$\{1%\/\*\}" 2>\/dev\/null; chmod 600 "\$1" 2>\/dev\/null; /)
  expect(script(-2)).toMatch(/^umask 077; /)
  expect(script(-2)).toContain('chmod 600 "$1"')
})

test('herald.waiting false starts no waiting tail', async ($, on) => {
  const w = waitSession(on, { '/cfg/claudzilla.json': '{"herald":{"waiting":false}}' }, { wait: [sentinel], pieces: [{ stream: 'stdout', text: END }] })
  await $.session.start(start)
  await until(() => w.seen.toasts.includes('end'))
  for (let i = 0; i < 5; i++) await tick()
  expect(w.seen.waitSpawns).toBe(0)
})

test('a headless session starts no waiting tail', async ($, on) => {
  const w = waitSession(on, {}, { wait: [sentinel] })
  await $.session.start({ ...start, isInteractive: false })
  for (let i = 0; i < 5; i++) await tick()
  expect(w.seen.waitSpawns).toBe(0)
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  expect(w.seen.waitSpawns).toBe(1)
})

test('a second session.start keeps one waiting tail', async ($, on) => {
  const g = gate()
  const w = waitSession(on, {}, { wait: [sentinel, g.shut] })
  await $.session.start(start)
  await until(() => w.seen.toasts.length > 0)
  await $.session.start(start)
  for (let i = 0; i < 10; i++) await tick()
  expect(w.seen.waitSpawns).toBe(1)
  g.open()
})

test('no HOME: nothing is written or tailed', async ($, on) => {
  const w = waitSession(on, { ...SESS }, { home: undefined, wait: [sentinel], pieces: [{ stream: 'stdout', text: END }] })
  await $.session.start(start)
  await done($)
  await until(() => w.seen.toasts.includes('end'))
  for (let i = 0; i < 10; i++) await tick()
  expect(w.seen.runs.filter(a => a[0] === 'sh')).toEqual([])
  expect(w.seen.waitSpawns).toBe(0)
})

test('a failed append is traced', async ($, on) => {
  const seen = session(on, [], { append: ran(1, '') })
  const rows = sink(on, 'herald')
  on('session.cwd', () => ({ value: '/proj' }) as any)
  on('fs.list', () => ({ deny: 'ENOENT' }) as any)
  on('turn.complete', () => ({ text: '' }))
  await $.session.start(start)
  await done($)
  await until(() => appended(seen).length > 0)
  for (let i = 0; i < 5; i++) await tick()
  await $.session.end({ reason: 'other' })
  expect(rows().some(r => r.event === 'waiting.write.failed')).toBe(true)
})

const T = { update: 10000, usage: 10000, context: 10000, cacheCold: 60000, waiting: 10000 }

test('toastTimes: built-in times with no keys', () => {
  expect(toastTimes([])).toEqual(T)
  expect(toastTimes([undefined, 'x', 3])).toEqual(T)
})

test('toastTimes: a kind\'s own key beats default, default beats the built-in time', () => {
  expect(toastTimes([{ default: 8, cacheCold: 30, usage: 0 }])).toEqual({ update: 8000, usage: 0, context: 8000, cacheCold: 30000, waiting: 8000 })
})

test('toastTimes: over 60 caps at 60; a bad value is skipped', () => {
  expect(toastTimes([{ update: 600, usage: -1, context: '5', waiting: null }])).toEqual({ ...T, update: 60000 })
})

test('toastTimes: waiting false is off and true is its built-in time', () => {
  expect(toastTimes([{ waiting: false }]).waiting).toBe(0)
  expect(toastTimes([{ default: 0, waiting: true }]).waiting).toBe(10000)
})

test('toastTimes: a later file wins per key, and its bad value keeps the earlier one', () => {
  expect(toastTimes([{ usage: 20, update: 3 }, { usage: 0, update: 'x' }])).toEqual({ ...T, usage: 0, update: 3000 })
})

test('projectTag: the spec table', () => {
  for (const [folder, tag] of [
    ['claudzilla', 'claudzilla'],
    ['claudzilla-taster-parked', 'claudzilla'],
    ['folio-probe-cwd', 'folio'],
    ['my_django_app', 'django'],
    ['SteamLibrary', 'steamlibra'],
    ['go-to-market-plan', 'market'],
    ['my_app', 'my_app'],
    ['a_b_c_d_e_f_g', 'a'],
    ['internationalization', 'internatio'],
  ] as const) expect(projectTag(`/home/u/${folder}`)).toBe(tag)
  expect(projectTag('/')).toBe('')
})

test('pickName: a bare name, trimmed and lowercased', () => {
  expect(pickName(' Juliet\n')).toBe('juliet')
  expect(pickName('Murphy')).toBe('murphy')
  expect(pickName('lingua')).toBe('lingua')
  expect(pickName('Résumé')).toBe('résumé')
  expect(pickName('Toastmaster')).toBe('toastmaster')
  expect(pickName('a'.repeat(25))).toBeUndefined()
  expect(pickName('Juliet.')).toBeUndefined()
  expect(pickName('al')).toBeUndefined()
  expect(pickName('mary jane')).toBeUndefined()
  expect(pickName('')).toBeUndefined()
})

test('isSkip: SKIP alone, in any case', () => {
  expect(isSkip(' SKIP\n')).toBe(true)
  expect(isSkip('skip the greeting')).toBe(false)
})

test('pickTask: 2 to 4 hyphenated words, digits only after the first word, at most 32 characters', () => {
  expect(pickTask(' Debug-Flaky-Test\n')).toBe('debug-flaky-test')
  expect(pickTask('learn-basic-spanish')).toBe('learn-basic-spanish')
  expect(pickTask('fix-the-rebase-mess')).toBe('fix-the-rebase-mess')
  expect(pickTask('check-goal-3-blockers')).toBe('check-goal-3-blockers')
  expect(pickTask('upgrade-node-20')).toBe('upgrade-node-20')
  expect(pickTask('3-blockers')).toBeUndefined()
  expect(pickTask('fix-pr-#359')).toBeUndefined()
  expect(pickTask('debug')).toBeUndefined()
  expect(pickTask('one-two-three-four-five')).toBeUndefined()
  expect(pickTask('debug flaky test')).toBeUndefined()
  expect(pickTask('debug--test')).toBeUndefined()
  expect(pickTask(`${'a'.repeat(16)}-${'b'.repeat(16)}`)).toBeUndefined()
  expect(pickTask('Herald-Rain-Haiku', 'herald')).toBe('rain-haiku')
  expect(pickTask('heraldry-rain-haiku', 'herald')).toBe('heraldry-rain-haiku')
  expect(pickTask('herald-rain', 'herald')).toBe('rain')
  expect(pickTask('herald-fix-flaky-unit-test', 'herald')).toBeUndefined()
})

test('numbered: the first free -2, -3 suffix', () => {
  expect(numbered('claudzilla-debug-test', new Set())).toBe('claudzilla-debug-test-2')
  expect(numbered('claudzilla-debug-test', new Set(['claudzilla-debug-test-2', 'claudzilla-debug-test-3']))).toBe('claudzilla-debug-test-4')
})

test('NAMES: 3 to 8 letters a to z, no repeats', () => {
  expect(new Set(NAMES).size).toBe(NAMES.length)
  for (const name of NAMES) expect(name).toMatch(/^[a-z]{3,8}$/)
  expect(NAMES.length).toBeGreaterThanOrEqual(150)
})

test('freeName: a random fallback name not taken, none when all are', () => {
  expect(freeName('claudzilla', new Set(), () => 0)).toBe(`claudzilla-${NAMES[0]}`)
  expect(freeName('claudzilla', new Set(), () => 0.9999)).toBe(`claudzilla-${NAMES[NAMES.length - 1]}`)
  expect(freeName('claudzilla', new Set([`claudzilla-${NAMES[0]}`]), () => 0)).toBe(`claudzilla-${NAMES[1]}`)
  expect(freeName('claudzilla', new Set(NAMES.map(name => `claudzilla-${name}`)))).toBeUndefined()
})

// Naming: waitSession plus the model, the rename command and the transcript.
const SESS_DERIVED = { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"claudzilla-b8","nameSource":"derived"}' }
function naming(on: On, opts: { replies?: string[]; files?: Record<string, string>; probe?: string; root?: string; messages?: any[]; hold?: Promise<unknown>; rejectRename?: boolean; noState?: boolean; store?: Record<string, unknown> } = {}) {
  // Nicknames unless a test sets its own names: most naming tests predate the task default.
  const files: Record<string, string> = { '/cfg/claudzilla.json': '{"herald":{"names":"nickname"}}', ...(opts.files ?? SESS_DERIVED) }
  const store = new Map(Object.entries(opts.store ?? {}))
  on('store.get', (_, e: any) => ({ value: store.get(e.key) }) as any)
  on('store.set', (_, e: any) => (store.set(e.key, e.value), { value: undefined }) as any)
  on('store.delete', (_, e: any) => (store.delete(e.key), { value: undefined }) as any)
  const w = waitSession(on, files, { probe: opts.probe, noState: opts.noState })
  const out = { prompts: [] as string[], renames: [] as string[], origins: [] as unknown[], placed: [] as string[], answers: 0, settled: 0, files, store, written: new Map<string, string>() }
  const written = out.written
  on('session.end', () => ({ sessionId: 's1' }) as any)
  on('fs.write', (_, e: any) => (written.set(e.path, e.text), { value: undefined }) as any)
  on('session.messages', () => ({ value: opts.messages ?? [{ role: 'user', text: 'We need to rename sessions', toolUses: [] }, { role: 'assistant', text: 'Naming rules.', toolUses: [] }] }) as any)
  on('session.root', () => ({ value: opts.root ?? '/home/u/claudzilla' }) as any)
  const replies = [...(opts.replies ?? [])]
  on('model.complete', async (_, e: any) => {
    out.prompts.push(typeof e.prompt === 'string' ? e.prompt : JSON.stringify(e.prompt))
    await opts.hold
    const r = replies.shift()
    out.answers++
    return { value: r === 'error' ? { isAnswered: false, reason: 'api-error', usage: {} } : { isAnswered: true, text: r, usage: {} } } as any
  })
  on('command.run', async (_, e: any) => {
    out.renames.push(e.args)
    out.origins.push(e.origin)
    out.settled++
    if (opts.rejectRename) throw new Error('rename refused')
    if (e.command === 'rename') files['/cfg/sessions/s1.json'] = JSON.stringify({ sessionId: w.seen.id, name: e.args, nameSource: 'user' })
    // /clear keeps the process and its name, under a new session id.
    if (e.command === 'clear') files['/cfg/sessions/s1.json'] = JSON.stringify({ ...JSON.parse(files['/cfg/sessions/s1.json']), sessionId: (w.seen.id = `s${Number(w.seen.id.slice(1)) + 1}`) })
    return { value: {} } as any
  })
  on('ui.place', (_, e: any) => (out.placed.push(e.id), { value: { isPlaced: true, requestId: `row-${e.id}` } }) as any)
  on('classic.UserPromptSubmit', () => ({}) as any)
  const trace = (): any[] => (written.get('/cfg/claudzilla-trace/s1.herald.jsonl') ?? '').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
  return Object.assign(out, w, { trace })
}

// The next prompt: the engine runs herald's prompt.submit and its classic hook, and applies the title the hook returns.
async function send($: any, w: ReturnType<typeof naming>, text = 'next') {
  await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
  const r = await $.classic.UserPromptSubmit({ prompt: text })
  if (!r?.sessionTitle) return
  w.renames.push(r.sessionTitle)
  w.files['/cfg/sessions/s1.json'] = JSON.stringify({ sessionId: w.seen.id, name: r.sessionTitle, nameSource: 'hook' })
}
// Herald picks a name and places its rule; the next prompt applies it.
const named = async ($: any, w: ReturnType<typeof naming>, n = 1) => {
  await until(() => w.placed.length >= n)
  await send($, w)
}
const rule = async ($: any, id: string, columns = 80, plugin = 'herald') => {
  const ui = await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: `row-${id}-${columns}-${plugin}`, props: { id, plugin }, viewport: { columns, rows: 20 } })
  return ((await ui.findAll({ type: 'Text', text: /known as/ })) as any[]).map(t => t.text).sort((a: string, b: string) => b.length - a.length)[0] as string | undefined
}

test('the name waits for the next prompt: a rule row under the answer, no /rename', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await until(() => w.placed.length === 1)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames).toEqual([])
  const line = await rule($, w.placed[0]!)
  expect(line).toMatch(/^~+ known as claudzilla-juliet ~+$/)
  expect(line?.length).toBe(80)
  expect(line?.indexOf('claudzilla-juliet')).toBe(Math.floor((80 - 17) / 2))
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  expect(w.origins).toEqual([])
  // One title only: a later prompt carries none.
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test("a narrow chat draws the rule without fill; another plugin's row is left alone", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await until(() => w.placed.length === 1)
  expect(await rule($, w.placed[0]!, 29)).toBe('known as claudzilla-juliet')
  expect(await rule($, w.placed[0]!, 80, 'other')).toBeUndefined()
})

test('a plugin beneath still sees the rule row it replaces', async ($, on) => {
  let seen = 0
  on('ui.render', { component: 'Placed' }, () => { seen++; return { type: 'Text' as const, children: ['engine'] } })
  const ui = await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'row-1', props: { id: ruleId('juliet'), plugin: 'herald' }, viewport: { columns: 80, rows: 20 } })
  expect(seen).toBe(1)
  expect(await ui.find({ type: 'Text', text: /known as juliet/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'engine' })).toBeUndefined()
})

test('a rule row draws from its id alone, as after /reload-plugins, any letters in the name', async ($, on) => {
  on('ui.render', { component: 'Placed' }, () => ({ type: 'Text' as const, children: ['engine'] }))
  expect(ruleId('next.js-café')).toMatch(/^name-[A-Za-z0-9_-]+$/)
  expect(await rule($, ruleId('next.js-café'))).toMatch(/^~+ known as next\.js-café ~+$/)
  expect(await rule($, 'other-row')).toBeUndefined()
})

test('the rule sits two blank lines under the row above it, at any width', async $ => {
  for (const columns of [80, 29]) {
    const ui = await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: `gap-${columns}`, props: { id: ruleId('claudzilla-juliet'), plugin: 'herald' }, viewport: { columns, rows: 20 } })
    expect(await ui.drawn()).toMatchObject({ type: 'Box', props: { marginTop: 2 } })
  }
})

test('after /reload-plugins, the waiting name comes back from the store: no new pick, the next prompt applies it', async ($, on) => {
  // A fresh module with the old one's store, as a reload leaves them.
  const w = naming(on, { replies: ['Murphy'], store: { 'title:s1': 'claudzilla-juliet' } })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
  expect(w.placed).toEqual([])
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  expect(w.store.has('title:s1')).toBe(false)
})

test("a stored name never beats a rename made while the module was gone", async ($, on) => {
  const w = naming(on, { replies: ['Murphy'], store: { 'title:s1': 'claudzilla-juliet' }, files: { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"keepme","nameSource":"user"}' } })
  await $.session.start(start)
  await send($, w)
  expect(w.renames).toEqual([])
})

test('after /reload-plugins, a stored name still beats the engine auto title', async ($, on) => {
  const w = naming(on, { replies: ['Murphy'], store: { 'title:s1': 'claudzilla-juliet' }, files: { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"Table request","nameSource":"auto"}' } })
  await $.session.start(start)
  await done($)
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('the waiting name is kept in the store until it applies', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await until(() => w.placed.length === 1)
  expect(w.store.get('title:s1')).toBe('claudzilla-juliet')
  await send($, w)
  expect(w.store.has('title:s1')).toBe(false)
})

test('a prompt sent while the name is picked: the name waits for the next prompt, no /rename', async ($, on) => {
  let release = () => {}
  const hold = new Promise<void>(resolve => (release = resolve))
  const w = naming(on, { replies: ['Juliet'], hold })
  await $.session.start(start)
  await done($)
  await until(() => w.prompts.length === 1)
  await send($, w)
  release()
  await until(() => w.placed.length === 1)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames).toEqual([])
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test("a /rename after herald's name applied keeps the rule as the record", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run({ command: 'rename', args: 'keepme', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(await rule($, w.placed[0]!)).toMatch(/known as claudzilla-juliet/)
})

test('a turn with no prompt, such as an agent report, keeps the waiting name: no second attempt', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await until(() => w.placed.length === 1)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(1)
  expect(w.placed.length).toBe(1)
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('an answer while a background agent runs picks no name: the rule waits for the turn its report ends', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  let agents: any[] = [{ id: 'a1', status: 'running' }]
  on('agent.list', () => ({ value: agents }) as any)
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(0)
  expect(w.placed).toEqual([])
  agents = [{ id: 'a1', status: 'completed' }]
  await done($)
  await until(() => w.placed.length === 1)
})

test('an answer while a background shell runs: the rule waits for the turn end with none, past the name applying', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  on('classic.Stop', () => ({}) as any)
  await $.session.start(start)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'b1', type: 'shell', status: 'running', description: 'sleep 60' }] })
  await done($)
  await until(() => w.store.has('title:s1'))
  for (let i = 0; i < 5; i++) await tick()
  expect(w.placed).toEqual([])
  // The shell's end starts a turn: its prompt hook applies the name, and its end places the rule.
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  await done($)
  await until(() => w.placed.length === 1)
  // The trace flushes on a prompt.
  await send($, w)
  await until(() => w.trace().some(e => e.data?.isPlaced))
  expect(w.trace().filter(e => e.event === 'name.place').map(e => e.data)).toEqual([{ later: true }, { isPlaced: true }])
})

test("a rule waiting on a background shell after a person's /rename is never placed, even once the name applied", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  on('classic.Stop', () => ({}) as any)
  await $.session.start(start)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'b1', type: 'shell', status: 'running', description: 'sleep 60' }] })
  await done($)
  await until(() => w.store.has('title:s1'))
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  await $.command.run({ command: 'rename', args: 'keepme', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.placed).toEqual([])
})

// The status session.info answers, and herald's hold polls, each run when the test fires it; other timers are refused, as with no clock.
const holding = (on: On, status: string) => {
  const s = { status, polls: [] as (() => void)[] }
  on('session.info', () => ({ value: { state: { status: s.status } } }) as any)
  on('clock.after', (_, e: any) => (e.ms === HOLD_MS ? new Promise(resolve => s.polls.push(() => resolve({ value: undefined }))) : { deny: 'no timer' }) as any)
  return s
}
const poll = async (s: ReturnType<typeof holding>) => {
  for (const fire of s.polls.splice(0)) fire()
  for (let i = 0; i < 5; i++) await tick()
}

// waiting: a permission prompt inside a running turn.
for (const status of ['busy', 'waiting'])
  test(`a name picked while the session is ${status}, such as in an agent report: the rule waits for the session to go idle`, async ($, on) => {
    const w = naming(on, { replies: ['Juliet'] })
    const s = holding(on, status)
    await $.session.start(start)
    await done($)
    await until(() => s.polls.length === 1)
    await poll(s)
    expect(w.placed).toEqual([])
    s.status = 'idle'
    await poll(s)
    await until(() => w.placed.length === 1)
    await poll(s)
    expect(s.polls).toEqual([])
    expect(w.placed.length).toBe(1)
    await send($, w)
    expect(w.renames).toEqual(['claudzilla-juliet'])
    // One held line, not one per poll.
    await until(() => w.trace().some(e => e.event === 'name.place'))
    expect(w.trace().filter(e => e.event === 'name.place').map(e => e.data)).toEqual([{ held: true }, { isPlaced: true }])
  })

test("a held rule after a person's /rename is never placed, even once the name applied", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  const s = holding(on, 'busy')
  await $.session.start(start)
  await done($)
  await until(() => w.store.has('title:s1'))
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  await $.command.run({ command: 'rename', args: 'keepme', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  s.status = 'idle'
  await poll(s)
  expect(w.placed).toEqual([])
})

test('a held rule after a /clear is never placed in the new chat', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  const s = holding(on, 'busy')
  await $.session.start(start)
  await done($)
  await until(() => w.store.has('title:s1'))
  await $.command.run({ command: 'clear', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  s.status = 'idle'
  await poll(s)
  expect(w.placed).toEqual([])
})

test("a typed /rename while the name waits: the prompt sends no title and the rule goes", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await until(() => w.placed.length === 1)
  await $.command.run({ command: 'rename', args: 'keepme', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  await send($, w)
  expect(w.renames).toEqual(['keepme'])
  expect(await rule($, w.placed[0]!)).toBeUndefined()
})

test('a prompt whose classic hook never ran (a guard skipped it): the title goes to rules-guard, with a rule row and no /rename', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.placed.length === 1)
  expect(w.written.get('/state/title-s1')).toBe('claudzilla-juliet')
  expect(w.renames).toEqual([])
  expect(await rule($, w.placed[0]!)).toMatch(/known as claudzilla-juliet/)
  expect(await output($, 'claudzilla-juliet')).toBeUndefined()
})

test('the next turn end finds rules-guard applied the title: no /rename, traced as guard', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.placed.length === 1)
  expect(w.written.get('/state/title-s1')).toBe('claudzilla-juliet')
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as any)
  w.files['/cfg/sessions/s1.json'] = JSON.stringify({ sessionId: w.seen.id, name: 'claudzilla-juliet', nameSource: 'hook' })
  await done($)
  await until(() => !w.store.has('title:s1'))
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames).toEqual([])
  expect(w.prompts.length).toBe(1)
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.trace().filter(e => e.event === 'name.apply').map(e => e.data)).toEqual([{ via: 'guard' }])
})

test('the next turn end finds the title not applied (no rules-guard): /rename runs, as herald', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.placed.length === 1)
  expect(w.written.get('/state/title-s1')).toBe('claudzilla-juliet')
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.settled === 1)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  expect(w.origins).toEqual([{ kind: 'plugin', name: 'herald' }])
  // The placed rule already shows the name: the output row stays the engine's, so the rule shows once.
  expect(await output($, 'claudzilla-juliet')).toBeUndefined()
  expect(w.prompts.length).toBe(1)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('a guard skips the prompt hook and the state dir check fails: /rename right after the pick, as before', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'], noState: true })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.settled === 1)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  expect(w.origins).toEqual([{ kind: 'plugin', name: 'herald' }])
  expect(w.placed).toEqual([])
  expect(w.written.has('/state/title-s1')).toBe(false)
})

test('a guard skips every prompt hook: the title file is written for the new id after a handoff too, with no /rename', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.written.get('/state/title-s1') === 'claudzilla-juliet')
  await $.command.run(clear({ kind: 'plugin', name: 'primer' }))
  await $.prompt.submit({ text: 'note', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.written.get('/state/title-s2') === 'claudzilla-murphy')
  expect(w.renames).toEqual([''])
})

test("a person's /rename empties the title file, so rules-guard can't overwrite it", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.written.get('/state/title-s1') === 'claudzilla-juliet')
  await $.command.run({ command: 'rename', args: 'keepme', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(w.written.get('/state/title-s1')).toBe('')
})

// The row a /rename prints under its echo, as the engine raises it.
const output = async ($: any, args: string, isErrored = false) => {
  const ui = await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'CommandOutput', requestId: `out-${args}-${isErrored}`, props: { command: 'rename', args, text: `Session renamed to: ${args}`, isErrored }, viewport: { columns: 80, rows: 20 } })
  return ((await ui.findAll({ type: 'Text', text: /known as/ })) as any[]).map(t => t.text).sort((a: string, b: string) => b.length - a.length)[0] as string | undefined
}

test("herald's own /rename shows the rule in place of the engine's output row; any other rename keeps the engine's", async ($, on) => {
  const w = naming(on, { noState: true, replies: ['Juliet'] })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.settled === 1)
  expect(await output($, 'claudzilla-juliet')).toMatch(/^~+ known as claudzilla-juliet ~+$/)
  expect(await output($, 'claudzilla-juliet', true)).toBeUndefined()
  expect(await output($, 'keepme')).toBeUndefined()
})

test('a refused /rename leaves the rule; the accepted retry keeps the engine row, so the rule shows once', async ($, on) => {
  const opts = { replies: ['Juliet'], rejectRename: true, noState: true }
  const w = naming(on, opts)
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.placed.length === 1)
  opts.rejectRename = false
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.settled === 2)
  expect(w.renames).toEqual(['claudzilla-juliet', 'claudzilla-juliet'])
  expect(await output($, 'claudzilla-juliet')).toBeUndefined()
})

test('a guard skips the prompt hook and /rename is refused: the rule shows the name, and the next turn tries once more', async ($, on) => {
  const w = naming(on, { noState: true, replies: ['Juliet', 'Murphy'], rejectRename: true })
  await $.session.start(start)
  await $.prompt.submit({ text: 'first', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.placed.length === 1)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.settled === 2)
  expect(w.renames).toEqual(['claudzilla-juliet', 'claudzilla-juliet'])
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(1)
  expect(w.settled).toBe(2)
})

test('a prompt whose classic hook ran: the picked name still waits for the next prompt', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await send($, w)
  await done($)
  await until(() => w.placed.length === 1)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames).toEqual([])
  await send($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('names the session after its first clear answer', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  expect(w.prompts[0]).toContain('We need to rename sessions')
  expect(w.prompts[0]).toMatch(/starts with the letter [bcdfghjklmnprstw],/)
  expect(w.prompts[0]).not.toContain(NAMES.join(', '))
})

test('user text under 3 words counts as a SKIP, with no model call', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], messages: [{ role: 'user', text: 'hi there', toolUses: [] }, { role: 'assistant', text: 'Hello! What are we working on today?', toolUses: [] }] })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.trace().find(r => r.event === 'name.skip')?.data).toMatchObject({ reason: 'short', skips: 1 })
})

test('a later done line carries the new name', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await done($)
  await until(() => appended(w.seen).length > 1)
  expect(appended(w.seen).at(-1)).toBe(`${S}\ts1\tdone\tclaudzilla-juliet\tmain\t`)
})

test('after herald\'s rename, a second main turn names nothing', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(1)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('a name the person set is kept: no model call', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], files: { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"keepme","nameSource":"user"}' } })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
  expect(w.renames).toEqual([])
})

test("the engine's auto title is herald's to replace", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], files: { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"Table request","nameSource":"auto"}' } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

for (const suffix of ['(Branch)', '(Branch 2)'])
  test(`the engine's branch title ${suffix} is herald's to replace, though marked the person's`, async ($, on) => {
    const w = naming(on, { replies: ['Juliet'], files: { '/cfg/sessions/s1.json': `{"sessionId":"s1","name":"we just implement the diff block ${suffix}","nameSource":"user"}` } })
    await $.session.start(start)
    await done($)
    await named($, w)
    expect(w.renames).toEqual(['claudzilla-juliet'])
  })

test('no sessions file for this id: no model call', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], files: { '/cfg/sessions/other.json': '{"sessionId":"s9","name":"x","nameSource":"derived"}' } })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
})

test('one SKIP waits for the next turn', async ($, on) => {
  const w = naming(on, { replies: ['SKIP', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await until(() => w.answers === 1)
  // the attempt still holds its pending flag right after the answer
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames).toEqual([])
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-murphy'])
})

test('three SKIP answers take a fallback name', async ($, on) => {
  const w = naming(on, { replies: ['SKIP', 'SKIP', 'SKIP'] })
  await $.session.start(start)
  for (let i = 0; i < 3; i++) {
    await done($)
    await until(() => w.answers === i + 1)
    for (let j = 0; j < 5; j++) await tick()
  }
  await named($, w)
  expect(w.prompts.length).toBe(3)
  expect(w.renames.map(r => NAMES.includes(r.replace('claudzilla-', '')))).toEqual([true])
})

test('a clash asks once more, listing the taken name', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'], files: { ...SESS_DERIVED, '/cfg/sessions/s2.json': '{"sessionId":"s2","name":"claudzilla-juliet"}' } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-murphy'])
  expect(w.prompts.length).toBe(2)
  expect(w.prompts[1]).toContain('claudzilla-juliet')
})

// Turns whose picks all fail: each ends once its asks are answered and the attempt settles.
const failTurns = async ($: any, w: ReturnType<typeof naming>, turns: number, asks: number) => {
  for (let i = 0; i < turns; i++) {
    await done($)
    await until(() => w.answers === asks * (i + 1))
    for (let j = 0; j < 5; j++) await tick()
  }
}

test('a second clash on 3 turns takes a free fallback name', async ($, on) => {
  const w = naming(on, { replies: Array(6).fill('Juliet'), files: { ...SESS_DERIVED, '/cfg/sessions/s2.json': '{"sessionId":"s2","name":"claudzilla-juliet"}' } })
  await $.session.start(start)
  await failTurns($, w, 3, 2)
  await named($, w)
  expect(w.prompts.length).toBe(6)
  expect(w.renames.map(r => NAMES.includes(r.replace('claudzilla-', '')))).toEqual([true])
  expect(w.renames).not.toContain('claudzilla-juliet')
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.trace().find(r => r.event === 'name.pick')?.data).toMatchObject({ source: 'fallback', why: 'clash' })
})

test('a failed call waits for the next turn', async ($, on) => {
  const w = naming(on, { replies: ['error', 'Murphy'] })
  await $.session.start(start)
  await failTurns($, w, 1, 1)
  expect(w.placed).toEqual([])
  await done($)
  await named($, w)
  expect(w.prompts.length).toBe(2)
  expect(w.renames).toEqual(['claudzilla-murphy'])
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.trace().find(r => r.event === 'name.skip')?.data).toMatchObject({ reason: 'call:api-error', skips: 1 })
})

test('a SKIP and two failed calls take the fallback name, 3 turns in all', async ($, on) => {
  const w = naming(on, { replies: ['SKIP', 'error', 'error'] })
  await $.session.start(start)
  await failTurns($, w, 3, 1)
  await named($, w)
  expect(w.prompts.length).toBe(3)
  expect(w.renames.map(r => NAMES.includes(r.replace('claudzilla-', '')))).toEqual([true])
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.trace().find(r => r.event === 'name.pick')?.data).toMatchObject({ source: 'fallback', why: 'call:api-error' })
})

test('a reply that is not one word asks once more', async ($, on) => {
  const w = naming(on, { replies: ['Mary Jane', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.prompts.length).toBe(2)
  expect(w.renames).toEqual(['claudzilla-murphy'])
})

test('two replies that are not one word, on 3 turns, take the fallback name', async ($, on) => {
  const w = naming(on, { replies: Array(6).fill('Mary Jane') })
  await $.session.start(start)
  await failTurns($, w, 3, 2)
  await named($, w)
  expect(w.prompts.length).toBe(6)
  expect(w.renames.map(r => NAMES.includes(r.replace('claudzilla-', '')))).toEqual([true])
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.trace().find(r => r.event === 'name.pick')?.data).toMatchObject({ source: 'fallback', why: 'reply:9' })
})

const TASK = { ...SESS_DERIVED, '/cfg/claudzilla.json': '{"herald":{"names":"task"}}' }

test('names "task": a task title, with no start letter', async ($, on) => {
  const w = naming(on, { replies: ['Debug-Flaky-Test'], files: TASK })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-debug-flaky-test'])
  expect(w.prompts[0]).toContain('what its task is')
  expect(w.prompts[0]).toContain('letters and digits only and at most 32 characters')
  expect(w.prompts[0]).not.toContain('starts with the letter')
})

test('names "task": a title that starts with the project tag gets the tag once', async ($, on) => {
  const w = naming(on, { replies: ['claudzilla-debug-flaky-test'], files: TASK })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-debug-flaky-test'])
})

test('names "task": a title that clashes twice gets the first free number', async ($, on) => {
  const taken = { '/cfg/sessions/s2.json': '{"sessionId":"s2","name":"claudzilla-debug-flaky-test"}', '/cfg/sessions/s3.json': '{"sessionId":"s3","name":"claudzilla-debug-flaky-test-2"}' }
  const w = naming(on, { replies: ['debug-flaky-test', 'debug-flaky-test'], files: { ...TASK, ...taken } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.prompts[1]).toContain('claudzilla-debug-flaky-test')
  expect(w.renames).toEqual(['claudzilla-debug-flaky-test-3'])
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.trace().find(r => r.event === 'name.pick')?.data).toMatchObject({ source: 'fallback', why: 'clash' })
})

test('names "task": a clashing title and an unusable second reply number the first title', async ($, on) => {
  const w = naming(on, { replies: ['debug-flaky-test', 'debug'], files: { ...TASK, '/cfg/sessions/s2.json': '{"sessionId":"s2","name":"claudzilla-debug-flaky-test"}' } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-debug-flaky-test-2'])
})

test('names "task": no usable title on 3 turns takes the first-name fallback', async ($, on) => {
  const w = naming(on, { replies: Array(6).fill('debug'), files: TASK })
  await $.session.start(start)
  await failTurns($, w, 3, 2)
  await named($, w)
  expect(w.prompts.length).toBe(6)
  expect(w.renames.map(r => NAMES.includes(r.replace('claudzilla-', '')))).toEqual([true])
})

test('no names key: a task title', async ($, on) => {
  const w = naming(on, { replies: ['debug-flaky-test'], files: { ...SESS_DERIVED, '/cfg/claudzilla.json': '{}' } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-debug-flaky-test'])
})

test('a bad names value keeps the task default', async ($, on) => {
  const w = naming(on, { replies: ['debug-flaky-test'], files: { ...SESS_DERIVED, '/cfg/claudzilla.json': '{"herald":{"names":"title"}}' } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-debug-flaky-test'])
  expect(w.prompts[0]).toContain('what its task is')
})

test('names "off": no pick, no rule row, no rename', async ($, on) => {
  const w = naming(on, { replies: ['debug-flaky-test'], files: { ...SESS_DERIVED, '/cfg/claudzilla.json': '{"herald":{"names":"off"}}' } })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  await send($, w)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
  expect(w.placed).toEqual([])
  expect(w.renames).toEqual([])
})

test('every fallback name taken: the default name stays, and naming stops', async ($, on) => {
  const taken = Object.fromEntries([...NAMES, 'juliet'].map((n, i) => [`/cfg/sessions/f${i}.json`, JSON.stringify({ sessionId: `f${i}`, name: `claudzilla-${n}` })]))
  const w = naming(on, { replies: Array(6).fill('Juliet'), files: { ...SESS_DERIVED, ...taken } })
  await $.session.start(start)
  await failTurns($, w, 3, 2)
  expect(w.renames).toEqual([])
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(6)
})

test('a second turn while a name is being picked starts no second attempt', async ($, on) => {
  let release = () => {}
  const hold = new Promise<void>(resolve => (release = resolve))
  const w = naming(on, { replies: ['Juliet'], hold })
  await $.session.start(start)
  await done($)
  await until(() => w.prompts.length === 1)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(1)
  release()
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('a half-written sessions file is skipped', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], files: { ...SESS_DERIVED, '/cfg/sessions/broken.json': '{"sessionId":', '/cfg/sessions/nameless.json': '{"sessionId":"s9"}' } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('a session root of / gets no name', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], root: '/' })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
  expect(w.renames).toEqual([])
})

test('a talk of tool calls only: no model call, no rename, no error', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], messages: [{ role: 'assistant', text: '', toolUses: [{ name: 'Bash' }] }] })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
  expect(w.renames).toEqual([])
})

test('the model sees the first 2,000 characters only', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], messages: [{ role: 'user', text: 'a'.repeat(2500) + 'ZZZ', toolUses: [] }] })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.prompts[0]).not.toContain('ZZZ')
})

test('a probe session still names', async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], probe: '1' })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
})

test('a rejected /rename is traced, and naming stops for the session', async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'], rejectRename: true })
  await $.session.start(start)
  await done($)
  await until(() => w.placed.length === 1)
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as any)
  await done($)
  await until(() => w.settled === 1)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  await $.session.end({ reason: 'other', sessionId: 's1', resume: false } as any)
  expect(w.prompts.length).toBe(1)
  expect(w.trace().some(r => r.event === 'name.rename.failed')).toBe(true)
  expect(await rule($, w.placed[0]!)).toBeUndefined()
})

const typed = { command: 'rename', args: 'keepme', origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } }
const clear = (origin: object) => ({ command: 'clear', args: '', origin, presentation: { isFullscreen: false, columns: 80 } })

test("after a typed /clear, herald's old name is replaced", async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run(clear({ kind: 'composer' }))
  await done($)
  await named($, w, 2)
  expect(w.renames).toEqual(['claudzilla-juliet', '', 'claudzilla-murphy'])
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(2)
})

test("a person's /rename to herald's own name keeps it after /clear", async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run({ ...typed, args: 'claudzilla-juliet' })
  await $.command.run(clear({ kind: 'composer' }))
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(1)
})

test("after a plugin's /clear (handoff), herald's old name is replaced", async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run(clear({ kind: 'plugin', name: 'primer' }))
  await done($)
  await named($, w, 2)
  expect(w.renames).toEqual(['claudzilla-juliet', '', 'claudzilla-murphy'])
})

const NOTE = '# Handoff from s1\n\nWritten x.\n\n## Chain\n\nThis is session 2 of a chain. Search an earlier transcript when the ask needs it.\n\n- 1 s1 (root): rename sessions\n\n## User\'s ask\n\nbuild the plan for row 185'

const HANDED = (name: string, nameSource = 'user') => ({ '/cfg/sessions/s1.json': JSON.stringify({ sessionId: 's1', name, nameSource }) })

test("a handoff numbers herald's name on the note's own prompt: no model call, one rule row", async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run(clear({ kind: 'plugin', name: 'primer' }))
  await send($, w, NOTE)
  expect(w.renames).toEqual(['claudzilla-juliet', '', 'claudzilla-juliet-2'])
  await done($)
  await until(() => w.placed.length === 2)
  expect(w.placed[1]).toBe(ruleId('claudzilla-juliet-2'))
  await send($, w)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames.length).toBe(3)
  expect(w.placed.length).toBe(2)
  expect(w.prompts.length).toBe(1)
})

test('a handoff numbers a name herald does not remember, such as after a plugin reload or a /rename', async ($, on) => {
  const w = naming(on, { files: HANDED('claudzilla-juliet-2') })
  await $.session.start(start)
  await send($, w, NOTE.replace('session 2', 'session 3'))
  expect(w.renames).toEqual(['claudzilla-juliet-3'])
  expect(w.prompts).toEqual([])
})

test("where the guard skips the classic hook, the note's prompt hands the numbered name to rules-guard", async ($, on) => {
  const w = naming(on, { files: HANDED('keepme') })
  await $.session.start(start)
  await $.prompt.submit({ text: NOTE, wait: false, origin: { kind: 'plugin', name: 'primer' } })
  expect(w.written.get('/state/title-s1')).toBe('keepme-2')
})

test("a numbered name the person set stays after a plain /clear, as the plain name does", async ($, on) => {
  const w = naming(on, { files: HANDED('keepme'), replies: ['Juliet'] })
  await $.session.start(start)
  await send($, w, NOTE)
  await done($)
  await until(() => w.placed.length === 1)
  await $.command.run(clear({ kind: 'composer' }))
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.renames).toEqual(['keepme-2', ''])
  expect(w.prompts).toEqual([])
})

test("where the guard skips the classic hook, herald's numbered name is replaced after a /clear, even after one prompt", async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run(clear({ kind: 'plugin', name: 'primer' }))
  await $.prompt.submit({ text: NOTE, wait: false, origin: { kind: 'plugin', name: 'primer' } })
  // rules-guard applies the file it was handed.
  w.files['/cfg/sessions/s1.json'] = JSON.stringify({ sessionId: 's2', name: w.written.get('/state/title-s2'), nameSource: 'hook' })
  await done($)
  await until(() => w.placed.length === 2)
  // The same note sent again before the second prompt adds no second number.
  await $.prompt.submit({ text: NOTE, wait: false, origin: { kind: 'composer' } })
  expect(w.written.get('/state/title-s2')).toBe('claudzilla-juliet-2')
  await $.command.run(clear({ kind: 'composer' }))
  await done($)
  await until(() => w.prompts.length === 2)
  expect(w.prompts.length).toBe(2)
})

test("a rule a person's /rename once hid shows again for a later handoff to that name", async ($, on) => {
  const w = naming(on, { files: HANDED('keepme') })
  await $.session.start(start)
  await $.prompt.submit({ text: NOTE, wait: false, origin: { kind: 'plugin', name: 'primer' } })
  await $.command.run({ ...typed, args: 'keepme' })
  await $.command.run(clear({ kind: 'plugin', name: 'primer' }))
  await send($, w, NOTE)
  await done($)
  await until(() => w.placed.length === 1)
  expect(w.placed).toEqual([ruleId('keepme-2')])
  expect(await rule($, w.placed[0] ?? '')).toContain('known as keepme-2')
})

test('a numbered name another session has gets a clash number', async ($, on) => {
  const w = naming(on, { files: { ...HANDED('keepme'), '/cfg/sessions/s9.json': '{"sessionId":"s9","name":"Keepme-2","nameSource":"hook"}' } })
  await $.session.start(start)
  await send($, w, NOTE)
  expect(w.renames).toEqual(['keepme-2-2'])
})

test('no number for a plain prompt, a parent with no name yet, or names off', async ($, on) => {
  const w = naming(on, { files: HANDED('keepme') })
  await $.session.start(start)
  await send($, w, 'fix the bug')
  Object.assign(w.files, SESS_DERIVED)
  await send($, w, NOTE)
  Object.assign(w.files, HANDED('keepme'), { '/cfg/claudzilla.json': '{"herald":{"names":"off"}}' })
  await $.session.start(start)
  await send($, w, NOTE)
  expect(w.renames).toEqual([])
  expect(w.written.has('/state/title-s1')).toBe(false)
})

test("a handoff note under the engine's title (a /branch copy) is named from the user's ask, not the note", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'], messages: [{ role: 'user', text: NOTE, toolUses: [] }], files: { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"# Handoff from s1 (Branch)","nameSource":"auto"}' } })
  await $.session.start(start)
  await done($)
  await named($, w)
  expect(w.renames).toEqual(['claudzilla-juliet'])
  expect(w.prompts[0]).toContain('build the plan for row 185')
  expect(w.prompts[0]).not.toContain('# Handoff from')
})

test("a /branch copy of a handoff note with no ask waits for the user's own words: no model call", async ($, on) => {
  const bare = NOTE.slice(0, NOTE.indexOf("\n\n## User's ask"))
  const w = naming(on, { replies: ['Juliet'], messages: [{ role: 'user', text: bare, toolUses: [] }, { role: 'assistant', text: 'Loaded the note.', toolUses: [] }], files: { '/cfg/sessions/s1.json': '{"sessionId":"s1","name":"# Handoff from s1 (Branch)","nameSource":"auto"}' } })
  await $.session.start(start)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
})

test('chainName: the parent name with its own number swapped for the next', () => {
  // A compact summary above the Chain section can hold an older chain line: the last one counts.
  expect(chainName('claudzilla-juliet', `# Handoff from s1\n\n## Last compact summary\n\nThis is session 2 of a chain.\n\n${NOTE.slice(NOTE.indexOf('## Chain')).replace('session 2', 'session 5')}`)).toBe('claudzilla-juliet-5')
  expect(chainName('claudzilla-juliet', NOTE)).toBe('claudzilla-juliet-2')
  expect(chainName('claudzilla-juliet-2', NOTE.replace('session 2', 'session 3'))).toBe('claudzilla-juliet-3')
  // A number that is not the parent's place in the chain, such as a clash number, stays.
  expect(chainName('claudzilla-juliet-2', NOTE.replace('session 2', 'session 5'))).toBe('claudzilla-juliet-2-5')
  // A note from before the chain line: its writer was the root.
  expect(chainName('claudzilla-juliet', '# Handoff from s1\n\nWritten x.')).toBe('claudzilla-juliet-2')
})

test('askOf: the text after a handoff note, any other text as is, nothing for a note with no ask', () => {
  expect(askOf(NOTE)).toBe('build the plan for row 185')
  expect(askOf('fix the bug')).toBe('fix the bug')
  expect(askOf('# Handoff from s1\n\nWritten x.')).toBeUndefined()
})

test("after a person's /rename and a /clear, the person's name stays", async ($, on) => {
  const w = naming(on, { replies: ['Juliet', 'Murphy'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run(typed)
  await $.command.run(clear({ kind: 'composer' }))
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts.length).toBe(1)
  expect(w.renames).toEqual(['claudzilla-juliet', 'keepme', ''])
})

test("a typed /rename during an attempt: herald's queued rename does not run", async ($, on) => {
  let release = () => {}
  const hold = new Promise<void>(resolve => (release = resolve))
  const w = naming(on, { replies: ['Juliet'], hold })
  await $.session.start(start)
  await done($)
  await until(() => w.prompts.length === 1)
  await $.command.run(typed)
  release()
  for (let i = 0; i < 10; i++) await tick()
  expect(w.renames).toEqual(['keepme'])
})

test("after a person's /rename, a later turn names nothing", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await $.command.run(typed)
  await done($)
  for (let i = 0; i < 5; i++) await tick()
  expect(w.prompts).toEqual([])
})

test("a done line after a person's /rename carries the person's name", async ($, on) => {
  const w = naming(on, { replies: ['Juliet'] })
  await $.session.start(start)
  await done($)
  await named($, w)
  await $.command.run(typed)
  await done($)
  await until(() => appended(w.seen).length > 1)
  expect(appended(w.seen).at(-1)).toBe(`${S}\ts1\tdone\tkeepme\tmain\t`)
})
