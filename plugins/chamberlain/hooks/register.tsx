import type { EngineInterface, Register } from 'claude-code'

import { clampSplit, entries } from './layout'
import type { BodyProps, View } from './layout'
import { href } from './href'
import { resolve, rowsFrom, valid } from './model'
import type { Experimental, Layer, Row } from './model'
import { readPalette } from './palette'
import { configDir, display, lineOf, save, saveSuggestion, targetFor } from './write'

const PANE = 'chamberlain'
// The list takes what the rest leaves: header 2, rule 1, footer 1, and the detail at most 11
// (name, blank, 3 description lines, blank, 5 info rows).
const DETAIL_ROWS = 15
// Inline, a third of a short window cuts the detail; 24 rows show it whole beside a 9-row list.
const OPEN = { id: PANE, title: 'Chamberlain', focus: true, closeOnEscape: true, rows: 24 } as const
const NOTICE_MS = 3000

type Files = { layers: Record<Layer, unknown>; texts: Record<Layer, string>; paths: Record<Layer, string> }

let rows: Row[] = []
let start: Record<string, unknown> = {}
let version = ''
let loading: Promise<void> | undefined
let files: Files | undefined
let views: Record<string, View> = {}
// Set by `$.chamberlain.open`, which cannot read files: the next render reads them again.
let stale = false
let ack = 0
let bodyRowsSeen = 0
let saved: string | null = null
let refused: string | null = null
// A refused live flip leaves Claude Code's own part for the next update.
let suggestionLater = false
let notices = 0
// One save at a time: two saves share a temp file name in write.ts.
let queue: Promise<unknown> = Promise.resolve()
// A Client gets no wheel, so the hook sums its ticks until a render sends them on.
let wheel: BodyProps['wheel'] = { seq: 0, by: 0 }
let wheelSent = 0
// A focus request waits here until a plain open clears it, so a pane placed later still applies it.
let pendingFocus: BodyProps['focus']
let focusSeq = 0

async function readFiles($: EngineInterface): Promise<Files> {
  const cwd = await $.session.cwd().catch(() => '')
  const top = cwd ? await $.process.run(['git', '-C', cwd, 'rev-parse', '--show-toplevel']).catch(() => undefined) : undefined
  const root = top?.exitCode === 0 ? top.stdout.trim() : ''
  const paths: Record<Layer, string> = { machine: `${await configDir($)}/claudzilla.json`, shared: root && `${root}/.claude/claudzilla.json`, local: root && `${root}/.claude/claudzilla.local.json` }
  const texts: Record<Layer, string> = { machine: '', shared: '', local: '' }
  const layers: Record<Layer, unknown> = { machine: {}, shared: {}, local: {} }
  for (const l of ['machine', 'shared', 'local'] as Layer[]) {
    texts[l] = paths[l] ? await $.fs.read(paths[l]).catch(() => '') : ''
    try { layers[l] = JSON.parse(texts[l]) } catch { /* empty or unreadable reads as absent */ }
  }
  return { layers, texts, paths }
}

// Only `false` is off: Claude Code leaves the key out at its default, true.
const claudeSuggests = ($: EngineInterface) => $.settings.read({ key: 'promptSuggestionEnabled' }).then(v => v !== false, () => false)

async function refresh($: EngineInterface) {
  files = await readFiles($)
  views = {}
  for (const row of rows) {
    const { value, from } = resolve(row, files.layers)
    const target = targetFor(row, from)
    // `ballot` with Claude Code's own suggestion on acts as `both`; showing `both` also lets a pick of `ballot` save.
    const now = row.path === 'ballot.suggestion' && value === 'ballot' && !suggestionLater && (await claudeSuggests($)) ? 'both' : value
    views[row.path] = { value: now, from, start: start[row.path] ?? now, writes: await display($, target), link: files.paths[target] ? href(files.paths[target], lineOf(files.texts[target], row.path)) : '', ...(row.path === 'ballot.suggestion' && suggestionLater && { later: true }) }
  }
}

// The clone root is three levels above the linked rules-guard.mjs: hooks, claude, root.
async function readVersion($: EngineInterface, dir: string): Promise<string> {
  const run = (...argv: string[]) => $.process.run(argv).catch(() => undefined)
  const real = (await run('realpath', `${dir}/hooks/rules-guard.mjs`))?.stdout.trim()
  if (!real) return ''
  const root = real.split('/').slice(0, -3).join('/')
  const tag = (await run('git', '-C', root, 'describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'))?.stdout.trim()
  if (!tag) return ''
  const next = await run('sh', '-c', 'git -C "$1" log --format=\'%s%n%b\' "$2..HEAD" | sh "$1/.github/next-version.sh" "$2"', 'sh', root, tag)
  return next?.exitCode === 0 && next.stdout.trim() ? next.stdout.trim() : tag
}

function load($: EngineInterface): Promise<void> {
  return (loading ??= (async () => {
    const dir = await configDir($)
    const script = async (name: string, flag: string): Promise<unknown[]> => {
      const out = await $.process.run(['node', `${dir}/hooks/${name}`, flag]).catch(() => undefined)
      try { return out?.exitCode === 0 ? JSON.parse(out.stdout) : [] } catch { return [] }
    }
    version = await readVersion($, dir)
    rows = rowsFrom((await script('rules-guard.mjs', '--describe')) as Omit<Row, 'section'>[], (await script('experimental.mjs', '--list')) as Experimental[], version)
    await refresh($)
    start = Object.fromEntries(rows.map(r => [r.path, views[r.path]?.value]))
  })().catch(err => { loading = undefined; throw err }))
}

