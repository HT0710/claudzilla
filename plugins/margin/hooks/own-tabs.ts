import type { EngineInterface } from 'claude-code'

import { memoryFolder } from './memory-files'
import { NOTE_DIR, NOTE_END, noteRoot } from './notes-file'

export type OwnTab = 'Notes' | 'Memory'

// Read at session start, because `$.margin.show` cannot pass its engine on.
let folders: Record<OwnTab, string> | undefined
let wanted: { tab: OwnTab; path: string; linked: boolean } | undefined

export async function readFolders($: EngineInterface): Promise<void> {
  const root = await noteRoot($)
  folders = { Notes: `${root}/${NOTE_DIR}`, Memory: await memoryFolder($, root) }
}

// The tab that lists this file. It opens a file at its top, so a later line has none.
export function ownTab(path: string, line = 1): OwnTab | undefined {
  if (line > 1) return undefined
  const folder = path.slice(0, path.lastIndexOf('/'))
  if (folder === folders?.Notes && NOTE_END.test(path)) return 'Notes'
  if (folder === folders?.Memory && path.endsWith('.md')) return 'Memory'
  return undefined
}

// The tab opens it after its next draw (`openWanted`).
export function want(tab: OwnTab, path: string, linked = false): void {
  wanted = { tab, path, linked }
}

export const isWanted = (tab: OwnTab): boolean => wanted?.tab === tab

export const isPressed = (tab: OwnTab): boolean => wanted?.tab === tab && !wanted.linked

export function takeWanted(tab: OwnTab): { path: string; linked: boolean } | undefined {
  if (wanted?.tab !== tab) return undefined
  const { path, linked } = wanted
  wanted = undefined
  return { path, linked }
}
