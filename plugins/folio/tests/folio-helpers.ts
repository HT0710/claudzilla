import { expect, mock } from 'claude-code/testing'

import { cells } from '../hooks/prompt'

export const LINE = '─'.repeat(400)
// Lines in the table rule colour: heading lines; group lines, label lines and code card edges are promptBorder.
export const ruleLines = async (ui: any) => (await ui.findAll({ type: 'Text', text: LINE })).filter((t: any) => t.props.color === '#263240').length

// The tracer writes through fs.write; the harness has no fs, so these answer beneath the mod and keep what it writes.
export function sink(on: any, part: string, config = '') {
  const files = new Map<string, string>()
  on('env.get', (_: any, e: any) => ({ value: ({ CLAUDE_CONFIG_DIR: '/cfg', HOME: '/home/u' } as Record<string, string>)[e.name] }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.read', (_: any, e: any) => (e.path.endsWith('.off') ? { deny: 'no marker' } : { value: e.path === '/cfg/claudzilla.json' ? config : '' }))
  on('fs.write', (_: any, e: any) => { files.set(e.path, e.text); return { value: undefined } })
  on('session.end', () => ({ sessionId: 's1' }))
  return (): any[] => (files.get(`/cfg/claudzilla-trace/s1.${part}.jsonl`) ?? '').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
}

// Answers beneath the mod: the engine's drawing, the working directory, the clock, and which paths are files.
export function files(on: any, kinds: Record<string, 'file' | 'dir'>) {
  let timers: { at: number; fn: () => unknown }[] = []
  const w = {
    stats: [] as string[], cwds: 0, clocks: 0, now: 1_000_000,
    // Moves the clock and fires the timers now due.
    advance: async (ms: number) => {
      w.now += ms
      const due = timers.filter(t => t.at <= w.now)
      timers = timers.filter(t => t.at > w.now)
      for (const t of due) t.fn()
      // The mod runs a timer's callback once the engine's answer reaches it.
      if (due.length) await new Promise(r => setTimeout(r, 0))
    },
  }
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('session.cwd', () => (w.cwds++, { value: '/r' }))
  on('clock.now', () => (w.clocks++, { value: w.now }))
  on('clock.after', (_: any, e: any) => new Promise(fire => timers.push({ at: w.now + e.ms, fn: () => fire({ value: undefined }) })))
  on('fs.stat', (_: any, e: any) => {
    w.stats.push(e.path)
    const kind = kinds[e.path]
    return kind ? { value: { kind, size: 1, mtimeMs: 0, isLink: false } } : { deny: 'ENOENT' }
  })
  return w
}
export const mount = ($: any, requestId: string, props: object, surface = 'terminal') =>
  $.ui.mount({ plugin: 'folio', surface, component: 'AssistantMessage', requestId, props, viewport: { columns: 44, rows: 20 } })

// Answers git by argv. `pushed`: shas a remote branch holds. `asked`: each sha check with its init. `fail`: for-each-ref exits 128. `reject`: for-each-ref rejects, as a timeout does. `down`: the remote reads reject.
export function forge(on: any, o: { upstream?: string; origin?: string; pushed?: string[]; asked?: { sha: string; init?: unknown }[]; fail?: boolean; reject?: boolean; down?: boolean }) {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('process.run', (_: unknown, e: any) => {
    const a: string[] = e.argv
    if (a[3] === 'rev-parse') return { value: { exitCode: 0, stdout: '/repo\n', stderr: '' } }
    if (a[3] === 'remote') {
      if (o.down) return { deny: 'timed out' }
      const url = o[a[5] as 'origin' | 'upstream']
      return { value: url ? { exitCode: 0, stdout: `${url}\n`, stderr: '' } : { exitCode: 2, stdout: '', stderr: '' } }
    }
    if (a[3] === 'for-each-ref') {
      o.asked?.push({ sha: a[6]!, init: e.init })
      if (o.reject) return { deny: 'timed out' }
      const hit = o.pushed?.includes(a[6]!) ?? false
      return { value: { exitCode: o.fail ? 128 : 0, stdout: hit ? 'refs/remotes/origin/main\n' : '', stderr: '' } }
    }
    return { value: { exitCode: 1, stdout: '', stderr: '' } }
  })
}
// find/findAll results carry no hover; a node reached by walking a found Box's children does.
export const walked = async (ui: any): Promise<any[]> => {
  const all = (n: any): any[] => (n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : [c, ...all(c)])
  return (await ui.findAll({ type: 'Box' })).flatMap(all)
}

// Tags are one character and the other tests hold them all, so these tests reuse one and drop the stale handles.
export const sxFresh = () => { sxMounted.clear(); sxRows.clear() }
export const sxLine = async (ui: any) => (await ui.findAll({ type: 'Text' })).filter((t: any) => t.text === '─'.repeat(400) && t.props.color === '#263240').length
export const sxLifted = async (ui: any) => (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.marginTop === -1).length
export const fenced = (on: any) => {
  const w = { copied: [] as string[], clock: mock.clock(on, { now: 0 }) }
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.copy', (_: any, e: any) => { w.copied.push(e.text); return { value: { isCopied: true } } })
  return w
}

// Answers process.spawn beneath the mod with the result's output; each run's argv lands in `ran`.
export const shell = (on: any, result = { exitCode: 0, stdout: 'main\nabc fix\n', stderr: '' }) => {
  const ran: string[][] = []
  on('process.spawn', async function* (_: any, e: any) {
    ran.push(e.argv)
    if (result.stdout) yield { stream: 'stdout', text: result.stdout }
    if (result.stderr) yield { stream: 'stderr', text: result.stderr }
    return { value: { code: result.exitCode, signal: null } }
  })
  return ran
}

export const rows = async (ui: any, re: RegExp) => (await ui.findAll({ type: 'Text', text: re })).map((x: any) => x.text)
export const str = (n: any): string => (typeof n === 'string' ? n : n.type === 'Code' ? n.props.source : (n.children ?? []).map(str).join(''))

export const patch = (...lines: string[]) => ({ type: 'update', filePath: '/p/a.txt', structuredPatch: [{ lines }] })

// Stands for the engine's own rows; `seen` counts how often the chain below folio ran.
export function native(on: any, cwd: object = { value: '/p' }, root: object = cwd) {
  const seen = { calls: 0 }
  on('session.cwd', () => cwd)
  on('session.root', () => root)
  on('ui.render', { component: 'ToolUse' }, () => { seen.calls++; return { type: 'Text' as const, children: ['native'] } })
  on('ui.render', { component: 'ToolResult' }, () => ({ type: 'Text' as const, children: ['native block'] }))
  on('ui.render', { component: 'ToolGroup' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [`expanded:${e.props.isExpanded}`] }))
  return seen
}
export const VIEW = { columns: 80, rows: 20, isFullscreen: true }
export const mountRow = ($: any, tool: string, output: unknown, extra: object = {}, file = '/p/a.txt', id = 'r1', viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: id,
    props: { tool_use_id: id, tool, input: { file_path: file }, output, isRunning: false, isErrored: false, isInterrupted: false, ...extra }, viewport })
