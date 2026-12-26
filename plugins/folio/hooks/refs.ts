import { prose } from './mentions'

// `to`: a range's last cell, as in `Fixes 1–3`. `pad`: a listed number's characters before and after it, which widen its press area and draw plain.
export type Ref = { text: string; word: string; cell: string; to?: string; pad?: [number, number]; earlier?: true }
export type RefTable = { name: string; heading: string; cells: string[]; head: string[]; body: string[][]; cont?: true }

const NUM = String.raw`[1-9]\d?(?:[-–][1-9]\d?)?`
const WORD = new RegExp(String.raw`\b([A-Z][a-z]+) (${NUM})\b`)
const PICK = /\b([1-9]\d?)([A-Z])\b/
// More numbers for the same word, as in `Findings 1, 6 and 7`.
const SEP = '(?:, and|,| and) '
const MORE = new RegExp(`${SEP}(${NUM})\\b`, 'g')
// A word ref, its listed numbers, and the one character after the last, which the last number's press area takes.
const ANY = new RegExp(String.raw`(\b[Ee]arlier )?(?:${WORD.source}((?:${SEP}${NUM}\b)*)([^\w\0\ud800-\udfff]?)|${PICK.source})`, 'g')
const LISTED = new RegExp(String.raw`^ (${NUM})\W?$`)
const cells = (n: string): { cell: string; to?: string } => {
  const [cell, to] = n.split(/[-–]/)
  return to ? { cell: cell!, to } : { cell: cell! }
}
const HEADING = /^#{2,3}\s+(Decision\s+\d+|[A-Za-z]+)/
// Never in a reply; wraps each match so `refParts` can split on it.
const MARK = '\0'
// Tags a ref that follows `earlier`, for every number in its list.
const EARLY = '\x01'

// A listed number takes the space before it and the character after it, so a single digit presses on 3 cells.
function markList(m: string, pre: string | undefined, word: string, cell: string, list: string | undefined, end: string | undefined): string {
  const e = pre ? EARLY : ''
  if (list === undefined) return MARK + e + m + MARK
  const s = list + end
  let out = MARK + e + (pre ?? '') + `${word} ${cell}` + MARK
  let at = 0
  for (const n of s.matchAll(MORE)) {
    // "After Fix 1, 2 files changed": after a singular, a comma lists only on the way to an "and".
    if (!word.endsWith('s') && !s.slice(n.index).includes(' and ')) break
    const digits = n.index! + n[0].length - n[1]!.length
    const to = Math.min(digits + n[1]!.length + 1, s.length)
    out += s.slice(at, digits - 1) + MARK + e + s.slice(digits - 1, to) + MARK
    at = to
  }
  return out + s.slice(at)
}

// `earlier **Finding 2**` as `**earlier Finding 2**`, so the word and its ref share a span.
const boldEarlier = (text: string): string => prose(text, run => run.replace(/\b([Ee]arlier) \*\*(?=[A-Z][a-z]+ \d|\d\d?[A-Z]\b)/g, '**$1 '))

// Text split into plain strings and refs, outside code, fences, links and URLs.
export function refParts(text: string): (string | Ref)[] {
  const marked = prose(boldEarlier(text.replaceAll(MARK, '')), run => run.replace(ANY, markList))
  let word = ''
  return marked.split(MARK).flatMap((raw, i): (string | Ref)[] => {
    if (!(i % 2)) return raw ? [raw] : []
    const early = raw.startsWith(EARLY)
    const pre = early ? raw.match(/^\x01([Ee]arlier )?/)![1] : undefined
    const piece = early ? raw.slice(1 + (pre?.length ?? 0)) : raw
    const flag = early ? { earlier: true as const } : {}
    const out = (r: Ref): (string | Ref)[] => (pre ? [pre, { ...r, ...flag }] : [{ ...r, ...flag }])
    const w = piece.match(WORD)
    if (w) return out({ text: piece, word: (word = w[1]!), ...cells(w[2]!) })
    const l = piece.match(LISTED)
    if (l) return out({ text: piece, word, ...cells(l[1]!), pad: [1, piece.length - 1 - l[1]!.length] })
    const p = piece.match(PICK)!
    return out({ text: piece, word: `Decision ${p[1]}`, cell: p[2]! })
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

// The tables of `text`, each named by the nearest heading above it; one that is no `##` or `###` names none.
export function tablesOf(text: string): RefTable[] {
  const tables: RefTable[] = []
  let fence = ''
  let name = ''
  let heading = ''
  let table: RefTable | undefined
  let second = false
  for (const line of text.split('\n')) {
    const mark = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    // CommonMark: a backtick fence's info string holds no backtick.
    if (mark && !(mark[1]![0] === '`' && mark[2]!.includes('`'))) {
      // CommonMark's close: the opener's character, at least as long, nothing after it.
      if (fence && mark[1]![0] === fence[0] && mark[1]!.length >= fence.length && !mark[2]!.trim()) fence = ''
      else if (!fence) fence = mark[1]!
      table = undefined
      continue
    }
    if (fence) continue
    if (/^#{1,6}\s/.test(line)) {
      name = line.replace(/\*/g, '').match(HEADING)?.[1]?.replace(/\s+/g, ' ') ?? ''
      heading = line.replace(/\*/g, '').replace(/^#{1,6}\s+/, '').trim()
      table = undefined
      second = false
      continue
    }
    if (!line.startsWith('|')) {
      table = undefined
      continue
    }
    // An escaped pipe stays in its cell.
    const raw = line.replace(/^\||(?<!\\)\|\s*$/g, '').split(/(?<!\\)\|/).map(c => c.trim())
    const row = raw.map(c => c.replace(/\*/g, ''))
    const first = row[0] ?? ''
    if (table) {
      if (!/^[-: ]*$/.test(first)) {
        table.cells.push(first)
        table.body.push(raw)
      }
    } else if (name) {
      table = { name, heading, cells: [], head: row, body: [], ...(second ? { cont: true as const } : {}) }
      second = true
      tables.push(table)
    }
  }
  return tables
}

// One line per cell of body row `j`, labelled by its header; a cell keeps its raw text, so a code span survives.
export const peekLines = (table: { head: string[]; body: string[][] }, j: number): string[] =>
  (table.body[j] ?? []).map((c, i) => `**${table.head[i] ?? ''}:** ${c.replace(/\\\|/g, '|')}`)

const sameName = (ref: Ref, name: string) =>
  ref.word.startsWith('Decision ')
    ? name === ref.word
    : ref.word === 'Group'
      ? name === 'Overview'
      : name === ref.word || name === `${ref.word}s` || name === `${ref.word}es`

// The newest table named for `ref` decides; an older one never fills in for it.
export function resolveRef<T extends RefTable>(ref: Ref, replies: T[][]): T | undefined {
  for (const tables of ref.earlier ? replies.slice(1) : replies) {
    for (let i = tables.length - 1; i >= 0; i--) {
      const t = tables[i]!
      if (!sameName(ref, t.name)) continue
      let first = i
      while (tables[first]!.cont) first--
      return tables.slice(first, i + 1).find(x => x.cells.includes(ref.cell))
    }
  }
  return undefined
}
