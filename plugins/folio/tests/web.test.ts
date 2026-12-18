import { expect, test } from 'claude-code/testing'

import { citeLinks, pagesOf, shared, shas } from '../hooks/web'

const gh = pagesOf('git@github.com:o/r.git')!
const both = { pr: gh.pr, issue: gh.issue, commit: gh.commit }
const yes = () => true

test('pagesOf: host table and remote forms', () => {
  expect(pagesOf('git@github.com:o/r.git')?.pr?.('696')).toBe('https://github.com/o/r/pull/696')
  expect(pagesOf('https://github.com/o/r.git')?.issue?.('12')).toBe('https://github.com/o/r/issues/12')
  expect(pagesOf('ssh://git@gitlab.com:22/g/sub/r.git')?.pr?.('7')).toBe('https://gitlab.com/g/sub/r/-/merge_requests/7')
  expect(pagesOf('https://gitlab.com/g/r')?.issue?.('3')).toBe('https://gitlab.com/g/r/-/issues/3')
  expect(pagesOf('git@gitlab.com:g/r.git')?.commit?.('abc')).toBe('https://gitlab.com/g/r/-/commit/abc')
  expect(pagesOf('https://codeberg.org/o/r.git')?.pr).toBeUndefined()
  expect(pagesOf('https://codeberg.org/o/r.git')?.commit?.('abc')).toBe('https://codeberg.org/o/r/commit/abc')
  expect(pagesOf('git@git.sr.ht:~u/r')?.issue).toBeUndefined()
  expect(pagesOf('git@git.sr.ht:~u/r')?.commit?.('abc')).toBe('https://git.sr.ht/~u/r/commit/abc')
  expect(pagesOf('https://user:tok@github.com/o/r')?.commit?.('abc')).toBe('https://github.com/o/r/commit/abc')
  expect(pagesOf('https://example.com/o/r.git')).toBeUndefined()
  expect(pagesOf(undefined)).toBeUndefined()
})

test('shas: lone 7 to 40 hex code spans, either case, outside fences', () => {
  expect(shas('`908b54be` `908b54bg` `908B54BE` `abc`')).toEqual(['908b54be', '908B54BE'])
  expect(shas('```\n`908b54be`\n```')).toEqual([])
  expect(shas(`\`${'a'.repeat(40)}\` \`${'a'.repeat(41)}\``)).toEqual(['a'.repeat(40)])
})

test('citeLinks: PR, issue and list forms', () => {
  expect(citeLinks('PR #696', both, yes)).toBe('[PR #696](https://github.com/o/r/pull/696)')
  expect(citeLinks('PRs #592, #605 and #609', both, yes)).toBe('[PRs #592](https://github.com/o/r/pull/592), [#605](https://github.com/o/r/pull/605) and [#609](https://github.com/o/r/pull/609)')
  expect(citeLinks('PRs #1, #2, and #3', both, yes)).toBe('[PRs #1](https://github.com/o/r/pull/1), [#2](https://github.com/o/r/pull/2), and [#3](https://github.com/o/r/pull/3)')
  expect(citeLinks('issues #1 or #2', both, yes)).toBe('[issues #1](https://github.com/o/r/issues/1) or [#2](https://github.com/o/r/issues/2)')
  expect(citeLinks('PRs #1 & #2', both, yes)).toBe('[PRs #1](https://github.com/o/r/pull/1) & [#2](https://github.com/o/r/pull/2)')
  expect(citeLinks('pull request #7 and pr #8', both, yes)).toBe('[pull request #7](https://github.com/o/r/pull/7) and [pr #8](https://github.com/o/r/pull/8)')
  expect(citeLinks('(PR #696).', both, yes)).toBe('([PR #696](https://github.com/o/r/pull/696)).')
})

test('citeLinks: text that stays as it is', () => {
  expect(citeLinks('bare #206', both, yes)).toBe('bare #206')
  expect(citeLinks('reissue #3', both, yes)).toBe('reissue #3')
  expect(citeLinks('```\nPR #696\n```', both, yes)).toBe('```\nPR #696\n```')
  expect(citeLinks('> ```\n> PR #5\n> ```\n', both, yes)).toBe('> ```\n> PR #5\n> ```\n')
  expect(citeLinks('`PR #696` see https://x.io/a#issue #4 end', both, yes)).toBe('`PR #696` see https://x.io/a#issue #4 end')
  expect(citeLinks('[PR #12](https://x.io/12)', both, yes)).toBe('[PR #12](https://x.io/12)')
  expect(citeLinks('PR #696', {}, yes)).toBe('PR #696')
})

test('citeLinks: rarer links, code spans and fences stay as they are', () => {
  for (const text of [
    '[[Bug] issue #12 `908b54be`](https://x.io/12)',
    '[PR #12][1]',
    '`` `PR #12` ``',
    '``908b54be``',
    '- ```sh\n  PR #1 `908b54be`\n  ```',
    '1. ```\n   PR #1\n   ```',
  ]) expect(citeLinks(text, both, yes)).toBe(text)
})

test('citeLinks: text after a fence or inline code in a list item links', () => {
  expect(citeLinks('- ```sh\n  x\n  ```\nPR #1', both, yes)).toBe('- ```sh\n  x\n  ```\n[PR #1](https://github.com/o/r/pull/1)')
  expect(citeLinks('- ```x``` and PR #1\nPR #2', both, yes)).toBe('- ```x``` and [PR #1](https://github.com/o/r/pull/1)\n[PR #2](https://github.com/o/r/pull/2)')
  expect(citeLinks('````md\n```\nPR #1\n````', both, yes)).toBe('````md\n```\nPR #1\n````')
})

test('shared: a run cut with its draw is asked again by a draw still on', async () => {
  const cache = new Map<string, Promise<string | undefined>>()
  const old = new AbortController()
  let cut = (_: Error) => {}
  const first = shared(cache, 'k', old.signal, () => new Promise<string>((_, reject) => { cut = reject }))
  const second = shared(cache, 'k', new AbortController().signal, async () => 'yes')
  old.abort()
  cut(new Error('aborted'))
  expect([await first, await second]).toEqual([undefined, 'yes'])
  expect(await cache.get('k')).toBe('yes')
})

test('shared: a run that fails by itself is not asked again', async () => {
  const cache = new Map<string, Promise<string | undefined>>()
  let asks = 0
  const ask = async (): Promise<string> => { asks++; throw new Error('still running after 1000ms') }
  for (let i = 0; i < 2; i++) expect(await shared(cache, 'k', new AbortController().signal, ask).catch(() => 'failed')).toBe('failed')
  expect(asks).toBe(1)
})

test('citeLinks: a sha links only when pushed, and keeps its code span', () => {
  expect(citeLinks('at `908b54be`', { commit: gh.commit }, () => true)).toBe('at [`908b54be`](https://github.com/o/r/commit/908b54be)')
  expect(citeLinks('at `908b54be`', { commit: gh.commit }, () => false)).toBe('at `908b54be`')
})
