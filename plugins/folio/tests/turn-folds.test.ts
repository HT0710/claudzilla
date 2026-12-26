import { expect, mock, test } from 'claude-code/testing'

import { stamp } from '../hooks/prompt'
import { DEFAULTS } from '../hooks/palette'
import {
  TF_VIEW, att, cardLines, chained, click, gaps, mainSteps, mountGroup, mountRow, mountTurn, prompt, reads,
  refFixes, refGo, refReply, rtId, rtSeen, rtTable, sentRow, sink, start, sxDrawn, sxId, sxLifted, sxLine, sxReply,
  sxRow, sxSettle, sxSetup, sxShown, tfCard, tfClock, tfEngine, tfMount, tfOn, tfPress, tfSettle, transcript,
  walked,
} from './folio-helpers'

const tfTurn = async ($: any, tag: string, props: object = {}) => {
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: `req_${tag}card`,
    props: { text: 'ask', origin: { kind: 'composer' } }, viewport: TF_VIEW })
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `req_${tag}reply`,
    props: { text: 'body', isFirstOfReply: true }, viewport: TF_VIEW })
  const line = await mountTurn($, `turn-${tag}`, props, TF_VIEW)
  await tfSettle()
  return line
}
const tfReply = (on: any, tag: string) => transcript(on, `/t/${tag}.jsonl`, [
  { type: 'user', uuid: `req_${tag}card`, origin: { kind: 'human' }, message: { content: 'ask' } },
  { type: 'assistant', uuid: `req_${tag}reply`, message: { content: [{ type: 'text', text: `reply ${tag}` }] } },
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${tag}`, timestamp: '1970-01-01T00:00:00.000Z', durationMs: 3000 },
])
const tfWrapper = async (ui: any, key: string) =>
  (await ui.findAll({ type: 'Box' })).find((b: any) => b.children.some((c: any) => c.type === 'Button' && c.props.key === key))

test('an open turn line shows Fold after Copy, in the Copy hover group', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf1')
  const ui = await tfTurn($, 'tf1')
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' │' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '⧉ Copy' })).toBeDefined()
  const node = (await walked(ui)).find((n: any) => n.children?.some((c: any) => c.type === 'Button' && c.props?.key === 'turnfold:turn-tf1'))
  expect(node.hover?.scope).toBe('turn:turn-tf1')
})

test('a turn with no reply text shows Fold alone, with no │', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf2')
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' │' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '⧉ Copy' })).toBeUndefined()
})

test('Fold shows only on hover while the turn is open', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf5')
  const box = await tfWrapper(ui, 'turnfold:turn-tf5')
  expect(box.props.display).toBe('none')
  const node = (await walked(ui)).find((n: any) => n.children?.some((c: any) => c.type === 'Button' && c.props?.key === 'turnfold:turn-tf5'))
  expect(node.hover).toEqual({ display: 'flex', scope: 'turn:turn-tf5' })
})

test('a folded turn line shows Unfold always', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf3')
  await click(ui, 'turnfold:turn-tf3')
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '▾ Unfold' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeUndefined()
  expect((await tfWrapper(ui, 'turnfold:turn-tf3')).props.display).toBeUndefined()
  await click(ui, 'turnfold:turn-tf3')
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeDefined()
})

test('a Fold press keeps Copy hidden, hover too, for a moment, so the moved line shows no stale hover', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf9')
  const ui = await tfTurn($, 'tf9')
  const copyHover = async () => (await walked(ui)).find((n: any) => n.children?.some((c: any) => c.type === 'Button' && c.props?.key === 'copy:turn:turn-tf9'))?.hover
  await click(ui, 'turnfold:turn-tf9')
  await ui.redraw()
  expect((await tfWrapper(ui, 'copy:turn:turn-tf9')).props.display).toBe('none')
  expect(await copyHover()).toBeUndefined()
  await tfClock!.advance(1000)
  await ui.redraw()
  expect(await copyHover()).toEqual({ display: 'flex', scope: 'turn:turn-tf9' })
})

test('a copy copies the reply as before, open or folded', async ($, on) => {
  tfOn(on)
  const copied: string[] = []
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  tfReply(on, 'tf6')
  const ui = await tfTurn($, 'tf6')
  await ui.press({ key: 'copy:turn:turn-tf6' })
  await click(ui, 'turnfold:turn-tf6')
  await ui.redraw()
  await ui.press({ key: 'copy:turn:turn-tf6' })
  expect(copied).toEqual(['reply tf6', 'reply tf6'])
})

test('a waiting turn line has no Fold and no Copy', async ($, on) => {
  tfOn(on)
  const ui = await tfTurn($, 'tf4', { waitingFor: { agents: [{}], workflows: 0 } })
  expect(await ui.find({ type: 'Text', text: '▴ Fold' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '⧉ Copy' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: ' │' })).toBeUndefined()
})
const tfNote = ($: any, id: string) => tfMount($, 'UserMessage', id, { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } })
const tfReplyRow = ($: any, id: string, text: string) => tfMount($, 'AssistantMessage', id, { text, isFirstOfReply: true })
const tfShown = async (ui: any) => (await ui.findAll({ type: 'Text' })).length > 0 || (await ui.findAll({ type: 'Markdown' })).length > 0
const tfBlank = async (ui: any) => !(await tfShown(ui))
const tfFolds = async (ui: any) => !!(await ui.find({ type: 'Text', text: '▴ Fold' }))

test('a folded turn hides its replies, tool rows, tool results and section rows', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  const reply = await sxReply($, 'A', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await tfSettle()
  const section = await sxRow($, `${sxId('A').slice(0, 24)}-s1`)
  const group = await mountGroup($, 'g1', reads('c2', 'c3'), {}, 84)
  const use = await tfMount($, 'ToolUse', 'u1', { tool_use_id: 'u1', tool: 'TodoWrite', input: {}, output: {}, isRunning: false, isErrored: false, isInterrupted: false })
  const result = await tfMount($, 'ToolResult', 'r1', { tool_use_id: 'u1', tool: 'TodoWrite', output: {}, isErrored: false })
  const note = await tfNote($, 'n1')
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await section.redraw()
  const rows = [reply, group, use, result, note]
  for (const r of rows) expect(await tfShown(r)).toBe(true)
  expect(await sxDrawn(section)).not.toBe('')
  await tfPress(line, 'turn-T', ...rows, section)
  for (const r of rows) expect(await tfBlank(r)).toBe(true)
  expect(await sxDrawn(section)).toBe('')
})

test('a folded turn keeps its card, its sent-time row, its closing line and the │ above it', async ($, on) => {
  tfEngine(on)
  const card = await tfCard($, 'req_t2card')
  await tfReplyRow($, 'req_t2reply', 'body')
  const line = await mountTurn($, 'turn-t2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t2', card)
  expect((await card.findAll({ type: 'Text' })).map((t: any) => t.text).join('')).toContain('ask')
  expect((await line.findAll({ type: 'Text' })).map((t: any) => t.text).join('')).toContain('✻')
  expect(await line.find({ type: 'Text', text: '│' })).toBeDefined()
})

test('a composer prompt sent mid-turn hides with its turn', async ($, on) => {
  tfEngine(on)
  const card = await tfCard($, 'req_t3card')
  await tfReplyRow($, 'req_t3reply', 'body')
  const mid = await tfCard($, 'req_t3mid', 'again')
  expect(await tfShown(mid)).toBe(true)
  const line = await mountTurn($, 'turn-t3', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t3', mid, card)
  expect(await tfBlank(mid)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

test('a task-notification row placed after the closing line hides with the turn, and the line draws ╰─', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t4card')
  await tfReplyRow($, 'req_t4reply', 'body')
  const line = await mountTurn($, 'turn-t4', {}, TF_VIEW)
  await tfSettle()
  const note = await tfNote($, 'n4')
  await tfSettle()
  expect(await line.find({ type: 'Text', text: '├─ ' })).toBeDefined()
  expect(await tfShown(note)).toBe(true)
  await tfPress(line, 'turn-t4', note)
  expect(await tfBlank(note)).toBe(true)
  expect(await line.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  expect(await line.find({ type: 'Text', text: '├─ ' })).toBeUndefined()
})

test('a reply triggered by an agent notification opens its own turn', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t5card')
  const first = await tfReplyRow($, 'req_t5first', 'first')
  const a = await mountTurn($, 'turn-t5a', {}, TF_VIEW)
  await tfSettle()
  const note = await tfNote($, 'n5')
  const second = await tfReplyRow($, 'req_t5second', 'second')
  const b = await mountTurn($, 'turn-t5b', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(b)).toBe(true)
  await tfPress(a, 'turn-t5a', first, note, second)
  expect(await tfBlank(first)).toBe(true)
  expect(await tfBlank(note)).toBe(true)
  expect(await tfShown(second)).toBe(true)
  await tfPress(b, 'turn-t5b', second)
  expect(await tfBlank(second)).toBe(true)
  expect(await tfShown(b)).toBe(true)
})

for (const [name, props, fork] of [['turn line', {}, '├─ ']] as const) {
  test(`a folded ${name} keeps its fork when a reply its finish row started draws below`, async ($, on) => {
    tfEngine(on)
    await tfCard($, `req_t7${fork}card`)
    await tfReplyRow($, `req_t7${fork}first`, 'first')
    const a = await mountTurn($, 'turn-t7a', props, TF_VIEW)
    await tfSettle()
    const note = await tfNote($, 'n7')
    const second = await tfReplyRow($, `req_t7${fork}second`, 'second')
    await mountTurn($, 'turn-t7b', {}, TF_VIEW)
    await tfSettle()
    await tfPress(a, 'turn-t7a', note, second)
    expect(await tfBlank(note)).toBe(true)
    expect(await tfShown(second)).toBe(true)
    expect(await a.find({ type: 'Text', text: fork })).toBeDefined()
  })

  test(`a ${name} folded before its finish row lands forks once the reply it started draws`, async ($, on) => {
    tfEngine(on)
    await tfCard($, `req_t8${fork}card`)
    await tfReplyRow($, `req_t8${fork}first`, 'first')
    const a = await mountTurn($, 'turn-t8a', props, TF_VIEW)
    await tfSettle()
    await tfPress(a, 'turn-t8a')
    await tfNote($, 'n8')
    await tfReplyRow($, `req_t8${fork}second`, 'second')
    await tfSettle()
    expect(await a.find({ type: 'Text', text: fork })).toBeDefined()
  })
}

test("another turn's rows still draw", async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t6acard')
  const a = await tfReplyRow($, 'req_t6areply', 'first')
  const lineA = await mountTurn($, 'turn-t6a', {}, TF_VIEW)
  await tfSettle()
  await tfCard($, 'req_t6bcard')
  const b = await tfReplyRow($, 'req_t6breply', 'second')
  await mountTurn($, 'turn-t6b', {}, TF_VIEW)
  await tfSettle()
  await tfPress(lineA, 'turn-t6a', a, b)
  expect(await tfBlank(a)).toBe(true)
  expect(await tfShown(b)).toBe(true)
})

test('the expanded view and the view off fullscreen show a folded turn whole', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t7card')
  const reply = await tfReplyRow($, 'req_t7reply', 'body')
  const line = await mountTurn($, 'turn-t7', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t7', reply)
  expect(await tfBlank(reply)).toBe(true)
  await reply.unmount()
  const off = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'req_t7reply',
    props: { text: 'body', isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: false } })
  expect(await tfShown(off)).toBe(true)
  await off.unmount()
  const again = await tfReplyRow($, 'req_t7reply', 'body')
  expect(await tfBlank(again)).toBe(true)
  await mountTurn($, 'turn-t7x', { isExpanded: true }, TF_VIEW)
  await tfSettle()
  await again.redraw()
  expect(await tfShown(again)).toBe(true)
})

test('a CommandOutput row in a folded turn still draws', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t8card')
  await tfReplyRow($, 'req_t8reply', 'body')
  const out = await tfMount($, 'CommandOutput', 'req_t8out', { text: 'x' })
  const line = await mountTurn($, 'turn-t8', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t8', out)
  expect(await tfShown(out)).toBe(true)
})

test('a reload opens every folded turn', async ($, on) => {
  tfEngine(on)
  sink(on, 'folio')
  await tfCard($, 'req_t9card')
  const reply = await tfReplyRow($, 'req_t9reply', 'body')
  const line = await mountTurn($, 'turn-t9', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-t9', reply)
  expect(await tfBlank(reply)).toBe(true)
  await $.session.end({ reason: 'other' })
  await reply.redraw()
  expect(await tfShown(reply)).toBe(true)
})

test('a closing line drawn before its rows takes them', async ($, on) => {
  tfEngine(on)
  const line = await mountTurn($, 'turn-t10', {}, TF_VIEW)
  await tfCard($, 'req_t10card')
  const reply = await tfReplyRow($, 'req_t10reply', 'body')
  await tfSettle()
  await tfPress(line, 'turn-t10', reply)
  expect(await tfBlank(reply)).toBe(true)
})

test('a turn with no row folio can hide gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_t11card')
  const line = await mountTurn($, 'turn-t11', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line)).toBe(false)
})

test('a closing line with no composer card gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfReplyRow($, 'req_t12reply', 'body')
  const line = await mountTurn($, 'turn-t12', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line)).toBe(false)
})

test('Fold shows after the close, without another redraw', async ($, on) => {
  tfEngine(on)
  const line = await tfTurn($, 'tf13')
  await tfSettle()
  expect(await tfFolds(line)).toBe(true)
})

const WAIT = { waitingFor: { agents: [{}], workflows: 0 } }

test('a composer card after a waiting line opens a new turn', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw1card')
  const first = await tfReplyRow($, 'req_tw1reply', 'first')
  const wait = await mountTurn($, 'turn-tw1', WAIT, TF_VIEW)
  await tfSettle()
  await tfCard($, 'req_tw2card')
  await tfReplyRow($, 'req_tw2reply', 'second')
  const line = await mountTurn($, 'turn-tw2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-tw2', first, wait)
  expect(await tfShown(first)).toBe(true)
  expect(await tfShown(wait)).toBe(true)
})

// Turns that waited on an agent, each with your next prompt right below it.
const wlLog = (on: any, tags: string[], at: (i: number) => number, more: object[] = [], rows = 1) => transcript(on, '/t/wl.jsonl', [...tags.flatMap((t, i) => [
  { type: 'user', uuid: `req_${t}card`, origin: { kind: 'human' }, message: { content: 'ask' } },
  { type: 'assistant', uuid: `req_${t}reply`, message: { content: [{ type: 'text', text: [`reply ${t}`, ...Array(rows - 1).fill('word')].join('\n') }] } },
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${t}`, timestamp: new Date(at(i)).toISOString(), durationMs: 3000, pendingBackgroundAgentCount: 1 },
]), ...more])
const wlLive = (i: number) => Date.UTC(2099, 0, 1, 0, i)
const wlTurn = async ($: any, tag: string, rows: number | null = 3) => {
  const card = await tfCard($, `req_${tag}card`)
  const body = await tfSized($, `req_${tag}reply`, rows)
  return { card, body, line: await afLine($, tag, WAIT) }
}

