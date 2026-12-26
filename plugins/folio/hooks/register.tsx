import type { Elements, EngineInterface, Register, RenderElement, RenderInput, RenderNode, Timer, ToolGroupCall } from 'claude-code'

import { mdRows, tableAt, widthOf, type MdRow } from './markdown'
import { href, linked, mentions, type Mention } from './mentions'
import { ownFolders, type OwnFolders } from './own-folders'
import { citeLinks, pagesOf, shared, shas, type Pages } from './web'
import { layoutOf, pairWidths, parseDiff, type Hunk as DiffHunk } from './diff'
import { DEFAULTS, readPalette } from './palette'
import { drawnHash } from './drawn-hash.mjs'
import { frame, restore } from './stream-format.mjs'
import { callsSeen, cells as textCells, doneAt, foldLines, foldNeedsScroll, framePieces, HIDDEN_TOOLS, ID_PREFIX, INTENT_TOOL, lineSeen, newScan, opensInView, rowLines, sentAt, shouldScroll, splitAsk, stamp, stopsSeen, textRows, tidy, unpaste, widest, wrap } from './prompt'
import type { ReadText, Scan } from './prompt'
import { listEnd, listLine, parseList } from './lists'
import { cardText, engineLines, layCard, locate, settle, sliceShows, spanCells, type CardSpans } from './peekcard'
import { findRefs, linkRefs, refParts, resolveRef, tablesOf, type Ref, type RefTable } from './refs'
import { cleanSelection, forgetLines, quoteFill, setLines, type ScreenLine } from './quote'
import { cutSections, foldCount, headingText, type SectionCut } from './sections'
import { cutTables, isRule, rowKey, sectionIdOf, tableGrid, type Cut } from './tablerows'
import { alignNumeric, isWide, padTable } from './table'
import { tracer } from './trace'
import { traceIo } from './trace-io'
import { ago, LOGO, logoRuns, readStart, type Start } from './welcome'

let LIT = DEFAULTS.shared.lit
let FAINT = DEFAULTS.shared.faint
let MUTED = DEFAULTS.shared.muted
let DIVIDER = DEFAULTS.shared.tableLine
let CARD = DEFAULTS.shared.prompt
let REF = DEFAULTS.shared.ref
let FILE = DEFAULTS.shared.file
let WEB = DEFAULTS.shared.web
let MEMORY = DEFAULTS.shared.memory
let NOTE = DEFAULTS.shared.note
const PAD = 1
let SKILL = DEFAULTS.hud.skill
let HORN = DEFAULTS.hud.rampHot

type State = 'running' | 'working' | 'remote' | 'done' | 'failed' | 'stopped' | 'interrupted'
const stateColour = (state: State) => ({ running: 'claude', working: 'claude', remote: 'claude', done: 'success', failed: 'error', stopped: 'inactive', interrupted: 'inactive' })[state]

// margin's noun, mirrored: listing margin as a dependency would stop this plugin loading without it.
declare module 'claude-code' {
  interface EngineInterface {
    margin: { show: (at: { path: string; line?: number; to?: number; diff?: string }) => Promise<void> }
  }
}

// The frame lines stream-format.mjs's `frame` adds: heavy, separator, group break.
const RULE = /^([━─┈])\1*$/
// A line that opens with one of these labels draws the label as a line of its own.
const LABEL = /^\*\*(TL;DR|Next):?\*\*:?\s*/

const t = tracer('folio')
// Messages whose decision is traced: a render repeats on resize and scroll.
const traced = new Set<string>()
const note = (id: string, decision: string, data: object) => {
  const key = `${id}:${decision}`
  if (traced.has(key)) return
  if (traced.size > 500) traced.clear()
  traced.add(key)
  t.event('folio.split', { decision, ...data })
}
const streamed = new Set<string>()
const sectionTraced = new Set<string>()
const noteSections = (id: string, decision: string, data: object) => {
  const key = `${id}:${decision}:${(data as { row?: string }).row ?? ''}`
  if (sectionTraced.has(key)) return
  if (sectionTraced.size > 500) sectionTraced.clear()
  sectionTraced.add(key)
  t.event('folio.sections', { decision, id, ...data })
}

const NAME_SHARE = 0.5
const CODE_MAX = 100_000
// eslint-disable-next-line no-control-regex
const CODE_CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g
const NAME_FLOOR = 20

const EDIT: Record<string, string> = { Edit: 'Updated', Write: 'Wrote' }

const newFileLines = (output: { content?: string }) => (output.content ? output.content.replace(/\n$/, '').split('\n') : [])

// What an Edit or Write row shows in place of its result block; undefined where the engine's own rows should draw.
function editSummary(tool: string, output: any, isErrored: boolean) {
  // An errored edit has no counts.
  if (!(tool in EDIT) || isErrored) return undefined
  if (!output || typeof output !== 'object' || output.staged) return undefined
  if (output.type === 'create') return { add: newFileLines(output).length, del: 0, isNew: true }
  // A write that changed nothing has no counts, but the engine's row for it shows nothing either and would break the rail.
  if (tool === 'Write' && output.type === 'update' && typeof output.content === 'string' && output.content === output.originalFile) return { add: 0, del: 0, isNew: false }
  const lines: string[] = (output.structuredPatch ?? []).flatMap((hunk: { lines: string[] }) => hunk.lines)
  const add = lines.filter(line => line[0] === '+').length
  const del = lines.filter(line => line[0] === '-').length
  return add + del ? { add, del, isNew: false } : undefined
}

const host = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`)
// Margin's agent colours (`plugins/margin/hooks/tab-overview.tsx`), so an agent reads the same in chat and in PLAN.
const AGENT_FIXED: Record<string, string> = { 'general-purpose': '#e8927c', 'cavecrew-reviewer': '#d17fcf', 'cavecrew-investigator': '#b3c46a', 'cavecrew-builder': '#c8b08a' }
const AGENT_HASHED = ['#7f9cb0', '#8a8fe0']
const agentTone = ({ type }: { type?: string }) => {
  const shown = (type ?? '').replace(/^[^:]+:/, '')
  const fixed = AGENT_FIXED[shown]
  if (fixed) return fixed
  return AGENT_HASHED[[...(shown || 'agent')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % AGENT_HASHED.length]
}
const AGENT_TAIL: Record<string, string> = { completed: 'done', async_launched: 'working', remote_launched: 'remote' }

// Other tools' one-line rows as label, argument and tail; undefined where the engine's own rows should draw.
const ROWS: Record<string, (input: any, output: any) => [string, string, string] | undefined> = {
  WebFetch: (input, output) => ['Fetched', host(String(input.url)), `${output.code} · ${size(output.bytes)}`],
  WebSearch: (input, { searchCount: n }) => ['Searched', `"${input.query}"`, n === undefined ? '' : `${n} search${n === 1 ? '' : 'es'}`],
  Agent: (input, output) => (AGENT_TAIL[output.status] ? ['Agent', String(input.description), AGENT_TAIL[output.status]!] : undefined),
  Skill: (input, output) => output.success ? ['Skill', String(input.skill), output.status === 'forked' ? (output.background ? 'backgrounded' : 'done') : 'loaded'] : undefined,
}
// The same rows while the call runs, before any output: label, argument, tail.
const RUNNING: Record<string, (input: any, name: (file: string) => string) => [string, string, string]> = {
  WebFetch: input => ['Fetching', host(String(input.url)), ''],
  WebSearch: input => ['Searching', `"${input.query}"`, ''],
  Agent: input => ['Agent', String(input.description), 'running'],
  Skill: input => ['Loading', String(input.skill), ''],
  Edit: (input, name) => ['Updating', name(String(input.file_path)), ''],
  Write: (input, name) => ['Writing', name(String(input.file_path)), ''],
}
// A finish row's state, by the task's status.
const ENDED: Record<string, State> = { completed: 'done', failed: 'failed', killed: 'stopped' }
// Milliseconds as 1h 2m 5s, zero units dropped.
export function durationText(ms: number): string {
  const s = Math.round(ms / 1000)
  return (
    [[Math.floor(s / 3600), 'h'], [Math.floor(s / 60) % 60, 'm'], [s % 60, 's']]
      .filter(([n]) => n)
      .map(([n, u]) => `${n}${u}`)
      .join(' ') || '0s'
  )
}
// A subagent type as a short name: no plugin namespace, no cavecrew- prefix.
export function agentLabel(type?: string): string {
  if (!type) return 'agent'
  const name = type.replace(/^[^:]+:/, '').replace(/^cavecrew-/, '')
  return name === 'general-purpose' ? 'general' : name || 'agent'
}
// The engine's own blink rate is not documented.
const BLINK_MS = 500
// Text cut to `room` cells with an ellipsis; a room under 1 still keeps the ellipsis alone.
const clip = (text: string, room: number) => (text.length > room ? `${text.slice(0, Math.max(room - 1, 0))}…` : text)
const toolRow = (tool: string, input: any, output: any, isErrored: boolean) =>
  tool in ROWS && !isErrored && output && typeof output === 'object' ? ROWS[tool]!(input ?? {}, output) : undefined

// Diff lines as the Code element's source: tab and newline its only control characters, and over its size limit
// it refuses the row, so such a diff stays in ctrl+o.
function codeDiff(lines: string[]) {
  const text = lines.join('\n').replace(CODE_CONTROLS, '')
  return text && text.length <= CODE_MAX ? text : undefined
}

// An Edit or Write result as unified-diff hunks. A new file has no patch: all added.
function diffText(output: any) {
  const lines = newFileLines(output)
  type Hunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }
  return codeDiff(output.type === 'create'
    ? [`@@ -0,0 +1,${lines.length} @@`, ...lines.map(line => `+${line}`)]
    : (output.structuredPatch as Hunk[]).flatMap(h => [`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines]))
}

// Cells a string takes in a Code element: as widthOf, but a tab and any U+2600 to U+27BF symbol take two.
// Plugins get no Bun.stringWidth, which the engine measures with; a glyph missed here can hide a Run card's tail.
// A lone VS16 takes one, because rowEnds measures one code point at a time.
const cells = (text: string) => (text === '\uFE0F' ? 1 : widthOf(text.replace(/[\t\u2600-\u27BF]/g, '\u2B50')))

// A path cut in the middle to fit `max`: the first folder, then as many last segments as fit. The file name goes last.
// A path with `.` and `..` folded, joined under `base` unless absolute.
const resolve = (base: string, path: string) => {
  const out: string[] = []
  for (const part of (path.startsWith('/') || !base ? path : `${base}/${path}`).split('/')) {
    if (part === '..') out.pop()
    else if (part !== '.' && (part || !out.length)) out.push(part)
  }
  return out.join('/')
}

// The folder a leading `cd DIR &&` or `cd DIR;` moves to, with ~ as the home folder.
function leadDir(command: string, home?: string) {
  const dir = command.match(/^\s*cd\s+([^\s;&|]+)\s*(?:&&|;)/)?.[1]
  return dir && home ? dir.replace(/^~(?=\/|$)/, home) : dir
}

// Files a Bash command writes, under a leading `cd DIR &&` or `cd DIR;`.
// shortcut: regex parse of common write forms (sed -i, >, >>, tee), not a shell parser; a false hit costs a read, and after a reload hides the command's output.
export function writeTargets(command: string, home?: string): string[] {
  const quoted: string[] = []
  // Heredoc bodies hold text, not commands; quoted text holds no redirection.
  const cmd = command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(\n|$)/g, m => m.split('\n')[0] + '\n')
    .replace(/"[^"]*"|'[^']*'/g, m => `\0${quoted.push(m.slice(1, -1)) - 1}\0`)
  const word = (w: string) => w.replace(/\0(\d+)\0/g, (_, i) => quoted[+i]!)
  const out = new Set<string>()
  for (const m of cmd.matchAll(/(?:^|[^0-9&<>])>>?\|?\s*([^\s;&|<>()]+)/g)) out.add(word(m[1]!))
  for (const seg of cmd.split(/&&|\|\||[;|\n]/)) {
    const words = seg.trim().split(/\s+/)
    if (words[0] === 'tee') words.slice(1).filter(w => !w.startsWith('-')).forEach(w => out.add(word(w)))
    if (words[0] === 'sed' && words.some(w => /^--in-place|^-[a-zA-Z]*i/.test(w))) {
      const args = words.slice(1)
      const hasScript = args.some(w => w === '-e' || w === '-f')
      const plain = args.filter((w, i) => !w.startsWith('-') && !['-e', '-f'].includes(args[i - 1] ?? ''))
      plain.slice(hasScript ? 0 : 1).forEach(w => out.add(word(w)))
    }
  }
  const dir = leadDir(cmd, home)
  return [...out].filter(f => !f.startsWith('/dev/')).map(f => resolve(dir ? word(dir) : '', f))
}

// Lines added and removed between two texts, and their unified-diff hunks with 3 lines of context: an LCS line
// diff, or for big files a multiset count and no hunks.
function diffCount(before: string | undefined, after: string): { add: number; del: number; diff?: string } {
  const lines = (s: string | undefined) => (s ? s.replace(/\n$/, '').split('\n') : [])
  const [a, b] = [lines(before), lines(after)]
  // An empty side makes the product 0, so a long side alone also takes the cheap count.
  if (a.length * b.length > 4_000_000 || Math.max(a.length, b.length) > 20_000) {
    let same = 0
    const left = new Map<string, number>()
    a.forEach(l => left.set(l, (left.get(l) ?? 0) + 1))
    for (const l of b) if ((left.get(l) ?? 0) > 0) { left.set(l, left.get(l)! - 1); same++ }
    return { add: b.length - same, del: a.length - same }
  }
  // The shorter side stays under 2001 lines here, so an LCS length fits 16 bits.
  const table = [new Uint16Array(b.length + 1)]
  for (let i = 1; i <= a.length; i++) {
    const [prev, cur] = [table[i - 1]!, new Uint16Array(b.length + 1)]
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!)
    table.push(cur)
  }
  // Walked from the end, an add before a remove, so each change reads removes first.
  const ops: string[] = []
  for (let i = a.length, j = b.length; i || j;) {
    if (i && j && a[i - 1] === b[j - 1]) { ops.push(` ${a[--i]}`); j-- }
    else if (j && (!i || table[i]![j - 1]! >= table[i - 1]![j]!)) ops.push(`+${b[--j]}`)
    else ops.push(`-${a[--i]}`)
  }
  ops.reverse()
  const CONTEXT = 3
  const isChange = (op = ' ') => op[0] !== ' '
  const out: string[] = []
  let [oldNo, newNo, k] = [0, 0, 0]
  while (k < ops.length) {
    const first = ops.findIndex((op, i) => i >= k && isChange(op))
    if (first < 0) break
    let last = first
    for (let i = first + 1; i < ops.length && i - last <= 2 * CONTEXT; i++) if (isChange(ops[i])) last = i
    const from = Math.max(first - CONTEXT, k)
    oldNo += from - k
    newNo += from - k
    const body = ops.slice(from, Math.min(last + CONTEXT + 1, ops.length))
    const olds = body.filter(op => op[0] !== '+').length
    const news = body.filter(op => op[0] !== '-').length
    out.push(`@@ -${oldNo + (olds ? 1 : 0)},${olds} +${newNo + (news ? 1 : 0)},${news} @@`, ...body)
    oldNo += olds
    newNo += news
    k = from + body.length
  }
  return { add: ops.filter(op => op[0] === '+').length, del: ops.filter(op => op[0] === '-').length, diff: codeDiff(out) }
}

export function cutPath(path: string, max: number) {
  if (path.length <= max) return path
  const parts = path.split('/')
  const file = parts.pop()!
  const fits = (head: string) => {
    let tail = file
    if (`${head}/${tail}`.length > max) return undefined
    for (const part of [...parts].slice(1).reverse()) {
      if (`${head}/${part}/${tail}`.length > max) break
      tail = `${part}/${tail}`
    }
    return `${head}/${tail}`
  }
  return (parts[0] && fits(`${parts[0]}/…`)) || fits('…') || `…${file.slice(1 - max)}`
}

// Top level because the hooks loader refuses a `$` passed to a closure function; a transcript row reveals only on the person's input.
export async function jumpTo($: EngineInterface, rows: { id: string; heading?: string; requestId?: string }[] | undefined, n: number): Promise<boolean> {
  return scrollToRow($, rows?.find(r => r.heading !== undefined && r.id.endsWith(`-s${n}`))?.requestId)
}

// Nothing awaits before the scroll: the engine honours a chat-row scroll only inside the press call.
export async function scrollToRow($: EngineInterface, requestId: string | undefined, block: 'start' | 'center' = 'start'): Promise<boolean> {
  if (!requestId) return false
  const moved = await $.ui.scroll({ to: { requestId }, block }).catch(() => ({ deny: 'failed' }))
  return !('deny' in moved)
}

const FLASH_MS = 1500
// `rows`: every row a range lights, `row` among them.
type RefHit = { row: string; flash: boolean; rows?: string[] }
type RefView = { folded: Set<string>; foldedTurns: Set<string>; flashed: { row?: string; rows?: string[] }; turnOf(row: string): string | undefined; requestOf(row: string): string | undefined; shows(row: string): boolean }

// A press on a ref: opens the row's section and turn, lights a table row, and centres it unless it is already in view. Nothing awaits before the scroll.
export async function pressRef($: EngineInterface, hit: RefHit, view: RefView): Promise<boolean> {
  const unfolds = view.folded.delete(sectionIdOf(hit.row))
  if (unfolds) void keep($)
  const turn = view.turnOf(hit.row)
  const opens = turn !== undefined && view.foldedTurns.delete(turn)
  if (hit.flash) {
    view.flashed.row = hit.row
    view.flashed.rows = hit.rows
    void $.clock.after(FLASH_MS, () => {
      if (view.flashed.row === hit.row) {
        view.flashed.row = undefined
        view.flashed.rows = undefined
        $.ui.invalidate('ui.render')
      }
    })
  }
  $.ui.invalidate('ui.render')
  // Opened rows move the target, so its last drawn place no longer counts; a heading never lights, so its press must move.
  if (hit.flash && !unfolds && !opens && (hit.rows ?? [hit.row]).every(r => view.shows(r))) return true
  return scrollToRow($, view.requestOf(hit.row), 'center')
}

type ToolRows = 'simple' | 'detailed'

// folio.hideEditDiff, folio.hideLastAsk, folio.toolRows and folio.foldAfterTurns; same files in the same order as loadConfig in claude/hooks/rules-guard.mjs.
async function readFolioConfig($: EngineInterface, cwd: string): Promise<{ hide: boolean; hideAsk: boolean; toolRows: ToolRows; foldAfterTurns: number; top: string }> {
  const dir = (await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) || `${(await $.env.get('HOME').catch(() => undefined)) ?? ''}/.claude`
  const top = await $.process.run(['git', '-C', cwd, 'rev-parse', '--show-toplevel']).then(r => (r.exitCode === 0 ? r.stdout.trim() : ''), () => '')
  let hide = true
  let hideAsk = false
  let toolRows: ToolRows = 'simple'
  let foldAfterTurns = 2
  for (const f of [`${dir}/claudzilla.json`, ...(top ? [`${top}/.claude/claudzilla.json`, `${top}/.claude/claudzilla.local.json`] : [])]) {
    const folio = await $.fs.read(f).then(text => JSON.parse(text)?.folio).catch(() => undefined)
    if (typeof folio?.hideEditDiff === 'boolean') hide = folio.hideEditDiff
    if (typeof folio?.hideLastAsk === 'boolean') hideAsk = folio.hideLastAsk
    if (folio?.toolRows === 'simple' || folio?.toolRows === 'detailed') toolRows = folio.toolRows
    if (Number.isInteger(folio?.foldAfterTurns) && folio.foldAfterTurns >= 0) foldAfterTurns = folio.foldAfterTurns
  }
  return { hide, hideAsk, toolRows, foldAfterTurns, top }
}

type Part = { text: string; head?: true; label?: 'tldr' | 'next' } | { rule: string } | { code: { lang: string; body: string } } | { table: string } | { list: string; tight?: true }

