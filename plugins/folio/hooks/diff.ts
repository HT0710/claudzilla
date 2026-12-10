export type Span = { text: string; changed: boolean }
// block: change block id, counted from 0 across the fence. Undefined on context rows.
export type Row = { left?: Span[]; right?: Span[]; block?: number }
export type Hunk = { label: string; rows: Row[] }

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g
// eslint-disable-next-line no-control-regex
const SGR = /\x1b\[[0-9;]*m/g
const HEADER = /^(?:diff --git|index |new file mode|deleted file mode|old mode|new mode|similarity index|dissimilarity index|rename from|rename to|copy from|copy to|\\)/
const KNOWN = /^(?: |\+|-|@@)/

export function wholeSpans(text: string): Span[] {
  const indent = /^\s*/.exec(text)![0]
  const rest = text.slice(indent.length)
  return [...(indent ? [{ text: indent, changed: false }] : []), ...(rest ? [{ text: rest, changed: true }] : [])]
}

const plain = (text: string): Span[] => (text ? [{ text, changed: false }] : [])

export function parseDiff(lang: string, body: string): Hunk[] | undefined {
  if (lang !== 'diff') return undefined
  const lines = body.split('\n').map(l => l.replace(SGR, '').replace(CONTROLS, '').replace(/\t/g, '  '))
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop()
  if (lines.some(l => l.trim() && !KNOWN.test(l) && !HEADER.test(l))) return undefined

  const hunks: Hunk[] = []
  let hunk: Hunk = { label: '', rows: [] }
  let removed: string[] = []
  let added: string[] = []
  let block = 0
  let kept = false
  const changed = new Set<Hunk>()

  const flush = () => {
    if (!removed.length && !added.length) return
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      const l = removed[i], r = added[i]
      const paired = l !== undefined && r !== undefined
      hunk.rows.push({
        ...(l !== undefined && { left: paired ? plain(l) : wholeSpans(l) }),
        ...(r !== undefined && { right: paired ? plain(r) : wholeSpans(r) }),
        block,
      })
    }
    changed.add(hunk)
    block++
    removed = []
    added = []
  }
  const close = () => {
    flush()
    const blank = (r: Row) => r.block === undefined && !r.left?.length
    while (hunk.rows.length && blank(hunk.rows[0]!)) hunk.rows.shift()
    while (hunk.rows.length && blank(hunk.rows[hunk.rows.length - 1]!)) hunk.rows.pop()
    if (hunk.rows.length) hunks.push(hunk)
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (line.startsWith('@@')) {
      kept = true
      close()
      hunk = { label: /^@@.*?@@\s*(.*)$/.exec(line)?.[1]?.trim() ?? '', rows: [] }
    } else if (HEADER.test(line)) {
      continue
    } else if (
      line.startsWith('---') && lines[i + 1]?.startsWith('+++') &&
      (!kept || lines[i + 2]?.startsWith('@@'))
    ) {
      i++
    } else if (line.startsWith('-')) {
      kept = true
      if (added.length) flush()
      removed.push(line.slice(1))
    } else if (line.startsWith('+')) {
      kept = true
      added.push(line.slice(1))
    } else {
      kept = true
      flush()
      const ctx = plain(line.slice(1))
      hunk.rows.push({ left: ctx, right: ctx })
    }
  }
  close()
  return hunks.length && hunks.every(h => changed.has(h)) ? hunks : undefined
}
