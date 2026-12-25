import { widthOf as cells } from './markdown'

const graphemes = new Intl.Segmenter()
const pieces = (text: string) => [...graphemes.segment(text)].map(s => s.segment)

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g

export { cells }

// The prompt as typed: paste tag lines are the engine's, not the user's, and so is the line break before a closing one.
export const unpaste = (text: string) =>
  text.replace(/^<pasted_content id="[^"]*">$\n?/gm, '').replace(/\n?^<\/pasted_content id="[^"]*">$/gm, '')

// Display only: the sent text keeps its tabs, controls, blank lines and paste tags.
export const tidy = (text: string) =>
  unpaste(text).replace(/\t/g, ' ').replace(CONTROLS, '')
    .replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '').replace(/\n(?:[ \t]*\n){2,}/g, '\n\n')

// Rows that lines of these cell widths take at `room` cells; a blank line takes one.
export const textRows = (widths: number[], room: number) => widths.reduce((sum, w) => sum + Math.max(1, Math.ceil(w / room)), 0)

// Word wrap to `room` cells, keeping indentation and space runs; a word longer than room is cut by grapheme, taking at least one per line.
export const wrap = (text: string, room: number) => text.split('\n').flatMap(para => {
  const out: string[] = []
  let line = ''
  for (const word of para.split(/(?<= )/)) {
    const next = line + word
    if (cells(next.trimEnd()) <= room) { line = next; continue }
    if (line) out.push(line.trimEnd())
    line = ''
    let width = 0
    for (const g of pieces(word)) {
      const gw = cells(g)
      if (line && width + gw > room) { out.push(line); line = ''; width = 0 }
      line += g
      width += gw
    }
  }
  if (line || !out.length) out.push(line.trimEnd())
  return out
})

const ASK_HEADING = "\n\n## User's ask\n\n"

export function splitAsk(text: string): { note: string; ask: string } {
  // The last heading is primer's join, so a note that quotes the heading keeps its text.
  const at = text.lastIndexOf(ASK_HEADING)
  return at < 0 ? { note: text, ask: '' } : { note: text.slice(0, at), ask: text.slice(at + ASK_HEADING.length) }
}

export function foldLines(lines: string[], keep: number): { shown: string[]; hidden: number } {
  return lines.length >= 13 ? { shown: lines.slice(0, keep), hidden: Math.max(0, lines.length - keep) } : { shown: lines, hidden: 0 }
}

export type FramePiece = { text: string; color?: string; bold?: boolean }

// Rule cells either side of a label; the 4 is two arrows, each with a space.
export function foldFill(width: number, labelCells: number): { left: number; right: number } {
  const fill = Math.max(0, width - labelCells - 4)
  const left = Math.floor(fill / 2)
  return { left, right: fill - left }
}

// head: arrow, left fill, space, label. tail: space, right fill, end arrow.
export function framePieces(width: number, arrow: string, label: FramePiece[], end: string): { head: FramePiece[]; tail: FramePiece[] } {
  const { left, right } = foldFill(width, cells(label.map(p => p.text).join('')))
  const border = (text: string): FramePiece => ({ text, color: 'promptBorder' })
  return {
    head: [border(arrow), ...(left ? [border('╌'.repeat(left))] : []), border(' '), ...label],
    tail: [border(' '), ...(right ? [border('╌'.repeat(right))] : []), border(end)],
  }
}

export const shouldScroll = (onScreen: { first: number } | null | undefined, rowsAbove: number) =>
  !!onScreen && onScreen.first > rowsAbove

// A card that draws null is wholly above the window, so only the closing line must be on screen.
export const foldNeedsScroll = (card: { first: number } | null | undefined, line: object | null | undefined) =>
  !!line && (!card || shouldScroll(card, 0))

// An open's scroll puts the card's top at the window's top, so it is sent only when the pressed fold row stays in the window.
export const opensInView = (rowsAbove: number, rows: number | undefined) => rows === undefined || rowsAbove < rows