export const drawn = async ($: any, tool: string, output: unknown, extra: object = {}, file?: string) =>
  textOf(await mountRow($, tool, output, extra, file))
// A compact row is a Client, which draws once sized; anything else is the mounted tree's own Text.
export const leafText = (n: any): string => (n.children ?? []).map((c: any) => typeof c === 'string' ? c : leafText(c)).join('')
export const textOf = async (ui: any, id = 'r1') => {
  const at = id.includes(':') ? id : `fold:${id}`
  try {
    const button = await ui.find({ type: 'Button', key: at })
    if (button) return leafText(button)
    await ui.resize({ columns: 60, rows: 1, in: at })
    // A fold row draws its counts in their own Text, after the title's.
    const parts = (await ui.findAll({ type: 'Text', in: at })).filter((t: any) => t.props?.wrap)
    return parts.length ? parts.map((t: any) => t.text).join('') : undefined
  } catch {
    return (await ui.find({ type: 'Text' }))?.text
  }
}

export const click = async (ui: any, at: string) => {
  if (await ui.find({ type: 'Button', key: at })) return ui.press({ key: at })
  await ui.resize({ columns: 60, rows: 1, in: at })
  await ui.pointer({ type: 'down', x: 0, y: 0, button: 'left', in: at })
  await ui.pointer({ type: 'up', x: 0, y: 0, button: 'left', in: at })
}

