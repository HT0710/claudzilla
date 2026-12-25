import { type Fit, type MdRow, mdRows, tableAt } from './markdown'
import { alignNumeric, isWide } from './table'

// The chat has no sideways scroll, so long columns take the whole room, not margin's cap; columns stand 3 to 6 cells apart, the wider the chat the wider the gap.
export const tableFit: Fit = { max: Infinity, gap: 3, gapMax: 6, bar: false, apart: true }

export type Cut = { text: string; at: number; end: number } | { table: string; body: number; at: number; end: number }

export const isRule = (r: MdRow) => 'spans' in r && r.spans.length === 1 && /^[─┼]+$/.test(r.spans[0]!.text)

// Both forms keep 2 cells of lead. The stacked form keeps 2 on the right; a grid's lines start 1 cell in and end 1 past the content.
export function tableGrid(table: string, room: number): { grid: MdRow[]; asGrid: boolean } {
  const aligned = alignNumeric(table)
  let grid = mdRows(aligned, room - 3, tableFit)
  let asGrid = grid.some(isRule)
  if (!asGrid) {
    grid = mdRows(aligned, room - 4, tableFit)
    asGrid = grid.some(isRule)
  }
  return { grid, asGrid }
}

export const rowKey = (id: string) => id.replace(/-(s\d+(?:[tr]\d+)?|e)$/, '')
export const sectionIdOf = (id: string) => id.replace(/[tr]\d+$/, '')

const trimText = (s: string) => s.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '').replace(/^[ \t]+$/, '')
const isLine = (l: string) => l.trimStart().startsWith('|')
const firstCell = (l: string) => l.trim().replace(/^\|/, '').split('|')[0]!.replace(/\*/g, '').trim()

export function cutTables(section: string, room: number, complete = false): Cut[] {
  const lines = section.split('\n')
  const starts: number[] = []
  let pos = 0
  for (const l of lines) {
    starts.push(pos)
    pos += l.length + 1
  }
  const cuts: Cut[] = []
  let from = 0
  let fence = ''
  const pushText = (end: number) => {
    const text = trimText(section.slice(from, end))
    if (text || !cuts.length) cuts.push({ text, at: from, end })
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const m = line.match(/^(\s*)(`{3,}(?!.*`)|~{3,})(.*)$/)
    const mark = m?.[2]
    if (mark && fence && mark[0] === fence[0] && mark.length >= fence.length && !m[3]!.trim()) fence = ''
    else if (mark && !fence) fence = mark
    if (fence || mark || !tableAt(lines, i)) continue
    let j = i + 2
    while (j < lines.length && isLine(lines[j]!)) j++
    const body = lines.slice(i + 2, j)
    i = j - 1
    if (j === lines.length && !complete) continue
    if (body.length < 1 || body.length > 40 || !body.every(l => /^(?:[1-9]\d?|[A-Z])$/.test(firstCell(l)))) continue
    const at = starts[i - body.length - 1]!
    const end = starts[j - 1]! + lines[j - 1]!.length
    const text = section.slice(at, end)
    // The draw keeps a wide table, or one whose header starts past `|`, as text, so each row of a cut one would draw it all again.
    if (!line.startsWith('|') || isWide(text) || !tableGrid(text, room).asGrid) continue
    pushText(at)
    body.forEach((_, b) => cuts.push({ table: text, body: b, at, end }))
    from = end
  }
  if (!cuts.length) return [{ text: section, at: 0, end: section.length }]
  pushText(section.length)
  return cuts
}
