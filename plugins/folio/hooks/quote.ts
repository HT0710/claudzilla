import { unmark } from './lists'

// A card's top, output or bottom edge, also when the drag cut off one end. A box drawn inside a card still has the card's side in front, and a grid table's rule has a ┼.
const EDGE = /^[^│┼]*─[╮╯┤]$|^[╰├]─[^┼]*─[╯┤]$|^╰─+$/
// The rail, a heading's fold arrow and a card's left side; a prompt card stands off the rail, after spaces. A blank row has no space after them once its right side goes.
const LEFT = /^(?: +│(?: |$)|[▾▸](?: |$)|(?:│(?: |$)){1,2})/
const ARROW = '│ → │'

/** The selection without folio's rail and card borders. */
export function cleanSelection(text: string): string {
  const lines = text.split('\n').map(line => line.trimEnd())
  // Side by side diff cards: one row of each pair has the arrow, so it tells where the middle sides stand. Counted from both ends, as the drag can cut a row at either.
  const pair = lines.find(line => line.includes(ARROW)) ?? ''
  const start = pair.indexOf(ARROW)
  const rows = lines.flatMap(line => {
    if (EDGE.test(line.replace(/^│ ?/, ''))) return []
    const at = pair ? [start, line.length - pair.length + start].find(n => n > 0 && /^│ [→ ] │/.test(line.slice(n))) : undefined
    // Spaces for the middle sides keep the columns.
    const row = at ? `${line.slice(0, at)}  ${line[at + 2]}  ${line.slice(at + 5)}` : line
    return [unmark(row.replace(/ *│$/, '').replace(/ ╌{3,} \d+ lines?$/, '').replace(LEFT, ''))]
  })
  const indent = rows.reduce((least, row) => (row ? Math.min(least, row.search(/[^ ]/)) : least), Infinity)
  return rows.map(row => row.slice(indent)).join('\n').replace(/^\n+|\n+$/g, '')
}

/** What to append to the draft so the selection lands on its own rows as a Markdown quote; empty with nothing to quote. */
export function quoteFill(draft: string, selection: string): string {
  const clean = cleanSelection(selection)
  if (!clean) return ''
  const quote = clean.split('\n').map(row => (row ? `> ${row}` : '>')).join('\n')
  return `${draft && !draft.endsWith('\n') ? '\n' : ''}${quote}\n\n`
}