export const mountGroup = ($: any, id: string, calls: object[], extra: object = {}, columns = VIEW.columns) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolGroup', requestId: id, props: { calls, isActive: false, isExpanded: false, ...extra }, viewport: { ...VIEW, columns } })
export const reads = (a: string, b: string) => [call(a, 'Read', { file_path: '/p/a.txt' }), call(b, 'Read', { file_path: '/p/b.txt' })]

export const head = ($: any, id: string) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: id, props: { text: 'hi', origin: { kind: 'composer' } }, viewport: VIEW })
export const said = ($: any, id: string, text = 'ok') =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id, props: { text, isFirstOfReply: true }, viewport: VIEW })
export const GAP = /^│$/
export const OWN = /^│ $/
export const rail = async (ui: any, text: RegExp) => (await ui.findAll({ type: 'Text', text })).length
export const twoReads = async ($: any, a = 'r1', b = 'r2') => {
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', a)
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', b)
  await textOf(first, a)
  return first
}

export const nativePrompt = (on: any) => on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['native'] }))
export const prompt = ($: any, text: string, columns = 80, extra: object = {}, surface = 'terminal') =>
  $.ui.mount({ plugin: 'folio', surface, component: 'UserMessage', requestId: 'p1',
    props: { text, origin: { kind: 'composer' }, ...extra }, viewport: { columns, rows: 20, isFullscreen: true } })
export const colored = async (ui: any, color: string) => (await ui.findAll({ type: 'Text' })).filter((t: any) => t.props.color === color)

// Like the engine, each row with a uuid names the one before it as its parentUuid; log rows have neither.
export const chained = (rows: object[]) => {
  let last: string | null = null
  return rows.map((r: any) => {
    if (typeof r.uuid !== 'string') return r
    const row = { parentUuid: last, ...r }
    last = r.uuid
    return row
  })
}
export const transcript = (on: any, path: string, rows: object[]) => {
  const file = chained(rows).map(r => JSON.stringify(r)).join('\n') + '\n'
  on('session.info', () => ({ value: { transcriptPath: path } }))
  on('fs.read', (_: any, e: any) => (e.path === path ? { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) } : { deny: 'ENOENT' }))
}
export const sentRow = { parentUuid: null, type: 'user', uuid: 'p1', timestamp: '1970-01-01T00:00:00.000Z' }

export const litLabels = async (ui: any, key: string) => {
  const leaves = (n: any): any[] => (n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : c.props?.color ? [c] : leaves(c))
  const texts = leaves((await ui.find({ type: 'Button', key }))!)
  expect(texts.length).toBeGreaterThan(0)
  for (const t of texts) expect(t.hover).toEqual({ color: '#0f1c28', backgroundColor: t.props.color })
}

// Rows folio leaves as drawn, such as herald's name rule.
export const breakRows = [
  ["a command's output", 'CommandOutput', { command: 'rename', args: 'x', text: 'Session renamed to: x', isErrored: false }],
  ["another plugin's placed row", 'Placed', { id: 'name-x', plugin: 'herald' }],
] as const
export const breakRow = ($: any, component: string, props: object, id = 'b1') =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component, requestId: id, props, viewport: VIEW })

