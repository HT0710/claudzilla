// Copied from folio's lists.ts: each plugin runs from its own cache, so plugins cannot share a file.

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