test('a waiting line gets Copy and Fold once a prompt lands below it', async ($, on) => {
  afEngine(on)
  const copied: string[] = []
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  wlLog(on, ['wa1'], wlLive)
  const { card, body, line } = await wlTurn($, 'wa1')
  expect([await tfFolds(line), !!(await line.find({ type: 'Text', text: '⧉ Copy' }))]).toEqual([false, false])
  const next = await tfCard($, 'req_wa2card')
  await tfSettle()
  await line.redraw()
  expect(await tfFolds(line)).toBe(true)
  await line.press({ key: 'copy:turn:turn-wa1' })
  expect(copied).toEqual(['reply wa1'])
  await tfPress(line, 'turn-wa1', card, body, next)
  expect(await rsShown(card, body, next)).toEqual([true, false, true])
  const texts = (await line.findAll({ type: 'Text' })).map((t: any) => t.text)
  for (const t of [' Waiting on ', '3', ' rows', '▾ Unfold']) expect(texts).toContain(t)
})

test('auto-fold: a waiting line with a prompt below it counts as a turn and folds', async ($, on) => {
  afEngine(on)
  wlLog(on, ['wb1', 'wb2', 'wb3'], wlLive, [], 13)
  const one = await wlTurn($, 'wb1', null)
  const two = await wlTurn($, 'wb2', null)
  await tfCard($, 'req_wb3card')
  await tfSized($, 'req_wb3reply', 3)
  await afLine($, 'wb3', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one, two)).toEqual([false, true])
})

test('after a reload, a waiting line has Fold only with a prompt below it', async ($, on) => {
  afEngine(on)
  wlLog(on, ['wc1', 'wc2'], i => i)
  const two = await wlTurn($, 'wc2')
  const one = await wlTurn($, 'wc1')
  await one.line.redraw()
  await two.line.redraw()
  expect([await tfFolds(one.line), await tfFolds(two.line)]).toEqual([true, false])
})

test('after a reload, a waiting line has Fold while the prompt below it still runs', async ($, on) => {
  afEngine(on)
  wlLog(on, ['wd1'], i => i, [{ type: 'user', uuid: 'req_wd2card', origin: { kind: 'human' }, message: { content: 'ask' } }])
  const { line } = await wlTurn($, 'wd1')
  await line.redraw()
  expect(await tfFolds(line)).toBe(true)
})

const wlAsk = { type: 'user', uuid: 'req_wznextcard', origin: { kind: 'human' }, message: { content: 'ask' } }

test('after a reload, a waiting line that draws before the transcript is read still gets Fold', async ($, on) => {
  afEngine(on)
  let isRead = () => {}
  const read = new Promise<void>(done => { isRead = done })
  wlLog((name: string, f: any) => on(name, name === 'fs.read' ? async (_: any, e: any) => { await read; return f(_, e) } : f), ['wf1'], i => i, [wlAsk])
  await tfReplyRow($, 'req_wznextreply', 'live')
  const line = await afLine($, 'wf1', WAIT)
  isRead()
  await tfSettle()
  await tfSized($, 'req_wf1reply', 3)
  await tfCard($, 'req_wf1card')
  await tfSettle()
  await line.redraw()
  expect(await tfFolds(line)).toBe(true)
})

for (const [name, row] of [
  ['a message from another session', { type: 'user', uuid: 'req_wznextcard', origin: { kind: 'peer' }, message: { content: 'hi' } }],
  ['a slash command', { type: 'user', uuid: 'req_wznextcard', message: { content: '<command-name>/review</command-name>' } }],
] as const) {
  test(`after a reload, a waiting line has Fold while ${name} below it still runs`, async ($, on) => {
    afEngine(on)
    wlLog(on, ['wg1'], i => i, [row, { type: 'assistant', uuid: 'req_wznextreply', message: { content: [{ type: 'text', text: 'live' }] } }])
    await tfReplyRow($, 'req_wznextreply', 'live')
    const { line } = await wlTurn($, 'wg1')
    await line.redraw()
    expect(await tfFolds(line)).toBe(true)
  })
}

