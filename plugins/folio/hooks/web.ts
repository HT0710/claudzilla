import { prose, spans } from './mentions'

// `ref`: a PR or issue number, or a commit sha.
export type Builder = (ref: string) => string
export type Pages = { pr?: Builder; issue?: Builder; commit?: Builder }

// Each host's page paths. A host not listed gets no links: a guessed path would open a wrong page.
const WEB_PATHS: Record<string, { pr?: string; issue?: string; commit: string }> = {
  'github.com': { pr: 'pull', issue: 'issues', commit: 'commit' },
  'gitlab.com': { pr: '-/merge_requests', issue: '-/issues', commit: '-/commit' },
  'codeberg.org': { commit: 'commit' },
  'git.sr.ht': { commit: 'commit' },
}
const SHA = /^[0-9a-f]{7,40}$/i
// `PR #1`, then the rest of its list: `, #2 and #3`.
const REF = /\b(PRs?|pull requests?|issues?)(\s+#(\d+)\b)((?:(?:\s*,\s*(?:(?:and|or)\s+)?|\s*&\s*|\s+(?:and|or)\s+)#\d+\b)*)/gi

// A remote's web pages: "git@github.com:o/r.git", "https://user@host/o/r", "ssh://git@host:22/o/r".
// The same parsing as margin's `gitWeb`, copied because a plugin can't import another's code.
export function pagesOf(remote: string | undefined): Pages | undefined {
  const url = remote?.trim() ?? ''
  const [, host = '', path = ''] =
    /^[a-z+]+:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(url) ?? /^(?:[^@/]+@)?([^/:]+):(.+?)(?:\.git)?\/?$/.exec(url) ?? []
  const paths = WEB_PATHS[host.toLowerCase()]
  if (!paths) return undefined
  const page = (kind?: string): Builder | undefined => (kind ? ref => `https://${host.toLowerCase()}/${path}/${kind}/${ref}` : undefined)
  return { pr: page(paths.pr), issue: page(paths.issue), commit: page(paths.commit) }
}

// One run per key, shared by the draws that want its answer. A newer draw aborts an older one's calls, so a run cut
// that way leaves no answer and a draw still on asks again. Any other failure is kept, as a timeout would repeat.
export async function shared<T>(cache: Map<string, Promise<T | undefined>>, key: string, signal: AbortSignal, ask: () => Promise<T>): Promise<T | undefined> {
  for (;;) {
    let run = cache.get(key)
    if (!run) {
      run = ask().catch(err => {
        if (!signal.aborted) throw err
        cache.delete(key)
        return undefined
      })
      if (cache.size > 500) cache.clear()
      cache.set(key, run)
    }
    const got = await run
    if (got !== undefined || signal.aborted) return got
  }
}

// Each code span that holds only a commit sha, once.
export function shas(text: string): string[] {
  const found = new Set<string>()
  spans(text, span => {
    if (SHA.test(span)) found.add(span)
    return undefined
  })
  return [...found]
}

// PRs, issues and pushed commits as markdown links to their pages.
export function citeLinks(text: string, pages: Pages, pushed: (sha: string) => boolean): string {
  const commits = spans(text, span => (pages.commit && SHA.test(span) && pushed(span) ? `[\`${span}\`](${pages.commit(span)})` : undefined))
  return prose(commits, run =>
    run.replace(REF, (all, word: string, first: string, n: string, rest: string) => {
      const page = /^i/i.test(word) ? pages.issue : pages.pr
      return page ? `[${word}${first}](${page(n)})${rest.replace(/#(\d+)/g, (ref, m: string) => `[${ref}](${page(m)})`)}` : all
    }),
  )
}