export const block = async ($: any, tool: string, output: unknown, extra: object = {}, id = 'r1') => {
  await mountRow($, tool, output, extra, '/p/a.txt', id)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: id,
    props: { tool_use_id: id, tool, output, isErrored: false, ...extra }, viewport: VIEW })
  return (await ui.find({ type: 'Text' }))?.text
}
export const agentDone = { status: 'completed', agentId: 'a1', content: [], totalToolUseCount: 3, totalDurationMs: 9, totalTokens: 9, prompt: 'p' }

// A background agent's finish row, after its Agent call drew as a1; `seen` counts the chain below folio.
export function finished(on: any) {
  native(on)
  const seen = { calls: 0 }
  on('ui.render', { component: 'UserMessage' }, () => { seen.calls++; return { type: 'Text' as const, children: ['native'] } })
  return seen
}
export const launched = { status: 'async_launched', agentId: 'x1', description: 'Slow task', prompt: 'p', outputFile: '/o' }

// A background shell's finish row, after its Bash call ran as s1; a grouped call draws no ToolUse row.
export const shellNotice = async ($: any, on: any, input: object, task: object, rid = 'n1', id = 's1') => {
  // A test that already called $ has registered its own tool.call mock: it passes no `on`.
  on?.('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.tool.call({ tool: 'Bash', tool_use_id: id, ...input } as any)
  return $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: rid,
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: id, ...task } }, viewport: VIEW })
}

export const finishRow = ($: any, id: string, task: object, viewport: object = VIEW, rid = 'n1') => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: rid,
  props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: id, ...task } }, viewport })

export const liveBash = async ($: any, id: string, command: string) => {
  await $.tool.call({ tool: 'Bash', tool_use_id: id, command } as any)
  return mountRow($, 'Bash', undefined, { isRunning: true, input: { command } }, '/p/a.txt', id)
}
export const endBash = (ui: any, id: string, command: string) =>
  ui.redraw({ tool_use_id: id, tool: 'Bash', input: { command }, output: { stdout: '' }, isRunning: false, isErrored: false, isInterrupted: false })
export const DONE = { status: 'completed', durationMs: 12_000 }
export const npmTest = { command: 'npm test', run_in_background: true }

// One map of config files, as a session finds them: machine, then the repo's shared and local.
export function configured(on: any, files: Record<string, string>) {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('fs.read', (_: unknown, e: any) => (files[e.path] ? { value: files[e.path] } : { deny: 'ENOENT' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } }))
}
export const start = { cwd: '/repo', surface: 'terminal' as const, isInteractive: true }
export const setRows = async ($: any, on: any, toolRows: 'simple' | 'detailed') => {
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ folio: { toolRows } }) })
  await $.session.start(start)
}
// For a test whose own fs.read answers the config: serves it at the path a session finds with no CLAUDE_CONFIG_DIR.
export const DETAILED = JSON.stringify({ folio: { toolRows: 'detailed' } })
export const DETAILED_FILE = { '/.claude/claudzilla.json': DETAILED, '/home/u/.claude/claudzilla.json': DETAILED }
export const startRows = async ($: any, on: any) => {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  await $.session.start(start)
}
export const off = JSON.stringify({ folio: { hideEditDiff: false } })

// Files under /p as the engine's fs sees them; a Bash call beneath the mod applies `run` to them.
export function bashFs(on: any, files: Record<string, string>, run: (files: Record<string, string>) => void = () => {}, isError = false) {
  const seen = { reads: 0 }
  on('ui.render', { component: 'ToolGroup' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [`expanded:${e.props.isExpanded}`] }))
  on('fs.read', (_: any, e: any) => (seen.reads++, e.path in files ? { value: files[e.path] } : { deny: 'ENOENT' }))
  on('tool.call', () => (run(files), { result: { stdout: '', stderr: '' }, ...(isError ? { isError: true } : {}) }) as any)
  return seen
}
export const bash = ($: any, command: string, id = 'b1') => $.tool.call({ tool: 'Bash', command, tool_use_id: id } as any)
export const call = (id: string, tool: string, input: object, extra: object = {}) =>
  ({ tool_use_id: id, tool, input, isRunning: false, isErrored: false, isInterrupted: false, output: { stdout: '' }, ...extra })
