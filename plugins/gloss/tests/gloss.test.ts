import { expect, test } from 'claude-code/testing'

import { deliver, generatorPrompt, parseTerms, sharpened, submitArgs } from '../hooks/register'

test('T1.1 the generator prompt is the benchmark prompt', () => {
  expect(generatorPrompt('refactor x')).toBe('List the best-practice terms a senior engineer would apply to this task. Reply with 5 to 10 terms only, comma-separated, no explanation.\n\nTask: refactor x')
})

test('T1.2 a clean comma line passes; a leading label is dropped', () => {
  expect(parseTerms('characterization tests, test seams, strangler fig')).toBe('characterization tests, test seams, strangler fig')
  expect(parseTerms('Terms: refactoring, test seams')).toBe('refactoring, test seams')
})

test('T1.3 one trailing period is stripped', () => {
  expect(parseTerms('refactoring, test seams, strangler fig.')).toBe('refactoring, test seams, strangler fig')
})

test('T1.4 wrapped lines join with one space', () => {
  expect(parseTerms('refactoring,\ntest seams,\ncharacterization tests')).toBe('refactoring, test seams, characterization tests')
})

test('T1.5 empty items are dropped', () => {
  expect(parseTerms('refactoring,, test seams,')).toBe('refactoring, test seams')
})

test('T1.6 a line under 300 characters passes; 300 is rejected', () => {
  expect(parseTerms(`${'a'.repeat(148)}, ${'b'.repeat(149)}`)).toHaveLength(299)
  expect(parseTerms(`${'a'.repeat(148)}, ${'b'.repeat(150)}`)).toBeUndefined()
})

test('T1.7 a question, an exclamation, two sentences, a bulleted list and blank replies are rejected', () => {
  for (const reply of ['Which module, exactly?', 'Refactor it, fast!', 'Refactor the module. Add tests, seams', '- seams\n- strangler fig\n- tests', 'refactoring', '', '  \n ']) {
    expect(parseTerms(reply)).toBeUndefined()
  }
})

test('T1.7b a bulleted list with commas is rejected, for dash, star, bullet and number markers', () => {
  for (const reply of ['- seams, strangler fig\n- tests, cleanup', '* seams, strangler fig\n* tests, cleanup', '• seams, strangler fig\n• tests, cleanup', '1. seams, strangler fig\n2. tests, cleanup']) {
    expect(parseTerms(reply)).toBeUndefined()
  }
})

test('T1.8 sharpened joins the task and terms with a blank line', () => {
  expect(sharpened('t', 'a, b')).toBe('t\n\na, b')
  expect(sharpened('t', undefined)).toBe('t')
})

test('T1.9 session.start registers /sharpen with its hint', async ($, on) => {
  const seen: any[] = []
  on('command.register', (_, e: any) => { seen.push(e); return { value: { command: e.name } } as any })
  on('env.get', () => ({ value: undefined }) as any)
  on('session.id', () => ({ value: 's1' }) as any)
  on('fs.read', () => ({ deny: 'no marker' }) as any)
  on('session.start', (_, e: any) => ({ cwd: e.cwd }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  expect(seen).toContainEqual(expect.objectContaining({ name: 'sharpen', argumentHint: '[task]' }))
})

test('T1.10 submitArgs pins the arguments the mod passes, consent included', () => {
  expect(submitArgs('t')).toEqual({ text: 't', asUser: true, consent: 'Typed /sharpen' })
})

const answered = (text: string) => ({ isAnswered: true, text, usage: {} })
const run = async ($: any, args: string, origin: any = { kind: 'composer' }) => {
  if (!started.has($)) { started.add($); await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true }) }
  return $.command.run({ command: 'sharpen', args, origin } as any)
}
const started = new WeakSet<object>()

const host = (on: any, o: { reply?: unknown; modelThrows?: boolean } = {}) => {
  const seen = { calls: [] as any[], submits: [] as any[], fills: [] as string[], status: [] as unknown[] }
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }) as any)
  // the tracer reads these at session.start and flushes on a timer
  on('env.get', () => ({ value: undefined }) as any)
  on('session.id', () => ({ value: 's1' }) as any)
  on('fs.read', () => ({ deny: 'no marker' }) as any)
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }) as any)
  on('ui.status', (_: any, e: any) => { seen.status.push(e.text); return { value: undefined } as any })
  on('clock.after', () => ({ value: undefined }) as any)
  on('model.complete', (_: any, e: any) => { seen.calls.push(e); if (o.modelThrows) throw new Error('no'); return { value: o.reply } as any })
  // The harness refuses a submit from command.run, since no test is a person's typed command; the live check covers the honoured one.
  on('prompt.submit', (_: any, e: any) => {
    if (e.origin?.kind === 'plugin') seen.submits.push(e)
    return { text: e.text } as any
  })
  on('prompt.fill', (_: any, e: any) => { seen.fills.push(e.text); return { isFilled: true } as any })
  return seen
}