test('a waiting line that its follow-up took keeps Copy once it turns final', async ($, on) => {
  afEngine(on)
  wlLog(on, ['we1'], wlLive)
  const { line } = await wlTurn($, 'we1')
  await tfNote($, 'req_wenote')
  await tfReplyRow($, 'req_we2reply', 'second')
  await line.unmount()
  const final = await afLine($, 'we1')
  await final.redraw()
  expect([await tfFolds(final), !!(await final.find({ type: 'Text', text: '⧉ Copy' }))]).toEqual([false, true])
})

test('the line below a waiting line folds its rows, the waiting line and the reply its finish row started', async ($, on) => {
  tfEngine(on)
  const card = await tfCard($, 'req_tw3card')
  const first = await tfReplyRow($, 'req_tw3first', 'first')
  const wait = await mountTurn($, 'turn-tw3a', WAIT, TF_VIEW)
  await tfSettle()
  const note = await tfNote($, 'n15')
  const second = await tfReplyRow($, 'req_tw3second', 'second')
  const line = await mountTurn($, 'turn-tw3b', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(wait)).toBe(false)
  await tfPress(line, 'turn-tw3b', card, first, wait, note, second)
  for (const r of [first, wait, note, second]) expect(await tfBlank(r)).toBe(true)
  expect(await tfShown(card)).toBe(true)
  expect(await tfShown(line)).toBe(true)
})

test('two waiting lines in a row both fold into the last line, and one that turns final gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw4card')
  const first = await tfReplyRow($, 'req_tw4first', 'first')
  const a = await mountTurn($, 'turn-tw4a', WAIT, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n16')
  await tfReplyRow($, 'req_tw4second', 'second')
  const b = await mountTurn($, 'turn-tw4b', WAIT, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n17')
  const third = await tfReplyRow($, 'req_tw4third', 'third')
  const line = await mountTurn($, 'turn-tw4c', {}, TF_VIEW)
  await tfSettle()
  await a.unmount()
  const final = await mountTurn($, 'turn-tw4a', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(final)).toBe(false)
  await tfPress(line, 'turn-tw4c', first, final, b, third)
  for (const r of [first, final, b, third]) expect(await tfBlank(r)).toBe(true)
})

test('a waiting line that turns final before the reply its finish row starts gets no Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw6card')
  await tfReplyRow($, 'req_tw6first', 'first')
  const a = await mountTurn($, 'turn-tw6a', WAIT, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n19')
  await tfSettle()
  await a.unmount()
  const final = await mountTurn($, 'turn-tw6a', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(final)).toBe(false)
})

test('a folded line counts the waiting line it took', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_tw5card')
  await tfSized($, 'req_tw5a', 3)
  await mountTurn($, 'turn-tw5a', { ...WAIT, onScreen: { first: 0, last: 1, of: 2 } }, TF_VIEW)
  await tfSettle()
  await tfNote($, 'n18')
  const second = await tfSized($, 'req_tw5b', 4)
  const line = await mountTurn($, 'turn-tw5b', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-tw5b', second)
  const count = (await line.findAll({ type: 'Text' })).filter((t: any) => t.props?.color === 'claude').map((t: any) => t.text)
  expect(count).toEqual(['9'])
})

test('a burst of turns keeps each turn its own rows', async ($, on) => {
  tfEngine(on)
  const card1 = await tfCard($, 'req_b1card')
  const reply1 = await tfReplyRow($, 'req_b1reply', 'first')
  const line1 = await mountTurn($, 'turn-b1', {}, TF_VIEW)
  const card2 = await tfCard($, 'req_b2card')
  const reply2 = await tfReplyRow($, 'req_b2reply', 'second')
  const line2 = await mountTurn($, 'turn-b2', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line2)).toBe(true)
  await tfPress(line1, 'turn-b1', reply1, reply2, card1, card2)
  expect(await tfBlank(reply1)).toBe(true)
  expect(await tfShown(card2)).toBe(true)
  expect(await tfShown(reply2)).toBe(true)
})

test('a burst with each closing line first takes each turn its own rows', async ($, on) => {
  tfEngine(on)
  const line1 = await mountTurn($, 'turn-l1', {}, TF_VIEW)
  await tfCard($, 'req_l1card')
  const reply1 = await tfReplyRow($, 'req_l1reply', 'first')
  const line2 = await mountTurn($, 'turn-l2', {}, TF_VIEW)
  await tfCard($, 'req_l2card')
  const reply2 = await tfReplyRow($, 'req_l2reply', 'second')
  await tfSettle()
  await tfPress(line1, 'turn-l1', reply1, reply2)
  expect(await tfBlank(reply1)).toBe(true)
  expect(await tfShown(reply2)).toBe(true)
  expect(await tfFolds(line2)).toBe(true)
})

test('a prompt card after an agent notification gets its own turn and Fold', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_c1card')
  await tfReplyRow($, 'req_c1reply', 'first')
  await mountTurn($, 'turn-c1', {}, TF_VIEW)
  await tfSettle()
  await tfNote($, 'nc1')
  const card = await tfCard($, 'req_c2card')
  const reply = await tfReplyRow($, 'req_c2reply', 'second')
  const line = await mountTurn($, 'turn-c2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-c2', reply, card)
  expect(await tfBlank(reply)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

test('a prompt card after a card-less turn closes that turn first', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_d0card')
  await tfReplyRow($, 'req_d0reply', 'zero')
  await mountTurn($, 'turn-d0', {}, TF_VIEW)
  await tfSettle()
  await tfNote($, 'nd0')
  const reply1 = await tfReplyRow($, 'req_d1reply', 'first')
  const line1 = await mountTurn($, 'turn-d1', {}, TF_VIEW)
  const card2 = await tfCard($, 'req_d2card')
  const reply2 = await tfReplyRow($, 'req_d2reply', 'second')
  const line2 = await mountTurn($, 'turn-d2', {}, TF_VIEW)
  await tfSettle()
  expect(await tfFolds(line2)).toBe(true)
  await tfPress(line1, 'turn-d1', reply1, reply2, card2)
  expect(await tfShown(reply2)).toBe(true)
  expect(await tfShown(card2)).toBe(true)
})

test('a line still pending at a resume still closes', async ($, on) => {
  tfEngine(on)
  sink(on, 'folio')
  await tfCard($, 'req_r1card')
  await tfReplyRow($, 'req_r1reply', 'body')
  const line = await mountTurn($, 'turn-r1', {}, TF_VIEW)
  await $.session.end({ reason: 'resume' })
  await tfSettle()
  expect(await tfFolds(line)).toBe(true)
})

const tfSized = ($: any, id: string, of: number | null | undefined, text = 'body') =>
  tfMount($, 'AssistantMessage', id, { text, isFirstOfReply: true, ...(of === undefined ? {} : { onScreen: of === null ? null : { first: 0, last: of - 1, of } }) })
const tfFolded = async ($: any, tag: string, rows: [string, number | null | undefined][], props: object = {}) => {
  await tfCard($, `req_${tag}card`)
  const drawn = []
  for (const [id, of] of rows) drawn.push(await tfSized($, `req_${tag}${id}`, of))
  const line = await mountTurn($, `turn-${tag}`, props, TF_VIEW)
  await tfSettle()
  await tfPress(line, `turn-${tag}`, ...drawn)
  return { line, drawn }
}
const tfTexts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)

test('a folded line says how many rows it hides', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c1', [['a', 3]])
  const n = await line.find({ type: 'Text', text: '3' })
  expect(n?.props?.color).toBe('claude')
  expect(n?.props?.bold).toBeFalsy()
  expect((await line.find({ type: 'Text', text: ' rows' }))?.props?.color).toBe(DEFAULTS.shared.muted)
})

test('one hidden row reads 1 row', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c2', [['a', 1]])
  expect(await line.find({ type: 'Text', text: ' row' })).toBeDefined()
  expect(await line.find({ type: 'Text', text: ' rows' })).toBeUndefined()
})

test('a turn with an unmeasured row shows no count', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c3', [['a', 3], ['b', null]])
  const texts = await tfTexts(line)
  expect(texts).not.toContain(' rows')
  expect(texts).not.toContain(' row')
  expect(texts.join('')).not.toContain('· 0')
})

test('a folded line keeps its count after the chat width changes', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c9', [['a', 3]])
  await line.unmount()
  const narrow = await mountTurn($, 'turn-c9', {}, { ...TF_VIEW, columns: 60 })
  await tfSettle()
  expect(await narrow.find({ type: 'Text', text: '3' })).toBeDefined()
  expect(await narrow.find({ type: 'Text', text: ' rows' })).toBeDefined()
})

test("a folded line covers the engine rows under its prompt, as the hidden first row did", async ($, on) => {
  tfEngine(on)
  transcript(on, '/t/s.jsonl', [sentRow, att('file')])
  const card = await prompt($, '@a.md look', TF_VIEW.columns)
  await card.find({ type: 'Text', text: stamp(0) })
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1', TF_VIEW)
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
  const line = await mountTurn($, 'turn-at1', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-at1', row, card)
  expect(await gaps(line)).toEqual({ marginTop: -1, gaps: 2 })
})

test('a count taken while a row is hidden is not recorded', async ($, on) => {
  tfEngine(on)
  const { line, drawn } = await tfFolded($, 'c4', [['a', 3]])
  await drawn[0].unmount()
  const again = await tfSized($, 'req_c4a', 9)
  await line.redraw()
  await again.redraw()
  expect(await tfTexts(line)).toContain('3')
  expect(await tfTexts(line)).not.toContain('9')
})

test('the folded fill is ─ in promptBorder, as when open', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c5', [['a', 3]])
  const fill = (await line.findAll({ type: 'Text' })).find((t: any) => /^─{20,}$/.test(t.text))
  expect(fill?.props?.color).toBe('promptBorder')
  expect((await tfTexts(line)).some((t: string) => /╌/.test(t))).toBe(false)
})

