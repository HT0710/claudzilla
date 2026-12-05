import { atom, read, update } from 'claude-code'
import type { EngineInterface, SessionContextBreakdown } from 'claude-code'
import { CARD, HUD, configDir, PAD, SCOPE, USAGE, heading, line, mixHex } from './kit'
import type { TabCtx, TabDraw } from './kit'
import { printable } from './git-data'
import { barCells, categories, causeRows, dayShort, fmtK, foldRows, gridCounts, pickSplit, splitMenu, windowLabel } from './usage-math'

export type Span = 'session' | 'today' | 'week' | 'month'
export type Split = 'model' | 'agent' | 'session' | 'day'
export type Cause = { cause: 'agents' | 'compaction' | 'cacheReread' | 'chat'; usd: number; note?: string }
export type Row = { key: string; label: string; usd: number; note: string }
// The JSON `cost-trace.mjs usage` prints.
export type UsageJson = { span: Span; causes: Cause[]; total: { usd: number; requests: number; note: string }; unpriced: number; sessionRequests: number; agentsRan: number; splits: Record<Split, Row[]> }
export type UsageState = { at: number; span: Span; split: Split; result?: UsageJson; breakdown?: SessionContextBreakdown; failed: boolean }

export const usage = atom({ plugin: 'margin', key: 'usage' } as const, { at: 0, span: 'session', split: 'model', failed: false } as UsageState)

export async function pickUsage($: EngineInterface, change: { span?: Span; split?: Split }): Promise<void> {
  let reread = false
  await update($, usage, s => ((reread = !!change.span && change.span !== s.span), { ...s, ...change }))
  if (reread) void readUsage($)
}

// Spans with a read running: a turn end must not stack another parse of the same logs.
const reading = new Set<Span>()
// Spans that asked for a read meanwhile: one trailing read keeps the answer from going a turn stale.
const dropped = new Set<Span>()

// Runs the session call and the cost-log subprocess, then writes the store once and only when it changed.
export async function readUsage($: EngineInterface): Promise<void> {
  const { span } = await read($, usage)
  if (reading.has(span)) return void dropped.add(span)
  await readGuarded($, span)
}

async function readGuarded($: EngineInterface, span: Span): Promise<void> {
  reading.add(span)
  try {
    await readSpan($, span)
  } finally {
    reading.delete(span)
    if (dropped.delete(span)) void readGuarded($, span)
  }
}

async function readSpan($: EngineInterface, span: Span): Promise<void> {
  const dir = await configDir($).catch(() => '~/.claude')
  const [id, now] = await Promise.all([$.session.id().catch(() => ''), $.clock.now()])
  const [breakdown, out] = await Promise.all([
    $.session.usage({ breakdown: 'summary' }).then(u => u?.context?.breakdown, () => undefined),
    // A cold month read takes minutes; the default 30 s would kill it before the cache is saved.
    $.process.run(['node', `${dir}/hooks/cost-trace.mjs`, 'usage', '--span', span, '--session', id, '--now', String(now), '--root', `${dir}/projects`], { timeoutMs: 600_000 }).catch(() => undefined),
  ])
  let result: UsageJson | undefined
  if (out?.exitCode === 0) {
    try {
      result = JSON.parse(out.stdout)
    } catch {}
  }
  const next = (s: UsageState): UsageState => {
    // A pick moved the span on, or a newer read already landed: this answer is stale.
    if (s.span !== span || s.at > now) return s
    const n = { ...s, at: now, result, breakdown: breakdown ?? s.breakdown, failed: !result }
    return JSON.stringify({ ...n, at: 0 }) === JSON.stringify({ ...s, at: 0 }) ? s : n
  }
  // Checked before the write too: an unchanged answer must not write or redraw the pane.
  const was = await read($, usage)
  if (next(was) === was) return
  await update($, usage, next)
}

// Module state, as the Explorer's: the engine's hover keeps none, so a click on a chip pins its menu here.
let pinned: 'span' | 'split' | undefined

export const usageMenuPinned = (): boolean => !!pinned

// Unpins the menu and redraws it closed; false when none was pinned.
export async function usageUnpin($: EngineInterface): Promise<boolean> {
  if (!pinned) return false
  pinned = undefined
  await pickUsage($, {})
  return true
}

