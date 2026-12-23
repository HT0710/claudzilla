export type Section = { heading: string; text: string }
export type SectionCut = { preamble: string; sections: Section[]; end: string }

const END = /^(\*\*Done:\*\*|\*\*Picks:\*\*|\*\*Next:\*\*|\*\*Compact — optional:\*\*|Nothing pending\.|Not covered:|Not checked:)/
const ITALIC = /^\*[^*]+\*\\?$/

const join = (lines: string[]) => lines.join('\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '').replace(/^[ \t]+$/, '')

export function cutSections(text: string): SectionCut | undefined {
  const lines = text.split('\n')
  const heads: number[] = []
  let fence = ''
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const m = line.match(/^(\s*)(`{3,}(?!.*`)|~{3,})(.*)$/)
    const mark = m?.[2]
    // CommonMark's close: the opener's character, at least as long, nothing after it.
    if (mark && fence && mark[0] === fence[0] && mark.length >= fence.length && !m[3]!.trim()) fence = ''
    else if (mark && !fence) fence = mark
    else if (!fence && /^###? /.test(line)) heads.push(i)
  }
  if (!heads.length) return undefined
  const last = heads[heads.length - 1]!
  let endAt = lines.length
  while (endAt - 1 > last) {
    const l = lines[endAt - 1]!.trim()
    if (l && !END.test(l) && !ITALIC.test(l)) break
    endAt--
  }
  return {
    preamble: join(lines.slice(0, heads[0])),
    sections: heads.map((h, k) => ({
      heading: lines[h]!,
      text: join(lines.slice(h, k + 1 < heads.length ? heads[k + 1] : endAt)),
    })),
    end: join(lines.slice(endAt)),
  }
}

const lit = (s: string, rows: (line: string) => number) => s.split('\n').filter(l => l.trim()).reduce((n, l) => n + rows(l), 0)

export function foldCount(body: string, held = '', rows: (line: string) => number = () => 1): number {
  return Math.max(0, lit(body, rows) - lit(held, rows))
}

// The heading's text as folio draws it: code spans kept literally, links and paired emphasis reduced to their text.
// shortcut: an underscore pair inside a word and an escaped star read as emphasis, and single `_x_` emphasis and a closing `##` stay raw, and a double-backtick code span or an image (`![a](u)`) draws wrong too, so such a heading draws wrong; follow CommonMark's emphasis rules once one shows up.
export function headingText(heading: string): string {
  return heading
    .replace(/^#+\s*/, '')
    .replace(/`([^`]*)`|\[([^\]]*)\]\([^)]*\)|(\*{1,3}|~~|__)(?=\S)(.+?)(?<=\S)\3/g, (_, code, link, _m, em) => code ?? link ?? em)
}