test('an open line shows no count and no ╌ fill', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_c6card')
  await tfSized($, 'req_c6a', 3)
  const line = await mountTurn($, 'turn-c6', {}, TF_VIEW)
  await tfSettle()
  const texts = await tfTexts(line)
  expect(texts).not.toContain(' rows')
  expect(texts.some((t: string) => /╌/.test(t))).toBe(false)
})

test("a sectioned reply's section rows count too", async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_c8card')
  const reply = await tfMount($, 'AssistantMessage', sxId('A'), { text: 'lead\n\n## A\n\nbody\n\n## B\n\nmore', isFirstOfReply: true, onScreen: { first: 0, last: 1, of: 2 } })
  await tfSettle()
  const id = `${sxId('A').slice(0, 24)}-s1`
  const section = await tfMount($, 'Placed', `row-${id}`, { plugin: 'folio', id, onScreen: { first: 0, last: 4, of: 5 } })
  const line = await mountTurn($, 'turn-c8', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-c8', reply, section)
  expect(await line.find({ type: 'Text', text: '7' })).toBeDefined()
})

test('the expanded view leaves a folded turn its count', async ($, on) => {
  tfEngine(on)
  const { line, drawn } = await tfFolded($, 'c9', [['a', 3]])
  await mountTurn($, 'turn-c9x', { isExpanded: true }, TF_VIEW)
  await tfSettle()
  await drawn[0].unmount()
  const open = await tfSized($, 'req_c9a', 9)
  await open.redraw()
  await mountTurn($, 'turn-c9y', {}, TF_VIEW)
  await tfSettle()
  await line.redraw()
  expect(await tfTexts(line)).toContain('3')
  expect(await tfTexts(line)).not.toContain('9')
})

test('a folded turn keeps its count past the row count cap', async ($, on) => {
  tfEngine(on)
  const { line } = await tfFolded($, 'c10', [['a', 3]])
  for (let i = 0; i < 502; i++) await tfSized($, `req_c10z${i}`, 1)
  await line.redraw()
  expect(await tfTexts(line)).toContain('3')
})

test('an open line at rest keeps its closing ─ inside the hover-only Fold box, with no │', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf7')
  const ui = await tfTurn($, 'tf7')
  const box = await tfWrapper(ui, 'turnfold:turn-tf7')
  expect(box.props.display).toBe('none')
  expect(box.props.flexShrink).toBe(0)
  const texts = box.children.filter((c: any) => c.type === 'Text').map((c: any) => c.children?.join?.('') ?? c.text)
  expect(texts).toContain(' ─')
  expect(texts).not.toContain(' │')
})

test('a turn with Copy but no Fold ends on Copy and ─, with no │', async ($, on) => {
  tfOn(on)
  tfReply(on, 'tf8')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'req_tf8reply',
    props: { text: 'body', isFirstOfReply: true }, viewport: TF_VIEW })
  const line = await mountTurn($, 'turn-tf8', {}, TF_VIEW)
  await tfSettle()
  expect(await line.find({ type: 'Text', text: '⧉ Copy' })).toBeDefined()
  expect(await line.find({ type: 'Text', text: ' │' })).toBeUndefined()
  expect(await line.find({ type: 'Text', text: ' ─' })).toBeDefined()
})

test('a prompt after an Esc-cancelled prompt keeps its own card', async ($, on) => {
  tfEngine(on)
  on('turn.complete', () => ({ text: '' }))
  await tfCard($, 'req_x1card')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  const card2 = await tfCard($, 'req_x2card', 'again')
  const reply2 = await tfReplyRow($, 'req_x2reply', 'second')
  const line = await mountTurn($, 'turn-x2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-x2', reply2, card2)
  expect(await tfBlank(reply2)).toBe(true)
  expect(await tfShown(card2)).toBe(true)
})

