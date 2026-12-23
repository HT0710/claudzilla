import { expect, test } from 'claude-code/testing'

import { drawnHash } from '../hooks/drawn-hash.mjs'
import { format, frame, restore } from '../hooks/stream-format.mjs'

const N = '\u00a0'
// Chat width 44: a line and its marks take 40 columns.
const line = (marks: number, glyph = '─') => glyph.repeat(40 - marks) + N.repeat(marks)
const TLDR = `**TL;DR**${N}${'━'.repeat(34)}`
const NEXT = `**Next**${N}${'─'.repeat(35)}`

// Streams a reply one line per batch, as stream.mjs does: the state goes through JSON between batches.
const stream = (raw: string, full = true) => {
  const batches = raw.split(/(?<=\n)/).filter(Boolean)
  if (raw.endsWith('\n')) batches.push('')
  let state = '{}'
  return batches.map((delta, i) => {
    const r = format(delta, JSON.parse(state), { width: 44, full, final: i === batches.length - 1 })
    state = JSON.stringify(r.state)
    return r.text
  }).join('')
}

// name, raw rows, shown rows in fullscreen
const SHOWN: [string, string[], string[]][] = [
  ['TL;DR paragraph, then text', ['**TL;DR:** x', '', 'b'], [TLDR, N, 'x', N, line(2), '', N, 'b']],
  ['TL;DR of two lines: the line follows the paragraph', ['**TL;DR:** x', 'y', '', 'b'], [TLDR, N, 'x', 'y', N, line(2), '', N, 'b']],
  ['TL;DR ended by a list, no blank line', ['**TL;DR:** x', '- a'], [TLDR, N, 'x', N, line(2), N, N, '- a']],
  ['TL;DR, then ---', ['**TL;DR:** x', '', '---', '', 'b'], [TLDR, N, 'x', N, line(2), '', N + N + N, 'b']],
  ['TL;DR, then Picks: no second line', ['**TL;DR:** x', '', '**Picks:** 1A'], [TLDR, N, 'x', N, line(2), '', N, '**Picks:** 1A']],
  ['TL;DR alone', ['**TL;DR:** x'], [TLDR, N, 'x', N, line(2)]],
  ['Next', ['b', '', '**Next:** go'], ['b', '', N, NEXT, N, 'go']],
  ['Next, no blank line above', ['b', '**Next:** go'], ['b', N, N, NEXT, N, 'go']],
  ['first Picks and Next in a TL;DR reply', ['**TL;DR:** x', '', 'b', '', '**Picks:** 1A', '', '**Next:** go'],
    [TLDR, N, 'x', N, line(2), '', N, 'b', '', line(2), N, '**Picks:** 1A', '', N, NEXT, N, 'go']],
  ['Picks without a TL;DR', ['b', '', '**Picks:** 1A'], ['b', '', '**Picks:** 1A']],
  ['---', ['a', '', '---', '', 'b'], ['a', '', N + N + N, 'b']],
  ['---, no blank lines', ['a', '---', 'b'], ['a', N, N + N, 'b']],
  ['---, then ##', ['a', '', '---', '', '## T', '', 'b'], ['a', '', N + N + N, `**T**${N}`, line(1), 'b']],
  ['--- opening a reply', ['---', '', 'b'], ['---', '', 'b']],
  ['## heading', ['a', '', '## T', '', 'b'], ['a', '', N, `**T**${N}`, line(1), 'b']],
  ['### heading', ['a', '', '### T', '', 'b'], ['a', '', `**T**${N}${N}`, line(1), 'b']],
  ['heading that ends in a star or an underscore stays as written', ['## T *', '', 'b', '', '## foo_', '', 'c'], ['## T *', line(1), 'b', '', N, '## foo_', line(1), 'c']],
  ['heading, no blank line under it', ['## T', 'b'], [`**T**${N}`, line(2), 'b']],
  ['heading, then a table', ['## T', '', '| a |'], [`**T**${N}`, line(1), N, '| a |']],
  ['heading, then a heading, then nothing', ['## T', '', '### U'], [`**T**${N}`, '', `**U**${N}${N}`]],
  ['heading with a star keeps its Markdown', ['a', '', '## *T*', '', 'b'], ['a', '', N, '## *T*', line(1), 'b']],
  ['<br> in a table row only', ['| a<br>b<BR/>c |', '', 'd<br>'], ['| a · b · c |', '', 'd<br>']],
  ['a fence, also a longer one', ['````', '```', '---', '| a<br>b |', '````'], ['````', '```', '---', '| a<br>b |', '````']],
  ['label without a colon', ['**TL;DR** x', '', 'b'], ['**TL;DR** x', '', 'b']],
  ["Claude's own line and no-break space", [`a${N}b`, '', '───', '', 'c'], [`a${N}b`, '', '───', '', 'c']],
]
for (const [name, raw, shown] of SHOWN) {
  test(`stream: ${name}`, () => { expect(stream(raw.join('\n')).split('\n')).toEqual(shown) })
}
test('stream: a closing heavy line outside fullscreen', () => {
  expect(stream('**TL;DR:** x\n\nb', false).split('\n').slice(-3)).toEqual(['b', N, line(2, '━')])
  expect(stream('b', false)).toBe('b')
})
test('stream: a blank line after a heading waits for the next line', () => {
  const head = format('## T\n', {}, { width: 44, full: true, final: false })
  expect(format('\n', head.state, { width: 44, full: true, final: false }).text).toBe('')
})