test('T2.1 the model call and the sharpened text, through the refusal fallback', async ($, on) => {
  const task = 'refactor src/app.ts'
  const seen = host(on, { reply: answered('characterization tests, test seams') })
  await run($, task)
  expect(seen.calls[0]).toMatchObject({ model: 'opus', effort: 'xhigh', maxTokens: 512, timeoutMs: 20_000, prompt: generatorPrompt(task) })
  expect(seen.submits).toEqual([])
  expect(seen.fills).toEqual(['refactor src/app.ts\n\ncharacterization tests, test seams'])
})

test('T2.2 a task with shell characters reaches the prompt and the fill untouched', async ($, on) => {
  const task = 'fix `a` $(rm -rf x) "q" \'s\'\nline two'
  const seen = host(on, { reply: answered('characterization tests, test seams') })
  await run($, task)
  expect(seen.calls[0].prompt).toBe(generatorPrompt(task))
  expect(seen.fills[0].startsWith(task + '\n\n')).toBe(true)
})

test('T2.3 a rejected reply fills the task alone', async ($, on) => {
  const task = 'refactor it'
  const o: { reply?: unknown } = {}
  const seen = host(on, o)
  for (const r of ['Which module, exactly?', 'Refactor it, fast!', 'Refactor the module. Add tests, seams', '- seams\n- strangler fig\n- tests', '- seams, strangler fig\n- tests, cleanup', '']) {
    o.reply = answered(r)
    const before = seen.fills.length
    await run($, task)
    expect(seen.fills.slice(before)).toEqual([task])
  }
})

test('T2.4 api-error, aborted (timeout) and a throw fill the task alone', async ($, on) => {
  const task = 'refactor it'
  const o: { reply?: unknown; modelThrows?: boolean } = {}
  const seen = host(on, o)
  for (const set of [() => { o.reply = { isAnswered: false, reason: 'api-error' } }, () => { o.reply = { isAnswered: false, reason: 'aborted' } }, () => { o.modelThrows = true }]) {
    set()
    const before = seen.fills.length
    await run($, task)
    expect(seen.fills.slice(before)).toEqual([task])
  }
})

test('T2.5 a wait status shows before the model call and clears after it', async ($, on) => {
  const seen = host(on, { reply: answered('characterization tests, test seams') })
  await run($, 'refactor it')
  expect(seen.status).toEqual(['asking Opus for terms', undefined])
})

test('T2.6 an empty task gets the usage hint and no model call', async ($, on) => {
  const seen = host(on, { reply: answered('a, b') })
  const r: any = await run($, '   ')
  expect(r.text).toBe('usage: /sharpen <task>')
  expect(seen.calls).toEqual([])
  expect(seen.submits).toEqual([])
})

test('T2.7 a command from another plugin does nothing', async ($, on) => {
  const seen = host(on, { reply: answered('a, b') })
  await run($, 'refactor it', { kind: 'plugin', name: 'other' })
  expect(seen.calls).toEqual([])
  expect(seen.submits).toEqual([])
  expect(seen.fills).toEqual([])
})

test('T2.8 deliver: a sent submit fills nothing; a dropped or thrown one fills the text once', async () => {
  const fake = (submit: () => Promise<unknown>) => {
    const calls = { submit: [] as any[], fill: [] as any[] }
    const prompt = { submit: async (a: any) => { calls.submit.push(a); return submit() }, fill: async (a: any) => { calls.fill.push(a) } } as any
    return { calls, prompt }
  }
  const sent = fake(async () => ({ text: 't' }))
  await deliver(sent.prompt, 't')
  expect(sent.calls.submit).toEqual([submitArgs('t')])
  expect(sent.calls.fill).toEqual([])
  const dropped = fake(async () => ({ drop: 'refused' }))
  await deliver(dropped.prompt, 't')
  expect(dropped.calls.fill).toEqual([{ text: 't' }])
  const thrown = fake(async () => { throw new Error('no') })
  await deliver(thrown.prompt, 't')
  expect(thrown.calls.fill).toEqual([{ text: 't' }])
})