async function bodyProps($: EngineInterface): Promise<BodyProps> {
  const { palette } = await readPalette($)
  const max = entries(rows).length
  const list = Math.max(3, bodyRowsSeen - DETAIL_ROWS)
  wheelSent = wheel.seq
  return {
    rows,
    views,
    palette: { label: palette.shared.label, faint: palette.shared.faint, muted: palette.shared.muted, lit: palette.shared.lit, card: palette.margin.card, fix: palette.margin.types.fix },
    version,
    split: clampSplit(list, max),
    saved,
    refused,
    ack,
    wheel,
    ...(pendingFocus && { focus: pendingFocus }),
  }
}

const clearNotices = ($: EngineInterface) => {
  const stamp = ++notices
  $.clock.after(NOTICE_MS, () => {
    if (stamp !== notices) return
    saved = refused = null
    $.ui.invalidate('ui.render')
  })
}

type Posted = { edits?: unknown; close?: unknown }

async function handleEdits($: EngineInterface, edits: { seq: number; path: string; value: unknown }[]) {
  saved = refused = null
  const cwd = await $.session.cwd().catch(() => '')
  let last = ack
  for (const edit of [...edits].sort((a, b) => a.seq - b.seq)) {
    if (edit.seq <= ack) continue
    last = edit.seq
    const row = rows.find(r => r.path === edit.path)
    if (!row) continue
    if (!valid(row, edit.value)) { refused = `${edit.path} cannot be set to ${JSON.stringify(edit.value)}.`; continue }
    const layers = (await readFiles($)).layers
    const result = row.path === 'ballot.suggestion' ? await saveSuggestion($, row, edit.value as 'ballot' | 'both' | 'claude', layers, cwd) : await save($, row, edit.value, layers, cwd)
    if ('saved' in result) {
      saved = result.saved
      if ('live' in result) suggestionLater = !result.live
    }
    else refused = result.refused
  }
  await refresh($)
  ack = last
  clearNotices($)
  $.ui.invalidate('ui.render')
}

export const register: Register = on => {
  on('engine.create', async (_$, e, next) => {
    const built = await next(e)
    const open = async (path?: string) => {
      stale = true
      pendingFocus = path ? { path, seq: ++focusSeq } : undefined
      const opened = await built.ui.open(OPEN)
      // The open result has no isShown: only the pane list says whether Settings is in front.
      const shown = (await built.ui.panes()).find(p => p.id === PANE)?.isShown
      if (!opened.isPlaced) built.ui.toast('Settings waits: terminal too narrow.')
      else if (!shown) built.ui.toast('Settings is open: click its tab above.')
      built.ui.invalidate('ui.render')
    }
    return { ...built, chamberlain: { open } }
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'claudzilla-settings', description: 'Open or close the Settings pane', immediate: true })
    void load($).catch(() => undefined)
    return next(e)
  })

  // /clear fires no session.start but does run the SessionStart settings hooks, which reload the experiments (settings.base.json);
  // herald and folio read their settings at session.start only, so their rows keep the notice.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' && files) {
      const now = await readFiles($)
      for (const r of rows) if (r.section === 'EXPERIMENTAL') start[r.path] = resolve(r, now.layers).value
      await refresh($)
      $.ui.invalidate('ui.render')
    }
    return next(e)
  })

  // The press hook's `$` opens as the person; an open through `$.chamberlain.open` is not the person's.
  on('ui.press', { plugin: 'margin', requestId: 'margin' }, async ($, e, next) => {
    if (!/^(wide:)?Settings$/.test(e.element ?? '')) return next(e)
    stale = true
    pendingFocus = undefined
    await $.ui.open(OPEN)
    return { element: e.element }
  })

  on('command.run', { command: ['claudzilla-settings'] }, async $ => {
    if ((await $.ui.panes()).some(p => p.id === PANE)) {
      await $.ui.close({ id: PANE })
      return {}
    }
    await load($).catch(() => undefined)
    await refresh($)
    pendingFocus = undefined
    await $.ui.open(OPEN)
    $.ui.invalidate('ui.render')
    return {}
  })

  on('ui.message', { requestId: PANE }, async ($, e, next) => {
    const data = (e.data ?? {}) as Posted
    const hasEdits = Array.isArray(data.edits)
    if (!hasEdits && !data.close) return next(e)
    if (hasEdits) {
      const edits = data.edits as { seq: number; path: string; value: unknown }[]
      const job = queue.then(() => handleEdits($, edits))
      queue = job.catch(() => undefined)
      await job
    }
    if (data.close) {
      await $.ui.close({ id: PANE })
      return {}
    }
    return { props: (await bodyProps($)) as unknown as Record<string, unknown> }
  })

  on('ui.scroll', { requestId: PANE }, async ($, e) => {
    const at = e.pointer && { column: e.pointer.column, row: e.pointer.row }
    wheel = wheel.seq === wheelSent ? { seq: wheel.seq + 1, by: e.by, at } : { seq: wheel.seq, by: wheel.by + e.by, at }
    $.ui.invalidate('ui.render')
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const elements = $.ui.resolve(e)
    const Client = 'Client' in elements ? elements.Client : undefined
    if (!Client) return <Box><Text>no Client on this surface</Text></Box>
    await load($).catch(() => undefined)
    if (stale) await refresh($)
    stale = false
    bodyRowsSeen = e.props.scroll.bodyRows
    const props = await bodyProps($)
    return <Client key="body" {...{ autoFocus: true as const }} module="./body.tsx" props={props as never} width={e.props.bodyColumns} height={e.props.scroll.bodyRows} />
  })
}