test('a slash command before a prompt leaves the prompt as its turn card', async ($, on) => {
  tfEngine(on)
  await tfCard($, 'req_c1cmd', '/model')
  const card = await tfCard($, 'req_c2card', 'deep check')
  const reply = await tfReplyRow($, 'req_c2reply', 'checked')
  const line = await mountTurn($, 'turn-c2', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-c2', reply, card)
  expect(await tfBlank(reply)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

const rfFold = async ($: any, on: any, tag: string, text: string, n: number) => {
  await sxSetup($, on)
  await sxReply($, tag, text)
  await sxSettle()
  const id = rtId(tag, `s${n}`)
  await click(await sxRow($, id), `sec:${id}`)
  await sxSettle()
  return id
}

test('a folded section hides its table and rest rows', async ($, on) => {
  const s1 = await rfFold($, on, 'F', `## A\n\na\n\n${rtTable}\n\nafter\n\n## B\n\nb`, 1)
  for (const row of ['t1', 't2', 'r1']) {
    const seen = await rtSeen(await sxRow($, `${s1}${row}`))
    for (const word of ['alpha', 'beta', 'after']) expect(seen).not.toContain(word)
  }
  const head = await sxShown(await sxRow($, s1))
  expect(head).toContain(' 6|')
  expect(head).toContain(' lines')
})

test('a folded last section keeps its Picks line on its last row', async ($, on) => {
  const s2 = await rfFold($, on, 'G', `## A\n\na\n\n## B\n\n${rtTable}\n\n**Picks:** 1B`, 2)
  expect(await rtSeen(await sxRow($, `${s2}t2`))).toContain('Picks')
  expect(await rtSeen(await sxRow($, `${s2}t1`))).not.toContain('alpha')
  expect(await rtSeen(await sxRow($, `${s2}t2`))).not.toContain('beta')
})

test('a folded turn hides its split table rows', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  await sxReply($, 'A', `lead\n\n## A\n\n${rtTable}\n\n## B\n\nmore`)
  await tfSettle()
  const key = sxId('A').slice(0, 24)
  const row = await sxRow($, `${key}-s1t1`)
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await row.redraw()
  expect(await tfShown(row)).toBe(true)
  await tfPress(line, 'turn-T', row)
  expect(await tfBlank(row)).toBe(true)
})

test('a heading that a table starts keeps its underline', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'H', `## A\n\n${rtTable}\n\n## B\n\nb`)
  await sxSettle()
  expect(await sxLine(await sxRow($, rtId('H', 's1')))).toBe(1)
  expect(await sxLifted(await sxRow($, rtId('H', 's1')))).toBe(0)
})

test('a blocked split section counts the later sections joined to its last row', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('t2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'K', `## A\n\na\n\n${rtTable}\n\n## B\n\nx\n\ny`)
  await sxSettle()
  const s1 = rtId('K', 's1')
  await click(await sxRow($, s1), `sec:${s1}`)
  await sxSettle()
  const head = await sxShown(await sxRow($, s1))
  expect(head).toContain(' 8|')
  expect(await rtSeen(await sxRow($, `${s1}t1`))).not.toContain('alpha')
})

const AF_ON = { first: 0, last: 1, of: 2 }
const afEngine = (on: any) => {
  tfEngine(on)
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
}
// Each closing line's done time: `old` turns ended before this session, `tags` in it, in that order.
const afLog = (on: any, tags: string[], old: string[] = [], texts: AfTexts = {}) => transcript(on, '/t/af.jsonl', [
  ...old.flatMap(t => afRows(t, '1970-01-01T00:00:00.000Z', texts[t])),
  ...tags.flatMap((t, i) => afRows(t, afLive(i), texts[t])),
])
// A number is that many one-word lines.
type AfText = number | string
type AfTexts = Record<string, AfText | AfText[]>
const afText = (t: AfText) => typeof t === 'string' ? t : Array(t).fill('word').join('\n')
const afLive = (i: number) => new Date(Date.UTC(2099, 0, 1, 0, i)).toISOString()
// A turn's replies as the transcript holds them; 13 rows, a long turn, unless told.
const afReplies = (tag: string, texts: AfText | AfText[] = 13, at: string) => [texts].flat().map((t, i) => (
  { type: 'assistant', uuid: `req_${tag}reply${i || ''}`, timestamp: at, message: { content: [{ type: 'text', text: afText(t) }] } }))
const afRows = (tag: string, at: string, texts?: AfText | AfText[]) => [
  ...afReplies(tag, texts, at),
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${tag}`, timestamp: at, durationMs: 3000 },
]
const afLine = async ($: any, tag: string, props: object = {}, viewport: object = TF_VIEW) => {
  const line = await mountTurn($, `turn-${tag}`, { onScreen: null, ...props }, viewport)
  await tfSettle()
  return line
}
// One turn, off screen unless told: its prompt card, a reply of `rows` rows on screen, and its closing line.
const afTurn = async ($: any, tag: string, onScreen: object | null | undefined = null, rows: number | null = null, text = 'body') => {
  await tfCard($, `req_${tag}card`)
  const body = await tfSized($, `req_${tag}reply`, rows, text)
  return { body, line: await afLine($, tag, { onScreen }) }
}
const afWait = async (...steps: number[]) => { for (const ms of steps) { await tfClock!.advance(ms); await sxSettle() } }
const afDone = ($: any, more: object = {}) => $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't', reason: 'answer', ...more } as any)
const afEnd = async ($: any) => { await afDone($); await afWait(300, 100) }
const afOpen = async (...turns: { line: any }[]) => Promise.all(turns.map(async t => !(await t.line.find({ type: 'Text', text: '▾ Unfold' }))))

test('auto-fold: the first of three turns folds once the third ends', async ($, on) => {
  afEngine(on)
  afLog(on, ['a1', 'a2', 'a3'])
  const turns = [await afTurn($, 'a1'), await afTurn($, 'a2'), await afTurn($, 'a3', AF_ON, 3)]
  await afDone($)
  await afWait(300, 99)
  expect(await afOpen(...turns)).toEqual([true, true, true])
  await afWait(1)
  expect(await afOpen(...turns)).toEqual([false, true, true])
  expect(await tfBlank(turns[0]!.body)).toBe(true)
  expect(await tfShown(turns[1]!.body)).toBe(true)
})

test('auto-fold: a line that draws after turn.complete folds too', async ($, on) => {
  afEngine(on)
  afLog(on, ['b1', 'b2', 'b3'])
  const one = await afTurn($, 'b1')
  await afTurn($, 'b2')
  await tfCard($, 'req_b3card')
  await tfSized($, 'req_b3reply', 3)
  await afDone($)
  await afWait(50)
  await afLine($, 'b3', { onScreen: AF_ON })
  await afWait(250, 100)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: an old line that draws first mid-turn is not the turn end', async ($, on) => {
  afEngine(on)
  afLog(on, ['d1', 'd2', 'd3', 'd4'], ['d0'])
  const one = await afTurn($, 'd1')
  await afTurn($, 'd2')
  await afTurn($, 'd3')
  const old = await afLine($, 'd0', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await old.unmount()
  await afTurn($, 'd4', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a row on screen keeps its turn open, and a jump away with no null draw does not', async ($, on) => {
  afEngine(on)
  afLog(on, ['e1', 'e2', 'e3', 'e4'])
  const one = await afTurn($, 'e1', null, 4)
  await afTurn($, 'e2')
  const three = await afTurn($, 'e3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await one.body.unmount()
  await three.line.unmount()
  await afTurn($, 'e4', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

for (const [name, props, viewport] of [
  ['off screen', { onScreen: null }, TF_VIEW],
  ['with no on-screen report', { onScreen: undefined }, TF_VIEW],
  ['off fullscreen', { onScreen: AF_ON }, { ...TF_VIEW, isFullscreen: false }],
  ['in the ctrl+o view', { onScreen: AF_ON, isExpanded: true }, TF_VIEW],
] as const) {
  test(`auto-fold: nothing folds with the newest line ${name}, and the next turn end catches up`, async ($, on) => {
    afEngine(on)
    afLog(on, ['f1', 'f2', 'f3', 'f4'])
    const turns = [await afTurn($, 'f1'), await afTurn($, 'f2')]
    await tfCard($, 'req_f3card')
    await tfSized($, 'req_f3reply', null)
    const three = await afLine($, 'f3', props, viewport)
    await afEnd($)
    await three.unmount()
    expect(await afOpen(...turns)).toEqual([true, true])
    turns.push({ body: undefined, line: await afLine($, 'f3') })
    turns.push(await afTurn($, 'f4', AF_ON))
    await afEnd($)
    expect(await afOpen(...turns)).toEqual([false, false, true, true])
  })
}

test('auto-fold: a prompt folds nothing, and one sent right after a turn end does not stop it', async ($, on) => {
  afEngine(on)
  afLog(on, ['g1', 'g2', 'g3'])
  const one = await afTurn($, 'g1')
  await afTurn($, 'g2')
  await afTurn($, 'g3', AF_ON)
  await $.prompt.submit({ text: 'ask' } as any)
  await afWait(300, 100)
  expect(await afOpen(one)).toEqual([true])
  await afDone($)
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_g4card')
  await afWait(300, 100)
  expect(await afOpen(one)).toEqual([false])
})

test("auto-fold: a subagent's turn end folds nothing", async ($, on) => {
  afEngine(on)
  afLog(on, ['h1', 'h2', 'h3'])
  const one = await afTurn($, 'h1')
  await afTurn($, 'h2')
  await afTurn($, 'h3', AF_ON)
  await afDone($, { agentId: 'a1' })
  await afWait(300, 100)
  expect(await afOpen(one)).toEqual([true])
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a turn opened again stays open, folded by age or by hand', async ($, on) => {
  afEngine(on)
  afLog(on, ['i1', 'i2', 'i3', 'i4', 'i5'])
  const [one, two] = [await afTurn($, 'i1'), await afTurn($, 'i2')]
  await tfPress(two.line, 'turn-i2')
  await tfPress(two.line, 'turn-i2')
  const three = await afTurn($, 'i3', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two)).toEqual([false, true])
  await tfPress(one.line, 'turn-i1')
  await three.line.unmount()
  const off = { line: await afLine($, 'i3') }
  const four = await afTurn($, 'i4', AF_ON)
  await afEnd($)
  await four.line.unmount()
  await afLine($, 'i4')
  await afTurn($, 'i5', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, off)).toEqual([true, true, false])
})

test('auto-fold: a waiting line is no turn end, and its rows fold with the turn that takes them', async ($, on) => {
  afEngine(on)
  afLog(on, ['j0', 'j1', 'j2', 'j3', 'j4', 'j5', 'j6'])
  const one = await afTurn($, 'j0')
  await afTurn($, 'j1')
  await afTurn($, 'j2')
  await tfCard($, 'req_j3card')
  const ask = await tfSized($, 'req_j3reply', null)
  const wait = await afLine($, 'j3', { onScreen: AF_ON, waitingFor: { agents: [{}], workflows: 0 } })
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await wait.unmount()
  await tfNote($, 'nj')
  await tfSized($, 'req_j4reply', null)
  const four = { line: await afLine($, 'j4', { onScreen: AF_ON }) }
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
  await four.line.unmount()
  const off = { line: await afLine($, 'j4') }
  await afTurn($, 'j5')
  await afTurn($, 'j6', AF_ON)
  await afEnd($)
  expect(await afOpen(off)).toEqual([false])
  expect(await tfBlank(ask)).toBe(true)
})

test('auto-fold: a follow-up with no card does not count, and folds with the card turn above it', async ($, on) => {
  afEngine(on)
  afLog(on, ['k1', 'k2', 'k3', 'k4', 'k5'])
  const [one, two] = [await afTurn($, 'k1'), await afTurn($, 'k2')]
  await tfNote($, 'nk')
  await tfSized($, 'req_k3reply', null)
  const shown = await afLine($, 'k3', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one, two, { line: shown })).toEqual([true, true, true])
  await shown.unmount()
  const three = { line: await afLine($, 'k3') }
  await afTurn($, 'k4')
  await afTurn($, 'k5', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, three)).toEqual([false, false, false])
})

for (const [name, texts, open] of [
  ['a turn with 12 rows of reply text stays open', { a1: 12 }, [true, true, true]],
  ['a turn with 13 rows of reply text folds', { a1: 13 }, [false, true, true]],
  ['the rows of two replies add up', { a1: [7, 6] }, [false, true, true]],
  ['a turn with no reply text stays open', { a1: [] }, [true, true, true]],
  ['a short turn counts toward the newest 2', { a2: 2 }, [false, true, true]],
] as [string, AfTexts, boolean[]][]) {
  test(`auto-fold: ${name}`, async ($, on) => {
    afEngine(on)
    afLog(on, ['a1', 'a2', 'a3'], [], texts)
    const turns = [await afTurn($, 'a1'), await afTurn($, 'a2'), await afTurn($, 'a3', AF_ON)]
    await afEnd($)
    expect(await afOpen(...turns)).toEqual(open)
  })
}

test('auto-fold: a narrower window makes a turn long', async ($, on) => {
  afEngine(on)
  afLog(on, ['a1', 'a2', 'a3', 'a4'], [], { a1: Array(7).fill('x'.repeat(80)).join('\n') })
  const one = await afTurn($, 'a1')
  await afTurn($, 'a2')
  const three = await afTurn($, 'a3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await three.line.unmount()
  await tfCard($, 'req_a4card')
  await tfSized($, 'req_a4reply', null)
  await afLine($, 'a4', { onScreen: AF_ON }, { ...TF_VIEW, columns: 50 })
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a follow-up is judged with the waiting turn it takes over', async ($, on) => {
  afEngine(on)
  rsLog(on, ['f1', 'f2', 'f3', 'f4'], ['f1'], ['f5'], { f1: 13, f2: 1 })
  await rsTurn($, 'f4')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'f5', AF_ON)
  await afEnd($)
  expect(await afOpen({ line: await afLine($, 'f2') })).toEqual([false])
})

test('auto-fold: a short turn stays open while its long follow-up folds', async ($, on) => {
  afEngine(on)
  afLog(on, ['k1', 'k2', 'k3', 'k4', 'k5'], [], { k2: 2 })
  const [one, two] = [await afTurn($, 'k1'), await afTurn($, 'k2')]
  await tfNote($, 'nk')
  await tfSized($, 'req_k3reply', null)
  const three = { line: await afLine($, 'k3') }
  await afTurn($, 'k4')
  await afTurn($, 'k5', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, three)).toEqual([false, true, false])
})

test('auto-fold: the end of a turn with no card runs the rule', async ($, on) => {
  afEngine(on)
  afLog(on, ['q1', 'q2', 'q3', 'q4'])
  const one = await afTurn($, 'q1')
  await afTurn($, 'q2')
  await afTurn($, 'q3')
  await tfNote($, 'nq')
  await tfSized($, 'req_q4reply', null)
  await afLine($, 'q4', { onScreen: AF_ON })
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a turn with no Fold button does not count and stays open', async ($, on) => {
  afEngine(on)
  afLog(on, ['l1', 'l2', 'l3', 'l4'])
  const one = await afTurn($, 'l1')
  await tfMount($, 'UserMessage', 'req_l2card', { text: 'sent', origin: { kind: 'plugin', plugin: 'primer' } })
  const body = await tfSized($, 'req_l2reply', null)
  const two = await afLine($, 'l2')
  expect(await tfFolds(two)).toBe(false)
  const three = await afTurn($, 'l3')
  await afTurn($, 'l4', AF_ON)
  await afEnd($)
  expect(await afOpen(one, { line: two }, three)).toEqual([false, true, true])
  expect(await tfShown(body)).toBe(true)
})

test('auto-fold: two prompts on one closing line count once', async ($, on) => {
  afEngine(on)
  afLog(on, ['m1', 'm2', 'm3'])
  const one = await afTurn($, 'm1')
  await tfCard($, 'req_m0card', 'first')
  await tfSized($, 'req_m0reply', null)
  const two = await afTurn($, 'm2', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
  await two.line.unmount()
  await afLine($, 'm2')
  await afTurn($, 'm3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
})

test('auto-fold: a turn left open at a resume folds after it', async ($, on) => {
  afEngine(on)
  on('session.end', () => ({ sessionId: 's1' }))
  const row = (tag: string, at: number) => afRows(tag, new Date(at).toISOString())
  let file = ''
  on('session.info', () => ({ value: { transcriptPath: '/t/af.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  // The first draw loads folio, so the done times below are later than its start.
  await tfCard($, 'req_n0card')
  const now = Date.now()
  file = chained([row('n1', now), row('n2', now + 1), row('n3', now + 2), row('n4', now + 1e9), row('n5', now + 2e9)].flat()).map(r => JSON.stringify(r)).join('\n') + '\n'
  const [one, two] = [await afTurn($, 'n1'), await afTurn($, 'n2')]
  const three = await afTurn($, 'n3', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two)).toEqual([false, true])
  await three.line.unmount()
  await $.session.end({ reason: 'resume' } as any)
  await afWait(0)
  await afLine($, 'n3')
  await afTurn($, 'n4')
  await afTurn($, 'n5', AF_ON)
  await afEnd($)
  expect(await afOpen(two)).toEqual([false])
})

const afRefs = (on: any) => {
  afEngine(on)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
}
// One turn whose reply holds a table or a ref to one.
const afRefTurn = async ($: any, tag: string, text: string, onScreen: object | null) => {
  await tfCard($, `req_${tag}card`)
  const body = await refReply($, tag, text)
  await sxSettle()
  return { body, line: await afLine($, tag, { onScreen }) }
}

test('auto-fold: closes the peek card open in a turn it folds', async ($, on) => {
  afRefs(on)
  afLog(on, ['a', 'b', 'c', 'd'])
  await afRefTurn($, 'a', refFixes, null)
  const two = await afRefTurn($, 'b', 'see earlier Fix 2', null)
  await refGo(two.body)
  await two.body.redraw()
  expect((await cardLines(two.body)).length).toBeGreaterThan(0)
  await afTurn($, 'c')
  await afTurn($, 'd', AF_ON)
  await afEnd($)
  expect(await afOpen(two)).toEqual([false])
  await tfPress(two.line, 'turn-b', two.body)
  expect(await tfShown(two.body)).toBe(true)
  expect(await cardLines(two.body)).toEqual([])
})

test('auto-fold: a turn a ref press opened stays open', async ($, on) => {
  afRefs(on)
  afLog(on, ['a', 'b', 'c', 'd'])
  const step = mainSteps($, on)
  await step()
  const one = await afRefTurn($, 'a', `## Notes\n\nx\n\n${refFixes}`, null)
  await afTurn($, 'b')
  const three = await afTurn($, 'c', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
  // A later block of the same reply, so the ref jumps; a ref in a later reply peeks.
  const later = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `${sxId('a')}-b2`, props: { text: 'see Fix 2', isFirstOfReply: false }, viewport: TF_VIEW })
  await sxSettle()
  await refGo(later)
  expect(await afOpen(one)).toEqual([true])
  await later.unmount()
  await three.line.unmount()
  await afLine($, 'c')
  await afTurn($, 'd', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([true])
})

