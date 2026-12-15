import type { EngineInterface, Register } from 'claude-code'

import { tracer } from './trace'
import { traceIo } from './trace-io'

const t = tracer('gloss')

export function generatorPrompt(task: string): string {
  return `List the best-practice terms a senior engineer would apply to this task. Reply with 5 to 10 terms only, comma-separated, no explanation.\n\nTask: ${task}`
}

export function sharpened(task: string, terms: string | undefined): string {
  return terms ? `${task}\n\n${terms}` : task
}

export function submitArgs(text: string): { text: string; asUser: true; consent: 'Typed /sharpen' } {
  return { text, asUser: true, consent: 'Typed /sharpen' }
}

// shortcut: a one-sentence reply with commas still passes, accepted 2026-12-14, upgrade if the live check shows it
export function parseTerms(reply: string): string | undefined {
  const lines = reply.split('\n').map(l => l.trim())
  if (lines.some(l => /^(?:[-*•]|\d+\.)/.test(l))) return undefined
  const text = lines
    .filter(Boolean)
    .join(' ')
    .replace(/^[^:,]{1,40}:\s*/, '')
    .replace(/\.$/, '')
  if (/[?!]|\.\s/.test(text)) return undefined
  const items = text.split(',').map(s => s.trim()).filter(Boolean)
  if (items.length < 2) return undefined
  const out = items.join(', ')
  return out.length >= 300 ? undefined : out
}

export const deliver = async (prompt: Pick<EngineInterface['prompt'], 'submit' | 'fill'>, text: string): Promise<void> => {
  const sent = await prompt.submit(submitArgs(text)).then(r => !r.drop, () => false)
  if (!sent) await prompt.fill({ text }).catch(() => undefined)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await t.start(traceIo($))
    await $.command.register({ name: 'sharpen', description: 'Send a task with 5 to 10 best-practice terms', argumentHint: '[task]' })
    return next(e)
  })

  on('command.run', { command: 'sharpen' }, async ($, e, next) => {
    if (!['composer', 'bridge', 'sdk'].includes(e.origin.kind)) return {}
    const task = e.args.trim()
    if (!task) return { text: 'usage: /sharpen <task>' }
    $.ui.status('asking Opus for terms')
    const reply = await $.model
      .complete({ model: 'opus', effort: 'xhigh', prompt: generatorPrompt(task), maxTokens: 512, timeoutMs: 20_000 })
      .catch(() => undefined)
    $.ui.status(undefined)
    if (next.signal.aborted) return {}
    const text = sharpened(task, reply?.isAnswered ? parseTerms(reply.text) : undefined)
    t.event('gloss.sharpen', { terms: text !== task })
    await deliver({ submit: a => $.prompt.submit(a), fill: a => $.prompt.fill(a) }, text)
    return {}
  })

  on('prompt.submit', async ($, e, next) => {
    t.turn()
    void t.flush(traceIo($))
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    await t.flush(traceIo($))
    return next(e)
  })
}
