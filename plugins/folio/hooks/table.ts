import { widthOf } from './markdown'

const NUM = /^[~+\-−]?[$€£]?\d[\d,.]*\s?(%|x|k|M|ms|s|min|h)?$/
const PH = /^(|-|—|n\/a)$/

const split = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(c => c.trim())

const bare = (c: string) => c.replace(/^([*_]{1,3})(.*?)\1$/, '$2').trim()

/** Marks bare `---` columns of numbers and placeholders (one number at least) as right-aligned. */
export function alignNumeric(table: string): string {
  const lines = table.split('\n')
  if (lines.length < 2) return table
  const marks = split(lines[1])
  const body = lines.slice(2).map(split)
  const right = marks.map((m, i) => {
    if (!/^-+$/.test(m)) return false
    const col = body.map(r => bare(r[i] ?? ''))
    return col.every(c => PH.test(c) || NUM.test(c)) && col.some(c => NUM.test(c))
  })
  if (!right.some(Boolean)) return table
  let i = -1
  lines[1] = lines[1].replace(/(?<!\\)(:?-+:?)(?=\s*(?:\||$))/g, m => (right[++i] && /^-+$/.test(m) ? m + ':' : m))
  return lines.join('\n')
}

/** Pads every cell to its column's widest, so the Markdown reads as a grid in plain text too. */
export function padTable(table: string): string {
  const [head = [], marks = [], ...body] = table.split('\n').map(split)
  const rows = [head, ...body]
  const cols = Math.max(...rows.map(r => r.length))
  // A column with no cells stays 1 wide, so a centred mark still has its dash.
  const widths = Array.from({ length: cols }, (_, i) => Math.max(1, ...rows.map(r => widthOf(r[i] ?? ''))))
  const align = widths.map((_, i) => {
    const m = marks[i] ?? ''
    return m.startsWith(':') && m.endsWith(':') && m.length > 1 ? 'center' : m.endsWith(':') ? 'right' : m.startsWith(':') ? 'left' : ''
  })
  const pad = (c: string, i: number) => {
    const room = widths[i]! - widthOf(c)
    if (align[i] === 'right') return ' '.repeat(room) + c
    if (align[i] === 'center') return ' '.repeat(room >> 1) + c + ' '.repeat(room - (room >> 1))
    return c + ' '.repeat(room)
  }
  const line = (r: string[]) => `| ${widths.map((_, i) => pad(r[i] ?? '', i)).join(' | ')} |`
  const dashes = widths.map((w, i) => {
    const a = align[i]
    return (a === 'left' || a === 'center' ? ':' : '-') + '-'.repeat(w) + (a === 'right' || a === 'center' ? ':' : '-')
  })
  return [line(head), `|${dashes.join('|')}|`, ...body.map(line)].join('\n')
}

const EMOJI = /\p{Emoji_Presentation}|[\uFE0F\u20E3\u{1F000}-\u{1FAFF}]/u

/** True when text contains an emoji, whose width terminals disagree on. */
export const isWide = (text: string) => EMOJI.test(text)
