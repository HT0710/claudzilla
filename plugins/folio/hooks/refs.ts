import { prose } from './mentions'

// `to`: a range's last cell, as in `Fixes 1–3`. `pad`: a listed number's characters before and after it, which widen its press area and draw plain.
export type Ref = { text: string; word: string; cell: string; to?: string; pad?: [number, number] }
export type RefTable = { name: string; cells: string[] }

const NUM = String.raw`[1-9]\d?(?:[-–][1-9]\d?)?`
const WORD = new RegExp(String.raw`\b([A-Z][a-z]+) (${NUM})\b`)
const PICK = /\b([1-9]\d?)([A-Z])\b/
// More numbers for the same word, as in `Findings 1, 6 and 7`.
const SEP = '(?:, and|,| and) '
const MORE = new RegExp(`${SEP}(${NUM})\\b`, 'g')
// A word ref, its listed numbers, and the one character after the last, which the last number's press area takes.
const ANY = new RegExp(String.raw`${WORD.source}((?:${SEP}${NUM}\b)*)([^\w\0]?)|${PICK.source}`, 'g')
const LISTED = new RegExp(String.raw`^ (${NUM})\W?$`)
const cells = (n: string): { cell: string; to?: string } => {
  const [cell, to] = n.split(/[-–]/)
  return to ? { cell: cell!, to } : { cell: cell! }
}
const HEADING = /^#{2,3}\s+(Decision\s+\d+|[A-Za-z]+)/
// Never in a reply; wraps each match so `refParts` can split on it.
const MARK = '\0'

// A listed number takes the space before it and the character after it, so a single digit presses on 3 cells.
function markList(m: string, word: string, cell: string, list: string | undefined, end: string | undefined): string {
  if (list === undefined) return MARK + m + MARK
  const s = list + end
  let out = MARK + `${word} ${cell}` + MARK
  let at = 0
  for (const n of s.matchAll(MORE)) {
    const digits = n.index! + n[0].length - n[1]!.length
    const to = Math.min(digits + n[1]!.length + 1, s.length)
    out += s.slice(at, digits - 1) + MARK + s.slice(digits - 1, to) + MARK
    at = to
  }
  return out + s.slice(at)
}

// Text split into plain strings and refs, outside code, fences, links and URLs.
export function refParts(text: string): (string | Ref)[] {
  const marked = prose(text, run => run.replace(ANY, markList))
  let word = ''
  return marked.split(MARK).flatMap((piece, i): (string | Ref)[] => {
    if (!(i % 2)) return piece ? [piece] : []
    const w = piece.match(WORD)
    if (w) return [{ text: piece, word: (word = w[1]!), ...cells(w[2]!) }]
    const l = piece.match(LISTED)
    if (l) return [{ text: piece, word, ...cells(l[1]!), pad: [1, piece.length - 1 - l[1]!.length] }]
    const p = piece.match(PICK)!
    return [{ text: piece, word: `Decision ${p[1]}`, cell: p[2]! }]
  })
}

export const findRefs = (text: string): Ref[] => refParts(text).filter((p): p is Ref => typeof p !== 'string')

export const linkRefs = (text: string, href: (ref: Ref) => string | undefined): string =>
  refParts(text)
    .map(p => {
      if (typeof p === 'string') return p
      const h = href(p)
      if (!h) return p.text
      const [lead, tail] = p.pad ?? [0, 0]
      return `${p.text.slice(0, lead)}[${p.text.slice(lead, p.text.length - tail)}](${h})${p.text.slice(p.text.length - tail)}`
    })
    .join('')

// The tables of `text`, each named by the nearest `##` or `###` heading above it.
export function tablesOf(text: string): RefTable[] {
  const tables: RefTable[] = []
  let fence = ''
  let name = ''
  let table: RefTable | undefined
  for (const line of text.split('\n')) {
    const mark = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    if (mark) {
      // CommonMark's close: the opener's character, at least as long, nothing after it.
      if (fence && mark[1]![0] === fence[0] && mark[1]!.length >= fence.length && !mark[2]!.trim()) fence = ''
      else if (!fence) fence = mark[1]!
      table = undefined
      continue
    }
    if (fence) continue
    if (/^#{2,3}\s/.test(line)) {
      name = line.replace(/\*/g, '').match(HEADING)?.[1]?.replace(/\s+/g, ' ') ?? ''
      table = undefined
      continue
    }
    if (!line.startsWith('|')) {
      table = undefined
      continue
    }
    const first = line.split('|')[1]!.replace(/\*/g, '').trim()
    if (table) {
      if (!/^[-: ]*$/.test(first)) table.cells.push(first)
    } else if (name) {
      table = { name, cells: [] }
      tables.push(table)
    }
  }
  return tables
}

const sameName = (ref: Ref, name: string) =>
  ref.word.startsWith('Decision ')
    ? name === ref.word
    : ref.word === 'Group'
      ? name === 'Overview'
      : name === ref.word || name === `${ref.word}s` || name === `${ref.word}es`

// The newest table named for `ref` decides; an older one never fills in for it.
export function resolveRef<T extends RefTable>(ref: Ref, replies: T[][]): T | undefined {
  for (const tables of replies) {
    for (let i = tables.length - 1; i >= 0; i--) {
      const t = tables[i]!
      if (sameName(ref, t.name)) return t.cells.includes(ref.cell) ? t : undefined
    }
  }
  return undefined
}