const SPANS: Span[] = ['session', 'today', 'week', 'month']

// The status line's ramp, started higher so small shares stay visible.
export function barColour(share: number, ramp: { rampLow: string; rampHigh: string; rampHot: string }): string {
  const x = 0.35 + 0.65 * (share / 100) ** 0.85
  return x < 0.7 ? mixHex(ramp.rampLow, ramp.rampHigh, x / 0.7) : mixHex(ramp.rampHigh, ramp.rampHot, (x - 0.7) / 0.3)
}

const NAME: Record<Cause['cause'], string> = { agents: 'agents', chat: 'chat', cacheReread: 'cache re-read', compaction: 'compaction' }
const GLYPH: Record<string, string> = { free: '□', buffer: '▪' }

export async function draw($: EngineInterface, ctx: TabCtx): Promise<TabDraw> {
  const { Box, Button, Text } = ctx.el
  const s = await read($, usage)
  const b = s.breakdown
  const window = b?.rawMaxTokens ?? 200000
  // sessionRequests, not context tokens: those are also absent right after a compaction.
  const fresh = s.result?.sessionRequests === 0
  const colors = { systemTools: USAGE.systemTools, mcpTools: HUD.action, systemPrompt: SCOPE, memory: HUD.label, skills: USAGE.skills, messages: USAGE.model, free: HUD.faint, buffer: USAGE.note }
  const trace = { tab: 'Usage' }
  const rule = (
    <Box marginX={-PAD}>
      <Text color="promptBorder">{'─'.repeat(ctx.props.bodyColumns)}</Text>
    </Box>
  )
  // Content sits 2 cells in from the title and ends 2 before the summaries.
  const content = (rows: JSX.Element[]) => (
    <Box flexDirection="column" paddingX={2}>
      {rows}
    </Box>
  )
  const failedNote = s.failed ? content([<Text color={HUD.faint}>Could not read the cost log.</Text>]) : undefined
  if (!s.at || (!b && !fresh)) return { body: <Box flexDirection="column">{[heading(ctx.el, 'CONTEXT'), rule, heading(ctx.el, 'SPENT'), failedNote]}</Box>, zones: [], trace }
  const wide = ctx.props.bodyColumns - 2 * PAD - 4
  // Grid 23 + glyph 2 + name 8 + gap 2 + figures 12: below it the legend takes the full width and the grid goes.
  const narrow = wide < 47
  const cats = categories(b?.categories ?? [])
  const used = cats.filter(c => c.colorKey !== 'free' && c.colorKey !== 'buffer').reduce((n, c) => n + c.tokens, 0)
  const counts: [number | undefined, string][] = [[b?.mcpTools?.length, 'mcp'], [b?.agents?.length, 'agents'], [b?.memoryFiles?.length, 'mem'], [b?.skills?.totalSkills, 'skills']]
  const summary = fresh || narrow ? (
    <Text>
      <Text color="claude">{fresh ? '0k' : fmtK(used)}</Text>
      <Text color={HUD.faint}>{` / ${windowLabel(window)}`}</Text>
    </Text>
  ) : (
    <Text>
      {counts.flatMap(([n, word]) => (n === undefined ? [] : [{ n, word }])).map(({ n, word }, i) => (
        <Text key={word}>
          {i ? '  ' : ''}
          <Text color="claude">{n}</Text>
          <Text color={SCOPE}>{` ${word}`}</Text>
        </Text>
      ))}
    </Text>
  )
  // A span pick keeps the old result until the new read lands: its figures must not sit under the new label.
  const r = s.result?.span === s.span ? s.result : undefined
  const agentsRan = r?.agentsRan ?? 0
  const splits = splitMenu(s.span, agentsRan)
  const splitNow = pickSplit(s.split, splits)
  const toggle = (which: 'span' | 'split') => {
    pinned = pinned === which ? undefined : which
    return pickUsage($, {})
  }
  // The hover scope shows the card; a click pins it.
  const chipOf = (which: 'span' | 'split', parts: JSX.Element) => (
    <Button key={`usage:${which}`} plain hover={pinned ? undefined : { scope: `usage:${which}` }} onPress={() => toggle(which)}>
      {parts}
    </Button>
  )
  // Drawn as the root's last children: the engine paints later siblings over earlier ones.
  const cards: JSX.Element[] = []
  const menuOf = (which: 'span' | 'split', top: number, items: string[], now: string, pick: (name: string) => Promise<void>) => (
    <Box
      key={`usage:${which}-card`}
      position="absolute"
      top={top}
      right={-PAD}
      display={pinned === which ? 'flex' : 'none'}
      hover={pinned ? undefined : { scope: `usage:${which}`, display: 'flex' }}
    >
      <Box flexDirection="column" borderStyle="round" borderColor="promptBorder" backgroundColor={CARD} paddingX={1}>
        {items.map(name => (
          <Button
            key={`usage:${which}:${name}`}
            plain
            onPress={async () => {
              pinned = undefined
              await pick(name)
            }}
          >
            <Text>{`${name === now ? '● ' : '  '}`}</Text>
            <Text color={name === now ? 'claude' : undefined}>{name.padEnd(7)}</Text>
          </Button>
        ))}
      </Box>
    </Box>
  )
  const chip = chipOf(
    'span',
    <Text>
      <Text color={SCOPE}>for </Text>
      <Text color="claude">{s.span}</Text>
      <Text color={SCOPE}> ▾</Text>
    </Text>,
  )
  const spanMenu = (row: number) => menuOf('span', row + 1, SPANS, s.span, name => pickUsage($, { span: name as Span, split: pickSplit(s.split, splitMenu(name as Span, agentsRan)) }))
  const splitText = (
    <Text>
      <Text color={SCOPE}>by </Text>
      <Text color="claude">{splitNow}</Text>
      {splits.length > 1 && <Text color={SCOPE}> ▾</Text>}
    </Text>
  )
  const splitChip = splits.length > 1 ? chipOf('split', splitText) : splitText
  const splitMenuCard = (row: number) => splits.length > 1 ? menuOf('split', row + 1, splits, splitNow, name => pickUsage($, { split: name as Split })) : undefined
  // `row`: the body row of the SPENT heading, where the span chip sits.
  const spent = (row: number) => {
    cards.push(spanMenu(row))
    const head = (
      <Box key="spent-head" flexDirection="column">
        {heading(ctx.el, 'SPENT', chip)}
      </Box>
    )
    if (!r) return failedNote ? [head, failedNote] : [head]
    const causes = causeRows(r.causes ?? [])
    const total = r.total?.usd ?? 0
    if (!total) return [head, content([<Text> </Text>, <Text color={HUD.faint}>nothing yet</Text>])]
    const usd = (v: number) => `$${v.toFixed(2)}`
    const folded = foldRows(r.splits?.[splitNow] ?? []).map(x => ({ ...x, label: splitNow === 'day' && 'key' in x ? dayShort(x.key as string) : x.label }))
    const dw = Math.max(...[...causes.map(c => c.usd), ...folded.map(x => x.usd), total].map(v => usd(v).length + 2))
    const totalNote = `${r!.total.note}${r!.unpriced > 0 ? ` · ${r!.unpriced} unpriced` : ''}`
    const note = narrow ? 0 : 2 + Math.max(totalNote.length, ...causes.map(c => (c.note ?? '').length), ...folded.map(x => x.note.length))
    // Narrow: the name field shrinks so the row (name, bar, dollars, 6 for percent) fits `wide`, keeping a 3-cell bar when it can.
    const nameW = narrow ? Math.min(15, Math.max(6, wide - 6 - dw - 3)) : 15
    const room = Math.max(1, wide - nameW - 6 - dw - note)
    const name = (l: string) => (narrow && l.length > nameW - 1 ? `${l.slice(0, nameW - 2)}…` : l).padEnd(nameW)
    const barRow = (key: string, label: string, v: number, max: number, noteText: string, noteColor: string) => {
      const on = barCells(v, max, room)
      return (
        <Text key={key}>
          {name(label)}
          <Text color={barColour((v / total) * 100, USAGE)}>{'━'.repeat(on)}</Text>
          {' '.repeat(room - on)}
          {usd(v).padStart(dw)}
          <Text color={SCOPE}>{`${Math.round((v / total) * 100)}%`.padStart(6)}</Text>
          {!narrow && <Text color={noteColor}>{`  ${noteText}`}</Text>}
        </Text>
      )
    }
    const max = Math.max(...causes.map(c => c.usd))
    const bars = causes.map(c => barRow(c.cause, NAME[c.cause], c.usd, max, c.note ?? '', c.warn && c.note ? USAGE.rampHot : SCOPE))
    const sum = (
      <Text key="total">
        {name('total')}
        {' '.repeat(room)}
        <Text color="claude">{`≈ ${usd(total)}`.padStart(dw)}</Text>
        <Text color={SCOPE}>{'100%'.padStart(6)}</Text>
        {!narrow && <Text color={SCOPE}>{`  ${totalNote}`}</Text>}
      </Text>
    )
    const top = Math.max(0, ...folded.map(x => x.usd))
    // Labels repeat (agent type, `unnamed`), so the key is the row's own; session titles and agent names come from user text.
    const split = folded.map(x => barRow('key' in x ? String(x.key) : x.label, printable(x.label).slice(0, 14), x.usd, top, x.note, SCOPE))
    // After the SPENT row, the bars block (blank, bars, rule, total, blank), the dashed rule, then the Breakdown row.
    const splitRow = row + 1 + bars.length + 4 + 1
    const splitCard = splitMenuCard(splitRow)
    if (splitCard) cards.push(splitCard)
    const breakdown = (
      <Box key="breakdown" flexDirection="column" paddingLeft={2}>
        <Text color="promptBorder">{'╌'.repeat(wide + 4 - 2)}</Text>
        <Box flexDirection="column">
          {line(ctx.el, <Text color={HUD.label}>Breakdown</Text>, splitChip)}
        </Box>
        <Text> </Text>
        {split}
      </Box>
    )
    return [head, content([<Text> </Text>, ...bars, <Text color="promptBorder">{'─'.repeat(nameW + room + dw)}</Text>, sum, <Text> </Text>]), breakdown]
  }
  if (fresh) {
    const body = (
      <Box flexDirection="column">
        {heading(ctx.el, 'CONTEXT', summary)}
        {content([<Text color={HUD.faint}>waiting for the first reply</Text>, <Text> </Text>])}
        {rule}
        {spent(4)}
        {cards}
      </Box>
    )
    return { body, zones: [], trace }
  }
  const cells = gridCounts(cats.map(c => c.tokens))
  const flat = cats.flatMap((c, i) => Array<typeof c>(cells[i]).fill(c))
  const pct = (t: number) => `${Math.round((t * 100) / window)}%`.padStart(6)
  const glyph = (k: keyof typeof colors) => <Text color={colors[k]}>{`${GLYPH[k] ?? '■'} `}</Text>
  const legend = cats.map(c => {
    const faint = c.colorKey === 'free' || c.colorKey === 'buffer'
    return line(
      ctx.el,
      [glyph(c.colorKey), <Text color={faint ? HUD.faint : undefined}>{c.name}</Text>],
      <Text>
        {fmtK(c.tokens).padStart(6)}
        <Text color={SCOPE}>{pct(c.tokens)}</Text>
      </Text>,
    )
  })
  // 23: the grid and its gap.
  const side = [
    ...legend,
    <Text color="promptBorder">{'─'.repeat(Math.max(0, wide - (narrow ? 0 : 23)))}</Text>,
    line(
      ctx.el,
      [<Text color={SCOPE}>used of </Text>, <Text>{windowLabel(window)}</Text>],
      <Text>
        <Text color="claude">{fmtK(used).padStart(6)}</Text>
        <Text color={SCOPE}>{pct(used)}</Text>
      </Text>,
    ),
  ]
  const rows = side.map((right, r) => narrow ? <Box key={r} flexDirection="column">{right}</Box> : (
    <Box key={r}>
      <Box flexShrink={0}>
        <Text>
          {flat.slice(r * 10, r * 10 + 10).map((c, i) => (
            <Text key={i}>{glyph(c.colorKey)}</Text>
          ))}
          {'   '}
        </Text>
      </Box>
      <Box flexGrow={1}>{right}</Box>
    </Box>
  ))
  const body = (
    <Box flexDirection="column">
      {heading(ctx.el, 'CONTEXT', summary)}
      {content([<Text> </Text>, ...rows, <Text> </Text>])}
      {rule}
      {spent(side.length + 4)}
      {cards}
    </Box>
  )
  return { body, zones: [], trace }
}