test("a prompt after a resume keeps an old turn's loose rows out of its turn", async ($, on) => {
  afEngine(on)
  await tfCard($, 'req_o0card', 'old ask')
  const old = await tfReplyRow($, 'req_o0reply', 'old')
  await $.prompt.submit({ text: 'ask' } as any)
  const card = await tfCard($, 'req_o1card')
  const body = await tfReplyRow($, 'req_o1reply', 'new')
  const line = await afLine($, 'o1')
  await tfPress(line, 'turn-o1', card, old, body)
  expect(await tfBlank(body)).toBe(true)
  expect(await tfShown(old)).toBe(true)
  expect(await tfShown(card)).toBe(true)
})

test('a prompt keeps the rows of a live turn whose closing line has not drawn yet', async ($, on) => {
  afEngine(on)
  const step = mainSteps($, on)
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_p1card')
  await step()
  const body = await tfReplyRow($, 'req_p1reply', 'live')
  await afDone($)
  await $.prompt.submit({ text: 'next' } as any)
  const line = await afLine($, 'p1')
  expect(await tfFolds(line)).toBe(true)
  await tfPress(line, 'turn-p1', body)
  expect(await tfBlank(body)).toBe(true)
})

test('a prompt keeps the card of a live turn that drew no row yet', async ($, on) => {
  afEngine(on)
  const step = mainSteps($, on)
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_r1card')
  await step()
  await afDone($)
  await $.prompt.submit({ text: 'next' } as any)
  await tfReplyRow($, 'req_r1reply', 'live')
  expect(await tfFolds(await afLine($, 'r1'))).toBe(true)
})

test('auto-fold: a turn keeps its row count when over 500 rows draw before it folds', async ($, on) => {
  afEngine(on)
  afLog(on, ['t1', 't2', 't3'])
  const one = await afTurn($, 't1', null, 4)
  await one.body.unmount()
  await tfCard($, 'req_t2card')
  for (let i = 0; i < 502; i++) await (await tfSized($, `req_t2z${i}`, 1)).unmount()
  await afLine($, 't2')
  await afTurn($, 't3', AF_ON)
  await afEnd($)
  expect(await afOpen(one)).toEqual([false])
  expect(await tfTexts(one.line)).toContain('4')
})

// Runs turns s1 to s<n> with these settings files, and says which stay open after the last one ends.
const afSet = async ($: any, on: any, n: number, files: Record<string, object>, starts = true) => {
  afEngine(on)
  const tags = Array.from({ length: n }, (_, i) => `s${i + 1}`)
  const log = chained(tags.flatMap((t, i) => afRows(t, afLive(i)))).map(r => JSON.stringify(r)).join('\n') + '\n'
  const all: Record<string, string> = { '/t/af.jsonl': log, ...Object.fromEntries(Object.entries(files).map(([f, folio]) => [f, JSON.stringify({ folio })])) }
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/t/af.jsonl' } }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } }))
  on('fs.read', (_: unknown, e: any) => (all[e.path] ? { value: all[e.path]!.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? 1e9)) } : { deny: 'ENOENT' }))
  if (starts) await $.session.start(start)
  const turns = []
  for (const t of tags) turns.push(await afTurn($, t, t === tags.at(-1) ? AF_ON : null))
  await afEnd($)
  return { turns, open: await afOpen(...turns) }
}
const AF_USER = '/cfg/claudzilla.json', AF_SHARED = '/repo/.claude/claudzilla.json', AF_LOCAL = '/repo/.claude/claudzilla.local.json'

test('foldAfterTurns 1 keeps only the newest turn open', async ($, on) => {
  expect((await afSet($, on, 3, { [AF_USER]: { foldAfterTurns: 1 } })).open).toEqual([false, false, true])
})
test('foldAfterTurns 3 keeps three turns open', async ($, on) => {
  expect((await afSet($, on, 4, { [AF_USER]: { foldAfterTurns: 3 } })).open).toEqual([false, true, true, true])
})
test('foldAfterTurns 0 folds nothing, and the Fold button still works', async ($, on) => {
  const { turns, open } = await afSet($, on, 3, { [AF_USER]: { foldAfterTurns: 0 } })
  expect(open).toEqual([true, true, true])
  await tfPress(turns[0]!.line, 'turn-s1')
  expect(await afOpen(turns[0]!)).toEqual([false])
})
test('foldAfterTurns 0 holds with no session.start', async ($, on) => {
  expect((await afSet($, on, 3, { [AF_USER]: { foldAfterTurns: 0 } }, false)).open).toEqual([true, true, true])
})
for (const bad of [-1, 1.5, '1']) {
  test(`foldAfterTurns ${JSON.stringify(bad)} is ignored, and the last valid file stands`, async ($, on) => {
    expect((await afSet($, on, 4, { [AF_USER]: { foldAfterTurns: 1 }, [AF_SHARED]: { foldAfterTurns: 3 }, [AF_LOCAL]: { foldAfterTurns: bad } })).open).toEqual([false, true, true, true])
  })
}

// Turns that ended before this session, as the transcript holds them; `w` in `waits` ends waiting on an agent.
const rsLog = (on: any, tags: string[], waits: string[] = [], live: string[] = [], texts: AfTexts = {}) => transcript(on, '/t/af.jsonl', [...tags.flatMap((t, i) => {
  const at = new Date(i - 10).toISOString()
  const follows = waits.includes(tags[tags.indexOf(t) - 1] ?? '')
  return [
    { type: 'user', uuid: `req_${t}card`, timestamp: at, origin: { kind: follows ? 'task-notification' : 'human' }, message: { content: 'ask' } },
    ...afReplies(t, texts[t], at),
    { type: 'system', subtype: 'turn_duration', uuid: `turn-${t}`, timestamp: at, durationMs: 3000, ...(waits.includes(t) && { pendingBackgroundAgentCount: 1 }) },
  ]
}), ...live.flatMap((t, i) => afRows(t, afLive(i), texts[t]))])
// Drawn from the bottom up, as when the user scrolls up after a resume.
const rsTurn = async ($: any, tag: string, text = 'body') => {
  const line = await afLine($, tag)
  const body = await tfReplyRow($, `req_${tag}reply`, text)
  const card = await tfCard($, `req_${tag}card`)
  await tfSettle()
  await line.redraw()
  return { line, body, card }
}
const rsShown = (...uis: any[]) => Promise.all(uis.map(tfShown))

