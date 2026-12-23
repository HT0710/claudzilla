// The stream's finished look as text, and back: marks are no-break spaces, which only `restore` reads.
const N = '\u00a0'
const LABEL = /^\*\*(TL;DR|Next):?\*\*/
const PICKS = /^\*\*Picks:\*\*/
const HEAD = /^###? /
const DASHES = /^\s*-{3,}\s*$/
const RULE = /^([━─┈])\1*$/
const BR = /<br\s*\/?>/gi

// CommonMark's fence, as folio's split() reads it: returns the open fence after `line`, '' when none.
const fenceAfter = (line, fence) => {
  const m = line.match(/^\s*(`{3,}(?!.*`)|~{3,})(.*)$/)
  if (!m) return fence
  if (!fence) return m[1]
  return m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim() ? '' : fence
}
// What ends a TL;DR paragraph with no blank line before it.
const opens = line => DASHES.test(line) || RULE.test(line) || HEAD.test(line) || LABEL.test(line) || PICKS.test(line) || /^(\||\s*(`{3}|~{3}|[-*+] |1[.)] ))/.test(line)

export function format(delta, state, { width, full, final }) {
  const s = { fence: '', seen: false, gap: 0, after: '', para: false, open: false, closed: false, hold: '', held: [], ...state }
  s.held = [...s.held]
  const w = width - 4
  const out = []
  const put = (...rows) => out.push(...rows)
  const pad = rows => { for (; s.seen && s.gap < rows; s.gap++) put(N) }
  const line = (marks, glyph = '─') => put(glyph.repeat(w - marks) + N.repeat(marks))
  const endPara = () => { put(N); line(2); Object.assign(s, { para: false, after: 'tldr', gap: 0 }) }
  // Writes what waited for `next`, the line that is not blank after a heading or a `---`; undefined at the reply's end.
  const release = next => {
    if (!s.hold) return
    const blank = s.held[0] === ''
    const picksLine = PICKS.test(next ?? '') && s.open && !s.closed
    if (s.hold === 'dashes') {
      put(N.repeat(blank ? 3 : 2))
      if (blank) s.held.shift()
      Object.assign(s, { gap: 2, after: 'dashes' })
    } else {
      if (next !== undefined && !HEAD.test(next) && !LABEL.test(next) && !RULE.test(next) && !next.startsWith('---') && !picksLine) {
        line(blank ? 1 : 2)
        if (blank) s.held.shift()
        if (next.startsWith('|')) put(N)
      }
      s.gap = s.held.length ? 1 : 0
    }
    put(...s.held)
    Object.assign(s, { hold: '', held: [] })
  }

  const rows = delta.split('\n')
  const cut = rows.pop()
  if (cut) rows.push(cut)
  for (const row of rows) {
    if (s.fence) {
      put(row)
      s.fence = fenceAfter(row, s.fence)
      continue
    }
    if (!row.trim()) {
      if (s.para) endPara()
      if (s.hold) s.held.push(row)
      else {
        put(row)
        s.gap ||= 1
      }
      continue
    }
    if (s.para && opens(row)) endPara()
    release(row)
    if (s.after === 'tldr' && row !== '---') pad(2)
    s.fence = fenceAfter(row, '')
    const label = row.match(/^\*\*(TL;DR|Next):\*\* (\S.*)$/)
    let after = ''
    if (row === '---' && s.seen) {
      pad(1)
      s.hold = 'dashes'
      continue
    } else if (label) {
      const tldr = label[1] === 'TL;DR'
      if (!s.after) pad(2)
      put(`**${label[1]}**${N}${(tldr ? '━' : '─').repeat(w - label[1].length - 1)}`, N, label[2])
      if (tldr) s.para = s.open = true
      else s.closed = true
    } else if (PICKS.test(row) && s.open && !s.closed) {
      if (s.after !== 'tldr') {
        pad(1)
        line(2)
        put(N)
      }
      put(row)
      s.closed = true
    } else if (HEAD.test(row)) {
      if (!s.after) pad(row.startsWith('## ') ? 2 : 1)
      const title = row.match(/^##(#?) ([^*_\s](?:[^*_]*[^*_\s])?)$/)
      put(title ? `**${title[2]}**${title[1] ? N + N : N}` : row)
      s.hold = 'heading'
    } else {
      put(row.startsWith('|') ? row.replace(BR, ' · ') : row)
      if (RULE.test(row)) after = 'rule'
    }
    Object.assign(s, { seen: true, gap: 0, after })
  }
  if (final) {
    release()
    if (s.open && !s.fence && !full) {
      put(N)
      line(2, '━')
    } else if (s.para) endPara()
  }
  return { text: out.join('\n') + (out.length && !cut ? '\n' : ''), state: s }
}

export function restore(text) {
  const rows = text.split('\n')
  const out = []
  let fence = ''
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (fence) {
      out.push(row)
      fence = fenceAfter(row, fence)
      continue
    }
    const label = row.match(/^\*\*(TL;DR|Next)\*\*\u00a0[━─]+$/)
    const title = row.match(/^\*\*([^*_]+)\*\*(\u00a0\u00a0?)$/)
    if (row === N || /^[━─]+\u00a0\u00a0$/.test(row)) continue
    // The engine can trim the last line's marks off the end of a reply. Text sits above the `N` of an added line.
    if (/^[━─]+$/.test(row) && rows[i - 1] === N && /\S$/.test(rows[i - 2]) && !rows.slice(i + 1).some(r => r.trim())) continue
    if (label) {
      if (rows[i + 1] === N) i++
      out.push(`**${label[1]}:** ${rows[++i] ?? ''}`)
    } else if (title) out.push(`${title[2].length > 1 ? '###' : '##'} ${title[1]}`)
    else if (row === N + N) out.push('---')
    else if (row === N + N + N) out.push('---', '')
    else if (/^─+\u00a0$/.test(row)) out.push('')
    else {
      out.push(row)
      fence = fenceAfter(row, '')
    }
  }
  return out.join('\n')
}

// Widths are only a fallback: folio redraws each line at the chat's width.
const HEAVY = '━'.repeat(76)
const SEPARATOR = '─'.repeat(38)
const GROUP = '┈'.repeat(19)

export function frame(text, full) {
  const out = []
  let fence = '', open = false, closed = false, para = false, fresh = false
  const separate = () => { out.push('', SEPARATOR, ''); fresh = true }
  for (const row of text.split('\n')) {
    if (para && !fence && (!row.trim() || opens(row))) {
      separate()
      para = false
    }
    const inside = fence
    fence = fenceAfter(row, fence)
    let shown = row
    if (inside || fence) { out.push(row); fresh = false; continue }
    if (row.startsWith('|')) shown = row.replace(BR, ' · ')
    else if (/^\*\*TL;DR/.test(row) && !open) {
      if (/^━+$/.test(out.findLast(r => r.trim()) ?? '')) return text
      out.push(HEAVY, '')
      open = para = true
    } else if (/^\*\*(Picks|Next):\*\*/.test(row) && open && !closed) {
      if (!fresh) separate()
      closed = true
    } else if (DASHES.test(row)) {
      out.push('', GROUP)
      shown = ''
    }
    out.push(shown)
    if (row.trim()) fresh = false
  }
  const done = out.join('\n')
  return open && !full && !fence ? `${done.trimEnd()}\n\n${HEAVY}\n` : done
}