export let groups = 0
export const group = ($: any, calls: object[], extra: object = {}, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolGroup', requestId: `g${++groups}`,
    props: { calls, isActive: false, isExpanded: false, ...extra }, viewport })
// The fold's header where folio draws one, else the engine's line.
export const groupOf = async ($: any, calls: object[], extra: object = {}, viewport: object = VIEW) =>
  textOf(await group($, calls, extra, viewport), `fold:g${groups}`)
export const useRow = async ($: any, c: any, extra: object = {}) =>
  (await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: c.tool_use_id, props: { ...c, ...extra }, viewport: VIEW }))

// A group holding a recorded Bash write, as folio's fold draws it: the header's text, and the tree's rows once open.
// A file row that opens a diff is a Client, read once sized.
export const treeOf = async (ui: any) => {
  const rows: string[] = []
  for (const x of await ui.findAll({})) {
    if (x.type === 'Client' && x.key.startsWith('file:')) rows.push(await textOf(ui, x.key))
    else if (x.type === 'Text' && /^  [├└] ./.test(x.text)) rows.push(x.text)
  }
  return rows
}

export const flat = (n: any): string => (typeof n === 'string' ? n : (n.children ?? []).map(flat).join(''))
export const gaps = async (row: any) => {
  const root = await row.find({ type: 'Box' })
  return { marginTop: root.props.marginTop, gaps: root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length }
}

export const att = (type: string, extra: object = {}) => ({ type: 'attachment', uuid: `a-${type}`, attachment: { type, ...extra } })

// The main turn's next model requests: prompts queued before one count as delivered into the turn.
export const mainSteps = ($: any, on: any) => {
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  let index = 0
  return async () => { for await (const _ of $.turn.step({ turnId: 't1', index: index++, model: 'm', messageCount: 1 } as any)); }
}

export const engineTurn = (on: any) => on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['engine line'] }))
export const mountTurn = ($: any, id: string, props: object, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: id, props: { word: 'Crunched', durationMs: 89000, ...props }, viewport })

