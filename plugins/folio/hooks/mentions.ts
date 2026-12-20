// `to`: the last line of a `path:N-M` range.
export type Mention = { span: string; path: string; line: number; to?: number; bare: boolean }

// `[text](url)` or `[text][ref]`, one bracket pair allowed in the text, or a ``double`` code span.
const WHOLE = /\[(?:[^[\]\n]|\[[^[\]\n]*\])*\](?:\([^)\n]*\)|\[[^\]\n]*\])|``.+?``/.source
// One of those, or a code span; they are matched first so a span inside a link stays the link's.
const SPAN = new RegExp(`(${WHOLE})|\`([^\`\\n]+)\``, 'g')
// `path`, `path:N`, `path:N-M` or `path:N:col`; the line is the first number.
const PATH = /^([^\s:]+)(?::(\d+)(?:-(\d+)|:\d+)?)?$/
// `:N` or `:N-M` after a cite on the same line: more lines of that file.
const FOLLOW = /^:(\d+)(?:-(\d+))?$/
const VERSION = /^v?\d+(\.\d+)+$/

// A link, a code span or a bare URL; the one group keeps them as the odd pieces of a split.
const KEPT = new RegExp(`(${WHOLE}|\`[^\`\\n]+\`|https?:\\/\\/\\S+)`)
// A fence line, also in a quote or a list item; a backtick after it makes it inline code.
const FENCE = /^(?:\s*(?:>|(?:[-*+]|\d+[.)])\s))*\s*(`{3,}(?!.*`)|~{3,})/

// Runs `fn` on each line outside ``` / ~~~ fences.
function eachLine(text: string, fn: (line: string) => string): string {
  let fence = ''
  return text
    .split('\n')
    .map(line => {
      const mark = line.match(FENCE)?.[1]
      if (mark && (!fence || mark.startsWith(fence))) fence = fence ? '' : mark
      return fence || mark ? line : fn(line)
    })
    .join('\n')
}

// Runs `fn` on each code span outside fences and links; its answer replaces the span.
export const spans = (text: string, fn: (span: string) => string | undefined): string =>
  eachLine(text, line => line.replace(SPAN, (all, link?: string, span?: string) => (link ? all : (fn(span!) ?? all))))

// Runs `fn` on the text outside fences, code spans, links and bare URLs.
export const prose = (text: string, fn: (run: string) => string): string =>
  eachLine(text, line => line.split(KEPT).map((piece, i) => (i % 2 ? piece : fn(piece))).join(''))

// Code spans that look like one file path.
export function mentions(text: string): Mention[] {
  const found: Mention[] = []
  const lineEnd = (to: string | undefined, line: number) => (to && Number(to) > line ? { to: Number(to) } : {})
  eachLine(text, row => {
    let last: string | undefined
    spans(row, span => {
      const [, from, to] = span.match(FOLLOW) ?? []
      if (from && last) return void found.push({ span, path: last, line: Number(from), ...lineEnd(to, Number(from)), bare: false })
      const [, path, line, end] = span.match(PATH) ?? []
      if (path && !path.startsWith('-') && !VERSION.test(path) && (path.includes('/') || /\.\w+$/.test(path) || path.includes('-'))) {
        found.push({ span, path, line: line ? Number(line) : 1, ...lineEnd(end, Number(line)), bare: !line })
        last = path
      }
      return undefined
    })
    return row
  })
  return found
}

// Each span in `hrefs` as a markdown link to its href.
export function linked(text: string, hrefs: Map<string, string>): string {
  return (
    spans(text, span => {
      const href = hrefs.get(span)
      return href ? `[\`${span}\`](${href})` : undefined
    })
      // A follow-on `:N` link takes the space before it, so a one-digit line still presses on 3 cells.
      .replace(/ \[(`:\d[\d-]*`\]\(file:)/g, '[ $1')
  )
}

// `(`, `)`, `#` and `?` survive encodeURI but would end the markdown link or start a fragment or query.
export const href = (path: string, line: number, to?: number) =>
  `file://${encodeURI(path).replace(/[()#?]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}#L${line}${to ? `-L${to}` : ''}`