test('after a resume, a turn drawn bottom up folds its own rows', async ($, on) => {
  afEngine(on)
  rsLog(on, ['ra1', 'ra2'])
  const two = await rsTurn($, 'ra2')
  const one = await rsTurn($, 'ra1')
  await two.line.redraw()
  expect([await tfFolds(one.line), await tfFolds(two.line)]).toEqual([true, true])
  await tfPress(one.line, 'turn-ra1', one.card, one.body, two.card, two.body)
  expect(await rsShown(one.card, one.body, two.card, two.body)).toEqual([true, false, true, true])
})

test('old rows scrolled into view while a turn runs stay out of it', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rb1', 'rb2'])
  const step = mainSteps($, on)
  await rsTurn($, 'rb2')
  await $.prompt.submit({ text: 'ask' } as any)
  const card = await tfCard($, 'req_rb9card')
  await step()
  const one = await rsTurn($, 'rb1')
  const body = await tfReplyRow($, 'req_rb9reply', 'live')
  const line = await afLine($, 'rb9')
  await tfPress(line, 'turn-rb9', card, body, one.card, one.body)
  expect(await rsShown(card, body, one.card, one.body)).toEqual([true, false, true, true])
})

test('an old turn line that draws while a turn runs leaves its rows alone', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rc1', 'rc2'])
  const step = mainSteps($, on)
  await rsTurn($, 'rc2')
  await $.prompt.submit({ text: 'ask' } as any)
  await tfCard($, 'req_rc9card')
  await step()
  const early = await tfReplyRow($, 'req_rc9early', 'live')
  const old = await afLine($, 'rc1')
  const line = await afLine($, 'rc9')
  expect([await tfFolds(old), await tfFolds(line)]).toEqual([false, true])
  await tfPress(line, 'turn-rc9', early)
  expect(await tfBlank(early)).toBe(true)
})

test('after a resume, a finish note under the newest turn joins it, not an older turn drawn since', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rd1', 'rd2'])
  const two = await rsTurn($, 'rd2')
  const one = await rsTurn($, 'rd1')
  const note = await tfNote($, 'req_rdnote')
  await tfSettle()
  await two.line.redraw()
  await tfPress(one.line, 'turn-rd1', note)
  expect(await tfShown(note)).toBe(true)
  await tfPress(two.line, 'turn-rd2', note)
  expect(await tfBlank(note)).toBe(true)
})

test('after a resume, a turn that waited on an agent folds as one with its follow-up', async ($, on) => {
  afEngine(on)
  rsLog(on, ['re1', 're2'], ['re1'])
  const line = await afLine($, 're2')
  const body = await tfReplyRow($, 'req_re2reply', 'done')
  const note = await tfNote($, 'req_re2card')
  const waiting = await afLine($, 're1')
  const first = await tfReplyRow($, 'req_re1reply', 'started')
  const card = await tfCard($, 'req_re1card')
  await tfSettle()
  await line.redraw()
  await waiting.redraw()
  expect([await tfFolds(line), await tfFolds(waiting)]).toEqual([true, false])
  await tfPress(line, 'turn-re2', body, note, waiting, first, card)
  expect(await rsShown(line, body, note, waiting, first, card)).toEqual([true, false, false, false, false, true])
})

test('auto-fold: turns from before a resume fold and count, drawn or not', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rf0', 'rf1', 'rf2', 'rf3'], [], ['rf4'])
  const three = await rsTurn($, 'rf3')
  const two = await rsTurn($, 'rf2')
  const one = await rsTurn($, 'rf1')
  await tfReplyRow($, 'req_rf0reply', 'body')
  await tfCard($, 'req_rf0card')
  for (const t of [one, two, three]) await t.line.redraw()
  await $.prompt.submit({ text: 'ask' } as any)
  const four = await afTurn($, 'rf4', AF_ON)
  await afEnd($)
  expect(await afOpen(one, two, three, four)).toEqual([false, false, true, true])
  expect(await afOpen({ line: await afLine($, 'rf0') })).toEqual([false])
})

test('auto-fold: a turn from before a resume that never drew is folded when it does', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rg1', 'rg2', 'rg3'], [], ['rg4'])
  await rsTurn($, 'rg3')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'rg4', AF_ON)
  await afEnd($)
  const { line, body, card } = await rsTurn($, 'rg2')
  expect(await afOpen({ line })).toEqual([false])
  await body.redraw()
  expect(await rsShown(body, card)).toEqual([false, true])
  await tfPress(line, 'turn-rg2', body)
  await tfSettle()
  expect([await tfFolds(line), await tfShown(body)]).toEqual([true, true])
})

test('auto-fold: a folded turn whose line draws first can be opened before its rows draw', async ($, on) => {
  afEngine(on)
  rsLog(on, ['rh1', 'rh2'], [], ['rh3'])
  await rsTurn($, 'rh2')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'rh3', AF_ON)
  await afEnd($)
  const line = await afLine($, 'rh1')
  expect(await afOpen({ line })).toEqual([false])
  await tfPress(line, 'turn-rh1')
  const body = await tfReplyRow($, 'req_rh1reply', 'body')
  await tfSettle()
  await body.redraw()
  expect(await tfShown(body)).toBe(true)
})

test('auto-fold: a turn whose line turns out to wait on an agent stays folded, with Unfold', async ($, on) => {
  afEngine(on)
  rsLog(on, ['ri1', 'ri2'], [], ['ri3'])
  await rsTurn($, 'ri2')
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'ri3', AF_ON)
  await afEnd($)
  const line = await afLine($, 'ri1', { waitingFor: { agents: [{ id: 'a1' }], workflows: 0 } })
  const body = await tfReplyRow($, 'req_ri1reply', 'body')
  await tfSettle()
  await body.redraw()
  expect([await afOpen({ line }), await tfShown(body)]).toEqual([[false], false])
  await tfPress(line, 'turn-ri1', body)
  await tfSettle()
  expect(await tfShown(body)).toBe(true)
})

// One turn whose replies each hold a TL;DR, as the transcript and the chat have them.
const SM = `Lead line.\n\n**TL;DR:** ${'word '.repeat(30).trim()}\n\nline 5\n\n## Part\n\nmore`
const SM_LONG = `${SM}\n${afText(13)}`
const smRows = (tag: string, replies: Record<string, string>) => [
  ...Object.entries(replies).map(([uuid, text]) => ({ type: 'assistant', uuid, message: { content: [{ type: 'text', text }] } })),
  { type: 'system', subtype: 'turn_duration', uuid: `turn-${tag}`, timestamp: afLive(0), durationMs: 3000 },
]
const smFold = async ($: any, on: any, ...texts: string[]) => {
  afEngine(on)
  const replies = Object.fromEntries(texts.map((t, i) => [`req_smreply${i}`, t]))
  transcript(on, '/t/af.jsonl', [{ type: 'user', uuid: 'req_smcard', origin: { kind: 'human' }, message: { content: 'ask' } }, ...smRows('sm', replies)])
  await tfCard($, 'req_smcard')
  const rows: any[] = []
  for (const [id, text] of Object.entries(replies)) rows.push(await tfSized($, id, 14, text))
  const line = await afLine($, 'sm')
  await line.redraw()
  await tfPress(line, 'turn-sm', ...rows)
  expect(await afOpen({ line })).toEqual([false])
  return { rows, line }
}
const smText = async (ui: any) => [...(await ui.findAll({ type: 'Markdown' })).map((m: any) => m.props.text), ...await tfTexts(ui)].join('|')
const smKept = async (ui: any) => (await tfTexts(ui)).includes('TL;DR ') && /word word/.test(await smText(ui)) && !/Lead|line 5|more/.test(await smText(ui))
const smHeavy = async (ui: any) => (await tfTexts(ui)).filter(t => t === '━'.repeat(400)).length

test('fold: keeps the TL;DR of the last reply only', async ($, on) => {
  const { rows } = await smFold($, on, SM, SM.replace('line 5', 'line 5\n\n**TL;DR:** second'))
  expect([await tfShown(rows[0]), await smKept(rows[1])]).toEqual([false, true])
  expect(await smText(rows[1])).not.toContain('second')
})

test('fold: the kept TL;DR is tight', async ($, on) => {
  const { rows } = await smFold($, on, SM, SM)
  const tops = (await rows[1].findAll({ type: 'Box' })).map((b: any) => b.props.marginTop).filter((m: any) => m !== undefined)
  expect([tops, await smHeavy(rows[1])]).toEqual([[1, -1, 1], 2])
})

// 28 rows, less the one above the label, the label, 2 of text and the line.
test('fold: the count leaves out the TL;DR', async ($, on) => {
  const { line } = await smFold($, on, SM, SM)
  expect(await tfTexts(line)).toContain('23')
})

for (const [name, text] of [['no TL;DR', 'Lead\n\n**Next:** run it'], ['a TL;DR only after a heading', 'Lead\n\n## Part\n\n**TL;DR:** late']] as const) {
  test(`fold: ${name} folds whole`, async ($, on) => {
    const { rows } = await smFold($, on, text)
    expect(await tfShown(rows[0])).toBe(false)
  })
}

