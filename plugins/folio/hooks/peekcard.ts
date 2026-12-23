import { mdRows } from './markdown'
import { cells, wrap } from './prompt'
import { peekLines, type RefTable } from './refs'

// Lines a drawn tree takes at `width`, and the 0-based line and middle column of the Button `key`.
// `fuzzyAbove` / `fuzzyBelow`: a count by wrap or an engine node sits before / after that line; with no line, any such count sets both.
// `unknown`: the tree holds an engine node, whose lines cannot be counted.
export type Located = { height: number; line?: number; mid?: number; fuzzyAbove: boolean; fuzzyBelow: boolean; unknown: boolean }

type Size = Located & { width: number }

const flat = (node: unknown): unknown[] => (Array.isArray(node) ? node.flatMap(flat) : node === null || node === undefined || typeof node === 'boolean' ? [] : [node])
const textOf = (node: any): string =>
  typeof node !== 'object' ? String(node) : flat(node.children).map(textOf).join('') || (node.props?.label ?? '')

const sized = (width: number, height: number, o: Partial<Located> = {}): Size => ({ width, height, fuzzyAbove: false, fuzzyBelow: false, unknown: false, ...o })

// Each engine node's estimated lines, because the node itself holds no text to count.
export const engineLines = new WeakMap<object, number>()

function measure(node: any, key: string, room: number): Size {
  if (node?.type === 'engine') return sized(room, engineLines.get(node) ?? 0, { fuzzyAbove: true, fuzzyBelow: true, unknown: true })
  const props = node?.props ?? {}
  if (node?.type === 'Box') return box(node, key, room)
  if (node?.type === 'Code') return sized(room, String(props.source).split('\n').length)
  if (node?.type === 'Markdown') return sized(room, mdRows(String(props.text), room).length, { fuzzyAbove: true, fuzzyBelow: true })
  const text = textOf(node)
  const width = Math.min(room, Math.max(0, ...text.split('\n').map(cells)))
  const hard = text.split('\n').length
  const height = String(props.wrap).startsWith('truncate') ? 1 : wrap(text, room).length
  const wrapped = height > hard
  return sized(width, height, { fuzzyAbove: wrapped, fuzzyBelow: wrapped, ...(node?.type === 'Button' && props.key === key ? { line: 0, mid: Math.floor(width / 2) } : {}) })
}

function box(node: any, key: string, room: number): Size {
  const p = node.props ?? {}
  if (p.position === 'absolute' || p.display === 'none') return sized(0, 0)
  const side = (p.marginLeft ?? 0) + (p.paddingLeft ?? 0) + (p.paddingRight ?? 0) + (p.marginRight ?? 0)
  const edge = p.borderStyle ? 1 : 0
  const inner = Math.max(1, (typeof p.width === 'number' ? p.width : room - (p.marginLeft ?? 0) - (p.marginRight ?? 0)) - (p.paddingLeft ?? 0) - (p.paddingRight ?? 0) - edge * 2)
  const top = (p.marginTop ?? 0) + (p.paddingTop ?? 0) + edge
  const column = String(p.flexDirection).startsWith('column')
  let used = 0
  const kids = flat(node.children).map(child => {
    const size = measure(child, key, column ? inner : Math.max(1, inner - used))
    used += size.width
    return size
  })
  const at = kids.findIndex(k => k.line !== undefined)
  const beside = column ? 0 : kids.slice(0, Math.max(0, at)).reduce((n, k) => n + k.width, 0)
  const fuzzy = (list: Size[]) => list.some(k => k.fuzzyAbove || k.fuzzyBelow)
  let line: number | undefined
  let above: boolean
  let below: boolean
  if (at < 0) above = below = fuzzy(kids)
  else {
    const before = column ? kids.slice(0, at) : []
    line = top + before.reduce((n, k) => n + k.height, 0) + kids[at]!.line!
    above = fuzzy(before) || kids[at]!.fuzzyAbove
    // In a row a neighbour changes the height, never the line.
    below = fuzzy(column ? kids.slice(at + 1) : kids.filter((_, i) => i !== at)) || kids[at]!.fuzzyBelow
  }
  const body = column ? kids.reduce((n, k) => n + k.height, 0) : Math.max(0, ...kids.map(k => k.height))
  const fixed = typeof p.height === 'number' ? p.height : undefined
  const width = typeof p.width === 'number' ? p.width : Math.min(room, column ? Math.max(0, ...kids.map(k => k.width)) : used)
  return {
    width: width + side + edge * 2,
    height: (p.marginTop ?? 0) + (p.marginBottom ?? 0) + (fixed ?? body + (p.paddingTop ?? 0) + (p.paddingBottom ?? 0) + edge * 2),
    line,
    mid: at < 0 ? undefined : (p.marginLeft ?? 0) + (p.paddingLeft ?? 0) + edge + beside + kids[at]!.mid!,
    // A fixed height settles this box's own count, not where the ref sits inside it.
    fuzzyAbove: (fixed === undefined || at >= 0) && above,
    fuzzyBelow: fixed === undefined && below,
    unknown: (fixed === undefined || at >= 0) && kids.some(k => k.unknown),
  }
}

export function locate(tree: unknown, key: string, width: number): Located {
  // Wrapped, so a null or array root is measured as children are.
  const { width: _, ...at } = measure({ type: 'Box', props: { flexDirection: 'column' }, children: [tree] }, key, width)
  return at
}