// A reduce, because Math.max(...lines) throws on a very long list.
export const widest = (lines: string[]) => lines.reduce((m, l) => Math.max(m, cells(l)), 0)

export const stamp = (ms: number, now = Date.now()) => {
  const d = new Date(ms)
  const hm = d.toTimeString().slice(0, 5)
  const [weekday, month] = d.toDateString().split(' ')
  return d.toDateString() === new Date(now).toDateString() ? hm : `${weekday} ${d.getDate()} ${month} ${hm}`
}

// The turn line's `done 3:12 am`, in the engine's own 12-hour form.
export const doneAt = (ms: number) => {
  const d = new Date(ms)
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`
}

export type ReadText = (path: string, offset: number, length: number) => Promise<string>
// `rows`: per prompt id prefix, the text of each attachment row the engine draws under its card; `last` is the prompt still collecting them.
// `calls`: the same per tool call id, for a tool hook's rows; `results`: calls whose result was read, so their rows are all in.
// `drawn`: per tool call id, the rows the engine draws right under the call's own row, chained from its result; `callOf`: per result, hidden row or attachment uuid, the call it chains from.
// `stops`: per reply id prefix or tool call id right after stop hook rows, the text of each row the engine draws there ('' for the `∷ Ran N stop hooks` row); `stopChain`: the summary or reply block the next reply block chains from, with the texts it takes; `hidden` when that block is a call that draws no row.
// `owner`: per prompt or attachment uuid, the prompt id prefix whose card the rows chained from it draw under.
// `answers`: per turn line id prefix, the text of the turn's last reply block; `turnOf` maps that block's id prefix back to the turn.
// `lastText` and `lastTextRow`: the newest reply block read.
// `lineOf`: per row id prefix or tool call id, the turn line of its finished turn; `cardOf`: per turn line, the id prefix of the turn's prompt.
// `followUps`: turn lines of turns a finish note started; `waited`: lines that waited on agents and joined the follow-up turn. `turn`: the turn still being read.
// `widths`: per reply row, the cells of each text line; `textWidths`: the same per turn line, for all its replies.
export type Scan = { lineOf: Map<string, string>; widths: Map<string, number[]>; textWidths: Map<string, number[]>; cardOf: Map<string, string>; followUps: Set<string>; waited: Set<string>; turn: Turn; answers: Map<string, string>; turnOf: Map<string, string>; lastText: string; lastTextRow: string; offset: number; times: Map<string, number>; rows: Map<string, string[]>; calls: Map<string, string[]>; drawn: Map<string, string[]>; callOf: Map<string, string>; results: Set<string>; owner: Map<string, string>; stops: Map<string, string[]>; stopChain: { last: string; texts: string[]; hidden?: boolean }; last: string; run: Promise<unknown>; skipping: boolean }
// `ids`: each row's uuid to the number of keys the turn had by then.
type Turn = { ids: Map<string, number>; keys: string[]; card?: string; replied?: boolean; follows?: boolean; noted?: boolean; above?: { line: string; keys: string[]; card?: string; waits: boolean } }
const newTurn = (above?: Turn['above']): Turn => ({ ids: new Map(), keys: [], above })
export const newScan = (): Scan => ({ lineOf: new Map(), widths: new Map(), textWidths: new Map(), cardOf: new Map(), followUps: new Set(), waited: new Set(), turn: newTurn(), answers: new Map(), turnOf: new Map(), lastText: '', lastTextRow: '', offset: 0, times: new Map(), rows: new Map(), calls: new Map(), drawn: new Map(), callOf: new Map(), results: new Set(), owner: new Map(), stops: new Map(), stopChain: { last: '', texts: [] }, last: '', run: Promise.resolve(), skipping: false })

// Attachment types the engine's renderer draws as one `⎿` row; any other type renders null (Claude Code 2.1.335).
// `already_read_file`, a mention of a file read before, draws as `⎿ Read <file>` (2.1.351).
const DRAWN = new Set(['file', 'directory', 'at_mention_reference', 'compact_file_reference', 'nested_memory', 'dynamic_skill', 'hook_system_message', 'skill_listing', 'agent_listing_delta', 'hook_blocking_error', 'already_read_file'])
const draws = (a: { type?: string; isInitial?: boolean; hookEvent?: string; addedTypes?: string[]; builtInPluginTypes?: string[] }) =>
  a.type === 'skill_listing' ? !a.isInitial
    : a.type === 'agent_listing_delta' ? !a.isInitial && (a.addedTypes ?? []).some(t => !(a.builtInPluginTypes ?? []).includes(t))
    : a.type === 'hook_blocking_error' ? a.hookEvent !== 'Stop' && a.hookEvent !== 'SubagentStop'
      : DRAWN.has(a.type ?? '')
const ATTACHMENT = /"attachment":\{"type":"(\w+)"/
// Margin's intent report: its row draws nothing, so it must not break a run of edits.
export const INTENT_TOOL = 'mcp__margin__intent'
// Tools drawn as an empty row, by another plugin or the engine: folio never folds, counts or joins them.
export const HIDDEN_TOOLS = new Set(['mcp__primer__compact_draft', 'ListAgents'])
// The uuid of the tool result row that answers `parent`, else ''.
const resultOf = (line: string, parent: string) => {
  if (!line.includes('"tool_result"')) return ''
  try {
    const row = JSON.parse(line)
    return row.parentUuid === parent && typeof row.uuid === 'string' ? row.uuid : ''
  } catch { return '' }
}
// A tool hook's row follows its call, not the prompt.
const TOOL_HOOKS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure'])
// Only a hook message is long enough to wrap; '' stands for a one-line row.
const rowText = (a: { type?: string; hookName?: string; content?: unknown }) =>
  a.type === 'hook_system_message' ? `${a.hookName} says: ${String(a.content ?? '')}` : ''
// The engine wraps a `  ⎿  ` row's text in what that 5-column prefix leaves (66 columns, 2.1.332).
export const rowLines = (texts: string[] | undefined, columns: number) =>
  (texts ?? []).reduce((sum, t) => sum + (t ? wrap(t, Math.max(columns - 5, 1)).length : 1), 0)
const add = (map: Map<string, string[]>, key: string, text: string) => map.set(key, [...(map.get(key) ?? []), text])

const bytes = (s: string) => new TextEncoder().encode(s).length

// Files a transcript row under its turn's closing line, by the same rules as rows that draw live.
const fileLine = (scan: Scan, line: string) => {
  if (!line.includes('"parentUuid":') || line.includes('"isSidechain":true')) return
  const turn = scan.turn
  if (line.includes('"type":"tool_result"') || !/"type":"(?:user|assistant|queued_command)"|"subtype":"turn_duration"/.test(line)) {
    for (const m of line.matchAll(/"uuid":"([^"]+)"/g)) turn.ids.set(m[1]!, turn.keys.length)
    return
  }
  let row: any
  try { row = JSON.parse(line) } catch { return }
  if (typeof row.uuid !== 'string') return
  const key = row.uuid.slice(0, ID_PREFIX)
  if (row.subtype === 'turn_duration') {
    for (const k of turn.keys) scan.lineOf.set(k, row.uuid)
    scan.textWidths.set(row.uuid, turn.keys.flatMap(k => scan.widths.get(k) ?? []))
    if (turn.card) scan.cardOf.set(row.uuid, turn.card)
    if (turn.follows) scan.followUps.add(row.uuid)
    scan.turn = newTurn({ line: row.uuid, keys: turn.keys, card: turn.card, waits: row.pendingBackgroundAgentCount > 0 })
    return
  }
  const queued = row.attachment?.type === 'queued_command' ? row.attachment : undefined
  const isPrompt = row.type === 'user' && !row.isMeta
  const cutTo = (n: number) => {
    turn.keys.length = Math.min(turn.keys.length, n)
    if (!turn.card || turn.keys.includes(turn.card)) return
    turn.card = undefined
    turn.replied = false
  }
  // A prompt replaces every row written after its parent, by a rewind; a slash command's hidden row comes first.
  if (isPrompt || line.includes('"content":"<local-command-caveat>')) cutTo(turn.ids.get(row.parentUuid) ?? 0)
  turn.ids.set(row.uuid, turn.keys.length)
  if (!queued && !isPrompt && row.type !== 'assistant') return
  const content = row.message?.content
  const blocks: any[] = Array.isArray(content) ? content : []
  const kind = (queued ?? row).origin?.kind
  if (isPrompt && kind === 'task-notification' && !turn.keys.length && turn.above) {
    turn.above.keys.push(key)
    scan.lineOf.set(key, turn.above.line)
    turn.noted = true
    return
  }
  const text = blocks.length ? String(blocks.find(b => b?.type === 'text')?.text ?? '') : String(content ?? '')
  const isAsk = (queued ? queued.commandMode === 'prompt' : isPrompt) && (!kind || kind === 'human')
    && !row.isCompactSummary && !/^\[Request interrupted|<command-name>|<local-command|^<bash-/.test(text)
  if (turn.noted && !isAsk) {
    const above = turn.above!
    if (above.waits) {
      turn.keys = [...above.keys, above.line.slice(0, ID_PREFIX)]
      turn.card = above.card
      scan.cardOf.delete(above.line)
      scan.followUps.delete(above.line)
      scan.waited.add(above.line)
    }
    turn.follows = !turn.card
    turn.replied = true
  }
  turn.noted = false
  if (row.type === 'assistant') {
    turn.replied = true
    scan.widths.set(key, blocks.filter(b => b?.type === 'text' && b.text?.trim()).flatMap(b => String(b.text).split('\n').map(cells)))
  }
  // A prompt cancelled before any reply is part of no turn.
  if (isAsk && isPrompt && turn.card && !turn.replied) cutTo(0)
  if (isAsk) turn.card ??= key
  turn.keys.push(key, ...blocks.filter(b => b?.type === 'tool_use' && typeof b.id === 'string').map(b => b.id))
  turn.ids.set(row.uuid, turn.keys.length)
}

// Reads at least once, so a known prompt still collects attachment rows written after it.
const scanMore = async (read: ReadText, path: string, scan: Scan, found: () => boolean, chunk: number) => {
  for (let first = true; first || !found(); first = false) {
    let text = await read(path, scan.offset, chunk)
    if (!text) break
    const full = bytes(text) >= chunk
    let dropped = false
    if (scan.skipping) {
      const i = text.indexOf('\n')
      if (i < 0) { if (!full) break; scan.offset += chunk; continue }
      const head = text.slice(0, i)
      // a read that starts mid-character decodes each cut byte as one U+FFFD
      const cut = /^\uFFFD*/.exec(head)![0].length
      scan.offset += cut + bytes(head.slice(cut)) + 1
      text = text.slice(i + 1)
      scan.skipping = false
      dropped = true
    }
    const lines = text.split('\n')
    lines.pop()
    for (const line of lines) {
      scan.offset += bytes(line) + 1
      fileLine(scan, line)
      const kind = ATTACHMENT.exec(line)?.[1]
      // An attachment whose kind the regex missed is found by its row type.
      if (kind ? kind !== 'queued_command' : line.includes('"type":"attachment"') && !line.includes('"queued_command"')) {
        try {
          const row = JSON.parse(line)
          // Attachments chain from their prompt by parentUuid, so rows written between them don't break the run.
          const owner = scan.owner.get(row.parentUuid)
          if (owner && typeof row.uuid === 'string') scan.owner.set(row.uuid, owner)
          // So do attachments from a call's result, such as a folder's CLAUDE.md that a Read loaded.
          const call = scan.callOf.get(row.parentUuid)
          if (call && typeof row.uuid === 'string') scan.callOf.set(row.uuid, call)
          const a = row.attachment
          if (!DRAWN.has(a?.type) || !draws(a)) continue
          if (typeof a.toolUseID === 'string' && TOOL_HOOKS.has(a.hookEvent)) add(scan.calls, a.toolUseID, rowText(a))
          else if (owner) add(scan.rows, owner, rowText(a))
          else if (call) add(scan.drawn, call, rowText(a))
        } catch {}
        continue
      }
      // Log rows such as api-request-blob carry no parentUuid and draw nothing; an escaped one in their text can't match.
      if (!line.includes('"parentUuid":')) continue
      // Any other row, such as the reply, ends the run of attachments under the card.
      scan.last = ''
      // Every reply block chained from a summary with context sits under its rows, whichever block draws first.
      const stop = line.includes('"subtype":"stop_hook_summary"')
      if (stop || line.includes('"type":"assistant"')) {
        try {
          const row = JSON.parse(line)
          const chain = scan.stopChain
          // A tool row is keyed by its call id, not by its block's uuid.
          const blocks: any[] = Array.isArray(row.message?.content) ? row.message.content : []
          const uses = blocks.filter(c => c?.type === 'tool_use' && typeof c.id === 'string')
          const said = blocks.filter(c => c?.type === 'text').map(c => String(c.text ?? '')).join('\n\n')
          if (row.type === 'assistant' && said.trim()) { scan.lastText = said; scan.lastTextRow = String(row.uuid ?? '').slice(0, ID_PREFIX) }
          const calls: string[] = uses.map((c: any) => c.id)
          const hidden = uses.length > 0 && uses.every((c: any) => c.name === INTENT_TOOL || HIDDEN_TOOLS.has(c.name))
          // Thinking with text draws its own line, so only empty thinking counts.
          const silent = blocks.length > 0 && blocks.every(c => c?.type === 'thinking' && !c.thinking)
          // A row that draws nothing hands on what it chains from, the card or the call above, keyed by its uuid and call ids.
          if (hidden || silent) {
            const owner = scan.owner.get(row.parentUuid)
            const call = scan.callOf.get(row.parentUuid)
            for (const id of [row.uuid, ...calls]) if (typeof id === 'string') { if (owner) scan.owner.set(id, owner); else if (call) scan.callOf.set(id, call) }
            // The run of rows under the card goes on past it.
            if (hidden && owner) scan.last = owner
          }
          if (stop) {
            const ctx = (Array.isArray(row.hookAdditionalContext) ? row.hookAdditionalContext : []).filter((c: unknown) => typeof c === 'string' && c)
            scan.stopChain = { last: row.uuid, texts: ctx.length ? ['', ...ctx.map((c: string) => `Stop hook says: ${c}`)] : [] }
          } else if (chain.texts.length && row.parentUuid === chain.last && typeof row.uuid === 'string') {
            scan.stops.set(row.uuid.slice(0, ID_PREFIX), chain.texts)
            for (const id of calls) scan.stops.set(id, chain.texts)
            chain.last = row.uuid
            // A call that draws no row passes the stop rows on to the row after its result.
            chain.hidden = hidden
            // A reply's text takes the stop rows: a call after it sits under the reply, not under them.
            if (blocks.some(c => c?.type === 'text' && String(c.text ?? '').trim())) chain.texts = []
          } else {
            chain.texts = []
            // A known empty entry stops the next draws reading again for a reply with no stop rows.
            if (typeof row.uuid === 'string') scan.stops.set(row.uuid.slice(0, ID_PREFIX), [])
            for (const id of calls) scan.stops.set(id, [])
          }
        } catch {}
        continue
      }
      const after = scan.stopChain.hidden ? resultOf(line, scan.stopChain.last) : ''
      if (after) scan.stopChain = { last: after, texts: scan.stopChain.texts }
      else scan.stopChain.texts = []
      // A turn line's done time is its turn_duration row's.
      if (line.includes('"subtype":"turn_duration"')) {
        try {
          const row = JSON.parse(line)
          const ms = Date.parse(row.timestamp)
          if (typeof row.uuid === 'string') {
            const id = row.uuid.slice(0, ID_PREFIX)
            if (Number.isFinite(ms)) scan.times.set(id, ms)
            if (scan.lastText) scan.answers.set(id, scan.lastText)
            if (scan.lastTextRow) scan.turnOf.set(scan.lastTextRow, id)
          }
        } catch {}
        // The next turn's reply starts fresh, so a turn with no text has no Copy.
        scan.lastText = scan.lastTextRow = ''
        continue
      }
      if (!line.includes('"type":"user"') && !line.includes('"queued_command"')) continue
      try {
        const row = JSON.parse(line)
        const ms = Date.parse(row.timestamp)
        const sent = row.type === 'user' || (row.type === 'attachment' && row.attachment?.type === 'queued_command')
        if (sent && typeof row.uuid === 'string' && Number.isFinite(ms)) scan.times.set(row.uuid.slice(0, ID_PREFIX), ms)
        const results = Array.isArray(row.message?.content) ? row.message.content.filter((c: { type?: string }) => c?.type === 'tool_result') : []
        for (const c of results) if (typeof c.tool_use_id === 'string') scan.results.add(c.tool_use_id)
        const answered = results[results.length - 1]?.tool_use_id
        const owner = typeof answered === 'string' ? scan.owner.get(answered) : undefined
        if (owner && typeof row.uuid === 'string') scan.owner.set(row.uuid, scan.last = owner)
        // A hidden row, such as a skill's body, can sit between a result and its attachments: it passes the call on.
        const id = owner ? undefined : (typeof answered === 'string' ? scan.callOf.get(answered) ?? answered : undefined) ?? (row.isMeta ? scan.callOf.get(row.parentUuid) : undefined)
        if (typeof id === 'string' && typeof row.uuid === 'string') scan.callOf.set(row.uuid, id)
        const tool = typeof id === 'string' || results.length > 0
        if (sent && typeof row.uuid === 'string' && !tool) scan.owner.set(row.uuid, scan.last = row.uuid.slice(0, ID_PREFIX))
      } catch {}
    }
    if (!lines.length) {
      if (dropped) continue
      if (!full) break
      // shortcut: a prompt row longer than chunk gets no time, and an attachment that long breaks its prompt's chain,
      // so neither it nor the drawn attachments after it get a rail row; read on to its end if users paste or mention that much
      scan.offset += chunk
      scan.skipping = true
    }
  }
}

// The engine renames a multi-block message id by zeroing its last 12 characters, so rows match on the first 24.
export const ID_PREFIX = 24

export function sentAt(read: ReadText, path: string, scan: Scan, id: string, chunk = 4 * 1024 * 1024): Promise<number | undefined> {
  if (!path) return Promise.resolve(undefined)
  scan.run = scan.run.then(() => scanMore(read, path, scan, () => scan.times.has(id), chunk)).catch(() => {})
  return scan.run.then(() => scan.times.get(id.slice(0, ID_PREFIX)))
}

// Reads until every call's result is in, so `calls` holds all their hook rows.
export function callsSeen(read: ReadText, path: string, scan: Scan, ids: string[], chunk = 4 * 1024 * 1024): Promise<unknown> {
  if (!path) return Promise.resolve()
  scan.run = scan.run.then(() => scanMore(read, path, scan, () => ids.every(id => scan.results.has(id)), chunk)).catch(() => {})
  return scan.run
}

// Reads until a finished turn holds `key` or the file ends.
export function lineSeen(read: ReadText, path: string, scan: Scan, key: string, chunk = 4 * 1024 * 1024): Promise<unknown> {
  if (!path) return Promise.resolve()
  scan.run = scan.run.then(() => scanMore(read, path, scan, () => scan.lineOf.has(key), chunk)).catch(() => {})
  return scan.run
}

// Reads until the reply's stop hook rows are in or the file ends.
export function stopsSeen(read: ReadText, path: string, scan: Scan, key: string, chunk = 4 * 1024 * 1024): Promise<unknown> {
  if (!path) return Promise.resolve()
  scan.run = scan.run.then(() => scanMore(read, path, scan, () => scan.stops.has(key), chunk)).catch(() => {})
  return scan.run
}
