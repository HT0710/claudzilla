import { atom, read, update } from 'claude-code'
import type { EngineInterface, SessionContextBreakdown } from 'claude-code'
import { HUD, PAD, SCOPE, USAGE, heading, line } from './kit'
import type { TabCtx, TabDraw } from './kit'
import { categories, fmtK, gridCounts, windowLabel } from './usage-math'

export type Span = 'session' | 'today' | 'week' | 'month'
export type Split = 'model' | 'agent' | 'session' | 'day'
export type Cause = { cause: 'agents' | 'compaction' | 'cacheReread' | 'chat'; usd: number; note?: string }
export type Row = { key: string; label: string; usd: number; note: string }
// The JSON `cost-trace.mjs usage` prints.
export type UsageJson = { span: Span; causes: Cause[]; total: { usd: number; requests: number; note: string }; unpriced: number; sessionRequests: number; agentsRan: number; splits: Record<Split, Row[]> }
export type UsageState = { at: number; span: Span; split: Split; result?: UsageJson; breakdown?: SessionContextBreakdown; failed: boolean }

export const usage = atom({ plugin: 'margin', key: 'usage' } as const, { at: 0, span: 'session', split: 'model', failed: false } as UsageState)

export async function pickUsage($: EngineInterface, change: { span?: Span; split?: Split }): Promise<void> {
  await update($, usage, s => ({ ...s, ...change }))
}

export const usageMenuPinned = (): boolean => false

const GLYPH: Record<string, string> = { free: '□', buffer: '▪' }

export async function draw($: EngineInterface, ctx: TabCtx): Promise<TabDraw> {
  const { Box, Text } = ctx.el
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
  if (!s.at || (!b && !fresh)) return { body: <Box flexDirection="column">{[heading(ctx.el, 'CONTEXT'), rule, heading(ctx.el, 'SPENT')]}</Box>, zones: [], trace }
  const counts: [number | undefined, string][] = [[b?.mcpTools?.length, 'mcp'], [b?.agents?.length, 'agents'], [b?.memoryFiles?.length, 'mem'], [b?.skills?.totalSkills, 'skills']]
  const summary = fresh ? (
    <Text>
      <Text color="claude">0k</Text>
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
  if (fresh) {
    const body = (
      <Box flexDirection="column">
        {heading(ctx.el, 'CONTEXT', summary)}
        {content([<Text color={HUD.faint}>waiting for the first reply</Text>])}
      </Box>
    )
    return { body, zones: [], trace }
  }
  const cats = categories(b?.categories ?? [])
  const cells = gridCounts(cats.map(c => c.tokens))
  const flat = cats.flatMap((c, i) => Array<typeof c>(cells[i]).fill(c))
  const used = cats.filter(c => c.colorKey !== 'free' && c.colorKey !== 'buffer').reduce((n, c) => n + c.tokens, 0)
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
  // 4 for the content's padding, 23 for the grid and its gap.
  const side = [
    ...legend,
    <Text color="promptBorder">{'─'.repeat(Math.max(0, ctx.props.bodyColumns - 2 * PAD - 4 - 23))}</Text>,
    line(
      ctx.el,
      [<Text color={SCOPE}>used of </Text>, <Text>{windowLabel(window)}</Text>],
      <Text>
        <Text color="claude">{fmtK(used).padStart(6)}</Text>
        <Text color={SCOPE}>{pct(used)}</Text>
      </Text>,
    ),
  ]
  const rows = side.map((right, r) => (
    <Box key={r}>
      <Text>
        {flat.slice(r * 10, r * 10 + 10).map((c, i) => (
          <Text key={i}>{glyph(c.colorKey)}</Text>
        ))}
        {'   '}
      </Text>
      <Box flexGrow={1}>{right}</Box>
    </Box>
  ))
  const body = (
    <Box flexDirection="column">
      {heading(ctx.el, 'CONTEXT', summary)}
      {content([<Text> </Text>, ...rows])}
    </Box>
  )
  return { body, zones: [], trace }
}
