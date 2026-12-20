import type { EngineInterface } from 'claude-code'

export type OwnFolders = { memory: string; note: string }

// Margin's two folders, built as margin builds them: its routing compares the strings exactly (margin/hooks/own-tabs.ts).
// Plugins are cached apart, so this copies margin's memory-files.ts, notes-file.ts and explorer-load.ts logic.
const normal = (path: string): string => {
  const abs = path.startsWith('/')
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop()
      else if (!abs) out.push('..')
    } else if (part && part !== '.') out.push(part)
  }
  return (abs ? '/' : '') + out.join('/')
}

const gitArgs = (...args: string[]): string[] => ['git', '--no-optional-locks', '-c', 'core.quotePath=false', ...args]

// The main clone, also from a worktree.
async function noteRoot($: EngineInterface): Promise<string> {
  const start = await $.session.root().catch(() => '')
  const git = async (...args: string[]) => {
    // The first reply with a mention waits for these runs, so slow git gets 1 s.
    const run = await $.process.run(gitArgs(...args), { timeoutMs: 1_000, ...(start ? { cwd: start } : {}) }).catch(() => undefined)
    return run?.exitCode === 0 ? run.stdout.split('\n')[0]!.trim() : ''
  }
  const common = await git('rev-parse', '--path-format=absolute', '--git-common-dir')
  if (common.endsWith('/.git')) return common.slice(0, -5) || '/'
  return (common && (await git('rev-parse', '--show-toplevel'))) || (await git('rev-parse', '--show-toplevel')) || start || (await $.session.cwd().catch(() => ''))
}

async function memoryFolder($: EngineInterface, root: string): Promise<string> {
  for (const source of ['policy', 'flag', 'user'] as const) {
    const read = await $.settings.read({ source }).catch(() => undefined)
    if (!read) break
    const value = (read as { autoMemoryDirectory?: unknown }).autoMemoryDirectory
    if (typeof value !== 'string') continue
    if (value.startsWith('/')) return normal(value)
    if (value.startsWith('~/')) return normal(`${await $.env.get('HOME')}/${value.slice(2)}`)
  }
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await $.env.get('HOME')}/.claude`
  return `${config}/projects/${root.replace(/[^a-zA-Z0-9]/g, '-')}/memory`
}

export async function ownFolders($: EngineInterface): Promise<OwnFolders | undefined> {
  try {
    const root = await noteRoot($)
    return { memory: await memoryFolder($, root), note: `${root}/.claude/notes` }
  } catch {
    return undefined
  }
}