// The measured height settles the count; undefined when an engine node is unmeasured.
export function settle(at: Located, measured?: number): { height: number; line?: number } | undefined {
  if (measured === undefined) return at.unknown ? undefined : { height: at.height, line: at.line }
  const shift = at.fuzzyAbove && !at.fuzzyBelow ? measured - at.height : 0
  return { height: measured, line: at.line === undefined ? undefined : at.line + shift }
}

// The card lines on one row: `from` the card's line, `count` of them, `top` the row's line they start on.
export type Slice = { from: number; count: number; top: number }

// Lays a card of `height` lines under line `line` of row `at`, else above it, else under it with `grow` blank lines on the last row that has lines.
// An unknown height above makes it grow; undefined when one under the line is unknown.
// A wrapped card whose `cut` lines fit under the line stays there, so a Wrap press never moves it off the pointer.
export function layCard(heights: (number | undefined)[], at: number, line: number, height: number, cut = height): { slices: (Slice | undefined)[]; grow: number } | undefined {
  const slices: (Slice | undefined)[] = heights.map(() => undefined)
  let left = height
  for (let i = at; i < heights.length && left > 0; i++) {
    const own = heights[i]
    if (own === undefined) return undefined
    const top = i === at ? line + 1 : 0
    const count = Math.min(own - top, left)
    if (count > 0) {
      slices[i] = { from: height - left, count, top }
      left -= count
    }
  }
  if (left <= 0) return { slices, grow: 0 }
  const up: (Slice | undefined)[] = heights.map(() => undefined)
  let rest = height
  for (let i = at; i >= 0 && rest > 0; i--) {
    const own = heights[i]
    if (own === undefined) break
    const end = i === at ? line : own
    const count = Math.min(end, rest)
    if (count > 0) {
      rest -= count
      up[i] = { from: rest, count, top: end - count }
    }
  }
  if (rest <= 0 && height - left < cut) return { slices: up, grow: 0 }
  let last = heights.length - 1
  while (last > at && !heights[last]) last--
  const under = slices[last]
  slices[last] = { from: under?.from ?? height - left, count: (under?.count ?? 0) + left, top: under?.top ?? (last === at ? line + 1 : 0) }
  return { slices, grow: left }
}

// Whether `slice` has a line in the row's window; `margin`: the lines `shown` counts above the row's own.
export const sliceShows = (slice: Slice | undefined, shown: { first: number; last: number } | null | undefined, margin: number) =>
  !!slice && (shown === undefined || (shown !== null && slice.top + margin <= shown.last && slice.top + margin + slice.count > shown.first))

// One card line's content, without borders. A span keeps its bold and code marks.
export type CardSpans = { text: string; bold?: boolean; code?: boolean; italic?: boolean; strike?: boolean; muted?: boolean }[]
const BODY_MAX = 12

const rowsOf = (md: string, room: number): CardSpans[] => mdRows(md, room, {}, undefined, cells).flatMap(r => ('spans' in r ? [r.spans] : []))
const spansOf = (md: string): CardSpans => rowsOf(md, 1e4).flat()
export const spanCells = (spans: CardSpans) => spans.reduce((n, sp) => n + cells(sp.text), 0)

// Spans cut to `room` cells, ending in `…`; the spans after the cut are dropped.
function fit(spans: CardSpans, room: number): CardSpans {
  if (spanCells(spans) <= room) return spans
  const out: CardSpans = []
  let left = room - 1
  for (const sp of spans) {
    let text = ''
    for (const c of sp.text) if (cells(text + c) <= left) text += c
    else break
    out.push({ ...sp, text })
    left -= cells(text)
    if (text !== sp.text) break
  }
  const last = out.pop()!
  return [...out, { ...last, text: `${last.text}…` }]
}

const capped = (all: CardSpans[]): CardSpans[] => (all.length > BODY_MAX ? [...all.slice(0, BODY_MAX - 1), [{ text: `… ${all.length - BODY_MAX + 1} more lines`, muted: true }]] : all)

// `width` is the whole card, borders included. `time` and `jump` say whether each still fits; `cut`: a line is too wide unless `wrapped`.
export function cardText(hit: { table: RefTable; js: number[] }, time: string | undefined, jump: boolean, columns: number, wrapped = false): { title: CardSpans; time?: string; jump: boolean; body: CardSpans[]; width: number; cut: boolean; cutHeight: number } {
  const max = columns - 6
  const lines = hit.js.flatMap(j => peekLines(hit.table, j))
  const body = capped(lines.map(spansOf))
  const heading = spansOf(hit.table.heading)
  // Borders, gaps, `✕` and one dash take 9 cells; the jump, its gap and its `│` 9 more.
  const jumpOn = jump && max - 18 >= 1
  const fixed = jumpOn ? 18 : 9
  const tail = time === undefined ? 0 : cells(` · ${time}`)
  const timeOn = !!tail && max - fixed - tail >= Math.min(8, spanCells(heading))
  const title = fit(heading, max - fixed - (timeOn ? tail : 0))
  const wanted = Math.max(24, spanCells(title) + fixed + (timeOn ? tail : 0), ...body.map(l => spanCells(l) + 4))
  const width = Math.min(max, wanted)
  const cut = body.some(l => spanCells(l) > width - 4)
  // As a stacked table's field: every line after the first sits 2 cells in.
  const shown = cut && wrapped ? capped(lines.flatMap(l => (spanCells(spansOf(l)) > width - 4 ? rowsOf(l, width - 6).map((sp, n) => (n ? [{ text: '  ' }, ...sp] : sp)) : [spansOf(l)]))) : body
  return { title, ...(timeOn ? { time } : {}), jump: jumpOn, body: shown.map(l => fit(l, width - 4)), width, cut, cutHeight: body.length + 2 }
}