const REPLIES = [...SHOWN.map(([, raw]) => raw.join('\n')), '**TL;DR:** x\n\n───', '**TL;DR:** x\n━━━', 'a\n\n---\n\n---\n\nb', 'a\n\n---', 'a\n\n---\n', 'a\n\n## T\n\n', '**TL;DR:** x\n\n\n\nb\n  \n## T\n\n\n| a |\n']
for (const raw of REPLIES) for (const full of [true, false]) {
  test(`restore: ${JSON.stringify(raw)}, fullscreen ${full}`, () => {
    const plain = (t: string) => t.split('\n').map(l => (l.startsWith('|') ? l.replace(/<br\s*\/?>/gi, ' · ') : l)).join('\n').trimEnd()
    // The longer fence holds a row that starts with | and stays raw, so both sides go through `plain`.
    const shown = stream(raw, full)
    expect(plain(restore(shown))).toBe(plain(raw))
    expect(frame(restore(shown), full).trimEnd()).toBe(frame(raw, full).trimEnd())
    expect(drawnHash(frame(restore(shown), full).trim())).toBe(drawnHash(raw.trim()))
  })
}
test('restore: unfinished text, and a closing line whose marks were trimmed', () => {
  expect(restore(TLDR)).toBe('**TL;DR:** ')
  expect(restore(`${TLDR}\n${N}\nx\n${N}\n${'━'.repeat(38)}`)).toBe('**TL;DR:** x')
  expect(restore('b\n\n━━━')).toBe('b\n\n━━━')
  expect(restore(`${TLDR}\n${N}\nx\n${N}\n${line(2)}\n\n${N}\n━━━`)).toBe('**TL;DR:** x\n\n━━━')
})

const H = '━'.repeat(76), S = '─'.repeat(38), G = '┈'.repeat(19)
// name, raw, framed text in fullscreen
const FRAMED: [string, string, string][] = [
  ['heavy line above and separator below a TL;DR', '**TL;DR** x\n\n## H', `${H}\n\n**TL;DR** x\n\n${S}\n\n\n## H`],
  ['the separator follows a paragraph of two lines', '**TL;DR:** x\ny\n\nb', `${H}\n\n**TL;DR:** x\ny\n\n${S}\n\n\nb`],
  ['one separator above Picks, none above Next', '**TL;DR** x\n\nb\n\n**Picks:** 1A\n**Next:** go', `${H}\n\n**TL;DR** x\n\n${S}\n\n\nb\n\n\n${S}\n\n**Picks:** 1A\n**Next:** go`],
  ['TL;DR then Next, one separator', '**TL;DR** x\n\n**Next:** go', `${H}\n\n**TL;DR** x\n\n${S}\n\n\n**Next:** go`],
  ['TL;DR then Next on the next line, one separator', '**TL;DR** x\n**Next:** go', `${H}\n\n**TL;DR** x\n\n${S}\n\n**Next:** go`],
  ['no TL;DR, no frame', '**Next:** go', '**Next:** go'],
  ['--- as a group line', 'a\n\n---\n\nb', `a\n\n\n${G}\n\n\nb`],
  ['<br> in a table row', '| a<BR>b |\nc<br>', '| a · b |\nc<br>'],
  ['a fence, also with the other fence inside', '```\n~~~\n---\n**TL;DR** y\n```\n---', `\`\`\`\n~~~\n---\n**TL;DR** y\n\`\`\`\n\n${G}\n`],
  ['a reply framed before the update', `━━━\n\n**TL;DR:** x\n\n──\n\nb\n\n━━━`, `━━━\n\n**TL;DR:** x\n\n──\n\nb\n\n━━━`],
]
for (const [name, raw, framed] of FRAMED) test(`frame: ${name}`, () => { expect(frame(raw, true)).toBe(framed) })
test('frame: a closing heavy line outside fullscreen, but not inside an open fence', () => {
  expect(frame('**TL;DR** x\n\nb', false)).toBe(`${H}\n\n**TL;DR** x\n\n${S}\n\n\nb\n\n${H}\n`)
  expect(frame('**TL;DR** x\n\n```\nb', false).endsWith('b')).toBe(true)
})