test('fold: unfold drops the kept TL;DR', async ($, on) => {
  const { rows, line } = await smFold($, on, SM)
  await tfPress(line, 'turn-sm', ...rows)
  expect([await tfFolds(line), await smHeavy(rows[0]), (await smText(rows[0])).includes('more')]).toEqual([true, 1, true])
})

test('auto-fold: a long turn keeps its TL;DR', async ($, on) => {
  afEngine(on)
  afLog(on, ['a1', 'a2', 'a3'], [], { a1: SM_LONG })
  const one = await afTurn($, 'a1', null, null, SM_LONG)
  await afTurn($, 'a2')
  await afTurn($, 'a3', AF_ON)
  await afEnd($)
  await one.body.redraw()
  expect([await afOpen(one), await smKept(one.body)]).toEqual([[false], true])
})

test('auto-fold: a resumed turn keeps its TL;DR, drawn or not', async ($, on) => {
  afEngine(on)
  rsLog(on, ['h1', 'h2', 'h3'], [], ['h4'], { h1: SM_LONG, h2: SM_LONG })
  await rsTurn($, 'h3')
  const two = await rsTurn($, 'h2', SM_LONG)
  await $.prompt.submit({ text: 'ask' } as any)
  await afTurn($, 'h4', AF_ON)
  await afEnd($)
  const one = await rsTurn($, 'h1', SM_LONG)
  await one.body.redraw()
  await two.body.redraw()
  expect([await afOpen(one, two), await smKept(one.body), await smKept(two.body)]).toEqual([[false, false], true, true])
})

test('fold: a sectioned live reply keeps its TL;DR and hides its sections', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  const text = `**TL;DR:** word word\n\n## A\n\nbody\n\n## B\n\nmore`
  transcript(on, '/t/af.jsonl', smRows('T', { [sxId('A')]: text }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  const reply = await sxReply($, 'A', text)
  await tfSettle()
  const section = await sxRow($, `${sxId('A').slice(0, 24)}-s1`)
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await section.redraw()
  expect(await sxDrawn(section)).not.toBe('')
  await tfPress(line, 'turn-T', reply, section)
  expect([await smKept(reply), await sxDrawn(section)]).toEqual([true, ''])
})

test('fold: the kept TL;DR covers the engine rows under its prompt', async ($, on) => {
  tfEngine(on)
  transcript(on, '/t/s.jsonl', [sentRow, att('file'), ...smRows('at1', { req_g1reply: SM })])
  const card = await prompt($, '@a.md look', TF_VIEW.columns)
  await card.find({ type: 'Text', text: stamp(0) })
  const row = await tfSized($, 'req_g1reply', 14, SM)
  const line = await mountTurn($, 'turn-at1', {}, TF_VIEW)
  await tfSettle()
  await tfPress(line, 'turn-at1', row, card)
  expect([await gaps(row), await gaps(line)]).toEqual([{ marginTop: -1, gaps: 1 }, { marginTop: undefined, gaps: 1 }])
  // The covered rows hold the sent time, so the label needs no row of its own above it.
  expect((await row.findAll({ type: 'Box' })).map((b: any) => b.props.marginTop).filter((m: any) => m !== undefined)).toEqual([-1, 0, -1, 1])
  // 14 rows, less the label, 2 of text and the line.
  expect(await tfTexts(line)).toContain('10')
})

test('fold: a peek ref in the kept TL;DR opens its card', async ($, on) => {
  afRefs(on)
  const text = '**TL;DR:** see earlier Fix 2'
  transcript(on, '/t/af.jsonl', [...smRows('a', { [sxId('a')]: refFixes }), ...smRows('b', { [sxId('b')]: text })])
  await afRefTurn($, 'a', refFixes, null)
  const two = await afRefTurn($, 'b', text, null)
  await tfPress(two.line, 'turn-b', two.body)
  await refGo(two.body)
  await two.body.redraw()
  expect((await cardLines(two.body)).length).toBeGreaterThan(0)
  expect(await afOpen(two)).toEqual([false])
})

test('fold: a short turn folds by hand', async ($, on) => {
  const { rows } = await smFold($, on, afText(3))
  expect(await tfShown(rows[0])).toBe(false)
})

test('auto-fold: a long follow-up keeps its TL;DR', async ($, on) => {
  afEngine(on)
  afLog(on, ['k2', 'k3', 'k4', 'k5'], [], { k2: 2, k3: SM_LONG })
  const two = await afTurn($, 'k2')
  await tfNote($, 'nk')
  const body = await tfSized($, 'req_k3reply', null, SM_LONG)
  const three = { line: await afLine($, 'k3') }
  await afTurn($, 'k4')
  await afTurn($, 'k5', AF_ON)
  await afEnd($)
  await body.redraw()
  expect([await afOpen(two, three), await smKept(body)]).toEqual([[true, false], true])
})

test('fold: the ctrl+o view draws a folded turn whole', async ($, on) => {
  const { rows, line } = await smFold($, on, SM, SM)
  await line.unmount()
  await mountTurn($, 'turn-sm', { isExpanded: true }, TF_VIEW)
  await tfSettle()
  await rows[0].redraw()
  expect(await tfShown(rows[0])).toBe(true)
})

test('after a resume, a finish note starts a follow-up turn, also when the newest line drew before its rows', async ($, on) => {
  afEngine(on)
  let isRead = () => {}
  const read = new Promise<void>(done => { isRead = done })
  rsLog((name: string, f: any) => on(name, name === 'fs.read' ? async (_: any, e: any) => { await read; return f(_, e) } : f), ['rg1'], [], ['rg2'])
  const step = mainSteps($, on)
  await afLine($, 'rg1')
  await tfReplyRow($, 'req_rg1reply', 'body')
  await tfCard($, 'req_rg1card')
  isRead()
  await tfSettle()
  await tfNote($, 'req_rgnote')
  await tfSettle()
  await step()
  const body = await tfReplyRow($, 'req_rg2reply', 'after')
  const line = await afLine($, 'rg2')
  expect(await tfFolds(line)).toBe(true)
  await tfPress(line, 'turn-rg2', body)
  expect(await tfBlank(body)).toBe(true)
})

test("rows of a turn that closed after a reload, drawn while a later turn runs, stay out of that turn", async ($, on) => {
  afEngine(on)
  const at = '2099-01-01T00:00:00.000Z'
  transcript(on, '/t/af.jsonl', [
    { type: 'user', uuid: 'req_rh1card', timestamp: at, origin: { kind: 'human' }, message: { content: 'ask' } },
    { type: 'assistant', uuid: 'req_rh1first', timestamp: at, message: { content: [{ type: 'text', text: 'body' }] } },
    { type: 'assistant', uuid: 'req_rh1reply', timestamp: at, message: { content: [{ type: 'text', text: 'body' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: 'turn-rh1', timestamp: at, durationMs: 3000 },
  ])
  const step = mainSteps($, on)
  await step()
  await tfReplyRow($, 'req_rh1reply', 'body')
  await afLine($, 'rh1')
  await $.prompt.submit({ text: 'ask' } as any)
  const card = await tfCard($, 'req_rh2card')
  await step()
  const old = await tfReplyRow($, 'req_rh1first', 'body')
  const body = await tfReplyRow($, 'req_rh2reply', 'live')
  const line = await afLine($, 'rh2')
  await tfPress(line, 'turn-rh2', card, old, body)
  expect(await rsShown(card, old, body)).toEqual([true, true, false])
})

test('an old command row scrolled into view opens no turn', async ($, on) => {
  afEngine(on)
  const at = '1970-01-01T00:00:00.000Z'
  transcript(on, '/t/af.jsonl', [
    { type: 'user', uuid: 'req_ricmd', timestamp: at, message: { content: '<command-name>/model</command-name>' } },
    { type: 'user', uuid: 'req_ri1card', timestamp: at, origin: { kind: 'human' }, message: { content: 'ask' } },
    { type: 'assistant', uuid: 'req_ri1reply', timestamp: at, message: { content: [{ type: 'text', text: 'body' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: 'turn-ri1', timestamp: at, durationMs: 3000 },
  ])
  const one = await rsTurn($, 'ri1')
  await tfMount($, 'UserMessage', 'req_ricmd', { text: '/model' })
  const note = await tfNote($, 'req_rinote')
  await tfSettle()
  await tfPress(one.line, 'turn-ri1', note)
  expect(await tfBlank(note)).toBe(true)
})

test('after a resume away and back, a fold counts no section rows a whole reply replaced', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  on('session.end', () => ({ sessionId: 's1' }))
  mock.store(on)
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_c9card')
  const text = 'lead\n\n## A\n\nbody\n\n## B\n\nmore'
  const shown = (of: number) => ({ text, isFirstOfReply: true, onScreen: { first: 0, last: of - 1, of } })
  const reply = await tfMount($, 'AssistantMessage', sxId('A'), shown(2))
  await tfSettle()
  const id = `${sxId('A').slice(0, 24)}-s1`
  const section = await tfMount($, 'Placed', `row-${id}`, { plugin: 'folio', id, onScreen: { first: 0, last: 4, of: 5 } })
  const line = await mountTurn($, 'turn-c9', {}, TF_VIEW)
  await tfSettle()
  for (const ui of [reply, section, line]) await ui.unmount()
  await $.session.end({ reason: 'resume' } as any)
  const back = await tfMount($, 'AssistantMessage', sxId('A'), shown(9))
  const again = await mountTurn($, 'turn-c9', {}, TF_VIEW)
  await tfSettle()
  await tfPress(again, 'turn-c9', back)
  expect(await tfTexts(again)).toContain('9')
})