// Splits a reply at frame lines and fenced blocks, outside ``` / ~~~ fences.
export function split(text: string, lists = true): Part[] {
  const parts: Part[] = []
  let chunk: string[] = []
  let fence = ''
  let open = { lang: '', body: [] as string[] }
  let pad = 0
  // The open fence's own lines, given back as text if it never closes.
  let held: string[] = []
  const flush = () => {
    const t = chunk.join('\n').replace(/^\n+|\n+$/g, '')
    if (t) parts.push({ text: t })
    chunk = []
  }
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const m = line.match(/^(\s*)(`{3,}(?!.*`)|~{3,})(.*)$/)
    const mark = m?.[2]
    // CommonMark's close: the opener's character, at least as long, nothing after it.
    if (mark && fence && mark[0] === fence[0] && mark.length >= fence.length && !m[3]!.trim()) {
      parts.push({ code: { lang: open.lang, body: open.body.join('\n') } })
      fence = ''
      continue
    }
    if (mark && !fence) {
      flush()
      held = []
      fence = mark
      pad = m[1]!.length
      open = { lang: m[3]!.trim().split(/\s+/)[0]!.toLowerCase(), body: [] }
    } else if (fence) open.body.push(line.slice(Math.min(pad, line.search(/\S|$/))))
    if (fence) {
      held.push(line)
      continue
    }
    const item = lists ? listLine(line) : undefined
    // A number past 1 after a text line is prose that wraps, not a list start.
    if (item && (!/^\d/.test(item.mark) || parseInt(item.mark, 10) === 1 || !chunk.at(-1)?.trim())) {
      const end = listEnd(lines, i, j => RULE.test(lines[j]!) || /^\s*(`{3,}|~{3,})/.test(lines[j]!) || (lines[j]!.startsWith('|') && !!tableAt(lines, j)))
      const prev = chunk.at(-1)
      const tight = !!prev?.trim() && !/^ {0,3}#{1,6}(\s|$)/.test(prev)
      flush()
      parts.push({ list: lines.slice(i, end).join('\n'), ...(tight && { tight: true as const }) })
      i = end - 1
      continue
    }
    if (line.startsWith('|') && tableAt(lines, i)) {
      let end = i + 1
      while (end + 1 < lines.length && lines[end + 1]!.includes('|') && !/^\s*(`{3,}|~{3,})/.test(lines[end + 1]!)) end++
      const table = lines.slice(i, end + 1).join('\n')
      i = end
      // A wide glyph breaks the drawn grid, so such a table stays text.
      if (isWide(table)) chunk.push(table)
      else {
        flush()
        parts.push({ table })
      }
      continue
    }
    const rule = line.match(RULE)?.[1]
    const label = lists ? line.match(LABEL) : null
    if (rule) {
      flush()
      parts.push({ rule })
    } else if (label) {
      // The label leaves the text for its own line; the paragraph it opens stays with it, up to a block the loop splits off.
      flush()
      const opens = (j: number) => {
        const l = lines[j]!
        const item = listLine(l)
        return RULE.test(l) || /^\s*(`{3,}|~{3,})/.test(l) || /^###? /.test(l) || (l.startsWith('|') && !!tableAt(lines, j)) ||
          (!!item && (!/^\d/.test(item.mark) || parseInt(item.mark, 10) === 1))
      }
      let end = i + 1
      while (end < lines.length && lines[end]!.trim() && !opens(end)) end++
      parts.push({ text: [line.slice(label[0].length), ...lines.slice(i + 1, end)].join('\n'), label: label[1] === 'Next' ? 'next' : 'tldr' })
      i = end - 1
    } else if (lists && /^###? /.test(line)) {
      flush()
      parts.push({ text: line, head: true })
    } else chunk.push(line)
  }
  if (fence) chunk.push(...held)
  flush()

  return parts
}

const SHELL = new Set(['bash', 'sh', 'zsh', 'shell', 'console'])

const PROMPT = /^\s*\$ /

// What Run runs: the block as one script; a transcript's commands are its `$ ` lines.
export function runText(lang: string, body: string): string | undefined {
  if (!SHELL.has(lang)) return undefined
  const lines = body.split('\n')
  const cmds = lines.some(l => PROMPT.test(l)) ? lines.filter(l => PROMPT.test(l)).map(l => l.replace(PROMPT, '')) : lines
  return cmds.some(l => l.trim() && !l.trim().startsWith('#')) ? cmds.join('\n').trim() : undefined
}

// Copy buttons pressed in the last 2 s: key to the press that set it, so an older press's timer leaves a newer one lit.
const copied = new Map<string, number>()
// The open peek card. `key`: the ref Button's key; `row`: the chat row holding it; `reply`: that row's reply key; `line`: the ref's line and middle column at a width; `seen`: the rows with a card line on screen; `wrapped`: its long lines wrap.
type OpenCard = { key: string; row: string; reply: string; hit: RefFound; line?: { columns: number; n: number; mid: number }; seen: Set<string>; wrapped?: boolean }
let card: OpenCard | undefined
// Reply to the requestId of its own row, which a section row cannot derive.
const ownRows = new Map<string, string>()
// `${row}:${columns}` to that row's own lines, growth excluded; `tree`: the counted height and text.
const rowHeights = new Map<string, { n: number; measured: boolean; tree: string }>()
// Each row's previous draw while a card was open: its width and tree, the blank lines it grew by, and its last `of` with the growth that `of` holds.
const drawnAt = new Map<string, { at: string; grow: number; of?: number; under: number }>()
const MARK_SHUT = '▸ '
const MARK_OPEN = '▾ '
// Holds a peek marker's two cells in the glued text, stripped before refs parse, so the reply's own text is never cut.
const PEEK_CELLS = '\u2421\u2421'
let presses = 0

function closeCard($: EngineInterface) {
  if (!card) return false
  card = undefined
  drawnAt.clear()
  $.ui.invalidate('ui.render')
  return true
}

// The card draws from inside the plugin's closure, and $ goes only to a function declared at the top of the file.
const cardIo = ($: EngineInterface, e: any) => ({
  el: $.ui.resolve(e),
  close: () => void closeCard($),
  redraw: () => $.ui.invalidate('ui.render'),
  // The scroll goes first: the engine refuses one after the press's own tick.
  jump: (now: RefPress) => void pressRef($, now.hit, now.view).then(() => closeCard($)),
})

// The engine refuses a key or hover scope past 64 characters and draws the row empty, so a long one keeps its head and takes a hash of the whole.
const capKey = (key: string) => {
  if (key.length <= 64) return key
  let h = 0x811c9dc5
  for (let c = 0; c < key.length; c++) h = Math.imul(h ^ key.charCodeAt(c), 0x01000193)
  return `${key.slice(0, 54)}~${(h >>> 0).toString(36)}`
}

async function copy($: EngineInterface, key: string, text: string, surface: Parameters<EngineInterface['ui']['copy']>[0]['surface']) {
  const done = await $.ui.copy({ text, surface })
  if (!done.isCopied) return $.ui.toast(`folio: copy failed (${done.reason})`)
  const press = ++presses
  copied.set(key, press)
  sectionTrees.clear()
  $.ui.invalidate('ui.render')
  void $.clock.after(2000, () => {
    if (copied.get(key) !== press) return
    copied.delete(key)
    sectionTrees.clear()
    $.ui.invalidate('ui.render')
  })
}

// Run pressed once in the last 3 s, by block, to the press that armed it: the second press runs, as nothing else stands between a click and the shell.
const armed = new Map<string, number>()
// Each running block's command: leaving its stream kills it.
const live = new Map<string, ReturnType<EngineInterface['process']['spawn']>>()
const stopped = new Set<string>()
// Until when a block ignores Run, by block: a double-click is not a second look, and a Stop landing just after the end is not Run again.
const deaf = new Map<string, number>()
// Each block's last run, by block. shortcut: in memory, so a restart drops it (Claude keeps its row); persist via $.store if missed.
const outputs = new Map<string, { end: string; text: string; tail: Span[][]; more: number }>()
const SHOWN = 20
// shortcut: output past 4 MB is dropped from the card and the copy, like $.process.run's cap; page it if a run needs more.
const CAP = 4_000_000
// Blocks whose output Hide took off the card; the block still counts as run.
const hidden = new Set<string>()
// Section row ids (`<prefix>-s<n>`) that are folded; kept in the store with the placed rows.
const folded = new Set<string>()
// Sessions whose placed section rows the store keeps.
// $.fs can't see owner or mode, so sh makes and checks the private per-user dir that rules-guard.mjs uses (no group or other bits; setgid ok); no output, no write.
// Checked on every write, never cached: a tmp cleaner could delete the dir and another user re-make it.
async function privateDir($: EngineInterface): Promise<string | undefined> {
  const r = await $.process.run(['sh', '-c', 'd="$1/claudzilla-rules-$(id -u)"; mkdir -m 700 -p "$d" 2>/dev/null; [ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ] && case "$(ls -ld "$d")" in d???--[-S]--[-T]*) printf %s "$d" ;; *) exit 1 ;; esac', 'sh', (await $.env.get('TMPDIR')) || '/tmp'])
  return r.exitCode === 0 && r.stdout ? r.stdout : undefined
}
// stop-wait.mjs holds Stop on this file where the guard skips classic.Stop: replies still placing rows, then the last live draws.
type Placing = { busy: number; recent: string[]; marked: string; marks: Promise<void>; next?: () => Promise<void> }
function mark($: EngineInterface, p: Placing) {
  // One write waits at a time and takes the state as its shell ends. It is the newest caller's, since an aborted draw's calls fail.
  const isQueued = !!p.next
  p.next = () => writeMark($, p)
  if (isQueued) return
  p.marks = p.marks.then(() => {
    const write = p.next!
    p.next = undefined
    return write()
  }).catch(() => {})
}
async function writeMark($: EngineInterface, p: Placing) {
  const sid = await $.session.id()
  const dir = await privateDir($)
  const line = [p.busy ? 1 : 0, ...p.recent].join(' ')
  if (!dir || `${sid} ${line}` === p.marked) return
  p.marked = `${sid} ${line}`
  await $.fs.write(`${dir}/placing-${sid}`, line)
}
const KEPT_SESSIONS = 50
// The session's placed section rows and folds, in the store so a /reload-plugins draws them again; read once per session.
type KeptRow = { id: string; heading?: string; requestId?: string; body?: number; to?: number; room?: number }
type Kept = { key: string; value: { rows: Record<string, KeptRow[]>; folded: string[] } }
let kept: Promise<Kept | undefined> | undefined
// The session a resume is leaving, until a draw or press sees the new id: it lands up to 2.4 s after session.end (2.1.346).
let leaving: string | undefined
let setRowsAside = () => {}
async function landed($: EngineInterface) {
  if (leaving === undefined) return
  const id = await $.session.id().catch(() => leaving)
  if (leaving === undefined || id === leaving) return
  leaving = undefined
  setRowsAside()
}
async function keptState($: EngineInterface): Promise<Kept | undefined> {
  await landed($)
  return kept ??= $.session.id().then(async id => {
    const key = `sections:${id}`
    const saved = (await $.store.get(key)) as Kept['value'] | undefined
    // A /branch keeps its chat on screen under a new id with nothing saved, so its folds stay.
    if (saved) folded.clear()
    for (const row of saved?.folded ?? []) folded.add(row)
    return { key, value: saved ?? { rows: {}, folded: [] } }
  }).catch(() => undefined)
}
// The transcript's scan, read up to the finished turn holding `key` or to its end.
async function scanned($: EngineInterface, scans: Map<string, Scan>, known: string, key: string) {
  const path = known || (await $.session.info().catch(() => undefined))?.transcriptPath
  if (!path) return undefined
  let scan = scans.get(path)
  if (!scan) scans.set(path, scan = newScan())
  await lineSeen((f, offset, length) => $.fs.read(f, { offset, length }) as Promise<string>, path, scan, key)
  return scan
}
// Saves the folds, and a reply's placed rows when given.
async function keep($: EngineInterface, key?: string, rows?: KeptRow[]) {
  const k = await keptState($)
  if (!k) return
  if (key && rows) {
    k.value.rows[key] = rows.map(({ id, heading, requestId, body, to, room }) => ({ id, heading, requestId, body, to, room }))
    const keys = Object.keys(k.value.rows)
    if (keys.length > 500) delete k.value.rows[keys[0]!]
  }
  k.value.folded = [...folded]
  await $.store.set(k.key, k.value).catch(() => undefined)
}
// Blocks whose long lines wrap instead of cutting; kept across Run again and resizes.
const wrapped = new Set<string>()

async function press($: EngineInterface, cmd: string, block: string) {
  const now = await $.clock.now()
  if (now < (deaf.get(block) ?? 0)) return
  const run = live.get(block)
  if (run) {
    stopped.add(block)
    void run.return(undefined as never)
    return
  }
  // A block run once already had its look, so Run again goes at once.
  if (!armed.has(block) && !outputs.has(block)) {
    const at = ++presses
    armed.set(block, at)
    deaf.set(block, now + 300)
    $.ui.invalidate('ui.render')
    void $.clock.after(3000, () => {
      if (armed.get(block) !== at) return
      armed.delete(block)
      $.ui.invalidate('ui.render')
    })
    return
  }
  armed.delete(block)
  // The click after a run starts is a double-click, not a Stop.
  deaf.set(block, now + 300)
  await shell($, cmd, block)
}

type Paint = { color?: string; backgroundColor?: string; bold?: boolean; dimColor?: boolean; italic?: boolean; underline?: boolean; inverse?: boolean; strikethrough?: boolean }
type Span = { text: string; paint: Paint; href?: string }
// CSI, OSC (links, titles) and the two-byte escapes (charset, cursor save).
const ESC = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[ -/]*[0-~]/g
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
const hex = (...rgb: number[]) => `#${rgb.map(v => (v & 255).toString(16).padStart(2, '0')).join('')}`
// The 16 base colours by name, so they follow the terminal's palette; the rest as xterm's hex.
function c256(n: number) {
  if (n < 16) return n < 8 ? NAMES[n] : `${NAMES[n - 8]}Bright`
  if (n >= 232) return hex(...Array(3).fill(8 + 10 * (n - 232)))
  const level = [0, 95, 135, 175, 215, 255]
  return hex(level[Math.floor((n - 16) / 36)]!, level[Math.floor((n - 16) / 6) % 6]!, level[(n - 16) % 6]!)
}
const OFF: Record<number, (keyof Paint)[]> = { 22: ['bold', 'dimColor'], 23: ['italic'], 24: ['underline'], 27: ['inverse'], 29: ['strikethrough'], 39: ['color'], 49: ['backgroundColor'] }
const ON: Record<number, keyof Paint> = { 1: 'bold', 2: 'dimColor', 3: 'italic', 4: 'underline', 7: 'inverse', 9: 'strikethrough' }
// One SGR sequence's codes over the running style; codes it does not know are skipped.
function sgr(was: Paint, params: string): Paint {
  const c = (params || '0').split(';').map(Number)
  let p: Paint = { ...was }
  for (let i = 0; i < c.length; i++) {
    const n = c[i]!
    const key = n === 38 ? 'color' : n === 48 ? 'backgroundColor' : undefined
    if (n === 0) p = {}
    else if (ON[n]) (p as any)[ON[n]] = true
    else if (OFF[n]) for (const k of OFF[n]) delete p[k]
    else if (n >= 30 && n <= 37) p.color = c256(n - 30)
    else if (n >= 90 && n <= 97) p.color = c256(n - 82)
    else if (n >= 40 && n <= 47) p.backgroundColor = c256(n - 40)
    else if (n >= 100 && n <= 107) p.backgroundColor = c256(n - 92)
    else if (key && c[i + 1] === 5) {
      p[key] = c256(c[i + 2]! & 255)
      i += 2
    } else if (key && c[i + 1] === 2) {
      p[key] = hex(c[i + 2]!, c[i + 3]!, c[i + 4]!)
      i += 4
    }
  }
  return p
}

// One line in runs of one style, from the style it starts in; text a \r wrote over is gone, as on a terminal.
function paintLine(line: string, paint: Paint): [Span[], Paint] {
  let spans: Span[] = []
  const put = (text: string) => {
    const cut = text.lastIndexOf('\r')
    if (cut >= 0) spans = []
    if (text.slice(cut + 1)) spans.push({ text: text.slice(cut + 1), paint })
  }
  const l = line.replace(/\r+$/, '')
  let at = 0
  for (const m of l.matchAll(ESC)) {
    put(l.slice(at, m.index))
    if (m[0][1] === '[' && m[0].endsWith('m')) paint = sgr(paint, m[0].slice(2, -1))
    at = m.index + m[0].length
  }
  put(l.slice(at))
  return [spans, paint]
}
// [start, end) code-point offsets of each URL in `s`, with the URL itself.
const urlRanges = (s: string) => {
  let [unit, point] = [0, 0]
  // Low surrogates are not code points of their own.
  const at = (i: number) => {
    for (; unit < i; unit++) if ((s.charCodeAt(unit) & 0xfc00) !== 0xdc00) point++
    return point
  }
  return [...s.matchAll(/https?:\/\/\S+/g)].map(m => {
    // Closing quotes and brackets and sentence punctuation after a URL are not part of it.
    const url = m[0].replace(/["'),\].;>]+$/, '')
    return [at(m.index), at(m.index + url.length), url] as const
  })
}

// End offset of each row, at most `max`: after the last space that fits `width`, else a hard cut; the space stays on its row.
// A URL that fits `width` is never split: a break inside it moves to its start unless that empties the row.
const rowEnds = (cs: string[], width: number, urls: ReturnType<typeof urlRanges>, max = Infinity) => {
  const w = Math.max(width, 1)
  const ends: number[] = []
  // First offset past `at` where the row's cells exceed `w`, always at least one character on.
  const fit = (at: number) => {
    let used = 0
    let i = at
    for (; i < cs.length && (i === at || used + cells(cs[i]!) <= w); i++) used += cells(cs[i]!)
    return i
  }
  let at = 0
  while (fit(at) < cs.length && ends.length < max) {
    const reach = fit(at)
    let sp = cs.lastIndexOf(' ', reach - 1)
    // Break after the first space of a run, never right after the row's leading spaces.
    while (sp > at && cs[sp - 1] === ' ') sp = cs.lastIndexOf(' ', sp - 1)
    let end = sp > at ? sp + 1 : reach
    const u = urls.find(([s, e]) => s > at && s < end && end < e && e - s <= w)
    ends.push((at = u ? u[0] : end))
  }
  return ends.length < max ? [...ends, cs.length] : ends
}

// One output row as rows of `width` cells; each piece keeps its span's paint, and a split URL's pieces keep its full href.
// With `max`, only the first `max` rows are cut, then one row counting the rest; shortcut: a URL running past them is read in full, and the count is UTF-16 units over `width`.
const cutSpans = (spans: Span[], width: number, max = Infinity): Span[][] => {
  const w = Math.max(width, 1)
  function* points() { for (const s of spans) for (const c of s.text) yield { c, paint: s.paint } }
  const it = points()
  const cs: { c: string; paint: Paint }[] = []
  const limit = max * w + 1
  for (let n = it.next(); !n.done; n = it.next()) {
    cs.push(n.value)
    if (cs.length >= limit) break
  }
  // A URL cut by the limit is read to its end so its pieces keep the full href.
  if (/https?:\/\/\S*$/.test(cs.map(x => x.c).join(''))) for (let n = it.next(); !n.done && /\S/.test(n.value.c); n = it.next()) cs.push(n.value)
  const chars = cs.map(x => x.c)
  const urls = urlRanges(chars.join(''))
  const ends = rowEnds(chars, w, urls, max)
  const last = ends.at(-1)!
  const total = spans.reduce((sum, s) => sum + s.text.length, 0)
  const left = total - chars.slice(0, last).join('').length
  let ui = 0
  const rows = ends.map((e, i) => {
    const from = ends[i - 1] ?? 0
    const row: Span[] = []
    for (let k = from; k < e; k++) {
      const { c, paint } = cs[k]!
      while (urls[ui] && k >= urls[ui]![1]) ui++
      const u = urls[ui]
      const h = u && k >= u[0] && (u[0] < from || u[1] > e) ? u[2] : undefined
      const prev = row[row.length - 1]
      if (prev?.paint === paint && prev.href === h) prev.text += c
      else row.push({ text: c, paint, href: h })
    }
    return row
  })
  return left > 0 && max < Infinity ? [...rows, [{ text: `… +${Math.ceil(left / w)} rows`, paint: {} }]] : rows
}

const text = (spans: Span[]) => spans.map(s => s.text).join('')
const plain = (s: string) => s.split('\n').map(l => text(paintLine(l, {})[0])).join('\n')
// A failed call's error, cut to its reason: up to 3 lines and a count of the rest; undefined keeps the native row.
function failure(output: unknown): { shown: string[]; more: number } | undefined {
  const { stderr } = (output ?? {}) as { stderr?: unknown }
  const raw = typeof stderr === 'string' ? stderr : typeof output === 'string' ? output : undefined
  if (raw === undefined) return undefined
  const all = plain(raw).replace(/<\/?tool_use_error>/g, '').replace(/^Error: /, '').replace(/^\w+:\S+ hook error: /, '').trim()
  // A refusal draws as usual.
  if (!all || all.startsWith("The user doesn't want to proceed")) return undefined
  // A denial's first sentence is its reason; the rest is a note to Claude.
  const reason = /^Permission to use .+? has been denied[^\n]*?\.(?=\s|$)/.exec(all)?.[0]
  if (reason) {
    const rest = all.slice(reason.length).trim()
    return { shown: [reason], more: rest ? rest.split('\n').length : 0 }
  }
  // A text error's first sentence is its reason; the rest is a note to Claude.
  const sentence = typeof stderr !== 'string' ? /^.*?\.(?=\s|$)/.exec(all)?.[0] : undefined
  if (sentence) {
    const rest = all.slice(sentence.length).trim()
    return { shown: [sentence], more: rest ? rest.split('\n').length : 0 }
  }
  const lines = all.split('\n')
  return { shown: lines.slice(0, 3), more: Math.max(lines.length - 3, 0) }
}

// shortcut: no terminal and stdin at EOF, so a prompt (sudo, ssh) fails; a typed `!` handles those.
async function shell($: EngineInterface, cmd: string, block: string) {
  // Tools print colour without a terminal only when told to; GNU ls, grep and git still need --color.
  // setsid, where there is one (not macOS), keeps a prompt off the terminal Claude Code draws on.
  const run = $.process.spawn({
    argv: ['bash', '-c', 'command -v setsid >/dev/null && exec setsid -w bash -c "$1"; exec bash -c "$1"', 'folio', cmd],
    env: { FORCE_COLOR: '1', CLICOLOR_FORCE: '1' },
  })
  live.set(block, run)
  stopped.delete(block)
  hidden.delete(block)
  const got = { stdout: '', stderr: '' }
  // Parsed as it arrives, each line once: a redraw every 100 ms over a 4 MB output would stall the screen.
  const out = { plain: [] as string[], tail: [] as Span[][], paint: {} as Paint, rest: '', size: 0 }
  const feed = (chunk: string) => {
    out.size += chunk.length
    const lines = (out.rest + chunk).split('\n')
    out.rest = lines.pop()!
    for (const l of lines) {
      const [spans, paint] = paintLine(l, out.paint)
      out.paint = paint
      out.plain.push(text(spans))
      out.tail.push(spans)
      if (out.tail.length > SHOWN) out.tail.shift()
    }
  }
  const show = (end: string, done = false) => {
    const lines = out.rest ? [...out.tail, paintLine(out.rest, out.paint)[0]] : [...out.tail]
    let count = out.plain.length + (out.rest ? 1 : 0)
    for (; lines.length && !text(lines.at(-1)!).trim(); count--) lines.pop()
    const tail = lines.slice(-SHOWN)
    // The whole text only at the end: only then can it be copied.
    const all = done ? [...out.plain, text(paintLine(out.rest, out.paint)[0])].join('\n').trimEnd() : ''
    outputs.set(block, { end, text: all, tail, more: count - tail.length })
    $.ui.invalidate('ui.render')
  }
  show('')
  // At most one redraw per 100 ms, so a chatty command cannot flood the screen.
  let due = false
  let end = ''
  try {
    for await (const { stream, text } of run) {
      if (got[stream].length < CAP) got[stream] += text
      if (out.size >= CAP) continue
      feed(text)
      if (due) continue
      due = true
      void $.clock.after(100, () => {
        due = false
        if (live.get(block) === run) show('')
      })
    }
    const r = await run.result
    end = stopped.has(block) ? 'stopped' : r.code ? `exit ${r.code}` : r.signal ? `killed (${r.signal})` : ''
  } catch (err) {
    if (stopped.has(block)) end = 'stopped'
    else {
      end = 'exit 1'
      feed(`${out.rest ? '\n' : ''}${err instanceof Error ? err.message : err}\n`)
    }
  } finally {
    live.delete(block)
  }
  deaf.set(block, (await $.clock.now()) + 1000)
  show(end, true)
  const stdout = plain(got.stdout).trimEnd()
  // Claude cannot tell a Stop from a quiet success by the output alone.
  const stderr = [plain(got.stderr).trimEnd(), end === 'stopped' ? '(stopped by the user)' : ''].filter(Boolean).join('\n')
  // The row a typed `!` command leaves, so Claude reads the output next turn.
  // The end, not the start: that is where a build or a test says what failed.
  const row = await $.session.append({ message: { type: 'user', content: [{ type: 'text',
    text: `<bash-input>${cmd}</bash-input>\n<bash-stdout>${stdout.slice(-30_000)}</bash-stdout><bash-stderr>${stderr.slice(-30_000)}</bash-stderr>` }] } })
  if ('deny' in row && row.deny) $.ui.toast(`folio: Claude will not see this output (${row.deny})`)
}

type Link = { href: string; path: string; line: number; to?: number; bare: boolean; own?: 'memory' | 'note' }
// Paths known to be files or folders: a render repeats on scroll and resize.
const files = new Map<string, 'file' | 'dir'>()
// Margin's memory and notes folders, read once a session.
let folders: Promise<OwnFolders | undefined> | undefined
// Paths found missing, by when: a burst of redraws asks once, and a file made later links on a later draw.
const misses = new Map<string, number>()
const MISS_MS = 5_000
// A card in `unsure` reads the transcript again this often, for up to 2 s; a preview's row never appears.
const RESCAN_MS = 100
// The engine keeps a moved line's hover lit for a few frames after a Fold press.
const QUIET_MS = 300
// A turn's closing line has drawn and been placed by then (live probe, 2026-12-24).
const AUTO_FOLD_MS = 300
// Every row on screen has redrawn by then (live probe, 2026-12-24).
const COUNT_MS = 100
const RESCANS = 20
// A switch of transcript reaches the band 3 to 5 ms after the new view's first rows are placed (live probe, 2026-12-14).
const SWITCH_MS = 50
// Each chunk's links by text, so a redraw asks the engine nothing; a chunk with a missed span drops out after MISS_MS to ask again.
const linksOf = new Map<string, Map<string, Link>>()
// Each section row's drawn tree by row, width and text, so a redraw on scroll is cheap; a tree with a missed span or a code block is not kept, as its buttons change.
const sectionTrees = new Map<string, { drawn: RenderElement; lines: ScreenLine[] }>()
// The text after a section's heading line, leading blank lines dropped; '' when none.
const bodyOf = (text: string) => (text.includes('\n') ? text.slice(text.indexOf('\n') + 1).replace(/^(\s*\n)+/, '') : '')
// Whether a remote branch of origin holds a sha, one run per sha: a no drops out after MISS_MS to ask again, a yes or a timeout stays.
const answers = new Map<string, Promise<boolean | undefined>>()
// Each chunk's text with its PRs, issues and commits linked; one with an unlinked sha drops out after MISS_MS.
const webOf = new Map<string, string>()
type Repo = { dir: string; pr?: Pages; commit?: Pages }
// The session repo's web pages under one key, read on first use: after /reload-plugins no session.start runs.
const repo = new Map<string, Promise<Repo | undefined>>()
// Repo root, else the start cwd: relative spans fall back to it once a `cd` moved the session cwd.
let root = ''
let toldNoPanel = false
// A press shows the agent's transcript, as its row in margin's PLAN does.
const viewAgent = async ($: EngineInterface, agentId: string) => {
  const shown = await $.ui.view({ agentId }).catch(() => undefined)
  if (shown?.deny) $.ui.toast(`folio: ${shown.deny}`)
}
// Off the fullscreen layout a printed row cannot be pressed.
const opener = ($: EngineInterface, e: { viewport?: { isFullscreen?: boolean } }, agentId: string | undefined) =>
  e.viewport?.isFullscreen && agentId ? () => viewAgent($, agentId) : undefined
// A press row's words under the pointer, in margin's accent.
const HOT = { color: 'claude', bold: true }
const showInMargin = async ($: EngineInterface, at: { path: string; line?: number; diff?: string }) => {
  try {
    await $.margin.show(at)
  } catch (err) {
    // A missing noun throws TypeError; any other failure is margin's to report. The hooks loader refuses `$.margin` read as a value, so no typeof check.
    if (!(err instanceof TypeError) || toldNoPanel) return
    toldNoPanel = true
    $.ui.toast('folio: install the margin part to preview files; ctrl+click opens them')
  }
}
// shortcut: one cols-<session> file per session stays in TMPDIR ($.fs has no delete); clean it on session.end if $.fs gains one.
// "<session id>:<columns>" of the last cols file written.
let wroteColumns = ''
// The session's folio.hideEditDiff; read at session.start, or by the first row drawn after a /reload-plugins.
let hideEditDiff = true
// The session's folio.toolRows; read as hideEditDiff is.
let toolRows: ToolRows = 'simple'
// The session's folio.foldAfterTurns; read as hideEditDiff is.
let foldAfterTurns = 2
let isConfigRead = false
// Takes a read config; true when rows drawn with the earlier values need a redraw.
function applyConfig(read: { hide: boolean; toolRows: ToolRows; foldAfterTurns: number }) {
  const moved = hideEditDiff !== read.hide || toolRows !== read.toolRows
  hideEditDiff = read.hide
  toolRows = read.toolRows
  foldAfterTurns = read.foldAfterTurns
  return moved
}
// Auto-fold leaves a turn with this many rows of reply text, or fewer, open.
const SHORT_TURN_ROWS = 12
// Tools whose rows fold into a run; any mcp__ tool too.
const FOLDED = new Set(['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'Write', 'WebFetch', 'WebSearch', 'TaskStop', 'SendMessage'])
const isFolded = (tool: string) => FOLDED.has(tool) || (tool.startsWith('mcp__') && !HIDDEN_TOOLS.has(tool))
// A lone call that folds as a 1-call group does; an interrupted one, or a failed one with no reason to show, keeps its own row.
// A failed call that wrote files folds anyway: its writes happened.
const isLoneFold = (tool: string, isErrored?: boolean, isInterrupted?: boolean, output?: unknown, wrote?: boolean) =>
  isFolded(tool) && tool !== INTENT_TOOL && !isInterrupted && (!isErrored || !!wrote || (FOLDED.has(tool) && !!failure(output)))
// A failed call outside a fold keeps the engine's call row and result row; folio only puts them on the rail.
const isBareFail = (tool: string, isErrored?: boolean) => !!isErrored && !isFolded(tool) && !HIDDEN_TOOLS.has(tool)
// Monitor's rows too, failed or not.
// shortcut: other tools folio doesn't know still draw off the rail, as an empty engine row would leave a bare stub; add each one seen.
const isEngineRow = (tool: string, isErrored?: boolean) => tool === 'Monitor' || isBareFail(tool, isErrored)
// The engine draws no call row for input that failed its schema, only the result row.
const isInvalidInput = (output: unknown) => typeof output === 'string' && output.startsWith('InputValidationError')

// Same list as margin's NOTE_END.
const NOTE_END = /\.(md|txt)$/
// The folder a link's file sits in, by margin's own tabs.
const ownOf = (path: string, own?: OwnFolders): Link['own'] => {
  const dir = path.slice(0, path.lastIndexOf('/'))
  return dir === own?.memory && path.endsWith('.md') ? 'memory' : dir === own?.note && NOTE_END.test(path) ? 'note' : undefined
}
const linkColour = (l: Link) => (l.own === 'memory' ? MEMORY : l.own === 'note' ? NOTE : FILE)
// A bare .md or .txt link wants its rendered view or its own tab, and a line would make margin show source.
const showAt = (l: Link) => ({ path: l.path, ...(l.bare && /\.(md|txt)$/i.test(l.path) ? {} : { line: l.line, ...(l.to && { to: l.to }) }) })

// The chunk's spans that name an existing file or, with a slash, a folder; none when the engine cannot say.
async function links($: EngineInterface, text: string): Promise<Map<string, Link>> {
  const found = new Map<string, Link>()
  const all = mentions(text)
  if (!all.length) return found
  const hit = linksOf.get(text)
  if (hit) return hit
  try {
    const cwd = await $.session.cwd()
    const home = all.some(m => m.path.startsWith('~/')) ? await $.env.get('HOME') : undefined
    const own = await (folders ??= ownFolders($))
    const pathsOf = (p: string) => {
      if (p.startsWith('/')) return [p]
      if (p.startsWith('~/')) return [`${home}${p.slice(1)}`]
      const repo = root && root !== cwd ? [`${cwd}/${p}`, `${root}/${p}`] : [`${cwd}/${p}`]
      // Last, so a repo file of the same name wins.
      if (p.includes('/') || !own) return repo
      if (p.endsWith('.md')) return [...repo, `${own.memory}/${p}`, `${own.note}/${p}`]
      if (p.endsWith('.txt')) return [...repo, `${own.note}/${p}`]
      // A slug like `use-branch` is how Claude cites a memory; a one-word span is mostly prose.
      return p.includes('-') && !p.includes('.') ? [...repo, `${own.memory}/${p}.md`, `${own.note}/${p}.md`, `${own.note}/${p}.txt`] : repo
    }
    // A folder links only from a span with a slash: a bare word like `hooks` is prose.
    const resolved = (m: Mention) => pathsOf(m.path).find(p => files.get(p) === 'file' || (files.get(p) === 'dir' && m.path.includes('/')))
    // A span already known asks nothing for its other candidate.
    const unknown = [...new Set(all.flatMap(m => (resolved(m) ? [] : pathsOf(m.path).filter(p => !files.has(p)))))]
    if (unknown.length) {
      const now = await $.clock.now()
      const asked = unknown.filter(p => now - (misses.get(p) ?? -Infinity) >= MISS_MS)
      const kinds = await Promise.all(asked.map(p => $.fs.stat(p).then(s => s.kind, () => undefined)))
      asked.forEach((p, i) => {
        if (kinds[i] === 'file' || kinds[i] === 'dir') {
          if (files.size > 500) files.clear()
          files.set(p, kinds[i] as 'file' | 'dir')
          misses.delete(p)
        } else {
          if (misses.size > 500) misses.clear()
          misses.set(p, now)
        }
      })
    }
    // shortcut: keyed by span text, so `:3` after two files in one chunk opens the later one, and a `:3` with no cite before it on its line still links; key by place if that bites.
    for (const m of all) {
      const path = resolved(m)
      if (path) found.set(m.span, { href: href(path, m.line, m.to), path, line: m.line, to: m.to, bare: m.bare, own: ownOf(path, own) })
    }
    if (linksOf.size > 500) linksOf.clear()
    linksOf.set(text, found)
    if (!all.every(m => found.has(m.span))) void $.clock.after(MISS_MS, () => linksOf.delete(text))
  } catch {
    return new Map()
  }
  return found
}

// The reply waits for these runs, so slow git gets 1 s.
const GIT_MS = 1_000

async function readRepo($: EngineInterface, signal: AbortSignal): Promise<Repo> {
  try {
    const dir = root || (await $.session.root())
    if (!dir) throw new Error('no folder')
    // '' when the remote is not set. A run that fails fails the read: half an answer could link a fork's PRs to the wrong repo.
    const remote = async (name: string) => {
      const r = await $.process.run(['git', '-C', dir, 'remote', 'get-url', name], { timeoutMs: GIT_MS })
      return r.exitCode ? '' : r.stdout.trim()
    }
    const [upstream, origin] = await Promise.all([remote('upstream'), remote('origin')])
    return { dir, pr: origin ? pagesOf(upstream || origin) : undefined, commit: pagesOf(origin) }
  } catch (err) {
    if (!signal.aborted) void $.clock.after(MISS_MS, () => {
      repo.clear()
      sectionTrees.clear()
    })
    throw err
  }
}

async function askPushed($: EngineInterface, dir: string, sha: string): Promise<boolean> {
  // A partial clone would otherwise fetch an unknown sha from origin.
  const r = await $.process.run(['git', '-C', dir, 'for-each-ref', '--count=1', '--contains', sha, 'refs/remotes/origin'], { timeoutMs: GIT_MS, env: { GIT_NO_LAZY_FETCH: '1' } })
  const isPushed = !r.exitCode && !!r.stdout.trim()
  if (!isPushed) void $.clock.after(MISS_MS, () => answers.delete(sha))
  return isPushed
}

// The chunk with its PRs, issues and pushed commits as links; unchanged when git cannot say.
async function citeText($: EngineInterface, text: string, signal: AbortSignal): Promise<string> {
  try {
    const { dir, pr, commit } = (await shared(repo, 'repo', signal, () => readRepo($, signal))) ?? { dir: '' }
    if (!pr && !commit) return text
    const hit = webOf.get(text)
    if (hit !== undefined) return hit
    const asked = commit ? shas(text) : []
    const told = await Promise.all(asked.map(sha => shared(answers, sha, signal, () => askPushed($, dir, sha)).catch(() => false)))
    // A draw cut short knows too little to keep.
    if (signal.aborted) return text
    const yes = new Set(asked.filter((_, i) => told[i]))
    const cited = citeLinks(text, { pr: pr?.pr, issue: pr?.issue, commit: commit?.commit }, sha => yes.has(sha))
    if (webOf.size > 500) webOf.clear()
    webOf.set(text, cited)
    if (yes.size < asked.length) void $.clock.after(MISS_MS, () => webOf.delete(text))
    return cited
  } catch {
    return text
  }
}

// A sha or a path in the chunk that could still turn into a link. `links` stores by the cited text.
function hasUnlinked(text: string): boolean {
  const cited = webOf.get(text)
  if (cited !== undefined && shas(cited).length) return true
  const shown = cited ?? text
  return mentions(shown).some(m => !linksOf.get(shown)?.has(m.span))
}

// Whether the part after a heading takes the heading's line: not a rule, not another heading, not a label line, not nothing.
const drawsLine = (next?: Part) => !!next && !('rule' in next) && !('head' in next) && !('label' in next) && !('text' in next && next.text.startsWith('---'))

// The paragraph a reply's TL;DR label opens, from the text before its first heading.
const tldrOf = (text: string): string | undefined => {
  const part = split(cutSections(text)?.preamble ?? text).find(p => 'label' in p && p.label === 'tldr')
  return part && 'text' in part && part.text.trim() ? part.text : undefined
}

// Whether a rule part draws: the heavy line before a TL;DR gives way to its label line, and the
// separator before Next to the Next label line. A separator that ends the text, with no `after` part from the
// row below, sits before an end line in another row.
const drawsRule = (p: Part, next?: Part) =>
  'rule' in p && !(p.rule === '━' && next && 'label' in next && next.label === 'tldr') && !(p.rule === '─' && (!next || ('label' in next && next.label === 'next')))

// Whether a line ends what is drawn up to part `k`: a drawn rule, or a TL;DR's group line; `start` when nothing is drawn yet.
// `after` is the first part of the row below, if any.
const lineAt = (parts: Part[], k: number, start = false, after?: Part): boolean =>
  k < 0 ? start : 'rule' in parts[k]! ? drawsRule(parts[k]!, parts[k + 1] ?? after) || lineAt(parts, k - 1, start) : 'label' in parts[k]! && parts[k]!.label === 'tldr'

// A label line: the bold label and a full-width promptBorder line, as `● TL;DR ━━━` or `Next ───`.
function labelLine(ui: Elements, word: string, glyph: string, top: number, column: number, bullet: boolean): RenderElement {
  const { Box, Text } = ui
  return (
    <Box marginTop={top} paddingLeft={bullet ? 0 : column}>
      {bullet ? <Text color="text">● </Text> : null}
      <Text color="text" bold>{`${word} `}</Text>
      <Box width={1} flexGrow={1} height={1} overflow="hidden">
        <Text color="promptBorder">{glyph.repeat(400)}</Text>
      </Box>
    </Box>
  )
}

// The line under a heading, drawn in the blank row the part after it opens with; `column` is that part's indent.
function headLine(ui: Elements, column: number, color = DIVIDER): RenderElement {
  const { Box, Text } = ui
  return (
    <Box paddingLeft={column} height={1}>
      <Box width={1} flexGrow={1} height={1} overflow="hidden">
        <Text color={color}>{'─'.repeat(400)}</Text>
      </Box>
    </Box>
  )
}

// A section's heading row: the arrow in the rail's column, the title, and the hidden line count when folded.
function foldHead(ui: Elements, o: { id: string; heading: string; isFolded: boolean; hidden: number; cols: number; top: number; onPress: () => void }): RenderElement {
  const { Box, Text, Button } = ui
  const { id, heading, isFolded, hidden, cols, top, onPress } = o
  const arrow = { text: isFolded ? '▸ ' : '▾ ', color: 'promptBorder', bold: false }
  const titleText = headingText(heading)
  const countText = [` ${hidden}`, hidden === 1 ? ' line' : ' lines']
  // 4 = a gap and at least 3 ╌ before the count.
  const reserve = isFolded && hidden > 0 ? 4 + textCells(countText.join('')) : 0
  const first = (wrap(titleText, Math.max(1, cols - 2 - reserve))[0] ?? '').trimEnd()
  const rest = wrap(titleText.slice(first.length).trimStart(), Math.max(1, cols - 2)).map(l => l.trimEnd()).filter(Boolean)
  const pad = (n: number) => ' '.repeat(Math.max(0, n))
  const tail = isFolded && hidden > 0
    ? [{ text: ' ' + '╌'.repeat(Math.max(3, cols - 2 - textCells(first) - textCells(countText.join('')) - 1)), color: DIVIDER, bold: false }, { text: countText[0]!, color: DIVIDER, bold: false }, { text: countText[1]!, color: DIVIDER, bold: false }]
    : [{ text: pad(cols - 2 - textCells(first)), color: 'promptBorder', bold: false }]
  const more = rest.flatMap(l => [{ text: '\n│ ', color: 'promptBorder', bold: false }, { text: l, color: 'text', bold: true }, { text: pad(cols - 2 - textCells(l)), color: 'promptBorder', bold: false }])
  const pieces = [arrow, { text: first, color: 'text', bold: true }, ...tail, ...more]
  // Text children keep the heading selectable, and a Box child would make the Button a card.
  return (
    <Box key={`hov:sec:${id}`} marginTop={top}>
      <Button key={`sec:${id}`} plain onPress={onPress}>
        <Text>{pieces.map(x => <Text color={x.color} bold={x.bold} hover={{ color: LIT, backgroundColor: x.color }}>{x.text}</Text>)}</Text>
      </Button>
    </Box>
  )
}

async function pressFold($: EngineInterface, id: string) {
  // Loaded first: right after a resume the folds in memory can be another session's.
  await keptState($)
  if (!folded.delete(id)) folded.add(id)
  void keep($)
  // Direct, not noteSections: its dedup would drop a second fold of the same row.
  t.event('folio.sections', { decision: folded.has(id) ? 'fold' : 'open', id: rowKey(id), row: id })
  $.ui.invalidate('ui.render')
}

// A ref's link, and a press that finds its row again, since the table may split after the link drew.
type RefPress = { hit: RefHit; view: RefView }
// `peek`: the table sits in an earlier reply, so a press toggles its peek; `href` is empty when that table placed no row.
// `fresh` resolves the ref again: a cached draw can hold a hit from before its table placed or its time was read.
type RefFound = { href: string; press: () => RefPress | undefined; fresh: () => RefFound | undefined; peek: boolean; table: RefTable & { key: string; row?: string }; js: number[]; at?: number }
type RefResolver = (ref: Ref) => RefFound | undefined
const REF_HREF = 'file:///folio-ref/'
// A web link in `md`, as folio would draw its rows.
const webIn = (md: string, width: number) => mdRows(md, width).some(r => 'spans' in r && r.spans.some(sp => !!sp.href))
// A block folio may draw as rows: a plain paragraph, no list, quote, heading, table or indented code.
const folioBlock = (b: string, width: number) =>
  !/^(?: {4}|\t)|^\s*(?:(?:[-*+]|\d+[.)])\s|[>#|])/m.test(b) && mdRows(b, width).every(r => 'spans' in r && !r.quote && !r.level && !r.line && r.spans.length > 0)

// A block folio draws with its own look: a quote, or a paragraph that is italic from end to end. Headings, lists, tables, fences and indented code inside a quote stay on the engine.
const lookBlock = (b: string, width: number) => {
  if (!/^ {0,3}>/m.test(b) && !/^\s*[*_]/.test(b)) return false
  const lines = b.split('\n')
  const rows = () => mdRows(b, width)
  if (lines.some(l => /^ {0,3}>/.test(l))) {
    if (/^(?: {4}|\t)/m.test(b)) return false
    const bad = lines.some(l => {
      let t = l
      while (/^ {0,3}>/.test(t)) t = t.replace(/^ {0,3}>[ \t]?/, '')
      return /^\s*(?:[-*+]|\d+[.)])\s/.test(t) || /^\s*[#|]/.test(t) || (t.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(t)) || /^\s*(`{3,}|~{3,})/.test(t) || /^(?: {4}|\t)/.test(t)
    })
    return !bad && rows().every(r => 'spans' in r && !r.level && !r.line)
  }
  if (!folioBlock(b, width)) return false
  const spans = rows().flatMap(r => ('spans' in r ? r.spans.filter(sp => sp.text.trim()) : []))
  return spans.length > 0 && spans.every(sp => sp.italic)
}

async function drawText(
  $: EngineInterface,
  e: RenderInput<'AssistantMessage'>,
  source: string,
  opts: {
    first: boolean; indent: number; own: boolean; refs?: RefResolver; reach?: boolean; lit?: boolean; into: ScreenLine[]; body?: { from: number; to: number }
    afterLine?: boolean; afterPrompt?: boolean; after?: Part; folds?: { key: string; cut: SectionCut }
  },
  next: ((e: any) => Promise<RenderElement>) & { signal: AbortSignal },
): Promise<RenderElement> {
  const parts = split(source, e.surface === 'terminal')
  const original = parts.length
  // A heading's number is its place in the cut; a count that differs (a `## a | b` line under a table) draws no folds.
  const headAt = parts.flatMap((p, i) => ('head' in p ? [i] : []))
  const fold = headAt.length === opts.folds?.cut.sections.length ? opts.folds : undefined
  // The end lines can share a part with the last section: folded, they draw again after it, under new indexes.
  if (fold?.cut.end && folded.has(`${fold.key}-s${headAt.length}`)) parts.push(...split(fold.cut.end, e.surface === 'terminal'))
  const rules = parts.filter(p => 'rule' in p).length
  const codes = parts.filter(p => 'code' in p).length
  const tables = parts.filter(p => 'table' in p).length
  const lists = parts.filter(p => 'list' in p).length
  const heads = parts.filter((p, i) => ('head' in p && (drawsLine(parts[i + 1]) || (i > 0 && p.text.startsWith('## ')))) || 'label' in p).length
  const cited = (text: string) => (e.surface === 'terminal' ? citeText($, text, next.signal) : text)
  // Each text or table as drawn. A table is aligned first, so a sha cell still counts as a number.
  const shown = await Promise.all(parts.map(p => ('text' in p ? cited(p.text) : 'table' in p ? cited(alignNumeric(p.table)) : 'list' in p ? cited(p.list) : undefined)))
  // Only the fullscreen terminal hands a plain click on a link to the plugin.
  const found = e.surface === 'terminal' ? await Promise.all(shown.map(text => (text === undefined ? undefined : links($, text)))) : []
  const answered = (text: string | undefined) => !!text && !!opts.refs && findRefs(text).some(r => opts.refs!(r))
  const refText = shown.some((t, i) => 'text' in parts[i]! && answered(t))
  const looks = !!opts.reach && shown.some(t => !!t && t.split(/\n[ \t]*\n/).some(b => lookBlock(b, e.viewport?.columns ?? 80)))
  if (!opts.own && !fold && !rules && !codes && !tables && !lists && !heads && !found.some(f => f?.size) && !refText && !(opts.reach && shown.some(t => !!t && webIn(t, e.viewport?.columns ?? 80))) && !looks) {
    note(e.requestId, 'plain', { split: false, reason: 'no frame lines' })
    const whole = await cited(source)
    return next(whole === e.props.text ? e : { ...e, props: { ...e.props, text: whole } })
  }
  if (rules) note(e.requestId, 'split', { split: true, rules, chunks: parts.length - rules, columns: e.viewport?.columns ?? 80, first: opts.first })
  else if (tables) note(e.requestId, 'table', { split: false, reason: 'tables', tables, codes })
  else if (lists) note(e.requestId, 'list', { split: false, reason: 'lists', lists, codes })
  else if (looks && !codes && !heads && !found.some(f => f?.size)) note(e.requestId, 'look', { split: false, reason: 'quotes or italic paragraphs' })
  else if (codes || !heads) note(e.requestId, codes ? 'fenced' : 'linked', { split: false, reason: codes ? 'code blocks' : 'links', codes, links: found.filter(f => f?.size).length })
  else note(e.requestId, 'heading', { split: false, reason: 'headings', heads })
  const elements = $.ui.resolve(e)
  const { Box, Text, Markdown, Button, Code, Link } = elements
  // The engine indents only the block that draws the bullet, so later chunks take its two columns here.
  const { indent } = opts
  const columns = e.viewport?.columns ?? 80
  const room = Math.max(columns - indent - 2, 4)
  const rows = []
  let isFirst = opts.first
  type Chunk = (typeof found)[number]
  type Row = Extract<MdRow, { spans: unknown }>
  const plainSpan = (sp: Row['spans'][number]) => !sp.code && !sp.href
  // A follow-on `:N` link takes the space before it, so a one-digit line still presses on 3 cells.
  const padFollow = (r: Row, chunk: Chunk): Row => {
    const follow = (sp?: Row['spans'][number]) => !!sp?.code && /^:\d/.test(sp.whole ?? sp.text) && !!chunk?.has(sp.whole ?? sp.text)
    const spaced = (sp?: Row['spans'][number]) => !!sp && plainSpan(sp) && sp.text.endsWith(' ')
    const spans = r.spans.map((sp, k, all) =>
      follow(sp) && spaced(all[k - 1]) ? { ...sp, whole: sp.whole ?? sp.text, text: ` ${sp.text}` } : follow(all[k + 1]) && spaced(sp) ? { ...sp, text: sp.text.slice(0, -1) } : sp,
    )
    return { ...r, spans }
  }
  const pressableRow = (r: Row, chunk: Chunk) => r.spans.some(sp => (sp.code && chunk?.has(sp.whole ?? sp.text)) || !!sp.href || (plainSpan(sp) && answered(sp.text)))
  // Draws a row's spans: a ref or file link is a Button, a web link a hover-scoped Text holding a Link, the rest Text. `base` keeps each key unique per drawn row.
  // The chat row drawn here: a section row by its id, else the reply's own row.
  const row = String((e as { props: { id?: string } }).props.id ?? e.requestId)
  // Uses of one ref text per holder so far, which keeps an open card on its ref when a resize rewraps the line.
  const uses = new Map<string, number>()
  const pieceOf = (base: string, holder: string, chunk: Chunk, lit = false, look = { dim: false, quote: false }) => {
    const piece = (sp: Row['spans'][number], k: number): any => {
      if (plainSpan(sp) && answered(sp.text)) {
        return refParts(sp.text).map((part, m) => {
          const hit = typeof part === 'string' ? undefined : opts.refs!(part)
          if (typeof part === 'string' || !hit) return piece({ ...sp, text: typeof part === 'string' ? part : part.text }, k * 100 + m)
          const at = `${holder}|${part.text}`
          const nth = uses.get(at) ?? 0
          uses.set(at, nth + 1)
          const state = `${at}|${nth}`
          // A quote keeps the jump, as a heading's link does, so a quoted ref to a table with no placed row draws plain.
          const peek = hit.peek && !look.quote
          // A jump takes its own key, so a card whose ref turns into one finds its Button gone.
          const key = capKey(`ref:${state}${peek ? '' : '|jump'}`)
          const hover = { ...HOT, scope: key }
          const [lead, tail] = part.pad ?? [0, 0]
          // Muted, not dimColor: the theme's dim grey can match the terminal's own text colour.
          const plain = (text: string) => text && <Text {...(lit ? { color: LIT } : look.dim ? { color: MUTED } : {})} bold={sp.bold} italic={sp.italic || look.quote} strikethrough={sp.strike}>{text}</Text>
          if (!peek && !hit.href) return plain(part.text)
          const mark = peek ? (card?.key === key ? MARK_OPEN : MARK_SHUT) : ''
          return (
            <Button key={key} plain hover={hover} onPress={() => {
              if (peek) {
                if (card?.key === key) return void closeCard($)
                // Another reply's rows redraw with no growth, unseen by `drawnAt`.
                if (card && card.reply !== rowKey(row).slice(0, ID_PREFIX)) drawnAt.clear()
                const now = hit.fresh()
                card = { key, row, reply: rowKey(row).slice(0, ID_PREFIX), hit: now?.peek ? now : hit, seen: new Set() }
                $.ui.invalidate('ui.render')
                return
              }
              const now = hit.press()
              if (now) void pressRef($, now.hit, now.view)
            }}>
              {plain(part.text.slice(0, lead))}
              {mark && <Text color={lit ? LIT : REF} hover={hover}>{mark}</Text>}
              <Text color={lit ? LIT : REF} hover={hover} bold={sp.bold} italic={sp.italic || look.quote} strikethrough={sp.strike}>{part.text.slice(lead, part.text.length - tail)}</Text>
              {plain(part.text.slice(part.text.length - tail))}
            </Button>
          )
        })
      }
      const l = sp.code ? chunk?.get(sp.whole ?? sp.text) : undefined
      if (l) {
        const key = capKey(`link:${base}:${k}`)
        const hover = { ...HOT, scope: key }
        const target = showAt(l)
        return (
          <Button key={key} plain hover={hover} onPress={() => showInMargin($, target)}>
            <Text color={lit ? LIT : linkColour(l)} hover={hover} bold={sp.bold} italic={sp.italic || look.quote} strikethrough={sp.strike}>{sp.text}</Text>
          </Button>
        )
      }
      if (sp.href) {
        // A Text in a Text cannot heat its hover, so a web link is one Text holding the Link; its row is a Box.
        const key = capKey(`web:${base}:${k}`)
        return (
          <Text key={key} color={lit ? LIT : WEB} hover={{ ...HOT, inverse: true, scope: key }} bold={sp.bold} italic={sp.italic || look.quote} strikethrough={sp.strike}>
            <Link href={sp.href}>{sp.text}</Link>
          </Text>
        )
      }
      return sp.code ? (
        <Text color={lit ? LIT : 'permission'} bold={sp.bold} italic={sp.italic || look.quote} strikethrough={sp.strike}>{sp.text}</Text>
      ) : (
        <Text {...(lit ? { color: LIT } : look.dim ? { color: MUTED } : {})} bold={sp.bold} italic={sp.italic || look.quote} strikethrough={sp.strike}>{sp.text}</Text>
      )
    }
    return piece
  }
  // A paragraph or list item as rows of pieces; the engine refuses a Button inside a Text, so a pressable row is a Box.
  // wrap() breaks at any \s, so an answered word ref joins its parts with U+2420, one character it keeps whole, and takes its space back after.
  // A listed number's spaces glue too, so its list stays on one row, where each span parses with the word it follows.
  // Not a Private Use Area character: tests/glyphs.test.sh keeps those for Nerd Font icons.
  const glue = (text: string) => text.replaceAll(' ', '\u2420')
  const glued = (md: string) => {
    if (!opts.refs) return md
    const parts = refParts(md)
    return parts.map((p, i) => {
      const next = parts[i + 1]
      if (typeof p === 'string') return typeof next === 'object' && opts.refs!(next) && (next.pad || (next.earlier && /^[Ee]arlier $/.test(p))) ? glue(p) : p
      const hit = opts.refs!(p)
      const lead = p.pad?.[0] ?? 0
      return hit ? glue(`${p.text.slice(0, lead)}${hit.peek ? PEEK_CELLS : ''}${p.text.slice(lead)}`) : p.text
    }).join('')
  }
  const piecesOf = (md: string, width: number, base: string, chunk: Chunk, look = false) => {
    const rows = mdRows(glued(md), width, {}, undefined, textCells)
    opts.into.push(...rows.flatMap(r => ('spans' in r ? [{ text: r.spans.map(s => s.text).join('').replace(/\u2420/g, ' ').replaceAll(PEEK_CELLS, MARK_SHUT), end: r.end }] : [])))
    const whole = rows.every(r => !('spans' in r) || r.spans.every(sp => sp.italic || !sp.text.trim()))
    return rows.map((r, n) => {
      if (!('spans' in r)) return null
      r = padFollow({ ...r, spans: r.spans.map(sp => ({ ...sp, text: sp.text.replace(/\u2420/g, ' ').replaceAll(PEEK_CELLS, '') })) }, chunk)
      const pressable = pressableRow(r, chunk)
      const piece = pieceOf(`${base}:${n}`, base, chunk, false, { dim: look && (whole || !!r.quote), quote: look && !!r.quote })
      const bar = look && r.quote ? <Text color={FAINT}>{'▎ '.repeat(r.quote)}</Text> : null
      const pad = r.indent ? <Text>{' '.repeat(r.indent)}</Text> : null
      return pressable ? <Box key={capKey(`${base}:${n}`)}>{bar}{pad}{r.spans.map(piece)}</Box> : <Text key={capKey(`${base}:${n}`)}>{bar}{pad}{r.spans.map(piece)}</Text>
    })
  }
  const copyButton = (k: string, text: string) => (
    <Button key={k} plain onPress={p => void copy($, k, text, p.surface).catch(() => undefined)}>
      <Text color={copied.has(k) ? 'success' : 'text'}>{copied.has(k) ? '✓ Copied' : '⧉ Copy'}</Text>
    </Button>
  )
  // Every edge drawn here at a fixed width: a mod's Box cannot drop one border side or overlap it.
  const line = (edge: string, left: string, right: string, label: any, end: any) => (
    <Box>
      <Text color={edge}>{left}</Text>
      {label}
      <Box width={1} flexGrow={1} height={1} overflow="hidden">
        <Text color={edge}>{'─'.repeat(400)}</Text>
      </Box>
      {end}
      <Text color={edge}>{right}</Text>
    </Box>
  )
  const side = (edge: string, width: number, content: any, k: string) => (
    <Box key={k} width={width}>
      <Text color={edge}>{'│ '}</Text>
      <Box width={width - 4}>{content}</Box>
      <Text color={edge}>{' │'}</Text>
    </Box>
  )
  const diffRows = (block: string, hunks: DiffHunk[], bullet: boolean) => {
    const edge = 'promptBorder'
    // One line as rows that fit a card `width` wide: a cut could hide the changed words, so it wraps under its text.
    // Each span gets its own paint so cutSpans never merges two changed spans into one shaded piece.
    const cut = (list: { text: string; changed: boolean }[], bg: string, width: number) =>
      cutSpans(list.map(s => ({ text: tabs(s.text), paint: s.changed ? { backgroundColor: bg } : {} })), width - 4).map(plainEnd)
    const draw = (rows: Span[][]) =>
      rows.map(row => (
        <Text wrap="truncate-end">
          {row.length ? row.map(s => (s.paint.backgroundColor ? <Text backgroundColor={s.paint.backgroundColor}>{s.text}</Text> : s.text)) : ' '}
        </Text>
      ))
    // The space a row breaks at stays plain, so shading never ends in a blank cell.
    const plainEnd = (row: Span[]) => {
      const last = row.at(-1)
      const kept = last?.paint.backgroundColor ? last.text.trimEnd() : last?.text
      return !last || kept === last.text ? row : [...row.slice(0, -1), ...(kept ? [{ ...last, text: kept }] : []), { text: last.text.slice(kept!.length), paint: {} }]
    }
    const plain = (list: { text: string }[]) => list.map(s => s.text).join('')
    // A tab draws as 2 spaces, the width cells() gives it; the parsed text keeps it so Copy does.
    const tabs = (text: string) => text.replace(/\t/g, '  ')
    const top = (label?: string) => line(edge, label ? '╭─ ' : '╭─', '─╮', label ? <Box><Text bold>{label}</Text><Text>{' '}</Text></Box> : null, null)
    // Copy waits in the bottom edge, as on tables: a reveal on a card's top row stays shown after the pointer leaves.
    // A card's rows sit in separate row Boxes, so the card is a hover scope named by its Copy key, not a keyed Box.
    const bottom = (k: string, text: string) =>
      line(edge, '╰', '─╯', null, (
        <Box {...(copied.has(k) ? { display: 'flex' } : { display: 'none', hover: { display: 'flex', scope: k } })}>
          <Text>{' '}</Text>
          {copyButton(k, text)}
          <Text>{' '}</Text>
        </Box>
      ))
    const out: any[] = []
    hunks.forEach((hunk, hi) => {
      const [wl, wr] = pairWidths(room)
      // A line that wraps in its side card stacks at full width, when it fits there.
      const layout = layoutOf(hunk, columns, [wl - 4, wr - 4], room - 4)
      const key = (s: string) => `copy:${block}:${hi}:${s}`
      const before = hunk.rows.flatMap(r => (r.left ? [plain(r.left)] : [])).join('\n')
      const after = hunk.rows.flatMap(r => (r.right ? [plain(r.right)] : [])).join('\n')
      const lines: any[] = hunk.label ? [<Text color={MUTED} wrap="truncate-end">{tabs(hunk.label)}</Text>] : []
      const col = (width: number, node: any, scope: string) => <Box flexDirection="column" width={width} hover={{ scope }}>{node}</Box>
      if (layout === 'pair') {
        const gap = (arrow: boolean) => <Box width={3}><Text color="promptBorder">{arrow ? ' → ' : '   '}</Text></Box>
        const both = (l: any, r: any, arrow: boolean) => <Box>{col(wl, l, key('l'))}{gap(arrow)}{col(wr, r, key('r'))}</Box>
        lines.push(both(top('Before'), top('After'), false))
        const body: [any, any][] = []
        for (const r of hunk.rows) {
          const [lc, rc] = [cut(r.left ?? [], 'diffRemovedWord', wl), cut(r.right ?? [], 'diffAddedWord', wr)]
          const [l, rt] = [draw(lc), draw(rc)]
          // The shorter side pads with blank rows, so the next line starts level on both cards.
          for (let n = 0; n < Math.max(l.length, rt.length); n++)
            body.push([side(edge, wl, l[n] ?? <Text>{' '}</Text>, 'l'), side(edge, wr, rt[n] ?? <Text>{' '}</Text>, 'r')])
        }
        // One arrow per pair, on its middle row, so it stays put however the lines wrap.
        const mid = Math.floor((body.length - 1) / 2)
        body.forEach(([l, rt], n) => lines.push(both(l, rt, n === mid)))
        lines.push(both(bottom(key('l'), before), bottom(key('r'), after), false))
      } else {
        const card = (s: 'l' | 'r') => {
          const k = key(s)
          lines.push(col(room, top(s === 'l' ? 'Before' : 'After'), k))
          for (const r of hunk.rows) {
            const list = s === 'l' ? r.left : r.right
            if (list) for (const row of draw(cut(list, s === 'l' ? 'diffRemovedWord' : 'diffAddedWord', room))) lines.push(col(room, side(edge, room, row, 'l'), k))
          }
          lines.push(col(room, bottom(k, s === 'l' ? before : after), k))
        }
        if (layout !== 'after') card('l')
        if (layout === 'stack')
          lines.push(<Box width={room}><Text>{' '.repeat(Math.floor((room - 1) / 2))}</Text><Text color={edge}>↓</Text></Box>)
        if (layout !== 'before') card('r')
      }
      lines.forEach((node, n) => {
        const first = bullet && hi === 0 && n === 0
        out.push(
          <Box marginTop={n === 0 ? 1 : undefined} marginLeft={first ? undefined : indent}>
            {first ? <Text color="text">● </Text> : null}
            {node}
          </Box>,
        )
      })
    })
    return out
  }
  // A group line: a blank row, then a full-width line in promptBorder; the part after it brings the blank row under it.
  // A TL;DR's line keeps 2 blank rows under it.
  const groupLine = (tldr = false) => <Box marginTop={1} marginBottom={tldr ? 1 : 0}>{headLine(elements, indent, 'promptBorder')}</Box>
  // A line drawn before a part stands in for the 2 blank rows of a `##` heading or a label line.
  const lined = (k: number) => lineAt(parts, k, !!opts.afterLine)
  let skip = false
  for (const [i, p] of parts.entries()) {
    if (fold && 'head' in p) {
      // Hooks beneath (panel's in-view tracking) still see the heading.
      await next({ ...e, props: { ...e.props, text: shown[i]!, isFirstOfReply: isFirst } })
      const n = headAt.indexOf(i)
      const id = `${fold.key}-s${n + 1}`
      skip = folded.has(id)
      const hidden = foldCount(bodyOf(fold.cut.sections[n]!.text), '', l => wrap(headingText(l), Math.max(columns - 2, 4)).length)
      const top = i > 0 && p.text.startsWith('## ') && !lined(i - 1) ? 2 : 1
      rows.push(foldHead(elements, { id, heading: p.text, isFolded: skip, hidden, cols: columns - 1, top, onPress: () => void pressFold($, id) }))
      isFirst = false
      continue
    }
    if (skip && i < original) continue
    // The part after a heading takes its line in its own blank row; a table keeps that row, so the line sits above it.
    const under = i > 0 && 'head' in parts[i - 1]! && drawsLine(p)
    if (under) rows.push(headLine(elements, indent))
    const lift = (row: any) => (under && !('table' in p) && !('text' in p && p.text.startsWith('|')) ? <Box marginTop={-1}>{row}</Box> : row)
    if ('rule' in p) {
      if (!drawsRule(p, parts[i + 1] ?? opts.after)) continue
      // A `---` break adds nothing at the start, the end, or right after a drawn line, which keeps its own blank rows.
      if (p.rule === '┈' && (i === 0 || !(parts[i + 1] ?? opts.after) || ('rule' in parts[i - 1]! && drawsRule(parts[i - 1]!, p)))) continue
      rows.push(
        p.rule === '━' ? (
          <Box paddingLeft={indent} marginTop={1}>
            <Text wrap="truncate">{p.rule.repeat(room)}</Text>
          </Box>
        ) : p.rule === '┈' ? (
          // A `---` break draws no line: its blank row and the next part's make 2.
          <Box height={1} />
        ) : groupLine(i > 0 && 'label' in parts[i - 1]! && parts[i - 1]!.label === 'tldr'),
      )
    } else if ('code' in p) {
      const { lang, body } = p.code
      const hunks = parseDiff(lang, body)
      if (hunks) {
        const drawn = diffRows(`${e.requestId}:${i}`, hunks, isFirst)
        rows.push(...(under ? [<Box marginTop={-1} flexDirection="column">{drawn}</Box>] : drawn))
        isFirst = false
        continue
      }
      const cmd = runText(lang, body)
      const block = `${e.requestId}:${i}`
      const ran = outputs.get(block)
      const shown = ran && !hidden.has(block)
      const output: Span[][] = shown ? [...(ran.more ? [[{ text: `… ${ran.more} earlier lines`, paint: {} }]] : []), ...ran.tail] : []
      const edge = cmd ? 'bashBorder' : 'promptBorder'
      const wide = (l: string) => cells(l) > room - 4
      const isWrapped = wrapped.has(block)
      const cutNow = cmd ? output.some(l => wide(text(l))) : body.split('\n').some(wide)
      const wrapKey = `wrap:${block}`
      const runLabel = live.has(block) ? '■ Stop' : armed.has(block) ? '▶ Run? click again' : ran ? '▶ Run again' : '▶ Run'
      const runColor = live.has(block) ? 'error' : armed.has(block) ? 'warning' : 'success'
      const copyKey = `copy:${block}`
      const outKey = `copyout:${block}`
      const run = cmd ? (
        <Button key={`run:${block}`} plain onPress={() => void press($, cmd, block).catch(() => undefined)}>
          <Text color={runColor}>{runLabel}</Text>
        </Button>
      ) : null
      const wrap = cutNow ? (
        <Button key={wrapKey} plain onPress={() => { isWrapped ? wrapped.delete(block) : wrapped.add(block); $.ui.invalidate('ui.render') }}>
          <Text color="text">{isWrapped ? '→ Unwrap' : '↩ Wrap'}</Text>
        </Button>
      ) : null
      // Hide and the output's Copy wait for the end: half an output is not worth taking.
      const hide = shown && !live.has(block) ? (
        <Button key={`hide:${block}`} plain onPress={() => { hidden.add(block); $.ui.invalidate('ui.render') }}>
          <Text color="error">{'✕ Hide'}</Text>
        </Button>
      ) : null
      // A section's bottom edge holds its buttons, as on tables and diff cards. Its Copy waits hidden until the section is hovered, first, so the buttons after it never move.
      const bar = (left: string, corner: string, label: any, k: string | null, copyText: string, ...after: any[]) => {
        const rest = after.filter(Boolean)
        return line(edge, left, rest.length ? ` ─${corner}` : `─${corner}`, label, (
          <Box>
            {k ? (
              <Box {...(copied.has(k) ? { display: 'flex' } : { display: 'none', hover: { display: 'flex', scope: k } })}>
                <Text>{' '}</Text>
                {copyButton(k, copyText)}
                {rest.length ? <Text color={edge}>{' │'}</Text> : <Text>{' '}</Text>}
              </Box>
            ) : null}
            {rest.map((b, n) => <Box>{n ? <Text color={edge}>{' │'}</Text> : null}<Text>{' '}</Text>{b}</Box>)}
          </Box>
        ))
      }
      const card = (
        <Box flexDirection="column" width={room}>
          <Box flexDirection="column" hover={{ scope: copyKey }}>
            {line(edge, lang ? '╭─ ' : '╭─', '─╮', lang ? <Box><Text color="subtle">{lang}</Text><Text>{' '}</Text></Box> : null, null)}
            {(cmd || isWrapped ? body.split('\n').flatMap(l => cutSpans([{ text: l, paint: {} }], room - 4)) : body.split('\n').map(l => [{ text: l, paint: {} }])).map((r, n) =>
              side(
                edge,
                room,
                r.some(s => s.href) ? (
                  // Link takes inline children only, so a row with a split URL drops Code's syntax colour.
                  <Text color="text" wrap="truncate-end">{r.map(s => (s.href ? <Link href={s.href}>{s.text}</Link> : s.text))}</Text>
                ) : (
                  <Code source={r.map(s => s.text).join('') || ' '} language={lang || undefined} wrap="truncate-end" />
                ),
                `c${n}`,
              ),
            )}
            {shown
              ? bar('├─ ', '┤', <Box><Text color="subtle">{ran.end ? `output · ${ran.end}` : 'output'}</Text><Text>{' '}</Text></Box>, copyKey, body, run)
              : bar('╰', '╯', null, copyKey, body, run, wrap)}
          </Box>
          {shown ? (
            <Box flexDirection="column" hover={{ scope: outKey }}>
              {(cmd && isWrapped ? output.flatMap(l => cutSpans(l, room - 4, SHOWN)) : output).map((l, n) =>
                side(edge, room, <Text wrap="truncate-end">{l.length ? l.map(s => { const t = Object.keys(s.paint).length ? <Text {...s.paint}>{s.text}</Text> : s.text; return s.href ? <Link href={s.href}>{t}</Link> : t }) : ' '}</Text>, `o${n}`),
              )}
              {bar('╰', '╯', null, live.has(block) ? null : outKey, ran.text, hide, wrap)}
            </Box>
          ) : null}
        </Box>
      )
      // A reply that opens with a block carries its bullet on the card, not on the next text.
      rows.push(isFirst ? <Box marginTop={1}><Text color="text">● </Text>{card}</Box> : lift(<Box marginLeft={indent} marginTop={1}>{card}</Box>))
      isFirst = false
    } else if ('table' in p) {
      const { grid, asGrid } = tableGrid(glued(shown[i]!), room)
      // A body row is the run of rows up to and through the blank row after it; the first also takes the header and rule.
      const rowsAt = [asGrid ? grid.findIndex(isRule) + 1 : 0]
      grid.forEach((r, n) => { if (n >= rowsAt[0]! && 'line' in r && r.line === 'row' && n + 1 < grid.length) rowsAt.push(n + 1) })
      // The body row a grid line belongs to, the same in the grid, the stacked and a split table; the header is -1.
      const bodyRow = (n: number) => rowsAt.filter(at => at <= n).length - 1
      const slice = i === parts.findIndex(x => 'table' in x) ? opts.body : undefined
      const lo = !slice || slice.from === 0 ? 0 : rowsAt[slice.from] ?? grid.length
      const hi = slice ? rowsAt[slice.to + 1] ?? grid.length : grid.length
      const gridWidth = Math.max(0, ...grid.map(r => ('spans' in r ? r.spans.reduce((n, s) => n + widthOf(s.text), 0) : 0)))
      const copyKey = `copy:table:${e.requestId}:${i}`
      const chunk = found[i]
      const lead = <Text>{'  '}</Text>
      const edge = (text: string, color: string) => <Text color={color}>{text}</Text>
      // A line inset 1 cell: the header line in promptBorder, the others in DIVIDER.
      const divider = (key?: string, color = DIVIDER) => <Box key={key} paddingLeft={1}>{edge('─'.repeat(gridWidth + 2), color)}</Box>
      // Copy sits in the bottom line: a reveal on the table's top row stays shown after the pointer leaves (tmux, 2.1.341).
      // `─ ✓ Copied ─` takes 12 cells and the fill 1 more, so a line under 13 cells gets no Copy.
      const bottom = gridWidth + 2 >= 13 ? (
        <Box paddingLeft={1}>
          <Box width={1} flexGrow={1} height={1} overflow="hidden">
            {edge('─'.repeat(gridWidth + 2), DIVIDER)}
          </Box>
          <Box {...(copied.has(copyKey) ? { display: 'flex' } : { display: 'none', hover: { display: 'flex' } })}>
            <Text>{' '}</Text>
            {copyButton(copyKey, padTable(alignNumeric(p.table)))}
            <Text>{' '}</Text>
          </Box>
          {edge('─', DIVIDER)}
        </Box>
      ) : divider()
      // The terminal ignores mono, and Claude Code 2.1.326 refuses it there. Both forms keep a blank row above, as code cards do.
      // Under a card or a table, 2: one row leaves their bottom edge looking like part of this table.
      const prev = parts[i - 1]
      const lines = (
        grid.map((r, n) => {
          if (!('spans' in r) || n < lo || n >= hi) return null
          if (asGrid && isRule(r)) return divider(`rule:${e.requestId}:${i}`, 'promptBorder')
          // The blank row `apart` leaves between body rows draws as a line.
          if (asGrid && n > 1 && r.spans.every(sp => !sp.code && !sp.text.trim())) return divider(`div:${e.requestId}:${i}:${n}`)
          // The stacked form's row line sits at the text, as wide as markdown.ts drew it.
          if (!asGrid && r.line === 'row') return <Text key={`div:${e.requestId}:${i}:${n}`}>{lead}{edge('─'.repeat(r.spans.reduce((w, sp) => w + sp.text.length, 0)), DIVIDER)}</Text>
          const pad = r.indent ? <Text>{' '.repeat(2 + r.indent)}</Text> : lead
          r = padFollow({ ...r, spans: r.spans.map(sp => ({ ...sp, text: sp.text.replace(/\u2420/g, ' ').replaceAll(PEEK_CELLS, '') })) }, chunk)
          const pressable = pressableRow(r, chunk)
          const lit = !!opts.lit && n >= rowsAt[0]!
          const piece = pieceOf(`${e.requestId}:${i}:${n}`, `${e.requestId}:${i}:r${bodyRow(n)}`, chunk, lit)
          // The engine refuses a Button inside a Text, so a row with a pressable span is a Box of pieces.
          return pressable || lit ? (
            <Box {...(lit ? { backgroundColor: REF, width: gridWidth + 2 } : {})}>
              {pad}
              {r.spans.map(piece)}
            </Box>
          ) : (
            <Text>
              {pad}
              {r.spans.map(piece)}
            </Text>
          )
        })
      )
      const tableBox = (
        <Box key={`table:${e.requestId}:${i}`} {...(e.surface === 'terminal' ? {} : { mono: true })} flexDirection="column" paddingTop={lo > 0 ? 0 : prev && ('code' in prev || 'table' in prev) ? 2 : 1} width={asGrid ? gridWidth + 3 : gridWidth + 4} {...(isFirst ? {} : { marginLeft: indent })}>
          {lines}
          {asGrid && hi === grid.length ? bottom : null}
        </Box>
      )
      // A reply that opens with a table carries its bullet beside it, so no row text paints over the rail at column 0.
      rows.push(isFirst ? <Box><Box marginTop={1}><Text color="text">● </Text></Box>{tableBox}</Box> : tableBox)
      isFirst = false
    } else if ('list' in p) {
      if (!opts.own) await next({ ...e, props: { ...e.props, text: shown[i]!, isFirstOfReply: isFirst } })
      const spans = [...(found[i] ?? [])]
      const column = (
        <Box flexDirection="column">
          {parseList(shown[i]!).map((item, k) => {
            const mine = spans.filter(([span]) => item.text.includes(span))
            const w = Math.max(room - item.textCol, 4)
            const at = new Map<string, { path: string; line?: number } | { press: () => RefPress | undefined }>(mine.map(([, l]) => [l.href, showAt(l)]))
            const base = mine.length ? linked(item.text, new Map(mine.map(([span, l]) => [span, l.href]))) : item.text
            const text = opts.refs ? linkRefs(base, ref => {
              const hit = opts.refs!(ref)
              if (!hit?.href || (at.size >= 256 && !at.has(hit.href))) return undefined
              at.set(hit.href, { press: hit.press })
              return hit.href
            }) : base
            return (
              <Box key={`li:${e.requestId}:${i}:${k}`} paddingLeft={item.col} marginTop={item.blank ? 1 : 0}>
                <Box width={item.textCol - item.col}>
                  <Text bold color="text">{item.marker}</Text>
                </Box>
                <Box width={w}>
                  {answered(item.text) || (opts.reach && folioBlock(item.text, w) && (mine.length > 0 || webIn(item.text, w))) ? (
                    <Box flexDirection="column">{piecesOf(item.text, w, `${e.requestId}:${i}:i${k}`, found[i])}</Box>
                  ) : (
                  <Markdown
                    key={`m:${e.requestId}:${i}:${k}`}
                    text={text}
                    pressableLinks={[...at.keys()].slice(0, 256)}
                    onLinkPress={async link => {
                      const target = at.get(link.href)
                      if (!target) return
                      if ('press' in target) {
                        const now = target.press()
                        if (now) await pressRef($, now.hit, now.view)
                      }
                      else await showInMargin($, target)
                    }}
                  />
                  )}
                </Box>
              </Box>
            )
          })}
        </Box>
      )
      rows.push(isFirst ? <Box marginTop={1}><Text color="text">● </Text>{column}</Box> : lift(<Box paddingLeft={indent} marginTop={p.tight ? 0 : 1}>{column}</Box>))
      isFirst = false
    } else {
      const label = 'label' in p ? p.label : undefined
      if (label) {
        const tldr = label === 'tldr'
        // Right under a prompt card, the card's time row takes the first of the 2 blank rows.
        const top = lined(i - 1) ? 1 : isFirst && opts.afterPrompt ? 3 : 2
        rows.push(labelLine(elements, tldr ? 'TL;DR' : 'Next', tldr ? '━' : '─', top, indent, isFirst))
        isFirst = false
      }
      // A TL;DR's text ends in a promptBorder group line, unless a drawn rule comes next and draws it; Next's ends in none.
      const closing = label === 'tldr' && !(parts[i + 1] && 'rule' in parts[i + 1]! && drawsRule(parts[i + 1]!, parts[i + 2] ?? opts.after))
      if (label && !shown[i]!.trim()) {
        if (closing) rows.push(groupLine(true))
        continue
      }
      const wide = 'head' in p && i > 0 && p.text.startsWith('## ') && !lined(i - 1)
      // Awaited on a linked chunk too: hooks beneath (panel's in-view tracking) still see it.
      let drawn = opts.own ? null : await next({ ...e, props: { ...e.props, text: shown[i]!, isFirstOfReply: isFirst } })
      // The engine draws a blank row above its text, and no line under a `#` or `##` heading, which mdRows adds.
      if (drawn?.type === 'engine') engineLines.set(drawn, 1 + mdRows(shown[i]!.replace(/^##? /gm, '### '), isFirst ? columns - 2 : columns - indent, {}, undefined, textCells).length)
      const chunk = found[i]
      const refHit = answered(shown[i])
      if (opts.own || chunk?.size || refHit || (opts.reach && (webIn(shown[i]!, columns) || shown[i]!.split(/\n[ \t]*\n/).some(b => lookBlock(b, columns))))) {
        // Drawn by the plugin, the block lacks the engine's blank row above and its bullet.
        const markdown = (md: string, key: string) => {
          const at = new Map<string, { path: string; line?: number } | { press: () => RefPress | undefined }>()
          const mine = [...(chunk ?? [])].filter(([span]) => md.includes(span))
          // The cap counts file links and refs together.
          for (const [, l] of mine) at.set(l.href, showAt(l))
          const base = mine.length ? linked(md, new Map(mine.map(([span, l]) => [span, l.href]))) : md
          const text = opts.refs ? linkRefs(base, ref => {
            const hit = opts.refs!(ref)
            if (!hit?.href || (at.size >= 256 && !at.has(hit.href))) return undefined
            at.set(hit.href, { press: hit.press })
            return hit.href
          }) : base
          return (
            <Markdown
              key={key}
              text={text}
              pressableLinks={[...at.keys()].slice(0, 256)}
              onLinkPress={async link => {
                const target = at.get(link.href)
                if (!target) return
                if ('press' in target) {
                  const now = target.press()
                  if (now) await pressRef($, now.hit, now.view)
                }
                else await showInMargin($, target)
              }}
            />
          )
        }
        // A plain paragraph with an answered ref, or with a link when reach is on, draws as folio rows; any other block stays on the engine's Markdown.
        const width = isFirst ? columns - 2 : columns - indent
        const blocks = shown[i]!.split(/\n[ \t]*\n/)
        const folio = blocks.map(b => (((refHit && answered(b)) || (opts.reach && (webIn(b, width) || [...(chunk ?? [])].some(([span]) => b.includes(span))))) && folioBlock(b, width)) || (opts.reach && lookBlock(b, width)))
        if ((opts.refs || opts.reach) && folio.some(Boolean)) {
          const segments: any[] = []
          let run: string[] = []
          const flush = () => {
            if (run.length) segments.push(markdown(run.join('\n\n'), capKey(`m:${e.requestId}:${i}:${segments.length}`)))
            run = []
          }
          blocks.forEach((b, bi) => {
            if (!folio[bi]) return void run.push(b)
            flush()
            segments.push(<Box key={capKey(`p:${e.requestId}:${i}:${bi}`)} flexDirection="column">{piecesOf(b, width, `${e.requestId}:${i}:b${bi}`, chunk, opts.reach)}</Box>)
          })
          flush()
          drawn = (
            <Box marginTop={1}>
              {isFirst ? <Text color="text">● </Text> : null}
              <Box flexDirection="column">
                {segments.map((seg, n) => <Box key={capKey(`s:${e.requestId}:${i}:${n}`)} marginTop={n ? 1 : 0}>{seg}</Box>)}
              </Box>
            </Box>
          )
        } else {
          drawn = (
            <Box marginTop={1}>
              {isFirst ? <Text color="text">● </Text> : null}
              {markdown(shown[i]!, `m:${e.requestId}:${i}`)}
            </Box>
          )
        }
      }
      // A `##` heading gets a second blank row over the one its part opens with.
      rows.push(isFirst ? (wide ? <Box marginTop={1}>{drawn}</Box> : drawn) : lift(<Box paddingLeft={indent} marginTop={wide ? 1 : undefined}>{drawn}</Box>))
      if (closing) rows.push(groupLine(true))
      isFirst = false
    }
  }

  return <Box flexDirection="column">{rows}</Box>
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await t.start(traceIo($))
    const { shared, hud } = (await readPalette($)).palette
    LIT = shared.lit
    FAINT = shared.faint
    MUTED = shared.muted
    CARD = shared.prompt
    REF = shared.ref
    FILE = shared.file
    WEB = shared.web
    MEMORY = shared.memory
    NOTE = shared.note
    SKILL = hud.skill
    HORN = hud.rampHot
    DIVIDER = shared.tableLine
    isConfigRead = true
    const read = await readFolioConfig($, e.cwd)
    if (applyConfig(read)) $.ui.invalidate('ui.render')
    root = read.top || e.cwd
    linksOf.clear()
    folders = undefined
    sectionTrees.clear()
    forgetLines()
    repo.clear()
    answers.clear()
    webOf.clear()
    expanded = false
    await $.command.register({ name: 'folio-quote', description: 'Quote the selected chat text into the prompt', immediate: true })
    await $.command.register({ name: 'folio-copy', description: 'Copy the selected chat text without the rail or card borders', immediate: true })
    if (await $.env.get('CLAUDZILLA_PROBE').catch(() => undefined)) await $.command.register({ name: 'folio-jump', description: 'Probe: jump to section n of the newest reply', immediate: true })
    // Keys come back in the order first set: the oldest sessions' sections go. A reload keeps its own, however old.
    const own = `sections:${await $.session.id().catch(() => '')}`
    const saved = (await $.store.keys().catch(() => [])).filter(key => key.startsWith('sections:') && key !== own)
    await Promise.all(saved.slice(0, -KEPT_SESSIONS).map(key => $.store.delete(key).catch(() => undefined)))
    return next(e)
  })

  on('command.run', { command: ['folio-quote'] }, async $ => {
    const picked = (await $.ui.selection())?.text ?? ''
    const { text: draft } = await $.prompt.read()
    const text = quoteFill(draft, picked)
    if (!text) $.ui.toast('folio: select chat text first')
    else if (!(await $.prompt.fill({ text, mode: 'append' })).isFilled) $.ui.toast('folio: could not fill the prompt')
    return {}
  })

  on('command.run', { command: ['folio-copy'] }, async $ => {
    const text = cleanSelection((await $.ui.selection())?.text ?? '')
    if (!text) $.ui.toast('folio: select chat text first')
    else {
      const done = await $.ui.copy({ text })
      $.ui.toast(done.isCopied ? 'folio: copied' : `folio: copy failed (${done.reason})`)
    }
    return {}
  })

  // A card scrolled out of view leaves Escape to the prompt, where it interrupts the turn.
  on('ui.key', { component: 'Prompt', key: 'escape' }, ($, e, next) => (card?.seen.size && closeCard($) ? {} : next(e)))

  // The engine asks for the card once more while /clear still has the old session id, then keeps that answer.
  on('classic.SessionStart', async ($, e, next) => {
    const out = await next(e)
    $.ui.invalidate('ui.render')
    return out
  })

  // First, so every later hook gets the framed reply, whether it streamed with marks or came back raw on a resume.
  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    if (e.props.isSummary) return next(e)
    const raw = String(e.props.text ?? '')
    if (!streamed.has(e.requestId)) {
      if (streamed.size > 500) streamed.clear()
      streamed.add(e.requestId)
      t.event('folio.stream', { message: e.requestId, live: running, marked: raw.split('\n').filter(l => l.endsWith('\u00a0')).length })
    }
    const plain = restore(raw)
    const text = e.surface === 'terminal' ? frame(plain, !!e.viewport?.isFullscreen) : plain
    return next(text === raw ? e : { ...e, props: { ...e.props, text } })
  })

  // What the start card adds to the engine's props, read once per session id: /clear starts a new one with no session.start.
  let started: Start = { version: '' }
  let readFor: string | undefined
  on('ui.render', { component: ['AssistantMessage', 'ToolGroup', 'ToolUse', 'ToolResult', 'UserMessage', 'Placed'] }, async ($, e, next) => {
    // /reload-plugins runs no session.start.
    if (!isConfigRead) {
      isConfigRead = true
      void $.session.root().then(root => readFolioConfig($, root)).then(read => { if (applyConfig(read)) $.ui.invalidate('ui.render') }, () => {})
    }
    const out = await next(e)
    if (!hideNow(e)) {
      if (!expanded && e.component !== 'ToolResult' && e.surface === 'terminal' && e.viewport?.isFullscreen && e.requestId !== 'placeholder' && (e.component !== 'Placed' || e.props.plugin === 'folio')) {
        const id = e.component === 'Placed' ? String(e.props.id) : e.requestId
        if (e.component === 'Placed') {
          const key = rowKey(id)
          if (!sectionIds.has(key)) sectionIds.set(key, new Set())
          sectionIds.get(key)!.add(id)
        }
        measure(e, id)
      }
      return out
    }
    // A folded turn keeps its last reply's TL;DR.
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const line = e.component === 'AssistantMessage' ? turnOfRow.get(e.requestId) : undefined
    const key = e.requestId.slice(0, ID_PREFIX)
    // A waiting turn's reply has its own entry but belongs to the follow-up's line.
    const isLast = !!line && scans.get(transcriptPath)?.turnOf.get(key) === line.slice(0, ID_PREFIX)
    const kept = isLast ? tldrOf(String((e.props as any).text ?? '')) : undefined
    if (!line || !kept) return <Box />
    const covered = promptHeight(turnCard.get(line) ?? '', e.viewport?.columns ?? 80)
    // `own` and `into` keep this draw out of what the open reply recorded.
    const drawn = await drawText($, e as any, kept, { first: false, indent: 2, own: true, refs: refsFor(key), reach: true, into: [], afterLine: true }, next as any)
    const frame = (under?: RenderElement[]) => (
      <Box flexDirection="column" overflow="hidden" hover={{ scope: `turn:${line.slice(0, ID_PREFIX)}` }}>
        <Box position="absolute" top={0} bottom={0} width={1} overflow="hidden"><Text color="promptBorder">{Array(200).fill('│').join('\n')}</Text></Box>
        {labelLine(ui as any, 'TL;DR', '━', covered ? 0 : 1, 2, false)}
        <Box marginTop={-1}>{drawn}</Box>
        <Box paddingLeft={2} height={1}><Box width={1} flexGrow={1} height={1} overflow="hidden"><Text color="promptBorder">{'━'.repeat(400)}</Text></Box></Box>
        {under}
      </Box>
    )
    const bare = frame()
    const under = card && cardSlice(cardIo($, e), e, bare, e.requestId, kept, 0, next.signal.aborted)
    const own = under ? frame(under) : bare
    if (!covered) return own
    return (
      <Box flexDirection="column" marginTop={-covered}>
        {Array.from({ length: covered }, () => <Text color="promptBorder">│</Text>)}
        {own}
      </Box>
    )
  })
  on('ui.render', { component: 'Welcome' }, async ($, e) => {
    const id = await $.session.id()
    if (readFor !== id) {
      readFor = id
      // Read here, not at session.start: the card can draw before that hook ends, and after /reload-plugins none runs.
      void $.session.root().then(root => readFolioConfig($, root)).then(c => readStart($, c.hideAsk)).then(read => {
        if (readFor !== id) return
        started = read
        t.event('folio.start', { version: read.version, ask: !!read.ask })
        $.ui.invalidate('ui.render')
      }, () => {})
    }
    const { Box, Text } = $.ui.resolve(e)
    const { version, model, plan, cwd, agent, isLive } = e.props
    // An empty folder is one the engine hides, so what was typed there stays hidden too.
    const ask = isLive && cwd ? started.ask : undefined
    // One line back on each side: 2 below covers the logo with a startup notice. Outside the fullscreen layout, moving up cuts the horns.
    const live = isLive && e.viewport?.isFullscreen
    // The face keeps its own colours in every theme, since it sits on the body, not on the terminal's background.
    const inks: Record<string, string> = { b: 'claude', d: 'promptBorder', h: HORN, k: '#0f1c28', w: '#ffffff' }
    return (
      <Box alignItems="center" marginTop={live ? -1 : 0} marginBottom={live ? -1 : 0}>
        <Box flexDirection="column" flexShrink={0} width={23}>
          {LOGO.flatMap((top, y) => (y % 2 ? [] : [
            <Text>{logoRuns(top, LOGO[y + 1]).map(r => <Text color={inks[r.ink]} backgroundColor={inks[r.back]}>{r.text}</Text>)}</Text>,
          ]))}
        </Box>
        <Box flexDirection="column" flexShrink={1}>
          <Text wrap="truncate-end">
            <Text color="claude" bold>claudzilla</Text>
            <Text color="inactive">{`${started.version && ` ${started.version}`} · `}</Text>
            <Text bold>Claude Code</Text>
            <Text color="inactive">{` ${version}`}</Text>
          </Text>
          <Text color="inactive" wrap="truncate-end">{[model.replace(/ with (\S+) effort$/, ' $1'), plan, agent].filter(Boolean).join(' · ')}</Text>
          {ask
            ? <Text wrap="truncate-end"><Text color="inactive">{`last here, ${ago(Date.now() - ask.at)}: `}</Text>{`"${ask.text}"`}</Text>
            : <Text color="inactive" wrap="truncate-end">{cwd}</Text>}
        </Box>
      </Box>
    )
  })

  // Prompts typed over a running turn, with the main requests sent before each: the engine draws each as a prompt row
  // before the turn's own rows, which must not take its section.
  const queued = new Map<string, number>()
  // A queued prompt is in the turn once a main request goes out after its submit; until then its row waits below the chat.
  let steps = 0
  // Each queued prompt whose chat row drew: that row, and the steps count at its submit.
  const delivered = new Map<string, { at: number; row: string }>()
  // Rows drawn as previews of a queued prompt, with the last row then: a turn aborted before any reply hands the prompt
  // to the next turn, whose chat row draws before the abort and the next step reach folio. Only the transcript holds it.
  // `next` is the first row drawn below it.
  const unsure = new Map<string, { text: string; at: number; last: string | undefined; next?: string }>()
  // Cards in `unsure` that already started looking for their transcript row on a timer.
  const rescans = new Set<string>()
  // Queued prompts whose submit hooks still run.
  const hooking = new Set<string>()
  let running = false
  // The run above a streaming reply, whose chat row draws later: until then a new call must not bring its work line back.
  let spoken: Run | undefined
  // A prompt sent while idle starts its own turn, whose first step can land before its row draws.
  let idle: string | undefined
  on('prompt.submit', async ($, e, next) => {
    if (e.turnId) {
      queued.set(e.text, steps)
      // Rows drawn just before their submit landed are previews too: the last row goes back past them.
      while (lastRow && waiting(lastRow)) lastRow = displaced.get(lastRow)
    } else {
      idle = e.text
      // Rows of old turns, drawn after a resume with no closing line yet, must not join this prompt's turn.
      if (!open?.live) open = undefined
    }
    t.turn()
    void t.flush(traceIo($))
    if (!e.turnId) return next(e)
    // The engine queues the prompt only once its submit hooks ran: until then a row with its text is a preview, or a chat
    // row only the transcript can confirm, and a request sent meanwhile went without it, so it waits from the count then.
    const at = steps
    hooking.add(e.text)
    let out: Awaited<ReturnType<typeof next>>
    try { out = await next(e) } finally { hooking.delete(e.text) }
    if (steps !== at && queued.get(e.text) === at) {
      queued.set(e.text, steps)
      for (const row of unsure.values()) if (row.text === e.text && row.at === at) row.at = steps
      const sent = delivered.get(e.text)
      if (sent?.at === at) sent.at = steps
    }
    return out
  })

  // The engine writes the turn line once Stop is done, so a section row still on its way would land below it.
  // shortcut: waits 1 s at most; raise it once a slower row shows up below the line.
  on('classic.Stop', async ($, e, next) => {
    const out = await next(e)
    const limit = new Promise<void>(done => { void $.clock.after(1000, () => done()) })
    // Stop can run before the reply's first draw, and a cut reply places its rows only from that draw.
    // shortcut: matches one whole block; a last message of several text blocks may wait the full second.
    const text = String((e as any).last_assistant_message ?? '').trim()
    const want = drawnHash(text)
    if (chatLive && cutSections(text) && !drawn.has(want)) await Promise.race([new Promise<void>(done => { drew = hash => { if (hash === want) done() } }), limit])
    drew = undefined
    // The reply's last table may still be growing until now; the turn is over, so it splits into rows.
    const key = [...replyText].find(([, blocks]) => [...blocks.values()].some(b => drawnHash(b.trim()) === want))?.[0] ?? [...refOrder].pop()
    const reply = key === undefined ? undefined : sectionRows.get(key)
    if (key !== undefined && reply?.cut && !reply.failed && !ended.has(key) && planRows(key, reply, true).length !== planRows(key, reply, false).length) {
      const done = new Promise<void>(resolve => ended.set(key, resolve))
      $.ui.invalidate('ui.render')
      await Promise.race([done, limit])
    }
    const last = [...sectionRows.values()].map(s => s.last)
    if (last.length) await Promise.race([Promise.all(last), limit])
    return out
  })

  on('turn.complete', async ($, e, next) => {
    // A cancelled prompt's card has no turn line coming, so the next prompt's card must not join it.
    if (e.agentId === undefined && e.isAborted && !pending && open?.card && !open.rows.length) open = undefined
    if (e.agentId === undefined) {
      queued.clear()
      delivered.clear()
      running = false
      if (current) $.ui.invalidate('ui.render')
      void $.clock.after(AUTO_FOLD_MS, () => autoFold(() => $.ui.invalidate('ui.render'), (ms, f) => void $.clock.after(ms, f), () => void closeCard($)))
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // A /clear or resume goes on under a new session id, which needs its own cols file.
    wroteColumns = ''
    transcriptPath = ''
    for (const rows of [queued, delivered, unsure, rescans, hooking, refOrder, replyText, ended, ownRows, rowHeights, drawnAt]) rows.clear()
    card = undefined
    running = false
    idle = undefined
    resumed = undefined
    turnAbove = undefined
    promptTurn = undefined
    // A line still waiting for its close would never close again on a resume, which keeps `closed`.
    closePending()
    open = undefined
    since = Date.now()
    newLine = undefined
    counted = undefined
    pending = undefined
    noteSince = false
    afterClose = undefined
    lateTail = false
    switching.length = 0
    current = undefined
    // A resume can keep the chat on screen with its row ids: those rows redraw only after the next prompt's card, so
    // placed again they would take its join. The rows of another chat place themselves as they draw.
    setRowsAside()
    leaving = e.sessionId
    if (e.reason !== 'resume') {
      for (const rows of [runs, done, placed, seen, agents, skills, spawned, bashEdits, scripts, lostWrites, openGroups, members, editOf, frames, tails, forked, late, prompts, promptBefore, framedAfter, promptImages, joinRow, promptReply, scans, queuedRows, displaced, rowBefore, callIds, seeking, replies, replyOf, breaks, turnLines, turnForks, continued, foldedTurns, foldedOnce, unfiled, turnOfRow, turnRows, turnCard, cardScreen, closed, followUps, waits, inView, hiddenOf, lastOf, sectionIds, aside, folded, drawn]) rows.clear()
      redrawAll = () => {}
      corners.clear()
      section = { open: false, n: 0 }
      lastRow = undefined
      prevRow = undefined
      lastSectioned = undefined
    }
    await t.flush(traceIo($))
    return next(e)
  })

  // A run of edits folds into its first row, as a big diff fills the chat. Off the fullscreen layout a printed row
  // cannot change, so each edit keeps its own.
  type Run = { order: string[]; isLive: boolean; frame?: Frame }
  // A new shell finish row as a member of its run; its id is `finish:` plus the row's request id.
  type FinishCall = ToolGroupCall & { finished: State; durationMs?: number }
  // Every folded row's run, by tool_use_id.
  const runs = new Map<string, Run>()
  // A row's place in its section, taken when it is first placed: whether a section is open, and which one. Kept for
  // fullscreen rows only; the normal view keeps its rows where they are.
  type Frame = { open: boolean; n: number }
  const frames = new Map<string, Frame>()
  let section: Frame = { open: false, n: 0 }
  // After a reload or resume folio holds no record of the rows above: a transcript with messages means a section was open.
  let resumed: Promise<boolean> | undefined
  const reopen = async (e: any, messages: () => Promise<unknown>) => {
    if (section.open || section.n || e.surface !== 'terminal' || !e.viewport?.isFullscreen) return
    const asked = resumed ??= Promise.resolve().then(messages).then(m => Array.isArray(m) && m.length > 0, () => false)
    // A session that ended while the call ran keeps its answer out of the next one.
    if (await asked && asked === resumed && !section.open && !section.n) section = { open: true, n: 0 }
  }
  let lastRow: string | undefined
  // Composer prompts, the row each folio row follows when that is a prompt, and the prompts a framed row follows: their card joins the rail.
  const prompts = new Map<string, string>()
  // Queued prompt rows: a later one takes the join over from them, never from the turn's own prompt.
  const queuedRows = new Set<string>()
  // The row each queued prompt row took the join over from: rows drawn while that prompt waits belong to it.
  const displaced = new Map<string, string | undefined>()
  // shortcut: a prompt pulled back into the composer counts as sent at the next request; needs a queue-removal event to drop it.
  const waiting = (id: string) => queuedRows.has(id) && queued.get(prompts.get(id)!) === steps && delivered.get(prompts.get(id)!)?.row !== id
  // The lowest card in `unsure`, while no row has drawn below it.
  const cardAbove = () => {
    const row = [...unsure.values()].at(-1)
    return row && row.last === lastRow ? row : undefined
  }
  // A row the transcript holds is the chat row: it takes the join. Its turn may have ended by now, so `queued` no longer
  // has its text.
  const confirm = (id: string) => {
    const row = unsure.get(id)
    if (!row) return
    const keys = [...unsure.keys()]
    const below = keys.slice(keys.indexOf(id) + 1)
    unsure.delete(id)
    const late = lastRow !== row.last
    joinNote('sent', id, { row: id, ...(late && { late: lastRow }) })
    if ((late && !row.next) || delivered.get(row.text)?.at === row.at) return
    delivered.set(row.text, { at: row.at, row: id })
    prompts.set(id, row.text)
    // A row of the same batch, such as a finish row, can draw below the card first: that row joins it, and leaves the
    // card it joined across this one.
    if (late) {
      const was = promptBefore.get(row.next!)
      if (was && joinRow.get(was) === row.next) { joinRow.delete(was); framedAfter.delete(was) }
      promptBefore.set(row.next!, id)
      redrawAll()
      return
    }
    queuedRows.add(id)
    displaced.set(id, lastRow)
    lastRow = id
    // Chat rows drawn below it in the same batch follow it, so the lowest one still takes the join.
    for (const k of below) { const r = unsure.get(k)!; if (r.last === row.last) r.last = id }
    // The chat row ends the run above it, as any row does: the calls after it are its own.
    current = undefined
  }
  const promptBefore = new Map<string, string>()
  // Only composer prompts expand images and attachments; plugin prompts may quote them.
  const promptImages = new Map<string, number>()
  const promptHeight = (id: string, columns: number) => {
    const images = promptImages.get(id)
    return images === undefined ? 0 : images + rowLines(scans.get(transcriptPath)?.rows.get(id.slice(0, ID_PREFIX)), columns)
  }
  const joinRow = new Map<string, string>()
  // Prompt id to the reply text drawn right after it.
  const promptReply = new Map<string, string>()
  // Placed AssistantMessage rows, and each reply's row count `of` by id and width.
  const replies = new Set<string>()
  const replyOf = new Map<string, number>()
  // By reply prefix; the end row is last, with no heading.
  type SectionRow = { id: string; heading?: string; body?: number; to?: number; room?: number; requestId?: string; text: string; held?: string; after?: string }
  type Sections = { rows: SectionRow[]; failed: boolean; last?: Promise<void>; preamble: string; cut?: SectionCut; blocked: boolean; room: number; split: boolean }
  const sectionRows = new Map<string, Sections>()
  // Section rows from before a resume: a /branch leaves them on screen, a /resume to another chat drops them.
  const aside = new Map<string, Sections>()
  setRowsAside = () => {
    if (aside.size > 500) aside.clear()
    for (const [key, s] of sectionRows) aside.set(key, s)
    sectionRows.clear()
    placeable.clear()
    kept = undefined
  }
  // Reply keys in first-draw order: a ref reaches back only to replies drawn before its own.
  const refOrder = new Set<string>()
  // A reply key to the resolver of its Stop wait: set once the turn ended, so its last table may split.
  const ended = new Map<string, () => void>()
  // Each reply's block texts by block id, so a table that never placed still counts; bounded and cleared like refOrder.
  const replyText = new Map<string, Map<string, string>>()
  // Every table of the reply in document order. `row` is the heading row of the section that holds it, only when that section placed; `rows[j]` is the placed row of body j, only for a split table.
  const replyTables = (key: string): (RefTable & { key: string; row?: string; rows?: (string | undefined)[] })[] => {
    const s = sectionRows.get(key)
    const sig = (t: RefTable) => `${t.name}\0${t.cells.join('\0')}`
    const placed: { sig: string; row: string; rows?: (string | undefined)[] }[] = []
    if (s && !s.failed) {
      for (const r of s.rows) {
        // A table, rest or end row has no heading of its own, and a ref table is named by its heading.
        const head = r.heading === undefined ? s.rows.find(x => x.id === sectionIdOf(r.id) && x.id !== r.id)?.heading : ''
        if (head === undefined) continue
        const row = r.body === undefined ? r.id : sectionIdOf(r.id)
        if (r.body === undefined) {
          for (const t of tablesOf(head ? `${head}\n\n${r.text}` : r.text)) placed.push({ sig: sig(t), row })
          continue
        }
        const first = tablesOf(`${head}\n\n${r.text}`)[0]
        if (r.body === 0 && first) placed.push({ sig: sig(first), row, rows: [] })
        const mine = placed[placed.length - 1]
        if (mine?.rows && mine.row === row) mine.rows[r.body] = r.id
      }
    }
    return [...(replyText.get(key)?.values() ?? [])].flatMap(tablesOf).map(t => {
      const i = placed.findIndex(p => p.sig === sig(t))
      const hit = i < 0 ? undefined : placed.splice(i, 1)[0]!
      return { ...t, key, row: hit?.row, rows: hit?.rows }
    })
  }
  const flashed: RefView['flashed'] = {}
  // The reply's own tables first, then earlier replies' newest first; none in the ctrl+o view or a failed reply.
  const refsFor = (key: string): RefResolver | undefined => {
    if (expanded || sectionRows.get(key)?.failed) return undefined
    const resolve = (ref: Ref, search: ReturnType<typeof replyTables>[]) => {
      const hit = resolveRef(ref, search)
      if (!hit) return undefined
      const peek = hit.key !== key
      // A range such as `Fixes 1–3` lights every row it names; the press jumps to its first.
      const [lo, hi] = [Number(ref.cell), Number(ref.to ?? ref.cell)].sort((a, b) => a - b)
      const js = ref.to ? hit.cells.flatMap((c, i) => (Number(c) >= lo! && Number(c) <= hi! ? [i] : [])) : [hit.cells.indexOf(ref.cell)]
      // The earlier reply's prompt time: its turn line, the turn's card, the card's sent time.
      const card = turnCard.get(turnOfRow.get(hit.key) ?? '')
      const at = peek && card ? scans.get(transcriptPath)?.times.get(card.slice(0, ID_PREFIX)) : undefined
      if (!hit.row) return peek ? { href: '', hit: undefined, view: undefined, peek, table: hit, js, at } : undefined
      const exact = hit.rows?.[hit.cells.indexOf(ref.cell)]
      const row = exact ?? hit.row
      const rows = ref.to ? js.flatMap(i => (hit.rows?.[i] ? [hit.rows[i]!] : [])) : []
      const view: RefView = {
        folded, foldedTurns, flashed,
        turnOf: r => turnOfRow.get(rowKey(r)),
        requestOf: r => sectionRows.get(hit.key)?.rows.find(x => x.id === r)?.requestId,
        shows: r => inView.has(r),
      }
      return { href: `${REF_HREF}${row}#${encodeURIComponent(ref.text)}`, hit: { row, flash: !!exact, ...(rows.length > 1 ? { rows } : {}) }, view, peek, table: hit, js, at }
    }
    const tables = () => {
      const order = [...refOrder]
      const at = order.indexOf(key)
      return [key, ...(at < 0 ? [] : order.slice(0, at).reverse())].map(replyTables)
    }
    let search: ReturnType<typeof replyTables>[] | undefined
    const give = (ref: Ref, within: ReturnType<typeof replyTables>[]): RefFound | undefined => {
      const now = resolve(ref, within)
      return now && { href: now.href, peek: now.peek, table: now.table, js: now.js, at: now.at, fresh: () => give(ref, tables()), press: () => { const r = resolve(ref, tables()); return r?.hit && r.view ? { hit: r.hit, view: r.view } : undefined } }
    }
    return ref => give(ref, (search ??= tables()))
  }
  // The chat rows the open card may cover, in order.
  const cardRows = (c: OpenCard) => {
    if (foldedTurns.has(turnOfRow.get(c.row) ?? '')) return [c.row]
    const s = sectionRows.get(c.reply)
    const own = isBare(c.reply) ? undefined : ownRows.get(c.reply)
    const list = s && !s.failed && s.rows.length ? [...(own ? [own] : []), ...s.rows.map(r => r.id)] : []
    return list.includes(c.row) ? list : [c.row]
  }
  // One hover scope for every slice, so the jump shows with the pointer on any of them.
  const cardScope = (c: OpenCard) => capKey(`card:${c.key}`)
  const cardLines = (io: ReturnType<typeof cardIo>, c: OpenCard, { title, time, jump, body, width, cut }: ReturnType<typeof cardText>) => {
    const { Box, Text, Button } = io.el
    const edge = (text: string) => <Text color="promptBorder">{text}</Text>
    const spans = (line: CardSpans) => line.map(sp => (
      <Text {...(sp.muted ? { color: MUTED } : sp.code ? { color: 'permission' } : {})} bold={sp.bold} italic={sp.italic} strikethrough={sp.strike}>{sp.text}</Text>
    ))
    // No fill, so the terminal's own background shows: every cell needs a character to hide the text under it.
    const line = (...parts: any[]) => <Box width={width}>{parts}</Box>
    const button = (name: string, label: string, color: string | undefined, onPress: () => void) => {
      const key = capKey(`${name}:${c.key}`)
      const hover = { ...HOT, scope: key }
      return (
        <Button key={key} plain hover={hover} onPress={onPress}>
          <Text {...(color ? { color } : {})} hover={hover}>{label}</Text>
        </Button>
      )
    }
    const tail = time === undefined ? '' : ` · ${time}`
    const scope = cardScope(c)
    const fill = <Box width={1} flexGrow={1} height={1} overflow="hidden">{edge('─'.repeat(width))}</Box>
    // `✕` presses on 3 cells, so it takes the blank one on each side from its neighbours.
    return [
      line(
        edge('╭─ '),
        <Text>{spans(title)}{tail}</Text>,
        edge(' '),
        fill,
        ...(jump ? [
          <Box display="none" hover={{ display: 'flex', scope }}>
            {edge(' ')}
            {button('jump', '↑ Jump', 'text', () => { const now = c.hit.press(); if (now) io.jump(now) })}
            {edge(' │')}
          </Box>,
        ] : []),
        button('close', ' ✕ ', undefined, io.close),
        edge('╮'),
      ),
      ...body.map(l => line(edge('│ '), <Text>{spans(l)}{' '.repeat(Math.max(0, width - 4 - spanCells(l)))}</Text>, edge(' │'))),
      line(
        edge('╰─'),
        fill,
        ...(cut ? [
          <Box display="none" hover={{ display: 'flex', scope }}>
            {edge(' ')}
            {button('wrap', c.wrapped ? '→ Unwrap' : '↩ Wrap', 'text', () => { c.wrapped = !c.wrapped; io.redraw() })}
            {edge(' ')}
          </Box>,
        ] : []),
        edge('─╯'),
      ),
    ]
  }
  // The blank lines and card slice to draw under a row's `tree`; `margin`: the lines `onScreen.of` counts outside it.
  const cardSlice = (io: ReturnType<typeof cardIo>, e: any, tree: RenderElement, row: string, text: string, margin: number, aborted: boolean) => {
    const c = card
    if (!c || aborted || e.surface !== 'terminal' || !e.viewport?.isFullscreen || rowKey(row).slice(0, ID_PREFIX) !== c.reply) return undefined
    const columns: number = e.viewport.columns ?? 80
    const at = locate(tree, c.key, columns)
    if (row === c.row && at.line === undefined) {
      io.close()
      return undefined
    }
    // The counted height, too: a code card's Wrap, Run output and Hide change the tree but not the text.
    const id = `${at.height}:${text}`
    const size = `${row}:${columns}`
    const was = drawnAt.get(row)
    const shown = e.props.onScreen
    const of: number | undefined = shown && typeof shown === 'object' ? shown.of : undefined
    // A changed `of` holds the previous draw's growth; an unchanged one still holds what it held, so a repeat draw counts the same.
    const under = of === undefined || of === was?.of ? was?.under ?? 0 : was?.grow ?? 0
    // `of` says nothing after a new width or tree.
    const measured = of !== undefined && (was === undefined || was.at === `${columns}:${id}`) ? of - margin - under : undefined
    let changed = false
    const kept = rowHeights.get(size)
    const now = settle(at, measured)
    if (!now) {
      if (kept && kept.tree !== id) changed = rowHeights.delete(size)
    } else if (measured !== undefined || !kept?.measured || kept.tree !== id) {
      changed = kept?.n !== now.height
      if (rowHeights.size > 500) rowHeights.clear()
      rowHeights.set(size, { n: now.height, measured: measured !== undefined, tree: id })
    }
    const own = rowHeights.get(size)?.n
    if (row === c.row) {
      const line = settle(at, own)?.line
      if (line !== undefined && (c.line?.columns !== columns || c.line.n !== line || c.line.mid !== at.mid)) {
        c.line = { columns, n: line, mid: at.mid! }
        changed = true
      }
    }
    const rows = cardRows(c)
    const content = cardText(c.hit, c.hit.at === undefined ? undefined : stamp(c.hit.at), !!c.hit.href, columns, c.wrapped)
    const lay = c.line?.columns === columns ? layCard(rows.map(r => rowHeights.get(`${r}:${columns}`)?.n), rows.indexOf(c.row), c.line.n, content.body.length + 2, content.cutHeight) : undefined
    const slice = lay?.slices[rows.indexOf(row)]
    if (sliceShows(slice, shown, margin)) c.seen.add(row)
    else c.seen.delete(row)
    const grow = slice ? Math.max(0, slice.top + slice.count - own!) : 0
    // A new width or tree can leave `of` the same number with another growth in it, so the next draw takes the newest.
    drawnAt.set(row, { at: `${columns}:${id}`, grow, of: was && was.at !== `${columns}:${id}` ? undefined : of ?? was?.of, under })
    // Every stored value that changed asks for one more draw, and a second draw with the same inputs changes none.
    if (changed || (was !== undefined && was.at !== `${columns}:${id}`)) io.redraw()
    if (!slice) return undefined
    const { Box } = io.el
    const full = own! + grow
    // Centred on the ref, clear of the rail and the chat's right edge.
    const left = Math.max(4, Math.min(c.line!.mid - Math.floor(content.width / 2), columns - 2 - content.width))
    return [
      // No text: even a space would paint over the rail.
      ...(grow ? [<Box height={grow} />] : []),
      // The three vertical parts add up to 0, so a wrong height can only misplace a slice, never change the row's own.
      <Box flexDirection="column" hover={{ scope: cardScope(c) }} width={content.width} marginLeft={left} marginTop={slice.top - full} marginBottom={full - slice.top - slice.count}>
        {cardLines(io, c, content).slice(slice.from, slice.from + slice.count)}
      </Box>,
    ]
  }
  // Reply texts drawn, a Stop waiting for its reply's draw, and whether the chat draws live at all.
  const drawn = new Set<string>()
  let drew: ((hash: string) => void) | undefined
  let chatLive = false
  const placing: Placing = { busy: 0, recent: [], marked: '', marks: Promise.resolve() }
  // shortcut: one entry per reply until session.end, an LRU cap
  const placeable = new Map<string, boolean>()
  let lastSectioned: string | undefined
  // Probe only: no user command ships.
  on('command.run', { command: ['folio-jump'] }, async ($, e: any) => {
    if (lastSectioned) await jumpTo($, sectionRows.get(lastSectioned)?.rows, Number.parseInt(String(e.args ?? ''), 10))
    return {}
  })
  const wantsEnd = (c: SectionCut) => /^(\*\*Next:\*\*|Nothing pending\.)/m.test(c.end)
  const trimBlank = (t: string) => t.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '')
  // The rows a reply places, in order, with each one's text. Until the end row stands, the end lines stay in the last piece.
  // A blocked reply stops at its last placed row, which takes all the text after it.
  // A section keeps the room it first placed a row at, so a resize never recuts rows already placed.
  const roomOf = (key: string, s: Sections, n: number) => s.rows.find(r => r.room !== undefined && r.id.startsWith(`${key}-s${n + 1}`) && !/^\d/.test(r.id.slice(key.length + 2 + String(n + 1).length)))?.room ?? s.room
  function planRows(key: string, s: Sections, over: boolean): SectionRow[] {
    const cut = s.cut
    if (!cut) return []
    const placed = new Set(s.rows.map(r => r.id))
    const hasEnd = placed.has(`${key}-e`)
    type Entry = { row: SectionRow; section: number; end: number; last: number }
    const plan: Entry[] = []
    cut.sections.forEach((sec, n) => {
      const complete = n < cut.sections.length - 1 || !!cut.end || over
      const pieces: Cut[] = s.split ? cutTables(sec.text, roomOf(key, s, n), complete) : [{ text: sec.text, at: 0, end: sec.text.length }]
      let tables = 0
      let j = 0
      pieces.forEach((p, k) => {
        if ('table' in p) {
          if (p.body === 0) tables++
          const last = pieces.filter(x => 'table' in x && x.at === p.at).length - 1
          plan.push({ row: { id: `${key}-s${n + 1}t${++j}`, body: p.body, text: p.table }, section: n, end: p.end, last })
        } else plan.push({ row: { id: k === 0 ? `${key}-s${n + 1}` : `${key}-s${n + 1}r${tables}`, ...(k === 0 ? { heading: sec.heading } : {}), text: p.text }, section: n, end: p.end, last: 0 })
      })
    })
    const tail = plan[plan.length - 1]
    if (hasEnd || wantsEnd(cut)) plan.push({ row: { id: `${key}-e`, text: cut.end }, section: cut.sections.length, end: 0, last: 0 })
    const stop = plan.map(e => placed.has(e.row.id)).lastIndexOf(true)
    if (!s.blocked || stop < 0) {
      if (tail && !hasEnd && cut.end) {
        tail.row.text = `${tail.row.text}\n\n${cut.end}`
        tail.row.held = cut.end
      }
      return plan.map(e => e.row).filter(r => !hasEnd || placed.has(r.id))
    }
    const at = plan[stop]!
    const rows = plan.slice(0, stop + 1).map(e => e.row)
    if (at.row.id === `${key}-e`) return rows
    const rest = trimBlank(cut.sections[at.section]!.text.slice(at.end))
    at.row.text = [at.row.text, rest, ...cut.sections.slice(at.section + 1).map(x => x.text), cut.end].filter(Boolean).join('\n\n')
    at.row.held = cut.end || undefined
    at.row.after = cut.sections.slice(at.section + 1).map(x => x.text).join('\n') || undefined
    if (at.row.body !== undefined) at.row.to = at.last
    return rows
  }
  const fillSections = (key: string, s: Sections): boolean => {
    if (!s.cut) return false
    const plan = planRows(key, s, ended.has(key))
    let changed = false
    for (const r of s.rows) {
      const p = plan.find(x => x.id === r.id)
      if (!p) continue
      if (r.text !== p.text || r.to !== p.to) changed = true
      r.text = p.text
      r.held = p.held
      r.body = p.body
      r.to = p.to
    }
    if (s.rows.some(r => r.id === `${key}-e`) && !s.cut.end) noteSections(key, 'emptied', {})
    return changed
  }
  // Which row joins each prompt card to the rail, and the corner the card drew, so a card left unjoined can be traced back.
  const joinTraced = new Set<string>()
  const joinNote = (step: string, prompt: string, data: { row?: string; joinRow?: string } & Record<string, unknown>) => {
    const key = `${step}:${prompt}:${JSON.stringify(data)}`
    if (joinTraced.has(key)) return
    if (joinTraced.size > 500) joinTraced.clear()
    joinTraced.add(key)
    t.event('folio.join', { step, prompt, ...data })
  }
  const framedAfter = new Set<string>()
  const scans = new Map<string, Scan>()
  // Last known transcript path: the card draws with it at once, since a wait on the lookup blanks the row for a frame.
  let transcriptPath = ''
  // The row placed before each row, and each tool row's calls: the engine draws a call's hook message rows between the two.
  const rowBefore = new Map<string, string>()
  const callIds = new Map<string, string[]>()
  // Rows folio leaves as drawn, a command's output or another plugin's placed row: the row under one sits two blank lines down, off the rail.
  const breaks = new Set<string>()
  // Rows whose calls' transcript read is under way.
  const seeking = new Set<string>()
  let prevRow: string | undefined
  // The ctrl+o view is open: folio's section rows draw nothing there and the reply draws whole.
  let expanded = false
  // A reply cut into section rows with no text above its first heading.
  const isBare = (key: string) => {
    const s = sectionRows.get(key)
    return !!s && !s.failed && !expanded && !s.preamble && s.rows.length > 0
  }
  // The first row drawn after a reload or resume: nothing records the row above it, but the rail runs through the gap.
  let reopenedAt: string | undefined
  // The turn line drawn since the last placed row, and the turn lines a framed row hangs right below: their corner forks.
  let turnAbove: string | undefined
  const turnLines = new Set<string>()
  const turnForks = new Set<string>()
  // Turns whose finish row started a follow-up turn: its rail reaches up past the folded rows to the line.
  const continued = new Set<string>()
  const foldedTurns = new Set<string>()
  const quietCopy = new Set<string>()
  // Per closing line: the rows a fold hides (and by row id the line they belong to), its prompt card, and the agent follow-up turns, which have none.
  const turnOfRow = new Map<string, string>()
  const turnRows = new Map<string, string[]>()
  const turnCard = new Map<string, string>()
  const cardScreen = new Map<string, { first: number } | null>()
  const closed = new Set<string>()
  const followUps = new Set<string>()
  // Waiting lines with no other turn below: no Fold of their own, so the turn their finish row starts takes their rows and the line itself.
  const waits = new Set<string>()
  // Rows the engine last drew on screen: a ref press to one of them lights it without scrolling.
  const inView = new Set<string>()
  // Each row's own row count by id and width, and the section row ids seen per reply: a fold's count sums them.
  const hiddenOf = new Map<string, number>()
  // Each row's latest count at any width: a folded row never draws at a new width, so its count there falls back to this.
  const lastOf = new Map<string, number>()
  const sectionIds = new Map<string, Set<string>>()
  const measure = (e: any, id: string) => {
    const shown = e.props.onScreen
    if (shown && typeof shown === 'object') counted?.add(id)
    // Whole rows only: a row cut at the window edge still needs the scroll.
    if (shown && typeof shown === 'object' && shown.first === 0 && shown.last === shown.of - 1) {
      if (inView.size > 500) inView.clear()
      inView.add(id)
    } else inView.delete(id)
    const n = shown === undefined ? 0 : shown && typeof shown === 'object' ? shown.of : undefined
    const at = `${id}:${e.viewport.columns}`
    if (n !== undefined && hiddenOf.get(at) !== n) {
      // No cap: a row off screen never records again, and its turn's fold needs the count.
      hiddenOf.set(at, n)
      lastOf.set(id, n)
    }
  }
  const hiddenRows = (turn: string, columns: number): number | undefined => {
    let sum = 0
    const prefixes = new Set<string>()
    for (const row of turnRows.get(turn) ?? []) {
      const prefix = row.slice(0, ID_PREFIX)
      // A reply that drew whole again replaced its section rows.
      const sections = prefixes.has(prefix) || placeable.get(prefix) === false ? [] : [...(sectionIds.get(prefix) ?? [])]
      prefixes.add(prefix)
      for (const id of [row, ...sections]) {
        const n = hiddenOf.get(`${id}:${columns}`) ?? lastOf.get(id)
        if (n === undefined) return undefined
        sum += n
      }
    }
    return sum
  }
  // The turn taking rows now; after its line closes it, a finish row still joins it as a late row, until another row opens the next turn.
  let open: { rows: string[]; card?: string; followUp: boolean; live?: boolean } | undefined
  let afterClose: string | undefined
  let lateTail = false
  // The closing line drawn but not yet closed, and whether a finish row placed since: a burst of turns closes each at its own edge.
  let pending: { id: string; run: () => void } | undefined
  let noteSince = false
  const closePending = () => {
    const p = pending
    pending = undefined
    noteSince = false
    p?.run()
  }
  // Drawn rows not yet found in a finished turn of the transcript, with their keys there.
  const unfiled = new Map<string, { keys: string[]; isAsk: boolean }>()
  const endedAt = (line: string) => scans.get(transcriptPath)?.times.get(line.slice(0, ID_PREFIX)) ?? Infinity
  const endedBefore = (scan: Scan | undefined, key: string) => (scan?.times.get(scan.lineOf.get(key)?.slice(0, ID_PREFIX) ?? '') ?? Infinity) < since
  // The line of a turn that ended before a resume or a reload: its rows draw in any order, so the transcript says whose they are.
  const oldLine = (keys: string[]) => {
    const lineOf = scans.get(transcriptPath)?.lineOf
    const line = keys.map(k => lineOf?.get(k)).find(Boolean)
    return line && endedAt(line) < since ? line : undefined
  }
  const fileRow = (id: string, line: string, isAsk: boolean) => {
    const scan = scans.get(transcriptPath)!
    const prefix = id.slice(0, ID_PREFIX)
    const drop = (rows?: string[]) => { const i = rows?.indexOf(id) ?? -1; if (i >= 0) rows!.splice(i, 1) }
    drop(open?.rows)
    if (open?.card === id) {
      open.card = open.rows.find(row => unfiled.get(row)?.isAsk)
      open.rows = open.rows.filter(row => row !== open!.card)
    }
    if (open && !open.live && !open.card && !open.rows.length) open = undefined
    drop(turnRows.get(turnOfRow.get(id) ?? ''))
    if (isAsk) for (const [l, card] of turnCard) if (card === id) turnCard.delete(l)
    if (scan.waited.has(id)) {
      waits.add(id)
      turnRows.delete(id)
    }
    if (!turnRows.has(line)) turnRows.set(line, [])
    if (scan.followUps.has(line)) followUps.add(line); else followUps.delete(line)
    if (isAsk && scan.cardOf.get(line) === prefix) {
      turnCard.set(line, id)
      for (const k of [id, prefix]) turnOfRow.delete(k)
    } else {
      turnRows.get(line)!.push(id)
      for (const k of [id, prefix]) turnOfRow.set(k, line)
    }
  }
  const fileRows = (redraw: () => void) => {
    const lineOf = scans.get(transcriptPath)?.lineOf
    let isMoved = false
    for (const [id, { keys, isAsk }] of [...unfiled]) {
      const line = oldLine(keys)
      if (line) fileRow(id, line, isAsk)
      if (line || keys.some(k => lineOf?.has(k))) unfiled.delete(id)
      isMoved ||= !!line
    }
    // A finish row lands under the newest line, not the one scrolled into view last.
    if (afterClose && endedAt(afterClose) < since) for (const line of closed) if (endedAt(line) < since && endedAt(line) > endedAt(afterClose)) afterClose = line
    if (isMoved) redraw()
  }
  // Turns folded once, by hand or by age: one opened again stays open.
  const foldedOnce = new Set<string>()
  // A turn whose done time is older than this ended before a resume or a reload, and its rows may be another turn's.
  let since = Date.now()
  // The last closing line that drew for the first time, until a turn end takes it.
  let newLine: string | undefined
  // The rows on screen, while a turn end counts them.
  let counted: Set<string> | undefined
  // After a resume or a reload, the transcript says whether another turn started below a waiting line and left it alone.
  const isPassed = (id: string) => {
    if (endedAt(id) >= since) return false
    const { waited, turn } = scans.get(transcriptPath)!
    return !waited.has(id) && (turn.above?.line !== id || !!(turn.card || turn.replied))
  }
  const foldable = (id: string) => !waits.has(id) && (turnCard.has(id) || followUps.has(id)) && !!turnRows.get(id)?.length
  // The transcript knows a turn from before a resume or a reload that has not drawn since.
  const isOldTurn = (id: string) => {
    const scan = scans.get(transcriptPath)
    return endedAt(id) < since && !waits.has(id) && !!(scan?.cardOf.has(id) || scan?.followUps.has(id))
  }
  const hasCard = (id: string) => turnCard.has(id) || !!scans.get(transcriptPath)?.cardOf.has(id)
  // The width the newest closing line drew at.
  let chatColumns = 80
  const isShort = (id: string) => textRows(scans.get(transcriptPath)?.textWidths.get(id) ?? [], Math.max(chatColumns - 2, 1)) <= SHORT_TURN_ROWS
  const foldTurn = (id: string, shut: () => void) => {
    foldedTurns.add(id)
    foldedOnce.add(id)
    // The fold hook still draws the rows under it, so the holder's ref never goes missing.
    if (card && turnOfRow.get(rowKey(card.row)) === id) shut()
  }
  const autoFold = (redraw: () => void, after: (ms: number, f: () => void) => void, shut: () => void) => {
    const line = newLine
    newLine = undefined
    if (!line || !foldAfterTurns || counted) return
    // Counted from a fresh redraw: a row that leaves the screen in a jump never says so.
    const shown = counted = new Set<string>()
    redraw()
    after(COUNT_MS, () => {
      if (counted !== shown) return
      counted = undefined
      if (!shown.has(line)) return
      // The transcript can name a turn of this session whose line has not drawn yet.
      const turns = [...new Set([...turnRows.keys(), ...scans.get(transcriptPath)?.lineOf.values() ?? []])].filter(id => isOldTurn(id) || closed.has(id) && endedAt(id) < Infinity && !waits.has(id)).sort((a, b) => endedAt(a) - endedAt(b))
      const edge = turns.filter(id => hasCard(id) && (foldable(id) || isOldTurn(id))).at(-foldAfterTurns)
      if (!edge || turns.at(-1) !== line) return
      const isOn = (id: string) => [id, turnCard.get(id) ?? '', ...(turnRows.get(id) ?? []).flatMap(row => [row, ...sectionIds.get(row.slice(0, ID_PREFIX)) ?? []])].some(row => shown.has(row))
      const old = turns.slice(0, turns.indexOf(edge)).filter(id => (foldable(id) || isOldTurn(id)) && !foldedOnce.has(id) && !isShort(id) && !isOn(id))
      for (const id of old) foldTurn(id, shut)
      if (old.length) redraw()
    })
  }
  // A prompt sent mid-turn and a finish row fold with their turn; a bash or plugin message stays.
  const isCommand = (e: any) => e.component === 'UserMessage' && /^\/[\w:-]+(\s|$)/.test(e.props.text ?? '')
  const isTurnMessage = (e: any) => e.component !== 'UserMessage' || !isCommand(e) && (e.props.origin?.kind === 'composer' || e.props.origin?.kind === 'task-notification')
  const hideNow = (e: any) => {
    if (!foldedTurns.size || e.surface !== 'terminal' || !e.viewport?.isFullscreen || expanded || e.requestId === 'placeholder' || !isTurnMessage(e)) return false
    let line: string | undefined
    if (e.component === 'Placed') {
      if (e.props.plugin !== 'folio') return false
      line = turnOfRow.get(rowKey(String(e.props.id)))
    } else if (e.component === 'ToolResult') {
      const row = [...callIds].find(([, ids]) => ids.includes(e.props.tool_use_id))?.[0]
      line = row ? turnOfRow.get(row) : undefined
    } else line = turnOfRow.get(e.requestId)
    return !!line && foldedTurns.has(line)
  }
  // The last prompt row and the turn line it took, for a prompt cancelled with Esc before any row drew below it.
  let promptTurn: [row: string, turn: string] | undefined
  let redrawAll = () => {}
  const frameOf = (id: string) => frames.get(id) ?? runs.get(id)?.frame
  // Each member's latest props, by tool_use_id, and the row that draws it: the fold's calls come from here.
  const members = new Map<string, { requestId: string; call: ToolGroupCall }>()
  // Edit and Write records, apart from bashEdits so the Bash-write branch never sees them.
  const editOf = new Map<string, BashEdit[]>()
  const done = new Map<string, { file: string; diff?: string; summary: NonNullable<ReturnType<typeof editSummary>> }>()
  const placed = new Set<string>()
  let current: Run | undefined
  // Calls folio saw start in this process: a new finish row joins only a run holding one.
  const seen = new Set<string>()
  const markSeen = (id: string) => {
    if (seen.size > 500) seen.clear()
    seen.add(id)
  }
  const holdsLive = (run: Run) => run.order.some(id => seen.has(id))
  let shownView: string | undefined
  // Rows placed in the last SWITCH_MS, by the view folio held then: a switch's band settles them as the new view's.
  const switching: { took?: string; finish: boolean; inAgent: boolean }[] = []
  // A row takes the turn line's mark only in the main view: an agent's view is another transcript.
  const takeTurn = (finish: boolean, after: (ms: number, f: () => void) => void) => {
    const inAgent = shownView !== undefined
    // Esc takes a cancelled prompt's row off the screen with no signal for the row: with no turn running, a finish row right below it hangs under the turn line it took.
    const took = inAgent ? undefined : turnAbove ?? (finish && !running && promptTurn && promptTurn[0] === lastRow ? promptTurn[1] : undefined)
    if (!inAgent) turnAbove = undefined
    const row = { took, finish, inAgent }
    switching.push(row)
    after(SWITCH_MS, () => { const i = switching.indexOf(row); if (i >= 0) switching.splice(i, 1) })
    return took
  }
  // Running rows drawn since the last blink: one timer for all, which stops once a blink finds none.
  const blinking = new Set<string>()
  let blink: Timer | undefined
  let isLit = true
  const toggleBlink = (redraw: () => void) => {
    if (!blinking.size) {
      blink?.cancel()
      blink = undefined
      isLit = true
      return
    }
    blinking.clear()
    isLit = !isLit
    redraw()
  }
  // Agent calls by tool_use_id: a finish notification names the call, or only the agent id after the first. Model and effort as the spawn and the
  // agent's own requests report them, which an agent definition or a fork may set apart from the call's input.
  type AgentRow = { description?: string; model?: string; effort?: string; name?: string; type?: string }
  const agents = new Map<string, AgentRow>()
  // Agent calls' tool_use_id by agentId, which their requests and later notifications carry.
  const spawned = new Map<string, string>()
  // Agent ids already looked up in the agent list: a miss is not asked again.
  const asked = new Set<string>()
  // Background Skill calls' skill by tool_use_id, for its finish notification.
  const skills = new Map<string, string>()
  // Bash commands' first line by tool_use_id, for a background command's finish notification.
  const shells = new Map<string, string>()
  // Files each Bash call changed, by tool_use_id.
  type BashEdit = { file: string; add: number; del: number; isNew: boolean; diff?: string }
  const bashEdits = new Map<string, BashEdit[]>()
  // Past 500 records all go, with their shell lines, so a dropped write draws as a lost one, not as a plain command.
  const dropEdits = () => {
    if (bashEdits.size <= 500) return
    for (const id of bashEdits.keys()) shells.delete(id)
    for (const s of [bashEdits, scripts]) s.clear()
  }
  // Bash writes drawn as a Ran row because folio holds no record of them, as after a reload.
  const lostWrites = new Set<string>()
  // Failed calls whose result row drew before the call row was placed, so with no frame for its rail.
  const unframed = new Set<string>()
  const openGroups = new Set<string>()
  const toggleGroup = (group: string) => { if (!openGroups.delete(group)) openGroups.add(group) }
  // A file's name from the session root, cut to a share of the chat, so a wide terminal shows more of a path.
  const namer = (cwd: string, columns = 80) => {
    const room = Math.max(NAME_FLOOR, Math.floor(columns * NAME_SHARE))
    return (file: string) => cutPath(cwd && file.startsWith(`${cwd}/`) ? file.slice(cwd.length + 1) : file, room)
  }
  type Piece = { text: string; color?: string; bold?: boolean }
  const namePieces = (path: string): Piece[] =>
    path.split(/(\/)/).filter(Boolean).map(text => (text === '/' ? { text, color: 'promptBorder' } : { text }))
  const plus = (add: number, isNew = false) => (add > 0 || isNew ? `+${add}` : '')
  const countPieces = (add: number, del: number, isNew = false): Piece[] => [
    { text: '  ' },
    ...(plus(add, isNew) ? [{ text: plus(add, isNew), color: 'success' }] : []),
    ...(del > 0 && plus(add, isNew) ? [{ text: ' ' }] : []),
    ...(del > 0 ? [{ text: `−${del}`, color: 'error' }] : []),
  ]
  const head = (mark: string, color: string, label: string): Piece[] => [{ text: mark, color }, { text: ' ' }, { text: label, bold: true }]
  // Plain text, not the fold's Client: nothing opens on a press, so nothing lights under the pointer.
  const textLine = ({ Text }: Elements['terminal'], dot: RenderNode, [label, arg, tail]: [string, string, RenderNode], tag = '', tone?: string) => (
    <Text wrap="truncate-end">
      {dot} <Text bold>{label}</Text>
      <Text color="promptBorder"> (</Text>{tone ? <Text color={tone}>{arg}</Text> : arg}<Text color="promptBorder">)</Text>
      {tag && <Text><Text color="promptBorder"> [</Text>{tag.split(' · ').flatMap((part, i) => [...(i ? [<Text color="promptBorder"> · </Text>] : []), <Text color="inactive">{part}</Text>])}<Text color="promptBorder">]</Text></Text>}
      {tail && '  '}{tail}
    </Text>
  )
  // A folio tool row sits 2 columns in: blank with no section open, else a rail of `lines` lines beside it and on the
  // gap line above. `margin` 0 joins the row to the one above; with `join` it still takes the prompt card's join.
  const framed = ({ Box, Text }: Elements['terminal'], frame: Frame | undefined, columns: number, content: RenderNode, lines = 1, margin = 1, prefix: RenderNode = '│ ', id?: string, join = !!margin) => {
    // Under a break row: two blank lines, as above a prompt, and no rail up into them.
    const parted = !!margin && !!id && breaks.has(rowBefore.get(id) ?? '')
    if (!frame) return <Box flexDirection="column" marginTop={parted ? 2 : margin}>{content}</Box>
    if (!frame.open) return <Box flexDirection="column" marginTop={parted ? 2 : margin} paddingLeft={2}>{content}</Box>
    const prompt = id && promptBefore.get(id)
    if (prompt && !framedAfter.has(prompt)) { framedAfter.add(prompt); redrawAll() }
    // The first row after an image or mention prompt reaches up over the engine's rows, each drawn at column 0-1.
    if (prompt && !joinRow.has(prompt)) joinRow.set(prompt, id)
    const joins = prompt && join && joinRow.get(prompt) === id
    const imgs = joins ? promptHeight(prompt, columns) : 0
    if (prompt) joinNote(joins ? 'join' : 'miss', prompt, joins ? { row: id, imgs } : { row: id, joinRow: joinRow.get(prompt), margin })
    return (
      <Box flexDirection="column" marginTop={imgs ? -imgs : parted ? 2 : undefined}>
        {!parted && Array.from({ length: imgs + margin }, () => <Text color="promptBorder">│</Text>)}
        <Box>
          <Box width={2}>{typeof prefix === 'string' ? <Text color="promptBorder">{[prefix, ...Array(lines - 1).fill('│ ')].join('\n')}</Text> : prefix}</Box>
          <Box flexDirection="column" flexGrow={1}>{content}</Box>
        </Box>
      </Box>
    )
  }
  // A block of one-line rows, each with a 2-column cell beside it; the cells stay as blank columns when no rail is open.
  const foldBlock = (elements: Elements['terminal'], frame: Frame | undefined, columns: number, lines: { content: RenderNode; cell: RenderNode }[], id: string) => {
    const { Box } = elements
    const contents = <Box flexDirection="column">{lines.map(l => l.content)}</Box>
    const cells = <Box flexDirection="column">{lines.map(l => l.cell)}</Box>
    if (frame?.open) return framed(elements, frame, columns, contents, lines.length, 1, cells, id)
    const parted = breaks.has(rowBefore.get(id) ?? '')
    return (
      <Box flexDirection="column" marginTop={parted ? 2 : 1}>
        <Box>
          <Box width={2}>{cells}</Box>
          <Box flexDirection="column" flexGrow={1}>{contents}</Box>
        </Box>
      </Box>
    )
  }
  // The engine's own row, the blank row it draws on top included, beside a rail as tall as its text wraps.
  // shortcut: the rail ends at 50 rows; raise it once a longer row shows up.
  const onRail = (elements: Elements['terminal'], id: string, columns: number, native: RenderNode, join = true) => {
    const { Box, Text } = elements
    const tall = <Box position="absolute" top={0} bottom={0} width={1} overflow="hidden"><Text color="promptBorder">{Array(50).fill('│').join('\n')}</Text></Box>
    return framed(elements, frameOf(id), columns, native, 1, 0, tall, id, join)
  }
  // Agent rows drawn as their section's last row, which turns into a fork once another folio row joins it.
  const corners = new Set<string>()
  // Agent rows with a reply right below them: the rail runs on through that reply's gap row, so they fork.
  const forked = new Set<string>()
  // The last folio row each section drew: a row is the section's corner while it holds this.
  const tails = new Map<number, string>()
  // Messages first drawn empty, with the section's last row then and the rows placed since: their text may come later.
  const late = new Map<string, { n: number; rows: string[]; before?: string; prev?: string }>()
  // A forked skill draws as an agent row, under its own glyph and name. With `open`, a press shows the agent's transcript.
  const agentRow = (elements: Elements['terminal'], id: string, columns: number, state: State, agent: AgentRow | undefined, desc: string, isBackground: boolean, ms?: number, skill?: string, open?: () => void) => {
    const { Box, Button, Text } = elements
    const color = stateColour(state)
    const isLive = state === 'running' || state === 'working' || state === 'remote'
    const frame = frameOf(id)
    const isLast = !!frame && tails.get(frame.n) === id && !forked.has(id)
    if (isLast && frame?.open) corners.add(id)
    else corners.delete(id)
    const model = /opus|sonnet|haiku|fable/.exec(agent?.model ?? '')?.[0]
    const effort = agent?.effort
    const at = skill?.indexOf(':') ?? -1
    const pieces: Piece[] = [
      { text: state === 'running' && !isLit ? ' ' : skill !== undefined ? '✦' : state === 'working' || state === 'remote' ? '◇' : '◆', color },
      { text: ' ' }, { text: state.padEnd(7), color }, { text: '  ' },
      ...(skill !== undefined
        ? [{ text: skill.slice(at + 1), color: SKILL, bold: true }, ...(at > 0 ? [{ text: ' (', color: 'promptBorder' }, { text: skill.slice(0, at) }, { text: ')', color: 'promptBorder' }] : [])]
        : [{ text: agent?.name || agentLabel(agent?.type), color: agentTone(agent ?? {}), bold: true }, { text: ' (', color: 'promptBorder' }, { text: desc }, { text: ')', color: 'promptBorder' }]),
      ...(isLive && (model || effort) ? [{ text: ' ' }, { text: 'as', color: FAINT }, ...(model ? [{ text: ' ' }, { text: model }] : []), ...(effort ? [{ text: ' ' }, { text: effort, color: FAINT }] : [])] : []),
      ...(ms !== undefined ? [{ text: ' ' }, { text: 'in', color: FAINT }, { text: ` ${durationText(ms)}` }] : []),
    ]
    // Each piece takes the accent under the pointer itself, as its colour beats the Button's: margin's PLAN press rows (`kit.tsx`).
    const row = <Text wrap="truncate-end">{pieces.map(({ text, color, bold }) => <Text color={color} bold={bold} hover={open && HOT}>{text}</Text>)}</Text>
    // A Button, not a Client: $.ui.view runs only from the person's own press, and a Client's post is code.
    // It inverts only its text under the pointer: padded to the rail's width, the whole row does, as margin's PLAN rows.
    const room = columns - (frame ? 2 : 0) - cells(pieces.map(p => p.text).join(''))
    const shown = open ? <Box key={`hov:${id}`} height={1} overflow="hidden"><Button key={`agent:${id}`} plain onPress={open}>{row}{room > 0 && <Text hover={HOT}>{' '.repeat(room)}</Text>}</Button></Box> : row
    return framed(elements, frame, columns, shown, 1, 1, `${isLast ? '╰' : '├'}${isBackground ? '┄' : '─'}`, id)
  }
  // A skill's name in the skill colour, its plugin in brackets.
  const skillLabel = ({ Text }: Elements['terminal'], skill: string) => {
    const at = skill.indexOf(':')
    const plugin = at < 0 ? '' : skill.slice(0, at)
    return (
      <Text>
        <Text bold color={SKILL}>{skill.slice(at + 1)}</Text>
        {plugin && <Text><Text color="promptBorder"> (</Text>{plugin}<Text color="promptBorder">)</Text></Text>}
      </Text>
    )
  }
  // A skill loaded into this thread: its ✦ sits on the rail itself.
  const skillNode = (elements: Elements['terminal'], id: string, columns: number, isLive: boolean, skill: string) => {
    const { Text } = elements
    const color = isLive ? 'claude' : 'success'
    const frame = frameOf(id)
    // Blinked off, the rail shows through, so it never breaks.
    const mark = isLive && !isLit ? <Text color="promptBorder">{frame?.open ? '│' : ' '}</Text> : <Text color={color}>✦</Text>
    const row = <Text><Text color={color}>{(isLive ? 'loading' : 'loaded').padEnd(7)}</Text>{'  '}{skillLabel(elements, skill)}</Text>
    return frame?.open ? framed(elements, frame, columns, <Text wrap="truncate-end">{row}</Text>, 1, 1, mark, id) : framed(elements, frame, columns, <Text wrap="truncate-end">{mark} {row}</Text>, 1, 1, undefined, id)
  }
  const textRow = (elements: Elements['terminal'], id: string, columns: number, dot: RenderNode, row: [string, string, RenderNode], tag?: string, tone?: string) =>
    framed(elements, frameOf(id), columns, textLine(elements, dot, row, tag, tone), 1, 1, undefined, id)
  // The call's main argument: its path, pattern, command or address.
  const mainArg = (input: unknown, root: string, columns?: number) => {
    const args = (input ?? {}) as Record<string, unknown>
    const key = ['file_path', 'pattern', 'path', 'command', 'url', 'query', 'task_id', 'to'].find(k => typeof args[k] === 'string')
    return !key ? '' : key === 'file_path' || key === 'path' ? namer(root, columns)(String(args[key])) : String(args[key]).split('\n')[0]!
  }
  // What a running call is doing, as its work line says it: a label and its argument, the argument dropped when the input lacks it.
  const WORK_KEY: Record<string, string> = { Edit: 'file_path', Write: 'file_path', WebFetch: 'url', WebSearch: 'query' }
  const workText = (tool: string, input: unknown, root: string, columns?: number): string => {
    const args = (input ?? {}) as Record<string, unknown>
    const join = (label: string, arg: string) => (arg ? `${label} ${arg}` : label)
    if (tool in WORK_KEY) {
      const has = typeof args[WORK_KEY[tool]!] === 'string'
      const [label, arg] = RUNNING[tool]!(has ? args : { [WORK_KEY[tool]!]: '' }, namer(root, columns))
      return join(label, has ? arg : '')
    }
    if (['Read', 'Grep', 'Glob', 'TaskStop', 'SendMessage'].includes(tool)) return join(kindOf(tool)[1], mainArg(input, root, columns))
    if (tool === 'Bash') return [args.description, args.command].map(t => (typeof t === 'string' ? t.trim().split('\n')[0]! : '')).find(Boolean) || 'Running'
    if (tool.startsWith('mcp__')) return `Calling ${tool.slice(tool.lastIndexOf('__') + 2)}`
    return kindOf(tool)[1]
  }
  const workCell = (Text: Elements['terminal']['Text']) => (isLit ? <Text color="claude">◼</Text> : <Text>{' '}</Text>)
  // A finished call that failed draws its own row; a failed write or a call in a fold draws elsewhere.
  const failedOf = (id: string, tool: string, output: unknown, isErrored?: boolean, isInterrupted?: boolean) =>
    isErrored && !isInterrupted && FOLDED.has(tool) && !bashEdits.get(id)?.length ? failure(output) : undefined
  // The calls a fold row shows: margin's intent and the hidden tools draw nothing.
  const shownCalls = (calls: ToolGroupCall[]) => calls.filter(c => c.tool !== INTENT_TOOL && !HIDDEN_TOOLS.has(c.tool))
  // A failed call's own row: its title, then its error under a branch.
  const failedRow = (elements: Elements['terminal'], id: string, call: ToolGroupCall, columns: number, root: string) => {
    const { Box, Text } = elements
    const fail = failure(call.output)!
    const room = Math.max(columns - 6, 1)
    // Wrapped here, not by the terminal, so a one-line dump stays 3 rows and the rail knows the count.
    const rows = fail.shown.flatMap(l => wrap(l, room))
    const more = fail.more + Math.max(rows.length - 3, 0)
    const shown = [...rows.slice(0, 3), ...(more ? [`… +${more} lines`] : [])]
    // The tail keeps its room: `● `, ` (`, `)` and `  failed`.
    const arg = clip(mainArg(call.input, root, columns), columns - 2 - 2 - call.tool.length - 3 - 8)
    return framed(elements, frameOf(id), columns, (
      <Box flexDirection="column">
        {textLine(elements, <Text color="error">●</Text>, [call.tool, arg, <Text color="error">failed</Text>])}
        <Box paddingLeft={2}>
          <Box width={2}><Text color="promptBorder">└</Text></Box>
          <Box flexDirection="column">{shown.map(l => <Text color="error" wrap="truncate-end">{l}</Text>)}</Box>
        </Box>
      </Box>
    ), 1 + shown.length, 1, undefined, id)
  }
  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    if (!result.deny && result.agentId && e.tool_use_id) {
      if (spawned.size > 500) spawned.clear()
      spawned.set(result.agentId, e.tool_use_id)
      agents.set(e.tool_use_id, { ...agents.get(e.tool_use_id), description: e.description, model: result.model, name: e.name, type: e.subagentType })
    }
    return result
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) { steps++; running = true; spoken = undefined; if (open) open.live = true }    const id = e.agentId && spawned.get(e.agentId)
    if (id && typeof e.effort === 'string') agents.set(id, { ...agents.get(id), effort: e.effort })
    if (e.agentId !== undefined) return yield* next(e)
    const stream = next(e)
    let said = ''
    for await (const chunk of stream) {
      if (chunk.kind === 'tool') said = ''
      // One line may be a status sentence before the next call; a line break means the reply.
      if (chunk.kind === 'text' && current && spoken !== current && (said += chunk.text).trim().includes('\n')) { spoken = current; $.ui.invalidate('ui.render') }
      yield chunk
    }
    return await stream.result
  })

  const tops = new Map<string, string>()
  // Bash calls whose writes git status found, as a script's: they keep their command, and show its output while their row is open.
  const scripts = new Set<string>()
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    // Here, not on the row: calls drawn in a group never draw a ToolUse row. Every call, because one past its timeout moves to the background.
    if (e.tool_use_id) {
      // Oldest out, so a long-running background command keeps its line.
      if (shells.size > 5000) shells.delete(shells.keys().next().value!)
      shells.set(e.tool_use_id, e.command.split('\n')[0]!)
      markSeen(e.tool_use_id)
    }
    if (!hideEditDiff) return next(e)
    const home = /^\s*cd\s+~/.test(e.command) ? await $.env.get('HOME').catch(() => undefined) : undefined
    const targets = writeTargets(e.command, home)
    const cwd = await $.session.cwd().catch(() => '')
    const read = (f: string) => $.fs.read(f).then(text => text as string, () => undefined)
    const git = (dir: string, ...args: string[]) => $.process.run(['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', dir, ...args], { timeoutMs: 5000 })
      .then(r => (r.exitCode === 0 ? r.stdout : undefined), () => undefined)
    // Dirty files by path, from git status, for commands whose writes the parse can't see.
    const dirty = async (top: string) => {
      const out = await git(top, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all')
      return out === undefined ? undefined : new Map(out.split('\0').filter(Boolean).map(r => [`${top}/${r.slice(3)}`, r.slice(0, 2)]))
    }
    const cd = leadDir(e.command, home)
    const dir = cd ? resolve(cwd, cd) : cwd
    // Only the session root's own repo: git status runs a repo's config (filters), and this runs before approval.
    const root = targets.length ? '' : await $.session.root().catch(() => '')
    const isTrusted = !!root && (dir === root || dir.startsWith(`${root}/`))
    if (isTrusted && !tops.has(root)) {
      const found = (await git(root, 'rev-parse', '--show-toplevel'))?.trim()
      // Not cached when missing, so a later `git init` counts.
      if (found) tops.set(root, found)
    }
    // A repo of its own between dir and the root, such as a clone, gets no snapshot.
    const nested = async () => {
      for (let d = dir; d !== root && d.startsWith(`${root}/`); d = d.slice(0, d.lastIndexOf('/'))) {
        if (await $.fs.stat(`${d}/.git`).then(() => true, () => false)) return true
      }
      return false
    }
    const top = isTrusted && tops.has(root) && !(await nested()) ? tops.get(root)! : ''
    const was = top ? await dirty(top) : undefined
    // shortcut: a tree with over 100 dirty files skips script writes, as reading each on every call costs too much; upgrade by hashing with git hash-object.
    if (!targets.length && (!was || was.size > 100)) return next(e)
    let files = targets.map(f => resolve(cwd, f))
    if (was) files = [...was.keys()]
    const before = await Promise.all(files.map(read))
    const ran = await next(e)
    // A failed command's writes still count: its row folds and draws `failed`.
    if (ran.deny) return ran
    if (was) {
      // shortcut: another session or a parallel Bash call writing at the same time counts as this call's write.
      const fresh = [...((await dirty(top)) ?? new Map<string, string>())].filter(([f]) => !was.has(f))
      if (fresh.length > 100) return ran
      files.push(...fresh.map(([f]) => f))
      before.push(...await Promise.all(fresh.map(([f, code]) => (code === '??' ? undefined : git(top, 'show', `HEAD:${f.slice(top.length + 1)}`)))))
    }
    const after = await Promise.all(files.map(read))
    // A NUL byte marks a binary file, which has no line diff to show.
    const found = files.flatMap((file, i) => after[i] === undefined || after[i] === before[i] || `${before[i] ?? ''}${after[i]}`.includes('\0')
      ? [] : [{ file, isNew: before[i] === undefined, ...diffCount(before[i], after[i]!) }])
    // An unparsed command that changed nothing is a plain command, not a write.
    if (was && !found.length) return ran
    // No parsed target exists, as with `sed -i ... $f`: the parse misread it, so the engine's bashEditDiff stays adoptable.
    if (!was && files.every((_, i) => before[i] === undefined && after[i] === undefined)) return ran
    // Cleared together: a script row without its edit record would draw nothing.
    dropEdits()
    if (was) scripts.add(e.tool_use_id)
    // A write that changed nothing still unfolds its group, so a rerun looks like the first run.
    bashEdits.set(e.tool_use_id, found)
    $.ui.invalidate('ui.render')
    return ran
  })

  // The other folded tools, for the seen-live signal; an mcp__ name has no matcher, so place() marks those when drawn live.
  for (const tool of ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'WebFetch', 'WebSearch', 'TaskStop', 'SendMessage']) {
    on('tool.call', { tool }, ($, e, next) => {
      if (e.tool_use_id) markSeen(e.tool_use_id)
      return next(e)
    })
  }

  // Takes the engine's bashEditDiff when folio recorded no file, as after a reload or a script's write beside a parsed
  // target that did not change. A record with files wins: the engine may name a file by another path, as through a
  // symlink. A command the parse sees no write in, or whose record missed its writes, is a script.
  const adopt = (id: string, output: unknown, command: string) => {
    type Hunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }
    const files = (output as { bashEditDiff?: { files?: { filePath: string; hunks: Hunk[] }[] } } | undefined)?.bashEditDiff?.files
    const known = bashEdits.get(id)
    if (!files?.length || known?.length) return false
    const count = (hunks: Hunk[], sign: string) => hunks.flatMap(h => h.lines).filter(line => line[0] === sign).length
    dropEdits()
    if (known || !writeTargets(command).length) scripts.add(id)
    // The engine writes a new file as one hunk with no old lines (@@ -1,0 +1,N @@); an existing file's hunk has context.
    bashEdits.set(id, files.map(({ filePath, hunks }) => ({ file: filePath, add: count(hunks, '+'), del: count(hunks, '-'),
      isNew: hunks.length === 1 && !hunks[0]!.oldLines, diff: diffText({ structuredPatch: hunks }) })))
    return true
  }

  // A group's header part per tool kind: done label, running label, noun counted.
  const GROUP_KINDS: Record<string, [string, string, string]> = {
    Read: ['Read', 'Reading', 'file'], Grep: ['Searched', 'Searching', 'pattern'], Glob: ['Searched', 'Searching', 'pattern'], Bash: ['Ran', 'Running', 'command'],
    Edit: ['Edited', 'Editing', 'file'], Write: ['Wrote', 'Writing', 'file'],
    WebFetch: ['Fetched', 'Fetching', 'page'], WebSearch: ['Searched', 'Searching', 'query'], TaskStop: ['Stopped', 'Stopping', 'task'],
    SendMessage: ['Sent', 'Sending', 'message'],
  }
  const kindOf = (tool: string) => GROUP_KINDS[tool] ?? (tool.startsWith('mcp__') ? ['Called', 'Calling', 'tool'] as const : [tool, tool, ''] as const)
  const isGoing = (c: ToolGroupCall) => c.isRunning && !c.isInterrupted && !c.isErrored
  // The run a row sits in, cut at each refused Edit or Write, whose native row keeps the user's own words; undefined for a cut row. Its owner draws the fold.
  const segmentOf = (id: string) => {
    let ids: string[] = []
    for (const x of runs.get(id)?.order ?? []) {
      const call = members.get(x)?.call
      if (!call) continue
      if (call.isErrored && call.tool in EDIT && !failure(call.output)) {
        if (ids.includes(id)) break
        ids = []
      } else ids.push(x)
    }
    return ids.includes(id) ? { ids, owner: ids[0]!, calls: ids.map(x => members.get(x)!.call) } : undefined
  }
  // Simple mode, between two calls: the segment holding the run's last call keeps that call's work line. Claude Code flags only
  // a live group, so the turn's own state covers a run of Edit rows.
  const isHeld = (ids: string[], isActive = false) => {
    const run = runs.get(ids[0]!)
    const last = run?.order.at(-1)
    return toolRows === 'simple' && !!last && !last.startsWith('finish:') && ids.includes(last)
      && (isActive || (running && run !== spoken && shownView === undefined && run === current && !oldLine(ids)))
  }
  // Stores a member's latest props; true for a new member or one whose state moved, which redraws the run's owner.
  const remember = (requestId: string, call: ToolGroupCall) => {
    const id = call.tool_use_id!
    const prev = members.get(id)?.call
    if (members.size > 500) members.clear()
    members.set(id, { requestId, call })
    const moved = prev ? !!prev.isRunning !== !!call.isRunning || !!prev.isErrored !== !!call.isErrored || !!prev.isInterrupted !== !!call.isInterrupted || (prev.output === undefined) !== (call.output === undefined)
      : (runs.get(id)?.order.length ?? 0) > 1
    return moved
  }
  // A group joins the run of its first call; a call the group gained since lands after the one before it.
  const growGroup = (calls: readonly ToolGroupCall[]) => {
    const run = runs.get(calls[0]!.tool_use_id!)
    if (!run) return
    calls.forEach((c, i) => {
      if (runs.has(c.tool_use_id!)) return
      const at = run.order.indexOf(calls[i - 1]!.tool_use_id!)
      if (at < 0) return
      run.order.splice(at + 1, 0, c.tool_use_id!)
      runs.set(c.tool_use_id!, run)
    })
  }
  // The group hook below drops what the shared row hook draws inside it, so a group's rail over stop hook rows goes on here, outside both.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const row = await next(e)
    const { lines, stop } = hookRowsAbove(e, (f, offset, length) => $.fs.read(f, { offset, length }) as Promise<string>, () => $.ui.invalidate('ui.render'), (ms, f) => void $.clock.after(ms, f))
    return lines ? reachOver($.ui.resolve(e), row, lines, stop) : row
  })
  // A group folds into a row of its own, like a run of edits; a click opens a tree of its calls.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    await reopen(e, () => $.session.messages({ last: 1 }))
    place(() => $.ui.invalidate('ui.render'), (ms, f) => void $.clock.after(ms, f), e)
    const native = await next(e)
    const { calls, isActive, isExpanded } = e.props
    // Off the fullscreen layout a printed row cannot change: a live header would stay Running.
    if (!hideEditDiff || e.surface !== 'terminal' || isExpanded || !e.viewport?.isFullscreen) return native
    const elements = $.ui.resolve(e)
    const columns = e.viewport.columns ?? 80
    // A group drawn before its first call holds only thinking: its native line sits on the rail and joins the card.
    // The engine draws a blank row above the line's text, so the rail runs 2 rows.
    if (!calls.length) return framed(elements, frameOf(e.requestId), columns, native, 2, 1, undefined, e.requestId)
    if (!('Client' in elements)) return native
    // Margin's intent and the hidden tools draw nothing, and place() leaves such a group out of every run.
    if (!shownCalls(calls).length) return <elements.Box />
    const root = await $.session.root().catch(() => '')
    const known = shownCalls(calls).filter(c => c.tool_use_id)
    // After a reload folio holds no record: the engine's diff gives the counts.
    for (const c of known) {
      if (c.tool === 'Bash' && !c.isRunning && !c.isInterrupted) adopt(c.tool_use_id!, c.output, String((c.input as { command?: unknown } | undefined)?.command ?? ''))
    }
    if (known.length && runs.has(known[0]!.tool_use_id!)) {
      growGroup(known)
      if (known.map(c => remember(e.requestId, c)).some(Boolean)) $.ui.invalidate('ui.render')
      for (const c of known) {
        const summary = c.tool in EDIT && !c.isRunning && !c.isInterrupted ? editSummary(c.tool, c.output, c.isErrored) : undefined
        if (!summary || editOf.has(c.tool_use_id!)) continue
        if (editOf.size > 500) editOf.clear()
        editOf.set(c.tool_use_id!, [{ file: String((c.input as { file_path?: string }).file_path), ...summary, diff: diffText(c.output) }])
      }
      const seg = segmentOf(known[0]!.tool_use_id!)
      if (seg) {
        if (seg.owner !== known[0]!.tool_use_id) return <elements.Box />
        const isLive = seg.calls.some(isGoing) || (toolRows === 'simple' ? isHeld(seg.ids, isActive) : isActive)
        if (isLive) {
          blinking.add(e.requestId)
          blink ??= $.clock.every(BLINK_MS, () => toggleBlink(() => $.ui.invalidate('ui.render')))
        }
        return foldCalls(elements, e.requestId, columns, root, seg.calls, isLive) ?? native
      }
    }
    const isLive = isActive || calls.some(isGoing)
    if (isLive) {
      blinking.add(e.requestId)
      blink ??= $.clock.every(BLINK_MS, () => toggleBlink(() => $.ui.invalidate('ui.render')))
    }
    return foldCalls(elements, e.requestId, columns, root, calls, isLive) ?? native
  })

  // Calls as one row whose press opens a tree of them. `title` stands in for the per-kind counts; `state` for the calls' worst.
  const foldCalls = (elements: Elements['terminal'], requestId: string, columns: number, root: string,
    all: readonly ToolGroupCall[], isLive: boolean, title?: Piece[], state?: State) => {
    // Margin's intent call draws nothing, so it counts for nothing; after a reload the engine groups it with the next call.
    const calls = shownCalls(all)
    const { Box, Text } = elements
    const Client = 'Client' in elements ? elements.Client : undefined
    if (!Client) return undefined
    const name = namer(root, columns)
    const going = (c: ToolGroupCall) => c.isRunning && !c.isInterrupted && !c.isErrored
    const simple = toolRows === 'simple'
    // In a live run a call with no output yet has not finished, started or not; between calls the last one stays the work shown.
    const isOpenCall = (c: ToolGroupCall) => going(c) || (isLive && c.output === undefined && !c.isErrored && !c.isInterrupted && !(c as Partial<FinishCall>).finished)
    // A call joins with an empty input while its input streams: it takes over the work line once it has something to name.
    const named = calls.filter(c => going(c) || !isOpenCall(c) || Object.keys(c.input ?? {}).length)
    const run = simple ? named.findLast(isOpenCall) ?? (isLive ? named.at(-1) : undefined) ?? calls.findLast(isOpenCall) : undefined
    const counted = simple ? calls.filter(c => c !== run && !isOpenCall(c)) : calls
    const changed = counted.flatMap(c => (c.tool_use_id && (bashEdits.get(c.tool_use_id) ?? editOf.get(c.tool_use_id) ?? [])) || [])
    const add = changed.reduce((sum, c) => sum + c.add, 0)
    const del = changed.reduce((sum, c) => sum + c.del, 0)
    const isOpen = openGroups.has(requestId)
    const kinds = new Map<string, { live: string; noun: string; n: number; going: boolean }>()
    for (const c of calls) {
      const [done, live, noun] = (c as Partial<FinishCall>).finished ? ['Finished', 'Finished', ''] as const : kindOf(c.tool)
      const kind = kinds.get(`${done}/${noun}`) ?? kinds.set(`${done}/${noun}`, { live, noun, n: 0, going: false }).get(`${done}/${noun}`)!
      kind.n++
      kind.going ||= going(c)
      // A Bash call's written files count beside its command.
      if (c.tool === 'Bash' && c.tool_use_id && bashEdits.get(c.tool_use_id)?.length && !kinds.has('Edited/file')) kinds.set('Edited/file', { live: 'Editing', noun: 'file', n: 0, going: false })
    }
    // Edited counts files: one file edited twice, or by Edit and a command, is one.
    const edited = kinds.get('Edited/file')
    if (edited) edited.n = new Set(calls.flatMap(c => c.tool === 'Edit' ? [String((c.input as { file_path?: unknown } | undefined)?.file_path)]
      : c.tool === 'Bash' && c.tool_use_id ? (bashEdits.get(c.tool_use_id) ?? []).map(f => f.file) : [])).size
    const failed = counted.filter(c => c.isErrored).length
    const stopped = counted.filter(c => (c as Partial<FinishCall>).finished === 'stopped').length
    const interrupted = counted.some(c => c.isInterrupted)
    const parts = [...kinds].flatMap(([key, { live, noun, n, going }], i): Piece[] => [...(i ? [{ text: ' · ' }] : []),
      { text: going ? live : key.split('/')[0]!, bold: true }, { text: ' (', color: 'promptBorder' }, { text: String(n), color: 'claude' },
      ...(noun ? [{ text: ` ${noun}${n === 1 ? '' : 's'}` }] : []), { text: ')', color: 'promptBorder' }])
    const worst = state ?? (calls.some(going) ? 'running' : failed ? 'failed' : stopped ? 'stopped' : interrupted ? 'interrupted' : 'done')
    const tail: Piece[] = [...(failed ? [{ text: ' · ' }, { text: `${failed} failed`, color: 'error' }] : []), ...(stopped ? [{ text: ' · ' }, { text: `${stopped} stopped`, color: 'inactive' }] : []),
      ...(interrupted && !failed && !stopped ? [{ text: ' · ' }, { text: 'interrupted', color: 'inactive' }] : [])]
    const work = run && workText(run.tool, run.input, root, columns)
    const [mark, color] = simple ? [run ? '┌' : isOpen ? '◻' : '◼', run ? 'promptBorder' : FAINT] : [isLive && !isLit ? ' ' : isOpen ? '◻' : '◼', stateColour(worst)]
    const used = counted.length
    const faint = (ps: Piece[]): Piece[] => ps.map(p => ({ ...p, color: FAINT }))
    const header: Piece[] = [{ text: mark, color }, { text: ' ' }, ...(title ?? (simple ? faint([{ text: `Used ${used} tool${used === 1 ? '' : 's'}` }, ...tail]) : [...parts, ...tail]))]
    const counts = add + del ? (simple ? faint(countPieces(add, del)) : countPieces(add, del)) : []
    const TREE_INDENT = 4
    // A file row with a diff is the fold's Client, keyed by call and file, so a press shows the diff in margin.
    type Row = { pieces: Piece[]; key?: string; out?: 'first' | 'more' }
    const rows = isOpen ? calls.flatMap((c): Row[] => {
      const edits = (c.tool_use_id && (bashEdits.get(c.tool_use_id) ?? editOf.get(c.tool_use_id))) || []
      // A failed call's reason follows its row: up to three lines, then a count of the rest.
      const err = (): Row[] => {
        const fail = c.isErrored ? failure(c.output) : undefined
        if (!fail) return []
        const shown: Piece[][] = fail.shown.map(l => [{ text: l, color: 'error' }])
        if (fail.more) shown.push([{ text: `… +${fail.more} lines`, color: 'error' }])
        return shown.map((pieces): Row => ({ pieces, out: 'more' }))
      }
      if (edits.length) {
        const files = edits.map((f, i): Row => ({ key: f.diff && `file:${c.tool_use_id}:${i}`, pieces: [{ text: f.isNew ? 'Created' : EDIT.Edit!, bold: true },
          { text: ' (', color: 'promptBorder' }, ...namePieces(name(f.file)), { text: ')', color: 'promptBorder' }, ...countPieces(f.add, f.del, f.isNew)] }))
        // A script's output follows its file rows: three lines, then a count of the rest.
        if (!scripts.has(c.tool_use_id!)) return [...files, ...err()]
        const { stdout, stderr } = (c.output ?? {}) as { stdout?: unknown; stderr?: unknown }
        const lines = ([[stdout, undefined], [stderr, 'error']] as const).flatMap(([s, color]) => typeof s === 'string' ? plain(s).split('\n').map(l => ({ text: l, color })) : [])
        while (lines.length && !lines.at(-1)!.text) lines.pop()
        const shown: Piece[][] = lines.slice(0, 3).map(l => [l])
        if (lines.length > 3) shown.push([{ text: `… +${lines.length - 3} lines` }])
        return [...files, ...shown.map((pieces, i): Row => ({ pieces, out: i ? 'more' : 'first' }))]
      }
      const fin = c as Partial<FinishCall>
      const tail: Piece[] = fin.finished ? [{ text: '  ' }, { text: fin.durationMs === undefined ? fin.finished : `${fin.finished} · ${durationText(fin.durationMs)}`, color: stateColour(fin.finished) }]
        : c.isErrored ? [{ text: '  ' }, { text: 'failed', color: 'error' }] : c.isInterrupted ? [{ text: '  ' }, { text: 'interrupted', color: 'inactive' }] : []
      const room = (frameOf(requestId) ? columns - 2 : columns) - TREE_INDENT - tail.reduce((sum, p) => sum + p.text.length, 0)
      // The call's main argument: its path, pattern, command or address.
      const args = (c.input ?? {}) as Record<string, unknown>
      if (c.tool === 'Bash') return [{ pieces: [{ text: clip(String(args.command ?? '').split('\n')[0]!, room) }, ...tail] }, ...(fin.finished ? [] : err())]
      // The stop's input holds only the task id; its output names the command.
      if (c.tool === 'TaskStop') return [{ pieces: [{ text: clip(String((c.output as { command?: unknown } | undefined)?.command || args.task_id || '').split('\n')[0]!, room) }, ...tail] }, ...err()]
      if (c.tool === 'SendMessage') {
        const text = String(typeof args.message === 'string' ? args.message : args.summary ?? '').split('\n')[0]!
        const to = String(args.to ?? '')
        return [{ pieces: [{ text: to }, ...(text ? [{ text: ' (', color: 'promptBorder' }, { text: clip(text, room - to.length - 3) }, { text: ')', color: 'promptBorder' }] : []), ...tail] }, ...err()]
      }
      const key = ['file_path', 'pattern', 'path', 'command', 'url', 'query'].find(k => typeof args[k] === 'string')
      const arg = !key ? '' : key === 'file_path' || key === 'path' ? name(String(args[key])) : String(args[key]).split('\n')[0]!
      return [{ pieces: [{ text: c.tool, bold: true }, ...(arg ? [{ text: ' (', color: 'promptBorder' }, { text: clip(arg, room - c.tool.length - 3) }, { text: ')', color: 'promptBorder' }] : []), ...tail] }, ...err()]
    }) : []
    const last = rows.findLastIndex(r => r.out !== 'more')
    const frame = frameOf(requestId)

    const treeRow = ({ pieces, key, out }: Row, i: number) => {
      const line = [{ text: out === 'more' ? i < last ? '  │ ' : '    ' : i === last ? '  └ ' : '  ├ ', color: 'promptBorder' }, ...pieces]
      return key ? <Client key={key} module="./fold.tsx" width="100%" height={1} props={{ pieces: line, lit: LIT }} />
        : <Text wrap="truncate-end">{line.map(({ text, color, bold }) => <Text color={color} bold={bold}>{text}</Text>)}</Text>
    }
    const head = <Client key={`fold:${requestId}`} module="./fold.tsx" width="100%" height={1} props={{ pieces: header, tail: counts, lit: LIT }} />
    if (simple) {
      const cell = frame?.open ? <Text color="promptBorder">│</Text> : <Text>{' '}</Text>
      const lines = [...(used || !run ? [{ content: head, cell }] : []),
        ...(run ? [{ content: <Text wrap="truncate-end" color={MUTED}>{clip(work!, columns - 2)}</Text>, cell: workCell(Text) }] : []),
        ...rows.map((r, i) => ({ content: treeRow(r, i), cell }))]
      return foldBlock(elements, frame, columns, lines, requestId)
    }

    return framed(elements, frame, columns, <Box flexDirection="column">{head}{rows.map(treeRow)}</Box>, 1 + rows.length, 1, undefined, requestId)
  }

  // A run lies in one transcript: an agent's rows must not take in the main chat's.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const view = e.props.view.agentId
    if (view !== shownView) {
      current = undefined
      // The rows placed just before the switch drew in the new view: what they did to the old view's turn line is undone.
      const moved = switching.filter(r => r.inAgent === (view === undefined))
      switching.length = 0
      const taker = moved.find(r => r.took)
      const took = taker?.took
      if (view !== undefined && took) {
        turnAbove = took
        // A turn line arms once, so a fork on it came from this row.
        if (taker.finish && turnForks.delete(took)) $.ui.invalidate('ui.render')
      } else if (view === undefined && moved.length && turnAbove) {
        if (moved[0].finish) {
          if (turnForks.size > 500) turnForks.clear()
          turnForks.add(turnAbove)
          $.ui.invalidate('ui.render')
        }
        turnAbove = undefined
      }
    }
    shownView = view

    return next(e)
  })

  // The row's folded calls, as tool_use_ids; undefined for a row that is no member.
  const memberIds = (e: any): string[] | undefined => {
    if (e.component === 'ToolUse') return isFolded(e.props.tool) ? [e.requestId] : undefined
    if (e.component !== 'ToolGroup') return undefined
    // Margin's intent call joins a group only before margin loads: as its first call it would own the run, and the row
    // the engine regroups without it would then draw nothing.
    const calls: ToolGroupCall[] = shownCalls(e.props.calls)
    return calls.length && calls.every(c => c.tool_use_id && isFolded(c.tool)) ? calls.map(c => c.tool_use_id!) : undefined
  }
  const isNotice = (e: any): boolean => e.component === 'UserMessage' && hideEditDiff && e.surface === 'terminal' && !e.props.isExpanded && e.props.origin?.kind === 'task-notification'
  // The agent or Bash finish row folio draws for a task notification; undefined for any other message.
  const finishOf = (e: any) => {
    if (!isNotice(e)) return undefined
    const { task } = e.props
    // The engine sends the call id with an agent's first notification only; later ones carry its agent id.
    const id: string | undefined = task?.toolUseId ?? (task?.id ? spawned.get(task.id) : undefined)
    const agent = id ? agents.get(id) : undefined
    const skill = id ? skills.get(id) : undefined
    const arg = skill ?? agent?.description ?? (id ? shells.get(id) : undefined)
    const ended = task?.status && ENDED[task.status]
    // A remote agent's task id names no agent here; a subagent's notification leaves `type` out.
    const agentId: string | undefined = agent && !task.type ? (task.id ?? [...spawned].find(([, call]) => call === id)?.[0]) : undefined
    return arg && ended ? { agent, arg, ended, skill, agentId } : undefined
  }
  const isShellFinish = (e: any) => {
    const fin = finishOf(e)
    return !!fin && !fin.agent && fin.skill === undefined && !!e.viewport?.isFullscreen
  }
  // Rows join a run in draw order; any other row ends it. A group may be placed by its own hook first.
  // A row joining the section turns the last row's corner into a fork, which redraws it.
  const forkLast = (redraw: () => void, last = lastRow) => {
    if (last && corners.has(last) && frameOf(last)?.n === section.n) redraw()
  }
  const place = (redraw: () => void, after: (ms: number, f: () => void) => void, e: any, fresh = false) => {
    const was = current
    placeRow(redraw, after, e, fresh)
    // The run above no longer holds its last call's work line.
    if (running && was && was !== current) redraw()
  }
  const placeRow = (redraw: () => void, after: (ms: number, f: () => void) => void, e: any, fresh = false) => {
    const isHidden = (e.component === 'ToolUse' && (e.props.tool === INTENT_TOOL || HIDDEN_TOOLS.has(e.props.tool)))
      || (e.component === 'ToolGroup' && e.props.calls.length > 0 && e.props.calls.every((c: ToolGroupCall) => c.tool === INTENT_TOOL || HIDDEN_TOOLS.has(c.tool)))
    // The engine's stand-in row is swapped for the real one, which places itself: after a reload it can draw between two rows.
    if (isHidden || e.surface !== 'terminal' || e.requestId === 'placeholder' || placed.has(e.requestId)) return
    // An empty message between tool calls is no text: it must not cut their run. Left unplaced, so a later draw with text still places it.
    if (e.component === 'AssistantMessage' && !e.props.text?.trim()) {
      if (!late.has(e.requestId)) late.set(e.requestId, { n: section.n, rows: [], before: tails.get(section.n), prev: prevRow })
      return
    }
    placed.add(e.requestId)
    const kind = e.component === 'UserMessage' && !isCommand(e) ? e.props.origin?.kind : undefined
    const isAsk = kind === 'composer'
    const keys = [e.requestId.slice(0, ID_PREFIX), e.requestId, ...(e.component === 'ToolGroup' ? e.props.calls.map((c: ToolGroupCall) => c.tool_use_id ?? '') : [])]
    // A turn that ended since can still draw old rows for the first time, but a finish row right under its line joins it live.
    const ended = keys.map(k => scans.get(transcriptPath)?.lineOf.get(k)).find(Boolean)
    const isLate = !!ended && closed.has(ended) && turnRows.has(ended) && (kind !== 'task-notification' || !!open || ended !== afterClose)
    const home = !isTurnMessage(e) ? undefined : isLate ? ended : oldLine(keys)
    const isLoose = !isTurnMessage(e) && endedAt(e.requestId) < since
    if (!home && !isLoose && pending && (noteSince && kind !== 'task-notification' || kind === 'composer' && (open?.card || open?.rows.length))) {
      const afterNote = noteSince
      closePending()
      lateTail = afterNote
    }
    if (home) {
      fileRow(e.requestId, home, isAsk)
      redraw()
    } else if (isLoose) {
      // An old command row belongs to no turn.
    } else if (!open && afterClose && kind === 'task-notification') {
      const rows = turnRows.get(afterClose)
      if (rows && !rows.length) redraw()
      rows?.push(e.requestId)
      turnOfRow.set(e.requestId, afterClose)
      lateTail = true
    } else {
      if (pending && kind === 'task-notification') noteSince = true
      const followUp = lateTail && kind !== 'composer'
      // A line folded before this row draws ╰ until it learns the rail reaches up to it.
      if (followUp && afterClose && !continued.has(afterClose)) {
        if (continued.size > 500) continued.clear()
        continued.add(afterClose)
        redraw()
      }
      const isNew = !open
      const waited = followUp && isNew && afterClose && waits.has(afterClose) ? afterClose : undefined
      open ??= waited ? { rows: [...turnRows.get(waited) ?? [], waited], card: turnCard.get(waited), followUp } : { rows: [], followUp }
      if (running) open.live = true
      if (waited) { turnRows.delete(waited); turnCard.delete(waited) }
      // No later turn can take the waiting line above this one, so it folds on its own.
      else if (isNew && afterClose && waits.delete(afterClose)) redraw()
      lateTail = false
      if (isAsk && !open.card) open.card = e.requestId
      else if (isTurnMessage(e)) open.rows.push(e.requestId)
    }
    if (!home && isTurnMessage(e)) unfiled.set(e.requestId, { keys, isAsk })
    const turn = takeTurn(isNotice(e), after)
    if (turn && e.component === 'UserMessage' && e.props.origin?.kind === 'composer') promptTurn = [e.requestId, turn]
    if (e.component === 'AssistantMessage') {
      if (replies.size > 500) replies.clear()
      replies.add(e.requestId)
    }
    redrawAll = redraw
    // A message whose text came after rows drawn below it sits above them: it is no row's neighbour.
    if (!(e.component === 'AssistantMessage' && late.get(e.requestId)?.rows.length)) {
      if (prevRow) rowBefore.set(e.requestId, prevRow)
      // Only reopen() leaves a section open with no prompt or reply counted in it.
      else if (section.open && !section.n) reopenedAt = e.requestId
      prevRow = e.requestId
    } else if (late.get(e.requestId)?.prev) {
      // It still sits below the row drawn before its first, empty draw: the rail's gap row reads that row.
      rowBefore.set(e.requestId, late.get(e.requestId)!.prev!)
    }
    const above = rowBefore.get(e.requestId)
    if (e.component === 'AssistantMessage' && e.props.isFirstOfReply && above) {
      if (forked.size > 500) forked.clear()
      forked.add(above)
      if (corners.has(above)) redraw()
    }
    if (e.component === 'ToolUse') callIds.set(e.requestId, [e.requestId])
    const ids = memberIds(e)
    // The engine re-keys a group once it ends: the new row takes the old one's place in its section.
    // A group that also holds a call a live row placed takes that row's place too; growGroup adds its new calls.
    // A group with a call folio doesn't fold has no member ids: it takes the place of that call's lone row by its frame,
    // or of the group row that drew the call first, such as one keyed by the call's zeroed id, by that row's calls.
    const groupFrame = (id: string) => frameOf([...callIds].find(([row, calls]) => calls.includes(id) && frameOf(row))?.[0] ?? '')
    const placedId = e.component === 'ToolGroup'
      ? (ids ?? e.props.calls.map((c: ToolGroupCall) => c.tool_use_id)).find((id?: string) => id && (runs.has(id) || frames.has(id) || groupFrame(id)))
      : undefined
    const old = placedId ? frameOf(placedId) ?? groupFrame(placedId) : undefined
    if (old) {
      if (e.viewport?.isFullscreen) frames.set(e.requestId, old)
      for (const [n, id] of tails) if (frameOf(id) === old) tails.set(n, e.requestId)
      if (lastRow && frameOf(lastRow) === old) lastRow = e.requestId
      const first = shownCalls(e.props.calls).find(c => c.tool_use_id)?.tool_use_id
      const owner = first && segmentOf(first)?.owner
      // A row under a break row hands that neighbour on: the group drawn in its place sits two blank lines down too.
      const under = first && [...rowBefore].find(([id, before]) => breaks.has(before) && callIds.get(id)?.includes(first))?.[1]
      if (under) rowBefore.set(e.requestId, under)
      // Only the row this group grew from hands its join over: another row in the run keeps it, even while this group's
      // live row has not recorded its calls yet or a refused edit cuts the run.
      const grewFrom = (id: string) => !first || (callIds.get(id)?.includes(first) ?? true)
      for (const [id, prompt] of [...promptBefore]) {
        if (frameOf(id) !== old) continue
        promptBefore.set(e.requestId, prompt)
        // A later member shares the frame but draws nothing; the visible fold still paints the rail.
        if ((!owner || owner === first) && joinRow.get(prompt) === id && grewFrom(id)) { joinRow.set(prompt, e.requestId); joinNote('move', prompt, { row: e.requestId, from: id }) }
      }
      // A group with an unfolded call ends the run, as on the path below: a later row must not join a run it swallowed.
      if (!ids) current = undefined
      return
    }
    // A finished row of a call a run already holds stays in that run: as a run of its own it would cut the next live row off.
    if (e.component === 'ToolUse' && runs.has(e.requestId)) return
    const origin = e.component === 'UserMessage' ? e.props.origin : undefined
    // A waiting prompt draws as preview rows below the chat; its chat row draws once a request takes it. Only that first
    // row after the request is its card: the previews, and any later row with its text, are gone from the chat.
    const queuedAt = origin?.kind === 'composer' && e.props.text !== idle ? queued.get(e.props.text) : undefined
    if (queuedAt !== undefined) {
      // shortcut: of two prompts with one text delivered in one batch, only the first row is a card; needs the engine's queue id.
      const waits = queuedAt === steps || hooking.has(e.props.text)
      if (waits || delivered.get(e.props.text)?.at === queuedAt) {
        if (waits && delivered.get(e.props.text)?.at !== queuedAt) unsure.set(e.requestId, { text: e.props.text, at: queuedAt, last: lastRow })
        return
      }
      delivered.set(e.props.text, { at: queuedAt, row: e.requestId })
    }
    // A row with the text of the prompt in the last row is that prompt drawn again under a new key: it takes the old one's place.
    // shortcut: a prompt queued with the same text as the turn's own prompt, before any row, takes its join; needs the engine's queue id to tell apart.
    if (origin?.kind === 'composer' && lastRow && prompts.get(lastRow) === e.props.text) {
      prompts.set(e.requestId, e.props.text)
      if (queuedRows.has(lastRow)) { queuedRows.add(e.requestId); displaced.set(e.requestId, displaced.get(lastRow)) }
      lastRow = e.requestId
      idle = undefined
      return
    }
    // A row drawn over a running turn is a queued prompt even before its submit lands in `queued`.
    const isQueued = origin?.kind === 'composer' && e.props.text !== idle && (running || queued.has(e.props.text))
    if (origin?.kind === 'composer') idle = undefined
    // A queued prompt drawn once the turn's prompt has its join starts the rail again below it, so its card takes the join.
    if (isQueued && !(lastRow && prompts.has(lastRow) && !queuedRows.has(lastRow))) { prompts.set(e.requestId, e.props.text); queuedRows.add(e.requestId); displaced.set(e.requestId, lastRow); lastRow = e.requestId }
    // A peer message keeps the engine's row, with no card, but the rows after it are its turn.
    if (!isQueued && (e.component === 'AssistantMessage' || origin?.kind === 'composer' || origin?.kind === 'peer' || (origin?.kind === 'plugin' && origin.asUser))) {
      section = { open: true, n: section.n + 1 }
      // Only the row drawn right after a prompt, in its section, joins its card to the rail.
      if (origin?.kind === 'composer' || (origin?.kind === 'plugin' && origin.asUser)) { prompts.set(e.requestId, e.props.text); lastRow = e.requestId }
      // A peer message waiting in the queue draws a preview row too, so only Claude's text takes the join from the card.
      else if (e.component === 'AssistantMessage' && lastRow && prompts.has(lastRow)) {
        if (e.viewport?.isFullscreen && !promptReply.has(lastRow)) { promptReply.set(lastRow, e.requestId); redraw() }
        lastRow = undefined
      }
    }
    // Text that arrives after the rows drawn below its message: those rows belong to its section, not the one before.
    const early = e.component === 'AssistantMessage' ? late.get(e.requestId) : undefined
    // Messages drawn empty before this one won't get text later; those drawn after it still may.
    if (e.component === 'AssistantMessage') {
      if (!early) late.clear()
      else for (const id of late.keys()) { late.delete(id); if (id === e.requestId) break }
    }
    // Rows drawn under a message before its text came leave the run above it, and the next row still joins them. A run
    // holds its calls in draw order, so it splits at the first of them: that takes in calls a re-keyed group gained there.
    // The split-off run gets its own frame, so the section move below leaves the rows above in theirs.
    const below = new Set(early?.rows.flatMap(id => callIds.get(id) ?? []))
    const first = [...below].find(id => runs.has(id))
    const upper = first ? runs.get(first)! : undefined
    const at = upper ? upper.order.findIndex(id => below.has(id)) : -1
    if (upper && at > 0) {
      const own: Run = { order: upper.order.slice(at), isLive: upper.isLive, ...(upper.frame && { frame: { ...upper.frame } }) }
      upper.order = upper.order.slice(0, at)
      for (const id of own.order) runs.set(id, own)
      // A group that joined the run has no frame of its own: as the new owner it draws the rail from this one.
      const owner = members.get(own.order[0]!)?.requestId
      if (own.frame && owner) frames.set(owner, own.frame)
      if (current === upper) current = own
      redraw()
    }
    const n = section.n - 1
    if (early?.n === n) {
      let moved = 0
      let dropped: string | undefined
      for (const id of early.rows) { const f = frameOf(id); if (f?.n === n) { f.n = section.n; moved++; if (promptBefore.has(id)) { dropped = promptBefore.get(id)!; joinNote('drop', dropped, { row: id }) } framedAfter.delete(promptBefore.get(id) ?? ''); joinRow.delete(promptBefore.get(id) ?? ''); promptBefore.delete(id) } }
      if (moved) {
        // The join dropped above goes to this reply, which now sits right below that prompt, as on the path above.
        if (dropped && e.viewport?.isFullscreen && !promptReply.has(dropped)) promptReply.set(dropped, e.requestId)
        for (const rest of late.values()) if (rest.n === n) rest.n = section.n
        const last = tails.get(n)
        if (last) tails.set(section.n, last)
        if (early.before) tails.set(n, early.before)
        else tails.delete(n)
        redraw()
      }
    }
    const frame = e.viewport?.isFullscreen ? { ...section } : undefined
    // A tool row, or a notification, takes its frame here.
    const take = () => {
      let card = lastRow
      while (card && waiting(card)) card = displaced.get(card)
      if (card && prompts.has(card)) { promptBefore.set(e.requestId, card); joinNote('take', card, { row: e.requestId, frame: !!frame?.open, ...(card !== lastRow && { past: lastRow }) }) }
      forkLast(redraw, card)
      // Only a notification lands below a turn line: any other row placed now is an old one, first drawn on a scroll up.
      // shortcut: an old notification first drawn that way forks it too; needs an engine signal for an old row.
      if (turn && frame?.open && isNotice(e) && !turnForks.has(turn)) {
        if (turnForks.size > 500) turnForks.clear()
        turnForks.add(turn)
        redraw()
      }
      if (frame) frames.set(e.requestId, frame)
      const above = cardAbove()
      if (above) above.next = e.requestId
      lastRow = e.requestId
      tails.set(section.n, e.requestId)
      for (const { rows } of late.values()) rows.push(e.requestId)
    }
    // A new finish row is a member under an id of folio's own; it joins the current run whatever its live state, if that run holds a call seen live.
    const finishId = fresh ? `finish:${e.requestId}` : undefined
    if (!ids && !finishId) {
      if (!early?.rows.length) current = undefined
      if (e.component === 'ToolUse' || e.component === 'ToolGroup' || isNotice(e)) take()
      return
    }
    if (finishId) {
      const { ended, arg } = finishOf(e)!
      if (members.size > 500) members.clear()
      const call: FinishCall = { tool_use_id: finishId, tool: 'Bash', input: { command: arg }, isRunning: false, isErrored: ended === 'failed', isInterrupted: false, finished: ended, durationMs: e.props.task.durationMs }
      members.set(finishId, { requestId: e.requestId, call })
      callIds.set(e.requestId, [finishId])
    }
    // A row first drawn with its output is an old one, scrolled to: a live row must not land in its run, off screen.
    const isLive = finishId ? true : e.component === 'ToolUse' ? e.props.output === undefined : !!e.props.isActive || e.props.calls.some(isGoing)
    if (!finishId) {
      if (e.component === 'ToolUse') { if (isLive && e.props.tool.startsWith('mcp__')) markSeen(e.requestId) }
      else for (const c of e.props.calls) if (isGoing(c) && c.tool.startsWith('mcp__') && c.tool_use_id) markSeen(c.tool_use_id)
    }
    const joined = e.viewport?.isFullscreen && (finishId ? !!current && holdsLive(current) && !cardAbove() : current?.isLive === isLive) && current
    const run: Run = joined || { order: [], isLive, frame }
    // A row joining a run is the run's owner's to draw: it takes no frame of its own.
    if (!joined) take()
    else {
      forkLast(redraw)
      lastRow = e.requestId
      tails.set(section.n, e.requestId)
      for (const { rows } of late.values()) rows.push(e.requestId)
    }
    // An id a ToolUse row already placed stays in its first run.
    for (const id of (finishId ? [finishId] : ids!).filter(id => !runs.has(id))) {
      run.order.push(id)
      runs.set(id, run)
    }
    current = run
    // The run's owner draws the finish row's part of the fold.
    if (finishId && joined) redraw()
  }
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const p = e.props
    // A slash command's echo is the engine's own row once it runs; a card would flash in its place.
    // A plugin's prompt sent as the user (primer's handoff) is a prompt too, labelled so it reads as not typed.
    const sent = p.origin?.kind === 'plugin' && p.origin.asUser === true ? (p.origin.name === 'primer' ? 'handoff' : 'sent') : undefined
    if (e.surface !== 'terminal' || (p.origin?.kind !== 'composer' && !sent) || p.isExpanded || /^\/[\w:-]+(\s|$)/.test(p.text)) return next(e)
    // The shared row hook below sees the row through next(e), so the prompt opens its rail section.
    const native = await next(e)
    const elements = $.ui.resolve(e)
    const { Box, Text, Button } = elements
    // The engine swaps this row for the real one, a frame apart: a card drawn here would vanish for that frame.
    if (e.requestId === 'placeholder') return <Box />
    const columns = e.viewport?.columns ?? 80
    const room = Math.floor(0.8 * columns) - 2 - 2 * PAD
    const text = tidy(p.text)
    if (!text.trim() || room < 2) return native
    const lines = wrap(text, room)
    let time: string | undefined
    const id = e.requestId
    cardScreen.set(id, p.onScreen && typeof p.onScreen === 'object' ? p.onScreen : null)
    void $.session.info().then(i => {
      if (i.transcriptPath && i.transcriptPath !== transcriptPath) { transcriptPath = i.transcriptPath; $.ui.invalidate('ui.render') }
    }, () => {})
    const path = transcriptPath
    const key = id.slice(0, ID_PREFIX)
    if (!sent) promptImages.set(id, (p.text.match(/\[Image #\d+\]/g) ?? []).length)
    const height = promptHeight(id, columns)
    if (path) {
      let scan = scans.get(path)
      if (!scan) scans.set(path, scan = newScan())
      const ms = scan.times.get(key)
      if (ms !== undefined) { time = stamp(ms); confirm(id) }
      // The newest prompt reads on until its reply starts, because its attachment rows can land after its own row.
      if (ms === undefined || scan.last === key) {
        const s = scan
        const read: ReadText = (f, offset, length) => $.fs.read(f, { offset, length }) as Promise<string>
        const look = (tries: number) => void sentAt(read, path, s, id).then(v => {
          if (v !== undefined) confirm(id)
          if ((ms === undefined && v !== undefined) || promptHeight(id, columns) !== height) $.ui.invalidate('ui.render')
          // The engine can write the row a moment after the card draws, and the next redraw may come only after a tool row took the join.
          if (v === undefined && tries > 0 && unsure.has(id)) void $.clock.after(RESCAN_MS, () => look(tries - 1))
        }, () => {})
        look(rescans.has(id) ? 0 : (rescans.add(id), RESCANS))
      }
    }
    const tag = sent && time ? `${sent} · ${time}` : sent ?? time
    const corner = framedAfter.has(id) || (e.viewport?.isFullscreen && promptReply.has(id)) ? '╭' : '╌'
    joinNote('card', id, { row: id, corner })
    const Client = 'Client' in elements ? elements.Client : undefined
    let before = lines
    let after: string[] = []
    let fold: { n: number; rest: string[] } | undefined
    // A handoff's ask folds on its own, under its first rows, so a long ask shows it goes on.
    let ask: { rows: string[]; n: number; rest: string[] } | undefined
    if (Client && e.viewport?.isFullscreen) {
      if (sent === 'handoff') {
        const { note, ask: askText } = splitAsk(p.text)
        const [head, ...more] = tidy(note).split('\n')
        const headRows = wrap(head, room)
        const restRows = more.length ? wrap(more.join('\n'), room) : []
        const askRows = tidy(askText).trim() ? wrap(tidy(askText), room) : []
        const { shown, hidden } = foldLines(askRows, 10)
        if (restRows.length + hidden >= 1) {
          before = headRows
          after = restRows
          if (restRows.length) fold = { n: restRows.length, rest: [] }
          if (askRows.length) ask = { rows: ['', "## User's ask", ...shown], n: hidden, rest: askRows.slice(shown.length) }
        }
      } else {
        const { shown, hidden } = foldLines(lines, 10)
        if (hidden) {
          before = shown
          after = lines.slice(10)
          fold = { n: hidden, rest: [] }
        }
      }
    }
    const label = (n: number): Piece[] => [{ text: String(n), color: 'claude' }, { text: n === 1 ? ' more line' : ' more lines', color: 'promptBorder' }]
    const most = Math.max(fold?.n ?? 0, ask?.n ?? 0)
    const labelCells = most ? textCells(label(most).map(x => x.text).join('')) : 0
    const inner = most ? Math.max(Math.min(widest(lines), room), labelCells + 2) : Math.min(widest(lines), room)
    const w = Math.min(inner + 2 + 2 * PAD, columns - 1)
    const off = Math.max(0, columns - w)
    const open = openGroups.has(id)
    const askOpen = openGroups.has(`ask:${id}`)
    const row = (l: string) => (
      <Box flexDirection="row">
        <Text color="promptBorder">│</Text>
        <Box width={w - 2} paddingX={PAD}><Text color={CARD}>{l}</Text></Box>
        <Text color="promptBorder">│</Text>
      </Box>
    )
    // The terminal inverts a Button under the pointer, so each piece's hover (LIT text on its own colour) shows as its own colour on a LIT ground; Text children only, as a Box makes the Button a card.
    // A card narrower than its label cuts the head from the end and keeps the tail.
    const fit = (head: Piece[], tail: Piece[]) => {
      let over = textCells([...head, ...tail].map(x => x.text).join('')) - w
      const kept = [...head]
      while (over > 0 && kept.length) {
        const last = kept.at(-1)!
        const text = [...last.text].slice(0, -1).join('')
        over -= textCells(last.text) - textCells(text)
        if (text) kept[kept.length - 1] = { ...last, text }
        else kept.pop()
      }
      return [...kept, ...tail]
    }
    // The outer Text lights a fold's every row and rail with `lit`, through the fold's shared group; under the pointer the inner hover wins, so the inverted Button shows the same look.
    const lit = (key: string, group: string, pieces: Piece[], onPress: () => void, width = w) => (
      <Box key={`hov:${key}`} width={width}>
        <Button key={key} plain hover={{ scope: `frame:${group}` }} onPress={onPress}>
          <Text hover={{ scope: `frame:${group}`, backgroundColor: LIT }}>{pieces.map(x => <Text color={x.color} hover={{ color: LIT, backgroundColor: x.color }}>{x.text}</Text>)}</Text>
        </Button>
      </Box>
    )
    const foldRow = (key: string, n: number, isOpen: boolean, rowsAbove: number) => {
      const { head, tail } = isOpen ? framePieces(w, '▾', [{ text: 'fold', color: 'promptBorder' }], '▾') : framePieces(w, '▸', label(n), '◂')
      return lit(key, key.startsWith('ask:') ? key : id, fit(head, tail), () => {
        toggleGroup(key.startsWith('ask:') ? key : id)
        $.ui.invalidate('ui.render')
        // A chat at its end follows the bottom as the card grows; a scroll stops that.
        if (!isOpen && opensInView(rowsAbove, e.viewport?.rows)) void $.ui.scroll({ to: { requestId: id }, block: 'nearest' }).catch(() => undefined)
      })
    }
    // The press folds and scrolls in one call: a scroll sent later is refused.
    const onScreen = e.props.onScreen && typeof e.props.onScreen === 'object' ? e.props.onScreen : null
    const foldBack = (group: string, rowsAbove: number) => () => {
      const moves = shouldScroll(onScreen, rowsAbove)
      toggleGroup(group)
      $.ui.invalidate('ui.render')
      if (moves) void $.ui.scroll({ to: { requestId: id }, block: 'nearest' }).catch(() => undefined)
    }
    const opened = (group: string, rows: string[], rowsAbove: number) => {
      if (!rows.length) return false
      const rail = (side: string) => lit(`rail${side}:${group}`, group, [{ text: rows.map(() => '╎').join('\n'), color: 'promptBorder' }], foldBack(group, rowsAbove), 1)
      return (
        <Box flexDirection="row">
          {rail('L')}
          <Box width={w - 2} flexDirection="column" paddingX={PAD}>{rows.map(l => <Text color={CARD}>{l || ' '}</Text>)}</Box>
          {rail('R')}
        </Box>
      )
    }
    const closing = (group: string, rowsAbove: number) => {
      const { head, tail } = framePieces(w, '▴', [{ text: 'fold', color: 'promptBorder' }], '▴')
      return lit(`close:${group}`, group, fit(head, tail), foldBack(group, rowsAbove))
    }
    const noteDrawn = (open ? after.length + 1 : (fold?.rest ?? after).length)
    const copyKey = `copy:${id}`
    const isCopied = copied.has(copyKey)
    // Copy sits in the edge row, as on code cards: a row drawn over the edge leaves Copy's cells on screen once it hides.
    const edge = corner + '╌'.repeat(off - 1) + '┴' + '─'.repeat(w - 2) + '╯'
    // The hover scope covers the card's own cells and Copy, never the ╌ run or blank cells left of the card.
    // Copy keeps one spot before ─╯: the edge left of it clips from its right end, so on a short card Copy covers ┴.
    const bottom = !e.viewport?.isFullscreen ? <Text color="promptBorder">{edge}</Text> : (
      <Box>
        <Box width={1} flexGrow={1} height={1} overflow="hidden">
          <Box flexShrink={0}><Text color="promptBorder">{edge.slice(0, off)}</Text></Box>
          <Box flexShrink={0} hover={{ scope: copyKey }}><Text color="promptBorder">{edge.slice(off, -2)}</Text></Box>
        </Box>
        <Box hover={{ scope: copyKey }}>
          <Box {...(isCopied ? { display: 'flex' } : { display: 'none', hover: { display: 'flex', scope: copyKey } })}>
            <Text>{' '}</Text>
            <Button key={copyKey} plain onPress={press => void copy($, copyKey, unpaste(p.text), press.surface).catch(() => undefined)}>
              <Text color={isCopied ? 'success' : 'text'}>{isCopied ? '✓ Copied' : '⧉ Copy'}</Text>
            </Button>
            <Text>{' '}</Text>
          </Box>
          <Text color="promptBorder">─╯</Text>
        </Box>
      </Box>
    )
    return (
      <Box flexDirection="column" width="100%" marginTop={2} marginBottom={tag ? -1 : 0}>
        <Box flexDirection="column" marginLeft={off} hover={{ scope: copyKey }}>
          <Text color="promptBorder">{'╭' + '─'.repeat(w - 2) + '╮'}</Text>
          {before.map(row)}
          {fold && foldRow(`fold:${id}`, fold.n, open, before.length + 3)}
          {open ? opened(id, after, before.length + 3) : (fold?.rest ?? after).map(row)}
          {open && fold && closing(id, before.length + 3)}
          {ask?.rows.map(row)}
          {ask && ask.n > 0 && foldRow(`ask:${id}`, ask.n, askOpen, before.length + (fold ? 1 : 0) + noteDrawn + ask.rows.length + 3)}
          {askOpen && ask && opened(`ask:${id}`, ask.rest, before.length + (fold ? 1 : 0) + noteDrawn + ask.rows.length + 3)}
          {askOpen && ask && ask.n > 0 && closing(`ask:${id}`, before.length + (fold ? 1 : 0) + noteDrawn + ask.rows.length + 3)}
        </Box>
        {bottom}
        {tag && <Box paddingLeft={Math.max(0, columns - 1 - textCells(tag))}><Text color={FAINT}>{tag}</Text></Box>}
      </Box>
    )
  })
  // Lines of the engine's `⎿` hook message rows, which it draws after a whole block of tool rows: the first other row
  // after the block paints the rail over them, for every call in the block, when the rail runs beside it.
  const hookRowsAbove = (e: any, read: ReadText, redraw: () => void, after: (ms: number, f: () => void) => void): { lines: number; stop?: boolean } => {
    if (e.surface !== 'terminal' || !e.viewport?.isFullscreen || (runs.has(`finish:${e.requestId}`) && segmentOf(`finish:${e.requestId}`)?.owner !== `finish:${e.requestId}`)) return { lines: 0 }
    const prev = rowBefore.get(e.requestId)
    if (e.component === 'ToolUse' || e.component === 'ToolGroup') {
      // A tool row's stop rows are found by its first call; a re-keyed row sits below its old row, so look past rows holding its calls.
      const ids: string[] = e.component === 'ToolUse' ? [e.requestId] : e.props.calls.map((c: ToolGroupCall) => c.tool_use_id).filter(Boolean)
      let above = prev
      for (let i = 0; above && callIds.get(above)?.some(id => ids.includes(id)) && i < 100; i++) above = rowBefore.get(above)
      if (ids[0] && above && replies.has(above)) return stopRowsAbove(e, above, ids[0], read, redraw, after)
      // Inside a block only the rows drawn under a call's own row, not its hook rows, sit between two tool rows.
      return above && callIds.has(above) ? callRowsAbove(e, above, [], read, redraw) : { lines: 0 }
    }
    if (prev && replies.has(prev) && e.component === 'AssistantMessage' && e.props.isFirstOfReply) return stopRowsAbove(e, prev, e.requestId.slice(0, ID_PREFIX), read, redraw, after)
    if (!prev || !callIds.has(prev)) return { lines: 0 }
    // A re-keyed group follows its old row in the block: a Set counts their shared calls once.
    const block = new Set<string>()
    for (let row: string | undefined = prev, i = 0; row && callIds.has(row) && i < 100; row = rowBefore.get(row), i++)
      for (const id of callIds.get(row)!) block.add(id)
    return callRowsAbove(e, prev, [...block], read, redraw)
  }
  // Lines of the hook rows after `block` and of the rows drawn under `prev`'s own calls, such as a CLAUDE.md a Read loaded.
  const callRowsAbove = (e: any, prev: string, block: string[], read: ReadText, redraw: () => void) => {
    const own = callIds.get(prev) ?? []
    // A finish row's id never gets a result, so reading for it would go on at every draw.
    const ids = [...new Set([...block, ...own])].filter(id => !id.startsWith('finish:'))
    const skip = !ids.length ? 'empty' : !frameOf(prev)?.open ? 'closed' : !transcriptPath ? 'path' : ''
    if (skip) { hookNote({ row: e.requestId, prev, skip }); return { lines: 0 } }
    let scan = scans.get(transcriptPath)
    if (!scan) scans.set(transcriptPath, scan = newScan())
    const s = scan
    const columns = e.viewport?.columns ?? 80
    const lines = () => block.reduce((n, id) => n + rowLines(s.calls.get(id), columns), 0) + own.reduce((n, id) => n + rowLines(s.drawn.get(id), columns), 0)
    if (!ids.every(id => s.results.has(id)) && !seeking.has(prev)) {
      if (seeking.size > 500) seeking.clear()
      seeking.add(prev)
      const was = lines()
      // Only a changed count redraws: a call still running would read and redraw for ever.
      void callsSeen(read, transcriptPath, s, ids).then(() => {
        seeking.delete(prev)
        if (lines() !== was) redraw()
      })
    }
    hookNote({ row: e.requestId, prev, calls: ids.length, read: ids.every(id => s.results.has(id)), lines: lines() })
    return { lines: lines() }
  }
  // The engine draws `∷ Ran N stop hooks` and a `⎿` row per hook context after a reply: the next reply or tool row paints the rail beside the `⎿` rows.
  const stopRowsAbove = (e: any, prev: string, key: string, read: ReadText, redraw: () => void, after: (ms: number, f: () => void) => void) => {
    if (!transcriptPath) return { lines: 0 }
    let scan = scans.get(transcriptPath)
    if (!scan) scans.set(transcriptPath, scan = newScan())
    const s = scan
    const path = transcriptPath
    const lines = () => rowLines(s.stops.get(key), e.viewport?.columns ?? 80)
    if (!s.stops.has(key) && !seeking.has(key)) {
      if (seeking.size > 500) seeking.clear()
      seeking.add(key)
      const was = lines()
      // Only a changed count redraws: a reply with no stop rows would read and redraw for ever.
      const look = (tries: number) => void stopsSeen(read, path, s, key).then(() => {
        if (lines() !== was) redraw()
        // The engine writes the reply's row a moment after its last draw, and no redraw may follow: read again while a summary waits for it.
        if (!s.stops.has(key) && s.stopChain.texts.length && tries > 0) after(RESCAN_MS, () => look(tries - 1))
        else seeking.delete(key)
      })
      if (rescans.size > 500) rescans.clear()
      look(rescans.has(key) ? 0 : (rescans.add(key), RESCANS))
    }
    if (s.stops.has(key)) hookNote({ row: e.requestId, prev, stop: true, lines: lines() })
    return { lines: lines(), stop: true }
  }
  // A bare Box leaves the engine's ∷ row intact: a Text would blank its cell.
  const reachOver = ({ Box, Text }: Elements['terminal'], row: RenderNode, above: number, stop?: boolean) =>
    <Box flexDirection="column" marginTop={-above}>{Array.from({ length: above }, (_, i) => stop && !i ? <Box height={1} /> : <Text color="promptBorder">│</Text>)}{row}</Box>
  // Which row paints the rail over the hook rows above it, so a bare one can be traced back.
  const hookNote = (data: Record<string, unknown>) => {
    const key = `hook:${JSON.stringify(data)}`
    if (joinTraced.has(key)) return
    if (joinTraced.size > 500) joinTraced.clear()
    joinTraced.add(key)
    t.event('folio.hookrows', data)
  }
  // The turn's closing line becomes the reply rail's corner; its ctrl+o and windowed forms stay the engine's.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    // The same wait as folio's own rows, so after a reload the rows above it are placed in the same burst.
    await reopen(e, () => $.session.messages({ last: 1 }))
    if (e.surface === 'terminal' && e.viewport?.isFullscreen && expanded !== !!e.props.isExpanded) {
      expanded = !!e.props.isExpanded
      $.ui.invalidate('ui.render')
    }
    // Taken on the first draw in any form: a waiting line turns final after the row below it is placed.
    if (e.surface === 'terminal' && e.viewport?.isFullscreen && !e.props.isExpanded && !turnLines.has(e.requestId)) {
      if (turnLines.size > 500) turnLines.clear()
      turnLines.add(e.requestId)
      // A row placed from now on lands below this line, so no reply may grow rows.
      for (const r of sectionRows.values()) { r.last = undefined; if (r.rows.length) r.blocked = true; else r.failed = true }
      // Armed a beat later, and only if no row was placed meanwhile: in a reload pass the rows above it may place after its draw.
      const before = prevRow
      const turn = e.requestId
      void $.clock.after(0, () => { if (prevRow === before) turnAbove = turn })
    }
    // Closed on the first draw in any form, a beat later so rows placed in the same burst join it.
    if (e.surface === 'terminal' && !closed.has(e.requestId)) {
      const id = e.requestId
      closed.add(id)
      const w = e.props.waitingFor
      if (w && (w.agents.length || w.workflows)) waits.add(id)
      newLine = id
      closePending()
      const run = () => {
        const redraw = () => $.ui.invalidate('ui.render')
        // Only a line that waited is itself a row of another turn.
        unfiled.set(id, { keys: [id.slice(0, ID_PREFIX)], isAsk: false })
        fileRows(redraw)
        if (endedAt(id) < since) {
          if (!waits.has(id) && !turnRows.has(id)) turnRows.set(id, [])
          afterClose ??= id
          return redraw()
        }
        const turn = open
        open = undefined
        turnRows.set(id, turn?.rows ?? [])
        for (const row of turn?.rows ?? []) {
          turnOfRow.set(row, id)
          turnOfRow.set(row.slice(0, ID_PREFIX), id)
        }
        if (turn?.card) turnCard.set(id, turn.card)
        if (turn?.followUp) followUps.add(id)
        afterClose = id
        lateTail = false
        $.ui.invalidate('ui.render')
      }
      pending = { id, run }
      void $.clock.after(0, () => { if (pending?.id === id) closePending() })
    }
    const line = await next(e)
    if (e.surface !== 'terminal' || !e.viewport?.isFullscreen || e.props.isExpanded) return line
    chatColumns = e.viewport.columns
    const wait = e.props.waitingFor
    // The turn's last reply block joins this group, so a pointer on the text Copy takes shows Copy and Fold.
    const group = `turn:${e.requestId.slice(0, ID_PREFIX)}`
    const { Box, Text, Button } = $.ui.resolve(e)
    // Asked on every draw: the transcript may be read only after the first one.
    if (isPassed(e.requestId)) waits.delete(e.requestId)
    if (waits.has(e.requestId)) {
      const owner = turnOfRow.get(e.requestId)
      if (owner && foldedTurns.has(owner)) return <Box />
      measure(e, e.requestId)
    }
    const foldKey = `turnfold:${e.requestId}`
    const lineScreen = e.props.onScreen && typeof e.props.onScreen === 'object' ? e.props.onScreen : null
    if (lineScreen) counted?.add(e.requestId)
    const isFolded = foldedTurns.has(e.requestId)
    // Copy takes the turn's last reply as written, as /copy does; it shows while the pointer is on the line.
    const answer = wait && waits.has(e.requestId) ? undefined : scans.get(transcriptPath)?.answers.get(e.requestId.slice(0, ID_PREFIX))
    const copyKey = `copy:turn:${e.requestId}`
    const isCopied = copied.has(copyKey)
    // Shown while Copied too, so Copy's │ never dangles.
    const foldBox = !isFolded && !foldable(e.requestId) ? null : (
      <Box flexShrink={0} {...(isFolded || isCopied ? {} : { display: 'none', hover: { display: 'flex', scope: group } })}>
        <Text>{' '}</Text>
        <Button key={foldKey} plain onPress={() => {
          const folding = !foldedTurns.delete(e.requestId)
          if (folding) foldTurn(e.requestId, () => void closeCard($))
          const press = e.requestId
          quietCopy.add(press)
          void $.clock.after(QUIET_MS, () => { quietCopy.delete(press); $.ui.invalidate('ui.render') })
          const prompt = turnCard.get(e.requestId)
          const moves = folding && !!prompt && foldNeedsScroll(cardScreen.get(prompt), lineScreen)
          $.ui.invalidate('ui.render')
          if (moves) void $.ui.scroll({ to: { requestId: prompt! }, block: 'start' }).catch(() => undefined)
        }}>
          <Text color="text">{isFolded ? '▾ Unfold' : '▴ Fold'}</Text>
        </Button>
        <Text color="promptBorder">{' ─'}</Text>
      </Box>
    )
    const copyBox = answer && (
      <Box flexShrink={0} {...(isCopied ? { display: 'flex' } : quietCopy.has(e.requestId) ? { display: 'none' } : { display: 'none', hover: { display: 'flex', scope: group } })}>
        <Text>{' '}</Text>
        <Button key={copyKey} plain onPress={press => void copy($, copyKey, answer, press.surface).catch(() => undefined)}>
          <Text color={isCopied ? 'success' : 'text'}>{isCopied ? '✓ Copied' : '⧉ Copy'}</Text>
        </Button>
        <Text color="promptBorder">{foldBox ? ' │' : ' ─'}</Text>
      </Box>
    )
    const kept = isFolded && answer ? tldrOf(answer) : undefined
    const all = isFolded ? hiddenRows(e.requestId, e.viewport.columns) : undefined
    const promptRows = isFolded ? promptHeight(turnCard.get(e.requestId) ?? '', e.viewport.columns) : 0
    // The label, the line under the text and, with no engine rows under the prompt, the row above the label.
    const hidden = all && kept ? Math.max(0, all - (promptRows ? 2 : 3) - mdRows(kept, e.viewport.columns - 2, {}, undefined, textCells).length) : all
    // The fold hides the row that reached up over the engine's rows under the prompt, so the line reaches up instead, unless the kept TL;DR does.
    const covered = kept ? 0 : promptRows
    const rail = Array.from({ length: covered + 1 }, () => <Text color="promptBorder">│</Text>)
    const count = hidden ? (
      <Box flexShrink={0}>
        <Text color={MUTED}>{' · '}</Text>
        <Text color="claude">{String(hidden)}</Text>
        <Text color={MUTED}>{hidden === 1 ? ' row' : ' rows'}</Text>
      </Box>
    ) : null
    const fill = (ch: string) => (
      <Box width={1} flexGrow={1} height={1} overflow="hidden">
        <Text color="promptBorder">{ch.repeat(400)}</Text>
      </Box>
    )
    const id = e.requestId
    if (!transcriptPath) {
      void $.session.info().then(i => {
        if (i.transcriptPath && i.transcriptPath !== transcriptPath) { transcriptPath = i.transcriptPath; $.ui.invalidate('ui.render') }
      }, () => {})
    }
    // The done time is the line's own turn_duration row's, so a resumed chat shows the turn's time, not the resume's.
    let done: string | undefined
    if (transcriptPath) {
      let scan = scans.get(transcriptPath)
      if (!scan) scans.set(transcriptPath, scan = newScan())
      const ms = scan.times.get(id.slice(0, ID_PREFIX))
      if (ms !== undefined) done = doneAt(ms)
      else if (!seeking.has(id)) {
        if (seeking.size > 500) seeking.clear()
        seeking.add(id)
        const s = scan
        const path = transcriptPath
        const read: ReadText = (f, offset, length) => $.fs.read(f, { offset, length }) as Promise<string>
        // The engine writes the row about as the line first draws, so it reads again a few times.
        const look = (tries: number) => void sentAt(read, path, s, id).then(v => {
          if (v !== undefined) { seeking.delete(id); fileRows(() => {}); $.ui.invalidate('ui.render') }
          else if (tries > 0) void $.clock.after(RESCAN_MS, () => look(tries - 1))
          else seeking.delete(id)
        }, () => seeking.delete(id))
        look(RESCANS)
      }
    }
    if (wait) {
      const counts = ([[wait.agents.length, 'agent'], [wait.workflows, 'workflow']] as const).filter(([n]) => n > 0)
      if (!counts.length) return line
      // A corner until a done row of what it waits on lands below it, then a fork.
      return (
        <Box flexDirection="column" marginTop={covered ? -covered : undefined} hover={{ scope: group }}>
          {rail}
          <Box>
            <Text color="promptBorder">{turnForks.has(e.requestId) && (!isFolded || continued.has(e.requestId)) ? '├┄' : '╰┄'}</Text>
            <Text color="claude">◌</Text>
            <Text color="inactive"> Waiting on </Text>
            {counts.flatMap(([n, noun], i) => [
              ...(i ? [<Text color="inactive"> + </Text>] : []),
              <Text color="claude" bold>{String(n)}</Text>,
              <Text color="inactive">{` ${noun}${n === 1 ? '' : 's'}`}</Text>,
            ])}
            {count}
            <Text>{' '}</Text>
            {fill('┄')}
            {copyBox}
            {foldBox}
          </Box>
        </Box>
      )
    }
    // The │ row stands where the engine leaves its blank row, so the corner meets the rail.
    return (
      <Box flexDirection="column" marginTop={covered ? -covered : undefined} hover={{ scope: group }}>
        {rail}
        <Box>
          <Text color="promptBorder">{turnForks.has(id) && (!isFolded || continued.has(id)) ? '├─ ' : '╰─ '}</Text>
          {/* shortcut: the props carry no budget or hidden-messages count, so a line showing them loses them; keep the engine's line once one shows. */}
          {isFolded ? (
            <Box flexShrink={1} overflow="hidden">
              <Text color={MUTED} wrap="truncate-end">{`✻ ${e.props.word} for ${durationText(e.props.durationMs)}${done ? ` · done ${done}` : ''}`}</Text>
            </Box>
          ) : <Text color={MUTED}>{`✻ ${e.props.word} for ${durationText(e.props.durationMs)}${done ? ` · done ${done}` : ''} `}</Text>}
          {count}
          {isFolded && <Text>{' '}</Text>}
          {fill('─')}
          {copyBox}
          {foldBox}
        </Box>
      </Box>
    )
  })
  on('ui.render', { component: ['CommandOutput', 'Placed'] }, async ($, e, next) => {
    // Folio's own section rows: no reopen, break or prevRow write, so they never mark a foreign row.
    if (e.component === 'Placed' && e.props.plugin === 'folio') {
      if (e.surface !== 'terminal' || !e.viewport?.isFullscreen) return next(e)
      const elements = $.ui.resolve(e)
      const { Box, Text, Button } = elements
      const id = String(e.props.id)
      const key = rowKey(id)
      await landed($)
      // A row that draws proves its reply's rows still stand.
      const was = sectionRows.has(key) ? undefined : aside.get(key)
      if (was) {
        sectionRows.set(key, was)
        placeable.set(key, true)
        $.ui.invalidate('ui.render')
      }
      const s = sectionRows.get(key)
      // A saved row on screen with no record here stood through a /reload-plugins: take its reply's rows back, with no
      // new placement. After `--resume` none stands, so the reply draws whole.
      if (!s) {
        const rows = (await keptState($))?.value.rows[key]
        if (rows?.some(r => r.id === id) && !sectionRows.has(key)) {
          placeable.set(key, true)
          const split = rows.some(r => /t\d+$/.test(r.id))
          sectionRows.set(key, { rows: rows.map(r => ({ ...r, text: '' })), failed: false, preamble: '', blocked: true, room: 4, split })
          if (split) ended.set(key, () => {})
          $.ui.invalidate('ui.render')
        }
        return <Box />
      }
      const row = s?.rows.find(r => r.id === id)
      const range = row?.body === undefined ? undefined : { from: row.body, to: row.to ?? row.body }
      if (!s || s.failed || expanded || !row?.text) {
        const none = <Box />
        if (card) cardSlice(cardIo($, e), e, none, id, '', 0, next.signal.aborted)
        return none
      }
      const foldable = !!row.heading && !!Button
      const isFolded = foldable ? folded.has(id) : !row.heading && folded.has(sectionIdOf(id))
      const planned = () => (foldable ? planRows(key, s, ended.has(key)) : [])
      const body = isFolded ? row.held ?? '' : foldable ? bodyOf(row.text) : row.text
      const lit = flashed.row === id || !!flashed.rows?.includes(id)
      // Whether the row above ends in a drawn line, which stands in for a `##` head's or a label line's 2 blank rows.
      const at = s.rows.indexOf(row)
      const above = at > 0 ? s.rows[at - 1]!.text : s.preamble
      const ends = split(above)
      const afterLine = lineAt(ends, ends.length - 1, false, split(row.text)[0]) || /^-{3,}$/.test(above.trimEnd().split('\n').at(-1)!.trim())
      // The row below decides whether a separator ending this row draws.
      const below = s.rows[at + 1]?.text
      const after = below ? split(below)[0] : undefined
      // Only the ref's own row draws the open marker.
      const openHere = () => (card?.row === id ? card.key : '')
      const opened = openHere()
      const tree = `${id}:${e.viewport.columns}:${range?.from}-${range?.to}:${afterLine}:${after ? ('label' in after ? after.label : 'part') : ''}:${body}:${lit}:${opened}`
      const hit = sectionTrees.get(tree)
      let drawn = hit?.drawn
      const lines: ScreenLine[] = hit?.lines ?? []
      if (!drawn) {
        const refs = refsFor(key)
        drawn = body
          ? await drawText($, e as any, body, { first: false, indent: 2, own: true, refs, reach: true, lit, into: lines, body: isFolded ? undefined : range, afterLine: !foldable && afterLine, after }, next)
          : <Box />
        // A running turn still places rows, so a ref may miss now or point at an earlier reply until its own table places.
        const refMissed = running && findRefs(body).length > 0
        // A path or sha that missed is asked again after MISS_MS, and a code card's Run, Wrap and Hide change outside copy(): neither tree is kept.
        const missed = split(body).some(p => 'code' in p || ('text' in p ? hasUnlinked(p.text) : 'list' in p ? hasUnlinked(p.list) : 'table' in p && hasUnlinked(alignNumeric(p.table))))
        // A draw cut short may lack links the next one has.
        if (!missed && !refMissed && !next.signal.aborted && openHere() === opened) {
          if (sectionTrees.size > 500) sectionTrees.clear()
          sectionTrees.set(tree, { drawn, lines })
        }
      }
      if (!next.signal.aborted) setLines(id, lines)
      const cols = (e.viewport?.columns ?? 80) - 1
      const head = foldable ? (() => {
        // The engine wraps body text at the row less the rail's 2 cells, not at folio's card width.
        // A section cut into table rows counts its whole text, as its single row did.
        const sec = s.rows.some(r => r.id !== id && sectionIdOf(r.id) === id) ? s.cut?.sections[Number(id.slice(key.length + 2)) - 1]?.text : undefined
        // A blocked reply joins the later sections to this section's last row, so they fold with it.
        const full = sec === undefined ? row.text : [sec, planned().find(r => sectionIdOf(r.id) === id && r.after)?.after].filter(Boolean).join('\n')
        const hidden = foldCount(bodyOf(full), sec === undefined ? row.held : undefined, l => wrap(headingText(l), Math.max((e.viewport?.columns ?? 80) - 2, 4)).length)
        const top = row.heading!.startsWith('## ') && !afterLine && (at > 0 || !!s.preamble) ? 2 : 1
        return foldHead(elements, { id, heading: row.heading!, isFolded, hidden, cols, top, onPress: () => void pressFold($, id) })
      })() : undefined
      // An open section's body takes the heading's line in its own blank row, as in the live draw; a rule or `---` opener gets none.
      const first = body.split('\n', 1)[0]!
      const underLine = foldable && !isFolded && (!!body || planned().some(r => r.id === `${id}t1`)) && !first.startsWith('---') && !RULE.test(first)
      // Rail first so the text paints over it, as the reply rail does; a reach would cover the last letter of the row above.
      // shortcut: the rail ends at 200 rows; raise it once a longer section shows up.
      // A row cut by the view's top edge gets its rail at full length, so the row itself clips it.
      const frame = (under?: RenderElement[]) => (
        <Box flexDirection="column" overflow="hidden">
          <Box position="absolute" top={0} bottom={0} width={1} overflow="hidden"><Text color="promptBorder">{Array(200).fill('│').join('\n')}</Text></Box>
          {head}
          {underLine ? headLine(elements, 2) : null}
          {underLine && body && !first.startsWith('|') ? <Box marginTop={-1}>{drawn}</Box> : drawn}
          {under}
        </Box>
      )
      const bare = frame()
      const under = card && cardSlice(cardIo($, e), e, bare, id, `${isFolded}:${afterLine}:${range?.from}-${range?.to}:${body}`, 0, next.signal.aborted)
      const own = under ? frame(under) : bare
      // A bare reply draws no row of its own, so its first section reaches up over the prompt's engine rows instead.
      const prompt = id.endsWith('-s1') && isBare(key) ? [...promptReply].find(([, r]) => r.slice(0, ID_PREFIX) === key)?.[0] : undefined
      const imgs = prompt ? promptHeight(prompt, e.viewport.columns ?? 80) : 0
      if (!imgs) return own
      return (
        <Box flexDirection="column" marginTop={-imgs}>
          {Array.from({ length: imgs }, () => <Text color="promptBorder">│</Text>)}
          {own}
        </Box>
      )
    }
    // The same wait as folio's own rows, so after a reload the rows above are placed first.
    await reopen(e, () => $.session.messages({ last: 1 }))
    if (e.surface === 'terminal' && !breaks.has(e.requestId)) {
      breaks.add(e.requestId)
      prevRow = e.requestId
      takeTurn(false, (ms, f) => void $.clock.after(ms, f))
    }
    return next(e)
  })

  on('ui.render', { component: ['UserMessage', 'AssistantMessage', 'ToolGroup', 'ToolUse'] }, async ($, e, next) => {
    // Before any row is placed: after a reload a finish row can draw in the same pass as its launch row.
    if (e.component === 'ToolUse' && e.props.tool === 'Agent') {
      const { input, output } = e.props
      if (agents.size > 500) agents.clear()
      const args = (input ?? {}) as AgentRow & { subagent_type?: string }
      const known = agents.get(e.requestId)
      const resolved = (output as { resolvedModel?: string } | undefined)?.resolvedModel
      agents.set(e.requestId, { description: args.description ?? known?.description, model: resolved ?? known?.model ?? args.model, effort: known?.effort ?? args.effort, name: known?.name ?? args.name, type: known?.type ?? args.subagent_type })
      // After a reload no spawn hook ran: the launch row's output is what maps a later notification's agent id back.
      const spawnedId = (output as { agentId?: string } | undefined)?.agentId
      if (spawnedId) {
        if (spawned.size > 500) spawned.clear()
        spawned.set(spawnedId, e.requestId)
      }
    }
    if (e.component === 'ToolUse' && e.props.tool === 'Skill' && e.props.output?.status === 'forked' && e.props.output.background) {
      if (skills.size > 500) skills.clear()
      skills.set(e.requestId, String(e.props.input?.skill ?? ''))
    }
    const redraw = () => $.ui.invalidate('ui.render')
    const messages = () => $.session.messages({ last: 1 })
    await reopen(e, messages)
    // Folio draws a shell finish row only for a launch it saw live, so its first draw is new.
    place(redraw, (ms, f) => void $.clock.after(ms, f), e, e.component === 'UserMessage' && !placed.has(e.requestId) && isShellFinish(e))
    // A group grows as calls join it, so its calls are read on every draw.
    if (e.component === 'ToolGroup' && placed.has(e.requestId)) callIds.set(e.requestId, e.props.calls.map((c: ToolGroupCall) => c.tool_use_id).filter(Boolean))
    const agent = e.component === 'ToolUse' && e.props.tool === 'Agent' ? agents.get(e.requestId) : undefined
    const agentId = e.props.output?.agentId
    if (agent && !agent.name && agentId && !asked.has(agentId)) {
      if (asked.size > 500) asked.clear()
      asked.add(agentId)
      // The spawn hook fills a name Claude left out; the row's own input still lacks it.
      $.agent.list().catch(() => []).then((list: { id: string; name?: string }[]) => {
        const name = list.find(a => a.id === agentId)?.name
        // The entry is replaced on each render, so write to the current one.
        if (name) {
          agents.set(e.requestId, { ...agents.get(e.requestId), name })
          $.ui.invalidate('ui.render')
        }
      })
    }
    let hooked = await next(e)
    // The rail needs the reply's own row count for this width: onScreen is null while it is off screen.
    const isReply = e.component === 'AssistantMessage' && e.surface === 'terminal' && !!e.viewport?.isFullscreen && !!e.props.isFirstOfReply
    const prompt = e.component === 'AssistantMessage' && e.surface === 'terminal' && e.viewport?.isFullscreen ? [...promptReply].find(([, r]) => r === e.requestId)?.[0] : undefined
    if (isReply && !hideNow(e) && e.props.onScreen && typeof e.props.onScreen === 'object') {
      if (replyOf.size > 500) replyOf.clear()
      replyOf.set(`${e.requestId}:${e.viewport?.columns}`, e.props.onScreen.of)
    }
    // A group's own hook drops this row: the group's reach goes on outside it.
    const { lines: above, stop } = e.component === 'ToolGroup' ? { lines: 0, stop: false } : hookRowsAbove(e, (f, offset, length) => $.fs.read(f, { offset, length }) as Promise<string>, () => $.ui.invalidate('ui.render'), (ms, f) => void $.clock.after(ms, f))
    // The reply right after an image prompt reaches up over the engine's image rows, as the first framed row does.
    const imgs = prompt ? promptHeight(prompt, e.viewport?.columns ?? 80) : 0
    const known = replyOf.get(`${e.requestId}:${e.viewport?.columns}`)
    if (isReply && known !== undefined) {
      const prev = rowBefore.get(e.requestId)
      const isOpen = !!prev && (!!frameOf(prev)?.open || !!callIds.get(prev)?.some(id => frameOf(id)?.open))
      const hasGap = (prompt && !/^\/[\w:-]+(\s|$)/.test(prompts.get(prompt) ?? '')) || isOpen || e.requestId === reopenedAt || (!!prev && replies.has(prev))
      const sectioned = sectionRows.get(e.requestId.slice(0, ID_PREFIX))
      const parts = split(sectioned && !sectioned.failed ? sectioned.preamble : e.props.text)
      const at = Math.max(0, parts.findIndex(x => !('rule' in x)))
      // Each drawn leading rule takes 2 rows; a label line opens 2 rows down when no line comes before it.
      const lead = parts.slice(0, at).filter((x, k) => drawsRule(x, parts[k + 1])).length
      const opener = parts[at]
      // The engine's ● paints over the rail's row, so one top anchor fits views with and without the blank row above it.
      // `of` is the reply's own rows; reach rows sit outside it.
      const top = hasGap ? 0 : 2 * lead + (opener && 'label' in opener && !lead ? 2 : 1)
      const n = known - top
      if (n >= 1) {
        const { Box, Text } = $.ui.resolve(e)
        // A new key per fold state repaints the rail: the engine copies an unchanged cell with the arrow that sat over it.
        const folds = [...folded].filter(id => rowKey(id) === e.requestId.slice(0, ID_PREFIX)).join()
        hooked = (
          <Box flexDirection="column">
            <Box key={`rail:${folds}`} flexDirection="column" width={1} height={n} marginTop={top} marginBottom={-(top + n)}>{Array.from({ length: n }, () => <Text color="promptBorder">│</Text>)}</Box>
            {hooked}
          </Box>
        )
      }
    }
    let out = above ? reachOver($.ui.resolve(e), hooked, above, stop) : hooked
    // The engine leaves one blank line above a reply; under a break row it gets two, as above a prompt.
    if (e.component === 'AssistantMessage' && breaks.has(rowBefore.get(e.requestId) ?? '')) {
      const { Box } = $.ui.resolve(e)
      out = <Box flexDirection="column" marginTop={1}>{out}</Box>
    }
    // The turn's last reply block lights its turn line's Copy (the line's hook names the group).
    const turn = e.component === 'AssistantMessage' && e.surface === 'terminal' && e.viewport?.isFullscreen && transcriptPath ? scans.get(transcriptPath)?.turnOf.get(e.requestId.slice(0, ID_PREFIX)) : undefined
    if (turn) {
      const { Box } = $.ui.resolve(e)
      out = <Box flexDirection="column" hover={{ scope: `turn:${turn}` }}>{out}</Box>
    }
    if (!imgs) return out
    joinNote('reply', prompt!, { row: e.requestId, imgs })
    if (isBare(e.requestId.slice(0, ID_PREFIX))) return out
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column" marginTop={-imgs}>
        {Array.from({ length: imgs }, () => <Text color="promptBorder">│</Text>)}
        {out}
      </Box>
    )
  })

  // Each hook runs next even when dropping it: margin tracks the row in view on this chain.
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const isFolded = hideEditDiff && e.surface === 'terminal' && !e.props.isExpanded
    const edits = bashEdits.get(e.requestId)
    // The engine draws bashEditDiff under the row; folio's own row already shows the edit, where it draws one.
    const { bashEditDiff, ...rest } = (e.props.output ?? {}) as { bashEditDiff?: unknown }
    const isStripped = isFolded && !(e.props.isErrored && !e.viewport?.isFullscreen) && (scripts.has(e.requestId) ? !!e.viewport?.isFullscreen : true)
    const native = await next(isStripped && edits?.length && bashEditDiff && typeof e.props.output === 'object' ? { ...e, props: { ...e.props, output: rest } } : e)
    const seg = runs.has(e.requestId) ? segmentOf(e.requestId) : undefined
    // A lone edit's block goes through isEdit below; a running call's stays.
    const isLoneRow = !!e.viewport?.isFullscreen && !(e.props.tool in EDIT) && !members.get(e.requestId)?.call.isRunning && isLoneFold(e.props.tool, e.props.isErrored, members.get(e.requestId)?.call.isInterrupted ?? (e.props as { isInterrupted?: boolean }).isInterrupted, e.props.output, !!bashEdits.get(e.requestId)?.length)
    const isFoldRow = !!seg && (seg.ids.length > 1 || isLoneRow)
    const isEdit = isFoldRow || (runs.has(e.requestId) && editSummary(e.props.tool, e.props.output, e.props.isErrored)) || (!!bashEdits.get(e.requestId)?.length && !e.props.isErrored && !scripts.has(e.requestId)) || lostWrites.has(e.requestId)
    const isScriptRow = scripts.has(e.requestId) && !e.props.isErrored && !!e.viewport?.isFullscreen
    const isFailed = !!failedOf(e.requestId, e.props.tool, e.props.output, e.props.isErrored, members.get(e.requestId)?.call.isInterrupted ?? (e.props as { isInterrupted?: boolean }).isInterrupted)
    // No gap row, as the engine draws it; with no call row above it, it joins the card.
    if (isFolded && e.viewport?.isFullscreen && isEngineRow(e.props.tool, e.props.isErrored)) {
      if (!frameOf(e.requestId)) {
        if (unframed.size > 500) unframed.clear()
        unframed.add(e.requestId)
      }
      if (e.props.tool === 'Monitor') return onRail($.ui.resolve(e), e.requestId, e.viewport.columns, native, isInvalidInput(e.props.output))
      return framed($.ui.resolve(e), frameOf(e.requestId), e.viewport?.columns ?? 80, native, 1, 0, undefined, e.requestId, isInvalidInput(e.props.output))
    }
    if (!hideEditDiff || e.surface !== 'terminal' || e.props.isExpanded || !(isEdit || isScriptRow || isFailed || toolRow(e.props.tool, {}, e.props.output, e.props.isErrored))) return native
    const { Box } = $.ui.resolve(e)

    return <Box />
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const native = await next(e)
    const { tool, input, output, isRunning, isErrored, isInterrupted, isExpanded } = e.props
    // A Client draws nothing on mobile.
    if (!hideEditDiff || e.surface !== 'terminal' || isExpanded) return native
    // A result drawn first shows the engine diff until this row records the edit.
    if (!isRunning && !isInterrupted && adopt(e.requestId, output, String((input as { command?: unknown } | undefined)?.command ?? ''))) $.ui.invalidate('ui.render')
    const columns = e.viewport?.columns ?? 80
    const call: ToolGroupCall = { tool_use_id: e.requestId, tool, input, isRunning, isErrored, isInterrupted, output }
    if (runs.has(e.requestId) && remember(e.requestId, call)) $.ui.invalidate('ui.render')
    const seg = runs.has(e.requestId) ? segmentOf(e.requestId) : undefined
    // A result drawn first has no record yet; a run's owner draws every member's count.
    const summary = seg && tool in EDIT && !isRunning && !isInterrupted ? editSummary(tool, output, isErrored) : undefined
    if (seg && summary && !done.has(e.requestId)) {
      if (editOf.size > 500) editOf.clear()
      const file = String((input as { file_path?: string }).file_path)
      const diff = diffText(output)
      done.set(e.requestId, { file, summary, diff })
      editOf.set(e.requestId, [{ file, ...summary, diff }])
      if (seg.ids.length > 1) $.ui.invalidate('ui.render')
    }
    // Before the Bash, lost-write and running branches: a live Edit in a mixed run draws inside the fold.
    // A lone Edit or Write folds only with counts or a failure: a held edit or one with no diff keeps its native row.
    if (seg && (seg.ids.length > 1 || (e.viewport?.isFullscreen && !isRunning && isLoneFold(tool, isErrored, isInterrupted, output, !!bashEdits.get(e.requestId)?.length) && (!(tool in EDIT) || summary || isErrored)))) {
      const elements = $.ui.resolve(e)
      if (!('Client' in elements)) return native
      if (seg.owner !== e.requestId) return <elements.Box />
      const isLive = seg.calls.some(isGoing) || isHeld(seg.ids)
      if (isLive) {
        blinking.add(e.requestId)
        blink ??= $.clock.every(BLINK_MS, () => toggleBlink(() => $.ui.invalidate('ui.render')))
      }
      return foldCalls(elements, e.requestId, columns, await $.session.root().catch(() => ''), seg.calls, isLive) ?? native
    }
    // Where no fold is possible, as off the fullscreen layout, a failed call draws its own row.
    if (!isRunning && failedOf(e.requestId, tool, output, isErrored, isInterrupted)) {
      return failedRow($.ui.resolve(e), e.requestId, call, columns, await $.session.root().catch(() => ''))
    }
    // Before the Bash-write branch: a call that already wrote still shows its work line while it runs, and one that has not started shows it too.
    if (toolRows === 'simple' && e.viewport?.isFullscreen && (isRunning || (running && output === undefined)) && !isErrored && !isInterrupted && isLoneFold(tool, isErrored, isInterrupted)) {
      const elements = $.ui.resolve(e)
      const { Text } = elements
      blinking.add(e.requestId)
      blink ??= $.clock.every(BLINK_MS, () => toggleBlink(() => $.ui.invalidate('ui.render')))
      const root = await $.session.root().catch(() => '')
      return foldBlock(elements, frameOf(e.requestId), columns, [{ content: <Text wrap="truncate-end" color={MUTED}>{clip(workText(tool, input, root, columns), columns - 2)}</Text>, cell: workCell(Text) }], e.requestId)
    }
    const bashEdit = bashEdits.get(e.requestId)?.length ? bashEdits.get(e.requestId) : undefined
    // The root, not cwd(): a shell `cd` moves cwd(), and every row would shift with it.
    const name = namer(tool in EDIT || bashEdit ? await $.session.root().catch(() => '') : '', e.viewport?.columns)
    if (bashEdit) {
      // A failed write folds above; elsewhere it keeps the native row, as a plain file row would read as a success.
      if (isRunning || isInterrupted || isErrored) return native
      // A script folds above on the fullscreen layout; off it, it keeps the engine row.
      if (scripts.has(e.requestId)) return native
      const elements = $.ui.resolve(e)
      const { Box, Text } = elements
      const dot = <Text color="success">●</Text>
      return framed(elements, frameOf(e.requestId), columns, (
        <Box flexDirection="column">
          {bashEdit.map(c => textLine(elements, dot, [c.isNew ? 'Created' : EDIT.Edit!, name(c.file), <Text>
            {(c.add > 0 || c.isNew) && <Text color="success">+{c.add}</Text>}
            {(c.add > 0 || c.isNew) && c.del > 0 && ' '}
            {c.del > 0 && <Text color="error">−{c.del}</Text>}
          </Text>]))}
        </Box>
      ), bashEdit.length, 1, undefined, e.requestId)
    }
    // Without a record, as after a reload, a write keeps one row and not the engine's block.
    const command = tool === 'Bash' && !bashEdits.has(e.requestId) && !shells.has(e.requestId) ? String((input as { command?: unknown } | undefined)?.command ?? '') : ''
    if (command && !isRunning && !isErrored && !isInterrupted && writeTargets(command).length) {
      if (lostWrites.size > 500) lostWrites.clear()
      // The result block may have drawn before this row marked it.
      if (!lostWrites.has(e.requestId)) {
        lostWrites.add(e.requestId)
        $.ui.invalidate('ui.render')
      }
      const elements = $.ui.resolve(e)
      return textRow(elements, e.requestId, columns, <elements.Text color="success">●</elements.Text>, ['Ran', command.split('\n')[0]!, ''])
    }
    const isLive = isRunning && !isInterrupted && !isErrored && tool in RUNNING
    const other = isLive ? RUNNING[tool]!(input ?? {}, name) : !isRunning && !isInterrupted ? toolRow(tool, input, output, isErrored) : undefined
    if (isLive) {
      blinking.add(e.requestId)
      blink ??= $.clock.every(BLINK_MS, () => toggleBlink(() => $.ui.invalidate('ui.render')))
    }
    if (other) {
      const elements = $.ui.resolve(e)
      const { Text } = elements
      if (tool === 'Agent') return agentRow(elements, e.requestId, columns, other[2] as State, agents.get(e.requestId), other[1], other[2] === 'working' || other[2] === 'remote', undefined, undefined, opener($, e, (output as { agentId?: string } | undefined)?.agentId))
      if (tool === 'Skill') {
        const skill = String((input as { skill?: unknown } | undefined)?.skill ?? '')
        const fork = output as { status?: string; background?: boolean } | undefined
        if (isLive || fork?.status !== 'forked') return skillNode(elements, e.requestId, columns, isLive, skill)
        return agentRow(elements, e.requestId, columns, fork.background ? 'working' : 'done', undefined, '', !!fork.background, undefined, skill)
      }
      return textRow(elements, e.requestId, columns, isLive ? <Text color="inactive">{isLit ? '●' : ' '}</Text> : <Text color="success">●</Text>, other)
    }
    if (!seg) {
      if (!isEngineRow(tool, isErrored) || !e.viewport?.isFullscreen) return native
      // This row is placed now: a result row drawn before it can draw its rail.
      if (unframed.delete(e.requestId)) $.ui.invalidate('ui.render')
      if (isInvalidInput(output)) return native
      if (tool === 'Monitor') return onRail($.ui.resolve(e), e.requestId, columns, native)
      // The engine draws a blank row above the call row's text, so the rail runs 2 rows.
      return framed($.ui.resolve(e), frameOf(e.requestId), columns, native, 2, 1, undefined, e.requestId)
    }
    // A running lone Read, Grep or Glob call: one plain row; once done it folds above.
    if (e.viewport?.isFullscreen && isRunning && !isErrored && !isInterrupted && tool !== 'Bash' && !tool.startsWith('mcp__') && !(tool in EDIT) && !(tool in RUNNING)) {
      const liveLabel = kindOf(tool)[1]
      const arg = mainArg(input, await $.session.root().catch(() => ''), e.viewport?.columns)
      blinking.add(e.requestId)
      blink ??= $.clock.every(BLINK_MS, () => toggleBlink(() => $.ui.invalidate('ui.render')))
      const elements = $.ui.resolve(e)
      const { Text } = elements
      return textRow(elements, e.requestId, columns, <Text color="inactive">{isLit ? '●' : ' '}</Text>, [liveLabel, arg, ''])
    }
    // A lone call's native row still sits on the rail, 2 columns in.
    // SendMessage's native row is empty: framed, it would leave a bare rail stub.
    if (!summary && e.viewport?.isFullscreen && seg.ids.length === 1 && tool !== 'SendMessage') return framed($.ui.resolve(e), frameOf(e.requestId), columns, native, 1, 1, undefined, e.requestId)
    if (!summary) return native
    const elements = $.ui.resolve(e)
    const { Box } = elements
    const Client = 'Client' in elements ? elements.Client : undefined
    if (!Client) return native
    const row = (key: string, pieces: Piece[]) => <Client key={key} module="./fold.tsx" width="100%" height={1} props={{ pieces, lit: LIT }} />
    const self = done.get(e.requestId)!
    // Off the fullscreen layout, the only place an edit keeps its own row: a printed row cannot open.
    return framed(elements, frameOf(e.requestId), columns, (
      <Box flexDirection="column">
        {row(`fold:${e.requestId}`, [...head('●', 'success', self.summary.isNew ? 'Created' : EDIT[tool]!), { text: ' (', color: 'promptBorder' }, ...namePieces(name(self.file)), { text: ')', color: 'promptBorder' }, ...countPieces(self.summary.add, self.summary.del, self.summary.isNew)])}
      </Box>
    ), 1, 1, undefined, e.requestId)
  })

  on('ui.message', async ($, e, next) => {
    const element = typeof e.element === 'string' ? e.element : ''
    const isPress = !!(e.data as { press?: boolean } | undefined)?.press
    const file = isPress ? element.match(/^file:(.+):(\d+)$/) : null
    const group = isPress && element === `fold:${e.requestId}` ? e.requestId : undefined
    if (group) {
      toggleGroup(group)
      $.ui.invalidate('ui.render')
    } else if (file) {
      const edit = (bashEdits.get(file[1]!) ?? editOf.get(file[1]!))?.[+file[2]!]
      if (edit) await showInMargin($, { path: edit.file, diff: edit.diff })
    }

    return next(e)
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const native = await next(e)
    const { task } = e.props
    const fin = finishOf(e)
    if (!fin) return isNotice(e) && e.viewport?.isFullscreen ? onRail($.ui.resolve(e), e.requestId, e.viewport.columns, native) : native
    const columns = e.viewport?.columns ?? 80
    const { agent, arg, ended, skill, agentId } = fin
    const elements = $.ui.resolve(e)
    // Solid: the work has joined back; only its launch row keeps the background dash.
    if (agent || skill !== undefined) return agentRow(elements, e.requestId, columns, ended, agent, arg, false, task.durationMs, skill, opener($, e, agentId))
    const tag = task.durationMs === undefined ? ended : `${ended} · ${durationText(task.durationMs)}`
    const id = `finish:${e.requestId}`
    const seg = segmentOf(id)
    // Joined with other rows: the run's owner draws the fold, the rest an empty Box.
    if (seg && seg.calls.length > 1) {
      if (seg.owner !== id) return <elements.Box />
      const isLive = seg.calls.some(isGoing) || isHeld(seg.ids)
      if (isLive) {
        blinking.add(e.requestId)
        blink ??= $.clock.every(BLINK_MS, () => toggleBlink(() => $.ui.invalidate('ui.render')))
      }
      return foldCalls(elements, e.requestId, columns, await $.session.root().catch(() => ''), seg.calls, isLive) ?? native
    }
    // Off the fullscreen layout a printed row cannot open, so it keeps the command.
    if (!e.viewport?.isFullscreen) return textRow(elements, e.requestId, columns, <elements.Text color={stateColour(ended)}>◼</elements.Text>, ['Bash', arg, <elements.Text color={stateColour(ended)}>{tag}</elements.Text>])
    // Folds like a 1-command run; a press opens it to the command.
    const title: Piece[] = toolRows === 'simple' ? [{ text: 'Used 1 tool', color: FAINT }, { text: '  ' }, { text: tag, color: FAINT }]
      : [{ text: 'Ran', bold: true }, { text: ' (', color: 'promptBorder' }, { text: '1', color: 'claude' }, { text: ' command' }, { text: ')', color: 'promptBorder' },
        { text: '  ' }, { text: tag, color: stateColour(ended) }]
    // No id: the launch row already draws the files the command wrote.
    const call: ToolGroupCall = { tool: 'Bash', input: { command: arg }, isRunning: false, isErrored: false, isInterrupted: false }
    return foldCalls(elements, e.requestId, columns, '', [call], false, title, ended) ?? native
  })

  // stream.mjs draws a streaming reply's lines at this width.
  // ` full` tells it folio's turn line closes a TL;DR reply, so it leaves out its own closing line.
  on('ui.render', { component: ['UserMessage', 'AssistantMessage'] }, async ($, e, next) => {
    const columns = e.surface === 'terminal' ? e.viewport?.columns : undefined
    const full = columns && e.viewport?.isFullscreen ? ' full' : ''
    if (full) chatLive = true
    let sid = ''
    try { if (columns) sid = await $.session.id() } catch {}
    // Keyed by session too: a /clear can go on under a new id with no session.end reaching folio.
    if (sid && `${sid}:${columns}${full}` !== wroteColumns) {
      if (wroteColumns && !wroteColumns.startsWith(`${sid}:`)) closeCard($)
      wroteColumns = `${sid}:${columns}${full}`
      try {
        const dir = await privateDir($)
        if (dir) await $.fs.write(`${dir}/cols-${sid}`, `${columns}${full}`)
        // The placing file stands before the first reply draws, so stop-wait.mjs never takes this live chat for one with no file.
        if (full) mark($, placing)
      } catch {
        // The engine aborts a draw that a handoff's prompt replaces: the next one writes. The id stays, so a new session still closes the card.
        wroteColumns = `${sid}:`
      }
    }
    return next(e)
  })

  // A hook's text is fixed when printed; drawn here, the lines follow a resize or a docked pane.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    // A summary block split up would repeat the engine's ` · summary` mark per chunk.
    if (e.props.isSummary) {
      note(e.requestId, 'summary', { split: false, reason: 'summary block' })
      return next(e)
    }
    const key = e.requestId.slice(0, ID_PREFIX)
    if (!refOrder.has(key) && refOrder.size >= 500) {
      const oldest = refOrder.values().next().value!
      refOrder.delete(oldest)
      replyText.delete(oldest)
    }
    refOrder.add(key)
    let blocks = replyText.get(key)
    if (!blocks) replyText.set(key, (blocks = new Map()))
    blocks.set(e.requestId, e.props.text)
    const live = e.surface === 'terminal' && !!e.viewport?.isFullscreen
    // Saved rows come back only once one of them draws: until then the reply draws whole, as placing it again would
    // double the rows still on screen after a reload or a /branch.
    await landed($)
    if (live && !placeable.has(key) && !sectionRows.has(key) && ((await keptState($))?.value.rows[key]?.length || aside.has(key)) && !sectionRows.has(key)) placeable.set(key, false)
    // Past the store read: Stop resumes only after this run, so it sees the `s.last` set below.
    const hash = drawnHash(String(e.props.text ?? '').trim())
    if (drawn.size > 500) drawn.clear()
    drawn.add(hash)
    drew?.(hash)
    if (live && !placing.recent.includes(hash)) {
      if (placing.recent.push(hash) > 20) placing.recent.shift()
      mark($, placing)
    }
    if (!placeable.has(key)) {
      if (placeable.size > 500) placeable.clear()
      // A placed reply stays so past the clear. An old reply can first draw on a scroll up, mid-turn.
      placeable.set(key, sectionRows.has(key) || live && running && !oldLine([key]))
    }
    const cut = live && placeable.get(key) ? cutSections(e.props.text) : undefined
    const draw = async (source: string, after?: Part) => {
      const folds = live && !expanded ? cutSections(source) : undefined
      const into: ScreenLine[] = []
      // A slash command's prompt gets no card, so no time row takes a blank row above the reply.
      const afterPrompt = [...promptReply].some(([p, r]) => r === e.requestId && !/^\/[\w:-]+(\s|$)/.test(prompts.get(p) ?? ''))
      const drawn = await drawText($, e, source, { first: !!e.props.isFirstOfReply, indent: e.props.isFirstOfReply ? 2 : 0, own: false, refs: refsFor(key), reach: live && !expanded, into, afterPrompt, after, folds: folds && { key, cut: folds } }, next)
      if (!next.signal.aborted) setLines(e.requestId, into)
      // The outer hook's blank line under a break row is inside `onScreen.of`.
      const under = card && !hideNow(e) && cardSlice(cardIo($, e), e, drawn, e.requestId, source, breaks.has(rowBefore.get(e.requestId) ?? '') ? 1 : 0, next.signal.aborted)
      if (!under) return drawn
      const { Box } = $.ui.resolve(e)
      return <Box flexDirection="column">{drawn}{under}</Box>
    }
    if (!cut) return draw(e.props.text)
    let s = sectionRows.get(key)
    if (!s) {
      if (sectionRows.size > 500) {
        sectionRows.clear()
        ownRows.clear()
      }
      sectionRows.set(key, s = { rows: [], failed: false, preamble: '', blocked: false, room: 4, split: true })
      noteSections(key, 'cut', { sections: cut.sections.length, bare: !cut.preamble })
    }
    if (s.failed) {
      noteSections(key, 'whole', { reason: 'place failed' })
      return draw(e.props.text)
    }
    s.cut = cut
    s.room = Math.max((e.viewport?.columns ?? 80) - 4, 4)
    s.preamble = cut.preamble
    ownRows.set(key, e.requestId)
    if (expanded) return draw(e.props.text)
    // A row that is neither this reply nor one of its own rows landed after it: later text joins the last row.
    if (!s.blocked && prevRow && prevRow !== e.requestId && !s.rows.some(r => r.requestId === prevRow)) {
      s.blocked = true
      noteSections(key, 'joined', { row: prevRow })
      if (!s.rows.length) {
        s.failed = true
        noteSections(key, 'whole', { reason: 'foreign row before placement' })
        return draw(e.props.text)
      }
    }
    const sec = s
    const wasEnded = ended.has(key)
    const changed = fillSections(key, sec)
    placing.busy++
    mark($, placing)
    s.last = (s.last ?? Promise.resolve()).then(async () => {
      let added = false
      while (!sec.blocked && !sec.failed && sec.cut) {
        const want = planRows(key, sec, ended.has(key)).find(r => !sec.rows.some(x => x.id === r.id))
        if (!want) break
        const id = want.id
        // Asked here, not at the draw, which would hold up the streaming reply.
        if (!sec.rows.length && endedBefore(await scanned($, scans, transcriptPath, key), key)) {
          sec.failed = true
          placeable.set(key, false)
          noteSections(key, 'whole', { reason: 'old reply' })
          break
        }
        if (!running) {
          if (sec.rows.length) sec.blocked = true
          else sec.failed = true
          noteSections(key, sec.rows.length ? 'joined' : 'whole', { reason: 'turn ended' })
          break
        }
        let placed
        try { placed = await $.ui.place({ id }) } catch { placed = { isPlaced: false as const } }
        // A table or rest row that does not land joins the rows placed so far; a heading or end row fails the reply.
        const piece = want.heading === undefined && id !== `${key}-e`
        if (!placed.isPlaced || (piece && !placed.requestId)) {
          if (piece) {
            sec.blocked = true
            noteSections(key, 'joined', { reason: 'place refused', id })
            added = true
          } else {
            sec.failed = true
            noteSections(key, 'whole', { reason: 'place refused', id })
          }
          break
        }
        sec.rows.push({ id, heading: want.heading, room: roomOf(key, sec, Number.parseInt(id.slice(key.length + 2), 10) - 1), requestId: placed.requestId, text: '' })
        void keep($, key, sec.rows)
        lastSectioned = key
        noteSections(key, 'placed', { row: id, requestId: placed.requestId })
        added = true
        fillSections(key, sec)
      }
      if (sec.blocked && fillSections(key, sec)) added = true
      if (added || sec.failed) $.ui.invalidate('ui.render')
    }).catch(() => {}).then(() => {
      placing.busy--
      mark($, placing)
      if (wasEnded) ended.get(key)?.()
    })
    if (changed) $.ui.invalidate('ui.render')
    return draw(cut.preamble, cut.sections[0] ? { text: cut.sections[0].heading, head: true } : split(cut.end)[0])
  })
}
