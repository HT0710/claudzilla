import { prose } from './mentions'

export type Ref = { text: string; word: string; cell: string }
export type RefTable = { name: string; cells: string[] }

const WORD = /\b([A-Z][a-z]+) ([1-9]\d?)\b/
const PICK = /\b([1-9]\d?)([A-Z])\b/
const ANY = new RegExp(`${WORD.source}|${PICK.source}`, 'g')
const HEADING = /^#{2,3}\s+(Decision\s+\d+|[A-Za-z]+)/
// Never in a reply; wraps each match so `refParts` can split on it.
const MARK = '\0'

function toRef(text: string): Ref {
  const w = text.match(WORD)
  if (w) return { text, word: w[1]!, cell: w[2]! }
  const p = text.match(PICK)!
  return { text, word: `Decision ${p[1]}`, cell: p[2]! }
}

// Text split into plain strings and refs, outside code, fences, links and URLs.
export function refParts(text: string): (string | Ref)[] {
  const marked = prose(text, run => run.replace(ANY, m => MARK + m + MARK))
  return marked.split(MARK).flatMap((piece, i) => (i % 2 ? [toRef(piece)] : piece ? [piece] : []))
}

export const findRefs = (text: string): Ref[] => refParts(text).filter((p): p is Ref => typeof p !== 'string')

export const linkRefs = (text: string, href: (ref: Ref) => string | undefined): string =>
  refParts(text)
    .map(p => {
      if (typeof p === 'string') return p
      const h = href(p)
      return h ? `[${p.text}](${h})` : p.text
    })
    .join('')

// The `#` tables of `text`, each named by the nearest `##` or `###` heading above it.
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
    } else if (name && first === '#') {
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
