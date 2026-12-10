const NUM = /^[~+\-−]?[$€£]?\d[\d,.]*\s?(%|x|k|M|ms|s|min|h)?$/
const PH = /^(|-|—|n\/a)$/

const split = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(c => c.trim())

const bare = (c: string) => c.replace(/^\*{1,3}(.*?)\*{1,3}$/, '$1').trim()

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
