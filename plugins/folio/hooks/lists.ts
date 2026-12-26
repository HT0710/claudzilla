export type ListItem = { depth: number; marker: string; text: string; blank: boolean; col: number; textCol: number }

const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?: +(.*)|)$/
const FENCE = /^ *(`{3,}|~{3,})/

// One trailing \r dropped; a leading tab counts as 4 columns.
const norm = (line: string): string => line.replace(/\r$/, '').replace(/^[ \t]+/, w => w.replace(/\t/g, '    '))

export function listLine(raw: string): { indent: number; mark: string; text: string } | undefined {
  const line = norm(raw)
  if (RULE.test(line)) return undefined
  const m = ITEM.exec(line)
  return m ? { indent: m[1]!.length, mark: m[2]!, text: m[3] ?? '' } : undefined
}

export function listEnd(lines: string[], start: number, stop: (i: number) => boolean): number {
  let end = start + 1
  let blank = false
  for (let i = start + 1; i < lines.length; i++) {
    const line = norm(lines[i]!)
    if (!line.trim()) { blank = true; continue }
    if (RULE.test(line)) break
    const indented = line.startsWith(' ')
    if (indented && (line.trimStart().startsWith('|') || FENCE.test(line))) break
    const item = !!listLine(line)
    if (!item && !indented) {
      if (blank || /^(#{1,6}(\s|$)|>|<)/.test(line)) break
    }
    if (stop(i)) break
    blank = false
    end = i + 1
  }
  return end
}

export function alpha(n: number): string {
  if (n < 1) return String(n)
  let s = ''
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s
  return s
}

export function roman(n: number): string {
  if (n < 1) return String(n)
  const t: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
  let s = ''
  for (const [v, r] of t) while (n >= v) { s += r; n -= v }
  return s
}

export function markerOf(depth: number, ordered: boolean, n: number, close: string): string {
  if (!ordered) return ['•', '◦', '▪'][Math.min(depth, 3) - 1]!
  return `${depth === 1 ? n : depth === 2 ? alpha(n) : roman(n)}${close}`
}

// A line's hard break: 2 spaces or an unescaped backslash at its end.
const BREAK = /(?: {2,}|(?<!\\)((?:\\\\)*)\\)$/
// Joins an item's text with its next line, keeping a hard break.
const joined = (text: string, prev: string, line: string): string =>
  BREAK.test(prev) ? `${text.replace(BREAK, '$1')}  \n${line.trim()}` : `${text.trimEnd()} ${line.trim()}`

export function parseList(block: string): ListItem[] {
  // shortcut: item paragraphs join into one row, upgrade when an item needs its own paragraph
  const items: ListItem[] = []
  const stack: { src: number; textCol: number }[] = []
  const runs = new Map<number, { ordered: boolean; n: number }>()
  let blank = false
  let prev = ''
  for (const raw of block.split('\n')) {
    const line = norm(raw)
    if (!line.trim()) { blank = true; prev = ''; continue }
    const it = listLine(line)
    if (!it) {
      const last = items[items.length - 1]
      if (last) last.text = last.text ? joined(last.text, prev, line) : line.trim()
      prev = line
      blank = false
      continue
    }
    while (stack.length && stack[stack.length - 1]!.src > it.indent) stack.pop()
    const depth = stack.length + 1
    for (const d of [...runs.keys()]) if (d > depth) runs.delete(d)
    const ordered = /\d/.test(it.mark[0]!)
    let run = runs.get(depth)
    if (!run || run.ordered !== ordered) {
      run = { ordered, n: ordered ? parseInt(it.mark, 10) : 0 }
    } else if (ordered) run.n++
    runs.set(depth, run)
    const marker = markerOf(depth, ordered, run.n, it.mark.slice(-1))
    // Each level stands 1 cell in from the text above, so a list hangs under its lead line or parent item.
    const col = (stack.length ? stack[stack.length - 1]!.textCol : 0) + 1
    const textCol = col + marker.length + 1
    const src = it.text ? line.length - it.text.length : it.indent + it.mark.length + 1
    items.push({ depth, marker, text: it.text, blank: blank && items.length > 0, col, textCol })
    stack.push({ src, textCol })
    prev = line
    blank = false
  }
  return items
}

export const unmark = (row: string): string => row.replace(/^( *)(?:● )?( *)[•◦▪](?= |$)/, '$1$2-')
