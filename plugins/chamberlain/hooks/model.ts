export type Layer = 'machine' | 'shared' | 'local'
export type Section = 'STATUS LINE' | 'EXPERIMENTAL' | 'HERALD' | 'FOLIO' | 'BALLOT' | 'RULES GUARD'
export type Row = {
  path: string
  section: Section
  kind: 'bool' | 'choice' | 'number' | 'list'
  choices?: unknown[]
  noun?: 'word' | 'phrase'
  range?: { min: number; max: number; step: number }
  default: unknown
  description: string
  applies: string
  machineOnly: boolean
  stage?: { word: 'new' | 'trial' | 'proven'; since: string; defaultSince: string | null }
}
export type Experimental = { id: string; description: string; on: boolean; default: boolean; since?: string; defaultSince?: string | null }

export const SECTIONS: Section[] = ['STATUS LINE', 'EXPERIMENTAL', 'HERALD', 'FOLIO', 'BALLOT', 'RULES GUARD']

const LAYERS: Layer[] = ['local', 'shared', 'machine']
const toast = (key: string, description: string, def: number): Row => ({
  path: `herald.${key}`, section: 'HERALD', kind: 'number', range: { min: 0, max: 60, step: 1 }, default: def, description, applies: 'next session', machineOnly: false,
})

export const SMALL_TABLE: Row[] = [
  { path: 'hud.layout', section: 'STATUS LINE', kind: 'choice', choices: ['full', 'compact', 'minimal'], default: 'full', description: 'full is 6 rows, compact 3 rows on a wide terminal, minimal 1 row.', applies: 'next status line redraw', machineOnly: true },
  { path: 'herald.names', section: 'HERALD', kind: 'choice', choices: ['task', 'nickname', 'off'], default: 'task', description: 'How herald names a session after its first answer: task titles, one-word nicknames, or off.', applies: 'next session', machineOnly: false },
  toast('update', 'Seconds the update toast shows. 0 turns it off.', 10),
  toast('usage', 'Seconds the toast shows when a usage limit passes 50, 75 or 90%. 0 turns it off.', 10),
  toast('context', 'Seconds the toast shows when context passes compactNudge. 0 turns it off.', 10),
  toast('cacheCold', 'Seconds the toast shows 15 minutes before the prompt cache goes cold.', 60),
  toast('waiting', 'Seconds the toast shows when another session waits on you. 0 stops sending and showing.', 10),
  { path: 'folio.hideEditDiff', section: 'FOLIO', kind: 'bool', default: true, description: 'Folds edits into one row with counts; ctrl+o shows the full diffs.', applies: 'next session', machineOnly: false },
  { path: 'folio.hideLastAsk', section: 'FOLIO', kind: 'bool', default: false, description: 'The start card shows the folder, not your last ask here.', applies: 'next session', machineOnly: false },
  { path: 'folio.toolRows', section: 'FOLIO', kind: 'choice', choices: ['simple', 'detailed'], default: 'simple', description: 'simple: a faint summary and a line for the work now running; detailed: a row with a count per kind.', applies: 'next session', machineOnly: false },
  { path: 'folio.foldAfterTurns', section: 'FOLIO', kind: 'number', range: { min: 0, max: 50, step: 1 }, default: 2, description: 'Folds a long turn once this many newer turns end and it is off screen. 0 turns it off.', applies: 'next session', machineOnly: false },
  { path: 'ballot.suggestion', section: 'BALLOT', kind: 'choice', choices: ['ballot', 'both', 'claude'], default: 'ballot', description: "Whose suggestion waits in the prompt box. both and claude turn on Claude Code's own: a hidden request after each reply.", applies: 'next reply', machineOnly: true },
]

const isToast = (row: Row) => /^herald\.(update|usage|context|cacheCold|waiting)$/.test(row.path)

// Mirrors what the real readers accept (rules-guard.mjs PARAMS, herald toastTimes).
export function valid(row: Row, v: unknown): boolean {
  if (isToast(row) && typeof v === 'boolean') return true
  if (row.path === 'rulesGuard.subjectMax' || row.path === 'rulesGuard.tldrMinLines') return Number.isInteger(v) && (v as number) >= 1
  if (row.path === 'folio.foldAfterTurns') return Number.isInteger(v) && (v as number) >= 0
  if (row.path === 'rulesGuard.compactNudge') return Number.isInteger(v) && (v as number) >= 0
  if (row.path === 'rulesGuard.coldCompact') return typeof v === 'number' && v >= 0
  switch (row.kind) {
    case 'bool': return typeof v === 'boolean'
    case 'choice': return !!row.choices?.includes(v)
    case 'number': return typeof v === 'number' && Number.isFinite(v) && v >= 0
    case 'list': return Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' && x.trim() !== '' && (row.path !== 'rulesGuard.commitTypes' || /^[a-z]+$/.test(x)))
  }
}

const get = (obj: unknown, path: string): unknown => {
  let cur = obj
  for (const k of path.split('.')) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined
    cur = (cur as Record<string, unknown>)[k]
  }
  return cur
}

export function resolve(row: Row, layers: Record<Layer, unknown>): { value: unknown; from: Layer | 'default' } {
  const order = row.machineOnly ? (['machine'] as Layer[]) : LAYERS
  for (const l of order) {
    const v = get(layers[l], row.path)
    if (!valid(row, v)) continue
    if (!isToast(row)) return { value: v, from: l }
    return { value: typeof v === 'boolean' ? (v ? row.default : 0) : Math.min(v as number, 60), from: l }
  }
  if (isToast(row)) {
    for (const l of order) {
      const v = get(layers[l], 'herald.default')
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return { value: Math.min(v, 60), from: l }
    }
  }
  return { value: row.default, from: 'default' }
}

// 'v1.11.0' -> [1, 11]; compared as numbers, so 1.10 is after 1.9.
const releaseOf = (v: string) => /^v?(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number) as [number, number] | undefined
const before = (a: [number, number], b: [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])

// No stage when the release or the feature's own releases are unknown.
function stageOf(e: Experimental, release: string): Pick<Row, 'stage'> {
  const now = releaseOf(release)
  const first = e.since ? releaseOf(e.since) : undefined
  if (!now || !first || !e.since) return {}
  const defaultSince = e.defaultSince ?? null
  const dflt = defaultSince ? releaseOf(defaultSince) : undefined
  const word = !before(first, now) && !before(now, first) ? 'new' : dflt && !before(now, dflt) ? 'proven' : 'trial'
  return { stage: { word, since: e.since, defaultSince } }
}

export const focusPathFor = (rows: Row[], path: string): string | undefined =>
  (rows.find(r => r.path === path) ?? rows.find(r => r.path.startsWith(`${path}.`)))?.path

export function rowsFrom(describe: Omit<Row, 'section'>[], experimental: Experimental[], release = ''): Row[] {
  const rows: Row[] = [
    ...experimental.map((e): Row => ({ path: `experimental.${e.id}`, section: 'EXPERIMENTAL', kind: 'bool', default: e.default, description: e.description, applies: 'next session', machineOnly: true, ...stageOf(e, release) })),
    ...describe.map((d): Row => ({ ...d, section: 'RULES GUARD' })),
    ...SMALL_TABLE,
  ]
  return SECTIONS.flatMap(s => rows.filter(r => r.section === s))
}
