import { expect, test } from 'claude-code/testing'

import { cutSections, foldCount, headingText } from '../hooks/sections'

const heads = (t: string) => cutSections(t)?.sections.map((s) => s.heading)

test('cuts a reply at each ## heading and keeps the end lines apart', () => {
  expect(cutSections('## A\n\nbody\n\n## B\n\nmore\n\n**Next:** go')).toEqual({
    preamble: '',
    sections: [{ heading: '## A', text: '## A\n\nbody' }, { heading: '## B', text: '## B\n\nmore' }],
    end: '**Next:** go',
  })
})

test('### and ## headings cut alike; both levels make one list', () => {
  expect(heads('## A\n\na\n\n### B\n\nb')).toEqual(['## A', '### B'])
})

test('a heading in a closed or an unclosed fence is text', () => {
  const r = cutSections('## A\n\na\n\n## B\n\n```ts\n## C')
  expect(r?.sections.length).toBe(2)
  expect(r?.sections[1]!.text).toBe('## B\n\n```ts\n## C')
  expect(heads('## A\n\n```\n## X\n```\n\n## B\n\nb')).toEqual(['## A', '## B'])
})

test('the text before the first heading is the preamble', () => {
  expect(cutSections('TL;DR: x\n\n## A\n\na\n\n## B\n\nb')?.preamble).toBe('TL;DR: x')
  expect(cutSections('## A\n\na\n\n## B\n\nb')?.preamble).toBe('')
})

test('each end line kind is an end line', () => {
  for (const l of [
    '**Done:** x',
    '**Picks:** 1A',
    '**Compact — optional:** run',
    'Nothing pending.',
    'Not covered: x',
    'Not checked: x',
    '*an italic caveat*',
    '*a caveat*\\\n*vigil: a part line.*',
  ]) {
    expect(cutSections(`## A\n\na\n\n## B\n\nb\n\n${l}`)?.end).toBe(l)
  }
})

test('a block that gains prose joins the section', () => {
  const r = cutSections('## A\n\na\n\n## B\n\nb\n\n**Next:** go\n\nmore')
  expect(r?.end).toBe('')
  expect(r?.sections[1]!.text).toBe('## B\n\nb\n\n**Next:** go\n\nmore')
})

test('a line of prose stops the end scan', () => {
  expect(cutSections('## A\n\na\n\n## B\n\nb\n\n*a* and *b*')?.end).toBe('')
})

test('a heading as the last line is a section', () => {
  const r = cutSections('## A\n\na\n\n## B')
  expect(r?.sections[1]!.text).toBe('## B')
  expect(r?.end).toBe('')
})

test('a heading followed only by end lines has an empty body', () => {
  const r = cutSections('## A\n\na\n\n## B\n\n**Next:** go')
  expect(r?.sections[1]!.text).toBe('## B')
  expect(r?.end).toBe('**Next:** go')
})

test('##foo and #### are not headings', () => {
  expect(cutSections('##foo\n\n#### x')).toBeUndefined()
})

test('one section is cut', () => {
  expect(cutSections('## A\n\na')).toEqual({ preamble: '', sections: [{ heading: '## A', text: '## A\n\na' }], end: '' })
  expect(cutSections('TL;DR\n\n## A\n\na\n\n**Next:** go')).toEqual({ preamble: 'TL;DR', sections: [{ heading: '## A', text: '## A\n\na' }], end: '**Next:** go' })
})

test('a whitespace-only line at an edge is dropped', () => {
  const r = cutSections('  \nhi\n \n## A\n\na\n  \n## B\n\nb\n\n**Next:** go\n   ')
  expect(r).toEqual({
    preamble: 'hi',
    sections: [{ heading: '## A', text: '## A\n\na' }, { heading: '## B', text: '## B\n\nb' }],
    end: '**Next:** go',
  })
})

test('foldCount counts the non-blank lines a fold hides, fence and table lines included', () => {
  expect(foldCount('a\n\nb\n```ts\nx\n```')).toBe(5)
  expect(foldCount('')).toBe(0)
})

test('held end lines are not counted', () => {
  expect(foldCount('b\n\n**Next:** go', '**Next:** go')).toBe(1)
})

test('foldCount sums rows(line) over non-blank lines, less the held ones', () => {
  const rows = (l: string) => (l === 'long' ? 3 : 1)
  expect(foldCount('a\nlong\n\nb', '', rows)).toBe(5)
  expect(foldCount('a\nlong', 'long', rows)).toBe(1)
})

test('foldCount is never below zero', () => {
  expect(foldCount('a', 'a\nb')).toBe(0)
})

test('headingText gives the heading text folio draws', () => {
  expect(headingText('## 2 * 3')).toBe('2 * 3')
  expect(headingText('## Glob `*.ts` files')).toBe('Glob *.ts files')
  expect(headingText('## Glob *.ts and *.js')).toBe('Glob *.ts and *.js')
  expect(headingText('## An *italic* and **bold** ~~gone~~ __u__ word')).toBe('An italic and bold gone u word')
  expect(headingText('## See [docs](https://x.y) now')).toBe('See docs now')
  expect(headingText('## Use `[a](b)` here')).toBe('Use [a](b) here')
  expect(headingText('### Fix')).toBe('Fix')
})

test('a line that opens with inline code hides no later heading', () => {
  expect(heads('## A\n\n```a``` is code\n\n## B\n\nb')).toEqual(['## A', '## B'])
})
