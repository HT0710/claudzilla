import { atom, update } from 'claude-code'
import type { EngineInterface, SessionContextBreakdown } from 'claude-code'
import type { TabCtx, TabDraw } from './kit'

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

export async function draw($: EngineInterface, ctx: TabCtx): Promise<TabDraw> {
  const { Box } = ctx.el
  return { body: <Box />, zones: [], trace: {} }
}