// A turn is running (the gate), placement answers with `answer`, and the reply draws as its text.
export async function sxSetup($: any, on: any, answer: (id: string) => object = id => ({ isPlaced: true, requestId: `row-${id}` }), running = true, delay = 0, clock: (_: any, e: any) => any = () => new Promise(() => {})) {
  sxMounted.clear()
  sxRows.clear()
  const placed: string[] = []
  on('clock.after', clock)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.place', async (_: any, e: any) => { if (delay) await sxWait(delay); placed.push(e.id); return { value: answer(e.id) } })
  on('session.messages', () => ({ value: [] }))
  on('process.run', (_: any, e: any) => ({ value: { exitCode: 0, stdout: e.argv.at(-1) === '/t' ? '/t/claudzilla-rules-7' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  if (running) for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  return placed
}
export const sxMounted = new Map<string, any>()
export const sxReply = async ($: any, tag: string, text: string) => {
  await sxMounted.get(tag)?.unmount()
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `req_${tag.repeat(20)}`,
    props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  sxMounted.set(tag, ui)
  return ui
}
export const sxShown = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join('|')
export const sxWait = (ms: number) => new Promise(r => (globalThis as any).setTimeout(r, ms))
export const sxSettle = () => sxWait(20)
export const sxId = (tag: string) => `req_${tag.repeat(20)}`

const sxRows = new Map<string, any>()
export const sxRow = async ($: any, id: string, columns = 84) => {
  await sxRows.get(id)?.unmount()
  const ui = await sxMount($, id, columns)
  sxRows.set(id, ui)
  return ui
}
export const sxMount = ($: any, id: string, columns: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'Placed', requestId: `row-${id}`,
  props: { id, plugin: 'folio', onScreen: null }, viewport: { columns, rows: 20, isFullscreen: true } })
export const sxDrawn = async (ui: any) => (await ui.findAll({ type: 'Markdown' })).map((n: any) => n.props.text).join('|')
// Untracked mounts: sxReply and sxRow keep the last mount per id across tests, and a stale one refuses its unmount.
export const refReply = ($: any, tag: string, text: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
  props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
export const refTable = (cells: string[]) => `| # | what |\n|---|---|\n${cells.map(c => `| ${c} | x |`).join('\n')}`
export const refFixes = `### Fixes\n\n${refTable(['1', '2'])}`

export const refKeys = async (ui: any) => (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key).startsWith('ref:'))
// shortcut: a press handler's $.ui.scroll never reaches an on('ui.scroll') spy in the harness (checked with a direct call in the handler), so a press cannot show the scroll target; assert it once the harness routes it.
export const refGo = async (ui: any) => {
  await ui.press({ key: (await refKeys(ui))[0].props.key })
  await sxSettle()
}

// The card's slice on one row: the Box that opens with a card edge.
export const cardBox = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) => b.props.marginBottom !== undefined && b.props.width > 1 && /^[╭│╰]/.test(leafText(b.children?.[0] ?? {})))
// Text as drawn, at rest or with the pointer on the card; a hidden part gives none.
export const seenText = (n: any, hot = false): string => {
  if (typeof n === 'string') return n
  if ((hot ? n.hover?.display ?? n.props?.display : n.props?.display) === 'none') return ''
  // The edge's filler takes the cells its line has left.
  if (n.props?.flexGrow) return '\0'
  const s = (n.children ?? []).map((c: any) => seenText(c, hot)).join('')
  return n.props?.width > 1 ? s.replace('\0', () => '─'.repeat(Math.max(0, n.props.width - cells(s.replace('\0', ''))))) : s
}
export const cardLines = async (ui: any): Promise<string[]> => ((await cardBox(ui))?.children ?? []).map((c: any) => seenText(c))

export const rtId = (tag: string, row: string) => `${sxId(tag)}-${row}`
export const rtTable = '| # | what |\n|---|---|\n| 1 | alpha |\n| 2 | beta |'
export const rtSeen = async (ui: any) => `${await sxShown(ui)}|${await sxDrawn(ui)}`

export const TF_VIEW = { columns: 84, rows: 20, isFullscreen: true }
export let tfClock: ReturnType<typeof mock.clock> | undefined
export const tfOn = (on: any) => { engineTurn(on); return tfClock = mock.clock(on, { now: 0 }) }
// The close and the turn line's arming wait on the clock: fire them, then let the redraw land.
export const tfSettle = async () => { await tfClock?.advance(0); await sxSettle() }

export const tfMount = ($: any, component: string, requestId: string, props: object) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component, requestId, props, viewport: TF_VIEW })
export const tfCard = ($: any, id: string, text = 'ask') => tfMount($, 'UserMessage', id, { text, origin: { kind: 'composer' } })
// The engine's rows under folio: each draws a Text, so a row folded away is the one with none.
export const tfEngine = (on: any, clock = true) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['native'] }))
  on('ui.render', { component: 'CommandOutput' }, () => ({ type: 'Text' as const, children: ['command'] }))
  engineTurn(on)
  tfClock = clock ? mock.clock(on, { now: 0 }) : undefined
}
export const tfPress = async (ui: any, id: string, ...rows: any[]) => {
  await click(ui, `turnfold:${id}`)
  for (const r of [ui, ...rows]) await r.redraw()
}
