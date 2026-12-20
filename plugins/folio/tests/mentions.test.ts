import { expect, test } from 'claude-code/testing'

import { href, linked, mentions, prose } from '../hooks/mentions'

test('non-path spans stay plain', () => {
  expect(mentions('`go test ./auth` `--force` `v1.4.0` `a b.ts`')).toEqual([])
})

test('path, path:line, path:line-line', () => {
  expect(mentions('`a/b.ts` `c.tsx:65` `d.md:3-9` `e.go:12:5`').map(m => [m.path, m.line])).toEqual([['a/b.ts', 1], ['c.tsx', 65], ['d.md', 3], ['e.go', 12]])
})

test('a range keeps its last line', () => {
  expect(mentions('`d.md:3-9` `e.ts:4-4` `f.ts:5`').map(m => m.to)).toEqual([9, undefined, undefined])
})

test('follow-on :N spans cite the last file on their line only', () => {
  const found = mentions('`a.ts:8`, `:3`, `:40-41`\n`:5` `b.ts` `:6`')
  expect(found.map(m => [m.span, m.path, m.line, m.to])).toEqual([
    ['a.ts:8', 'a.ts', 8, undefined],
    [':3', 'a.ts', 3, undefined],
    [':40-41', 'a.ts', 40, 41],
    ['b.ts', 'b.ts', 1, undefined],
    [':6', 'b.ts', 6, undefined],
  ])
})

test('spans inside fences are skipped', () => {
  expect(mentions('```\n`a.ts:1`\n```')).toEqual([])
})

test('spans inside a markdown link are skipped', () => {
  expect(mentions('[`a.ts:1`](https://x)')).toEqual([])
})

test('linked rewrites only spans with an href', () => {
  const hrefs = new Map([['a.ts:3', 'file:///r/a.ts#L3']])
  expect(linked('see `a.ts:3` and `b.ts`', hrefs)).toBe('see [`a.ts:3`](file:///r/a.ts#L3) and `b.ts`')
})

test('a follow-on link takes the space before it', () => {
  const hrefs = new Map([['a.ts:8', 'file:///r/a.ts#L8'], [':3', 'file:///r/a.ts#L3']])
  expect(linked('`a.ts:8`, `:3`, `:4`', hrefs)).toBe('[`a.ts:8`](file:///r/a.ts#L8),[ `:3`](file:///r/a.ts#L3), `:4`')
})

test('linked leaves fences and links Claude wrote alone', () => {
  const hrefs = new Map([['a.ts', 'file:///r/a.ts#L1']])
  const text = '```\n`a.ts`\n```\n[`a.ts`](https://x) `a.ts`'
  expect(linked(text, hrefs)).toBe('```\n`a.ts`\n```\n[`a.ts`](https://x) [`a.ts`](file:///r/a.ts#L1)')
})

test('href keeps the markdown link and the line fragment whole', () => {
  expect(href('/r/(g)/a#b c.ts', 2)).toBe('file:///r/%28g%29/a%23b%20c.ts#L2')
  expect(href('/r/a.ts', 2, 5)).toBe('file:///r/a.ts#L2-L5')
})

test('prose runs on text outside fences, code spans, links and URLs', () => {
  expect(prose('a `x` b [c](d) https://e.io/f g', r => r.toUpperCase())).toBe('A `x` B [c](d) https://e.io/f G')
  expect(prose('```\nq\n```\nz', r => r.toUpperCase())).toBe('```\nq\n```\nZ')
})
