// The rail and corners of a turn's rows and its closing line, plus the drawn diff cards.
import { expect, mock, test } from 'claude-code/testing'

import { doneAt, foldLines, splitAsk, stamp } from '../hooks/prompt'
import { DEFAULTS } from '../hooks/palette'
import {
  DETAILED, DETAILED_FILE, DONE, GAP, OWN, VIEW, agentDone, att, bash, bashFs, block, breakRow, breakRows, call,
  chained, click, configured, drawn, endBash, engineTurn, fenced, finishRow, finished, flat, gaps, group, groupOf,
  groups, head, launched, liveBash, mainSteps, mountGroup, mountRow, mountTurn, native, nativePrompt, npmTest, off,
  patch, prompt, rail, reads, said, sentRow, setRows, shellNotice, sink, start, startRows, textOf, transcript,
  treeOf, twoReads, useRow,
} from './folio-helpers'

// A card's whole bottom edge, or its first piece when the edge holds Copy.
const RULE = /^[╭╌]╌*(┴(─*╯)?)?$/
const ruleOf = async (ui: any) => (await ui.find({ type: 'Text', text: RULE }))?.text[0]

for (const [name, tool, output, extra] of [
  ['a tool row', 'Read', 'x', {}],
  ['an agent row', 'Agent', agentDone, { input: { description: 'Slow task' } }],
  ['an MCP call', 'mcp__a__b', {}, {}],
] as const) {
  test(`${name} after a prompt gives ╭`, async ($, on) => {
    native(on)
    nativePrompt(on)
    const card = await prompt($, 'hi')
    expect(await ruleOf(card)).toBe('╌')
    await mountRow($, tool, output, extra, '/p/a.txt', 'r1')
    expect(await ruleOf(card)).toBe('╭')
  })
}

test('a SendMessage row after a prompt gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  expect(await ruleOf(card)).toBe('╌')
  await mountRow($, 'SendMessage', { success: true, message: 'Resuming agent nutmeg-owl' }, { input: { to: 'nutmeg-owl', message: 'hi' } }, '', 'm1')
  expect(await ruleOf(card)).toBe('╭')
})

test('a ListAgents row, drawn empty, leaves the join to the SendMessage row after it', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  await mountRow($, 'ListAgents', 'nutmeg-owl', { input: {} }, '', 'l1')
  await mountRow($, 'SendMessage', { success: true, message: 'Sent' }, { input: { to: 'nutmeg-owl', message: 'hi' } }, '', 'm1')
  expect(await ruleOf(card)).toBe('╭')
})

const failedResult = ($: any, tool: string, output: string, id: string) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: id,
    props: { tool_use_id: id, tool, output, isErrored: true }, viewport: VIEW })

test('an Agent call with invalid input draws no row, so its result row takes the rail right under the card and gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const error = 'InputValidationError: name must start with a letter or digit'
  const row = await mountRow($, 'Agent', error, { isErrored: true, input: { description: 'Slow task', name: 'bashō' } }, '', 'g1')
  expect(await rail(row, /^│ ?$/)).toBe(0)
  const result = await failedResult($, 'Agent', error, 'g1')
  expect(await rail(result, /^│$/)).toBe(0)
  expect(await rail(result, /^│ $/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

test('an invalid-input result row drawn before its call row gets the rail once the call row draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const error = 'InputValidationError: name must start with a letter or digit'
  const result = await failedResult($, 'Agent', error, 'g1')
  await mountRow($, 'Agent', error, { isErrored: true, input: { description: 'Slow task', name: 'bashō' } }, '', 'g1')
  expect(await rail(result, /^│ $/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

test('a failed Skill result row drawn before its call row, mid-turn, gets the rail once the call row draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const error = 'Error: Unknown skill: nope'
  const result = await failedResult($, 'Skill', error, 's1')
  await mountRow($, 'Skill', error, { isErrored: true, input: { skill: 'nope' } }, '', 's1')
  expect(await rail(result, /^│ $/)).toBe(1)
})

test('after an image prompt, an invalid-input result row still paints its rail over the image row', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const error = 'InputValidationError: name must start with a letter or digit'
  await mountRow($, 'Agent', error, { isErrored: true, input: { description: 'Slow task', name: 'bashō' } }, '', 'g1')
  const result = await failedResult($, 'Agent', error, 'g1')
  expect(await gaps(result)).toEqual({ marginTop: -1, gaps: 1 })
})

test('a failed Skill call keeps its native row and result row on the rail and gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const error = 'Error: Unknown skill: nope'
  const row = await mountRow($, 'Skill', error, { isErrored: true, input: { skill: 'nope' } }, '', 's1')
  // The engine draws a blank row above the call row's text.
  expect(await rail(row, /^│ \n│ $/)).toBe(1)
  const result = await failedResult($, 'Skill', error, 's1')
  expect(await rail(result, /^│$/)).toBe(0)
  expect(await rail(result, /^│ $/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

test('a prompt followed by exactly one framed row gives ╭ above its ╰─', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  expect(await rail(agent, /^╰─$/)).toBe(1)
  expect(await ruleOf(card)).toBe('╭')
})

for (const [name, draw] of [
  ["margin's intent group", ($: any) => mountGroup($, 'g0', [call('i1', 'mcp__margin__intent', {})])],
  ['a native row', ($: any) => mountRow($, 'Read', 'x', { isExpanded: true }, '/p/a.txt', 'r1')],
] as const) {
  test(`${name} after a prompt keeps ─`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    const card = await prompt($, 'hi')
    await draw($)
    expect(await ruleOf(card)).toBe('╌')
  })
}

test("Claude's text after a prompt gives ╭", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  await said($, 'a1')
  expect(await ruleOf(card)).toBe('╭')
})

test('hideEditDiff off keeps ─', async ($, on) => {
  native(on)
  nativePrompt(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  const card = await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╌')
})

const handoff = { origin: { kind: 'plugin', name: 'primer', asUser: true } }

test('a tool row after a handoff card gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, '# Handoff from s0', 80, handoff)
  expect(await ruleOf(card)).toBe('╌')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
})

test('the row after a one-image prompt paints its rail over the image row', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('two images: the row after paints over both', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'a [Image #1] [Image #2]')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -2, gaps: 3 })
})
// Live on 2.1.352: an MCP server that connects during margin's intent call gets a `⎿ 1 skill available` row, chained from the call's result.
const intentRows = [
  { type: 'assistant', uuid: 'i1', message: { content: [{ type: 'tool_use', id: 'ti', name: 'mcp__margin__intent', input: {} }] } },
  { type: 'user', uuid: 'res-ti', message: { content: [{ type: 'tool_result', tool_use_id: 'ti' }] } },
]
// With thinking on, the call's row chains from a thinking-only row, which draws a line only when it has text.
const thought = (thinking = '') => ({ type: 'assistant', uuid: 'th1', message: { content: [{ type: 'thinking', thinking }] } })
for (const [name, text, rows, top, n] of [
  ['an @path file row', '@a.md look', [att('file')], -1, 2],
  ['an @path file row and an image', '@a.md look [Image #1]', [att('file')], -2, 3],
  ['a mention of a file read before', '@a.md look', [att('already_read_file')], -1, 2],
  ['a directory and a not-read mention', '@.git/ @b.md look', [att('directory'), att('at_mention_reference')], -2, 3],
  ['a skill listing update', 'hi', [att('skill_listing', { isInitial: false, skillCount: 1 })], -1, 2],
  ['a skill listing after request log rows', 'hi', [{ type: 'api-request-shape' }, { type: 'api-request-blob' }, att('skill_listing', { isInitial: false })], -1, 2],
  ['the first skill listing, which draws nothing', 'hi', [att('skill_listing', { isInitial: true })], undefined, 1],
  ['a skill listing after the intent call', 'hi', [...intentRows, att('skill_listing', { isInitial: false })], -1, 2],
  ['a skill listing after thinking and the intent call', 'hi', [thought(), ...intentRows, att('skill_listing', { isInitial: false })], -1, 2],
  ['a skill listing after a drawn thought and the intent call', 'hi', [thought('x'), ...intentRows, att('skill_listing', { isInitial: false })], undefined, 1],
  ['an agent listing update', 'hi', [att('agent_listing_delta', { isInitial: false, addedTypes: ['taster'], builtInPluginTypes: [] })], -1, 2],
  ['the first agent listing, which draws nothing', 'hi', [att('agent_listing_delta', { isInitial: true, addedTypes: ['taster'], builtInPluginTypes: [] })], undefined, 1],
  ['an agent listing of plugin types only, which draws nothing', 'hi', [att('agent_listing_delta', { isInitial: false, addedTypes: ['p:a'], builtInPluginTypes: ['p:a'] })], undefined, 1],
  ['an agent listing of a plugin type and a new type', 'hi', [att('agent_listing_delta', { isInitial: false, addedTypes: ['p:a', 'taster'], builtInPluginTypes: ['p:a'] })], -1, 2],
  ['hidden attachments', '@peer look', [att('hook_additional_context'), att('peer_mention'), att('date')], undefined, 1],
  ['a Stop hook error, which draws nothing', 'hi', [att('hook_blocking_error', { hookEvent: 'Stop' })], undefined, 1],
  ['an @path with no attachment row', '@a.md look', [], undefined, 1],
  ['a file row after the reply started', 'hi', [{ type: 'assistant', uuid: 'x1' }, att('file')], undefined, 1],
] as const) {
  test(`the row after a prompt with ${name} paints over ${n - 1} engine rows`, async ($, on) => {
    native(on)
    nativePrompt(on)
    mock.clock(on, { now: 0 })
    transcript(on, '/t/s.jsonl', [sentRow, ...rows])
    const card = await prompt($, text)
    await card.find({ type: 'Text', text: stamp(0) })
    const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
    expect(await gaps(row)).toEqual({ marginTop: top, gaps: n })
  })
}

test('a joined row drawn before the transcript is read gets the count once it is, as after a reload', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow, att('file'), { type: 'assistant', uuid: 'x1' }])
  const card = await prompt($, '@a.md look')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await card.find({ type: 'Text', text: stamp(0) })
  await row.redraw()
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('an attachment row written after the prompt row still counts', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  file += JSON.stringify({ parentUuid: sentRow.uuid, ...att('skill_listing', { isInitial: false }) }) + '\n'
  await card.redraw()
  await card.redraw()
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('a listing row written after the intent call was read still counts', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  const rows = chained([sentRow, ...intentRows, att('skill_listing', { isInitial: false })])
  let file = rows.slice(0, 3).map(r => JSON.stringify(r) + '\n').join('')
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  file += JSON.stringify(rows[3]) + '\n'
  await card.redraw()
  await card.redraw()
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

// The engine draws a tool hook's message as its own `⎿` row after the call: the next row paints the rail over it.
const hookSaid = (call: string, text: string) => [
  att('hook_system_message', { content: text, hookName: 'PostToolUse:Bash', hookEvent: 'PostToolUse', toolUseID: call }),
  { type: 'user', uuid: `res-${call}`, timestamp: '1970-01-01T00:00:00.000Z', message: { content: [{ type: 'tool_result', tool_use_id: call }] } },
]
const reply = ($: any, id = 'm1') => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
  props: { text: 'done', isFirstOfReply: true }, viewport: VIEW })
// `PostToolUse:Bash says: ` and 100 more characters: 2 lines at 80 columns.
const TWO = 'x '.repeat(50).trim()

test('the reply after a call with a hook message paints the rail over its wrapped lines', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', TWO)])
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const ui = await reply($)
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -2, gaps: 2 })
})

// The engine draws `∷ Ran N stop hooks` and one `⎿  Stop hook says:` row per context entry between two replies.
const stopSummary = (ctx: string[]) => ({ type: 'system', subtype: 'stop_hook_summary', uuid: 'sum1', hookAdditionalContext: ctx })
const nextReply = async ($: any, on: any, rows: object[]) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, ...rows])
  await prompt($, 'hi')
  await reply($, 'm1')
  const ui = await reply($, 'm2')
  await ui.redraw()
  return ui
}

test('the reply after stop hook rows paints the rail beside them and leaves the ∷ row bare', async ($, on) => {
  // `Stop hook says: ` and 100 more characters: 2 lines at 80 columns, plus the ∷ row.
  const ui = await nextReply($, on, [stopSummary([TWO]), { type: 'assistant', uuid: 'm2' }])
  const root = await ui.find({ type: 'Box' })
  expect(root.props.marginTop).toBe(-3)
  expect(root.children[0].type).toBe('Box')
  expect(root.children[0].props.height).toBe(1)
  expect(root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length).toBe(2)
})

// Live on 2.1.346 a stop hook's context made Claude run a command first: a tool row, not a reply, came next.
const stopBash = [call('t1', 'Bash', { command: 'ls' })]
const toolRows: Record<string, ($: any) => Promise<any>> = {
  group: $ => mountGroup($, 'collapsed-t1', stopBash),
  lone: $ => mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 't1'),
  // The engine re-keys a group once it ends: the new row's neighbour is the old row, not the reply.
  're-keyed group': async $ => (await mountGroup($, 'collapsed-t1', stopBash), mountGroup($, 'collapsed-m2', stopBash)),
}
for (const [kind, mountTool] of Object.entries(toolRows))
  test(`a ${kind} tool row after stop hook rows paints the rail beside them and leaves the ∷ row bare`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
    const use = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
    transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), use])
    await prompt($, 'hi')
    await reply($, 'm1')
    const ui = await mountTool($)
    await ui.redraw()
    const root = await ui.find({ type: 'Box' })
    expect(root.props.marginTop).toBe(-3)
    expect(root.children[0].props.height).toBe(1)
    expect(root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length).toBe(2)
  })

test('a group re-keyed with the hidden intent call first still paints the rail beside stop hook rows', async ($, on) => {
  // The engine groups margin's intent call with the next call once the group ends, as after a reload.
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const intent = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'tool_use', id: 'i1', name: 'mcp__margin__intent', input: {} }] } }
  const result = { type: 'user', uuid: 'u1', message: { content: [{ type: 'tool_result', tool_use_id: 'i1' }] } }
  const use = { type: 'assistant', uuid: 'm3', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), intent, result, use])
  await prompt($, 'hi')
  await reply($, 'm1')
  await mountGroup($, 'collapsed-t1', stopBash)
  const ui = await mountGroup($, 'collapsed-m2', [call('i1', 'mcp__margin__intent', {}), ...stopBash])
  await ui.redraw()
  expect((await ui.find({ type: 'Box' })).props.marginTop).toBe(-3)
})

test('a tool row after the reply under stop hook rows paints no second rail: the reply took them', async ($, on) => {
  // The stop hook's context made Claude say a line, then run a command.
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const spoken = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'text', text: 'Running it.' }] } }
  const use = { type: 'assistant', uuid: 'm3', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), spoken, use])
  await prompt($, 'hi')
  await reply($, 'm1')
  await (await reply($, 'm2')).redraw()
  const ui = await mountGroup($, 'collapsed-t1', stopBash)
  await ui.redraw()
  const root = await ui.find({ type: 'Box' })
  expect(root).toBeDefined()
  expect(root.props.marginTop ?? 0).toBeGreaterThanOrEqual(0)
})

test('on resume the group drawn without the intent call owns its run: it draws the fold and the stop rail', async ($, on) => {
  // Live on 2.1.346: before margin loads the engine groups its intent call with the next call; once loaded it draws
  // the intent call alone and regroups the rest, placed after the reply below.
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const intent = { type: 'assistant', uuid: 'm2', message: { content: [{ type: 'tool_use', id: 'i1', name: 'mcp__margin__intent', input: {} }] } }
  const result = { type: 'user', uuid: 'u1', message: { content: [{ type: 'tool_result', tool_use_id: 'i1' }] } }
  const use = { type: 'assistant', uuid: 'm3', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } }
  transcript(on, '/t/s.jsonl', [sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), intent, result, use])
  await prompt($, 'hi')
  await reply($, 'm1')
  await mountGroup($, 'collapsed-m2', [call('i1', 'mcp__margin__intent', {}), ...stopBash])
  await reply($, 'm4')
  const ui = await mountGroup($, 'collapsed-m3', stopBash)
  await ui.redraw()
  expect((await ui.find({ type: 'Box' })).props.marginTop).toBe(-3)
  expect(await ui.find({ type: 'Client' })).toBeDefined()
})

test('a reply after a reply with no stop hook rows does not reach up, and its later draws read nothing', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const file = chained([sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([]), { type: 'assistant', uuid: 'm2' }]).map(r => JSON.stringify(r)).join('\n') + '\n'
  let reads = 0
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => (reads++, { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await prompt($, 'hi')
  await reply($, 'm1')
  const ui = await reply($, 'm2')
  await ui.redraw()
  expect(await ui.find({ type: 'Box' })).toBeUndefined()
  const once = reads
  for (let i = 0; i < 3; i++) await ui.redraw()
  expect(reads).toBe(once)
})

test('a reply drawn before its row is written reads again while the stop summary waits for it', async ($, on) => {
  // Live on 2.1.346 the reply's last draw came before its transcript row, so one read found nothing.
  native(on)
  nativePrompt(on)
  const clock = mock.clock(on, { now: 0 })
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const rows = chained([sentRow, { type: 'assistant', uuid: 'm1' }, stopSummary([TWO]), { type: 'assistant', uuid: 'm2' }])
  const text = (n: number) => rows.slice(0, n).map(r => JSON.stringify(r)).join('\n') + '\n'
  let file = text(3)
  let reads = 0
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => (reads++, { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await prompt($, 'hi')
  await reply($, 'm1')
  const ui = await reply($, 'm2')
  await ui.redraw()
  file = text(4)
  const before = reads
  await clock.advance(100)
  expect(reads).toBeGreaterThan(before)
  // No hand redraw: the retry's own redraw must bring the rail.
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-3)
})

test('a tool row paints no rail over hook rows: the engine draws them after the whole block of tool rows', async ($, on) => {
  native(on)
  nativePrompt(on)
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r2')
  await row.redraw()
  expect((await row.find({ type: 'Box' }))?.props.marginTop).not.toBe(-1)
})

test('a finish row that starts its own run paints the rail over the hook rows above it', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'sleep 1', run_in_background: true } as any)
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  const fin = await finishRow($, 's1', { status: 'completed', durationMs: 1000 })
  await fin.redraw()
  expect((await fin.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('a group that grew counts the hook rows of every call it holds now', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('c2', 'short'), ...hookSaid('c3', 'short')])
  await prompt($, 'hi')
  const grp = await mountGroup($, 'g1', reads('c2', 'c3').slice(0, 1))
  await grp.redraw({ calls: reads('c2', 'c3'), isActive: false, isExpanded: false })
  const ui = await reply($)
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -2, gaps: 2 })
})

test('a reply first drawn empty while it streams still paints over the hook rows above it', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm1', props: { text: '', isFirstOfReply: true }, viewport: VIEW })
  await ui.redraw({ text: 'done', isFirstOfReply: true })
  await ui.redraw({ text: 'done', isFirstOfReply: true })
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('the reply after a block of tool rows paints over the hook rows of every call in it, a re-keyed group once', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short'), ...hookSaid('c2', 'short')])
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  await mountGroup($, 'g-live', reads('c2', 'c3'), { isActive: true })
  await mountGroup($, 'g-end', reads('c2', 'c3'))
  const ui = await reply($)
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -2, gaps: 2 })
})

test('a message whose text comes late paints over no hook rows and leaves the next row its neighbour', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', 'short')])
  await prompt($, 'hi')
  const msg = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm1', props: { text: '', isFirstOfReply: true }, viewport: VIEW })
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' } }, '', 'r1')
  await msg.redraw({ text: 'late', isFirstOfReply: true })
  await msg.redraw({ text: 'late', isFirstOfReply: true })
  expect((await msg.find({ type: 'Box' }))?.props.marginTop).toBeUndefined()
  const ui = await reply($, 'm2')
  await ui.redraw()
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('a call with no result yet reads the transcript once, not on every draw', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  const file = [sentRow, hookSaid('r1', 'short')[0]!].map(r => JSON.stringify(r)).join('\n') + '\n'
  let reads = 0
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => { reads++; return { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) } })
  await prompt($, 'hi')
  await mountRow($, 'Bash', 'x', { input: { command: 'ls' }, isRunning: true }, '', 'r1')
  const ui = await reply($)
  await ui.redraw()
  const after = reads
  await ui.redraw()
  await ui.redraw()
  expect(reads - after).toBeLessThanOrEqual(4)
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(-1)
})

test('a call with no hook message leaves the next row alone', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, hookSaid('r1', TWO)[1]!])
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const ui = await reply($)
  await ui.redraw()
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBeUndefined()
})

// Live on 2.1.346: a Read that loads a folder's CLAUDE.md gets a `⎿ Loaded` row right under its own row, between tool rows.
const loaded = [
  { type: 'assistant', uuid: 'm1', message: { content: [{ type: 'tool_use', id: 'r1', name: 'Read', input: {} }] } },
  { type: 'user', uuid: 'res-r1', message: { content: [{ type: 'tool_result', tool_use_id: 'r1' }] } },
  // A hook row that draws nothing still passes the chain on.
  att('hook_success', { hookEvent: 'PostToolUse', toolUseID: 'r1' }),
  att('nested_memory', { path: '/p/sub/CLAUDE.md' }),
]
const afterLoad: Record<string, ($: any) => Promise<any>> = {
  group: $ => mountGroup($, 'collapsed-m2', [call('t2', 'Bash', { command: 'ls' })]),
  lone: $ => mountRow($, 'Edit', patch('+b'), {}, '/p/b.txt', 't2'),
  reply: $ => reply($, 'm2'),
}
for (const [kind, mountNext] of Object.entries(afterLoad))
  test(`a ${kind} row under a call's memory load row paints the rail over it`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
    transcript(on, '/t/s.jsonl', [sentRow, ...loaded])
    await prompt($, 'hi')
    await mountGroup($, 'collapsed-m1', [call('r1', 'Read', { file_path: '/p/a.txt' })])
    const ui = await mountNext($)
    await ui.redraw()
    expect(await gaps(ui)).toEqual({ marginTop: -1, gaps: 1 })
  })

// Live on 2.1.351: an MCP server that connects while a skill loads gets a `⎿ 1 skill available` row, chained from the skill's hidden body row.
test("a row under a skill call's listing row paints the rail over it", async ($, on) => {
  native(on)
  nativePrompt(on)
  transcript(on, '/t/s.jsonl', [
    sentRow,
    { type: 'assistant', uuid: 'm1', message: { content: [{ type: 'tool_use', id: 's1', name: 'Skill', input: {} }] } },
    { type: 'user', uuid: 'res-s1', message: { content: [{ type: 'tool_result', tool_use_id: 's1' }] } },
    { type: 'user', uuid: 'body-s1', isMeta: true, message: { content: [{ type: 'text', text: 'Base directory for this skill: /s' }] } },
    att('skill_listing', { content: '- a: b' }),
  ])
  await prompt($, 'hi')
  await mountRow($, 'Skill', { success: true }, { input: { skill: 'a' } }, '/p/a.txt', 's1')
  const ui = await mountGroup($, 'collapsed-m2', [call('t2', 'Bash', { command: 'ls' })])
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -1, gaps: 1 })
})

test('a row under a listing row after a mid-turn intent call paints the rail over it', async ($, on) => {
  native(on)
  nativePrompt(on)
  transcript(on, '/t/s.jsonl', [sentRow, ...loaded.slice(0, 2), thought(), ...intentRows, att('skill_listing', { isInitial: false })])
  await prompt($, 'hi')
  await mountGroup($, 'collapsed-m1', [call('r1', 'Read', { file_path: '/p/a.txt' })])
  const ui = await mountGroup($, 'collapsed-m2', [call('t2', 'Bash', { command: 'ls' })])
  await ui.redraw()
  expect(await gaps(ui)).toEqual({ marginTop: -1, gaps: 1 })
})

test('a handoff quoting @a.md and [Image #1] paints over no engine rows: a plugin prompt expands neither', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, '- You: see @a.md [Image #1]', 80, handoff)
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: undefined, gaps: 1 })
})

test('a row after a plain prompt keeps one gap line and no negative margin', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  const row = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await gaps(row)).toEqual({ marginTop: undefined, gaps: 1 })
})

test('a second framed row after an image prompt is unchanged', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await gaps(second)).toEqual({ marginTop: undefined, gaps: 0 })
})

test('a plain prompt followed by reply text gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  await said($, 'a1')
  expect(await ruleOf(card)).toBe('╭')
})

test('an image prompt followed by reply text corners down', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'look [Image #2]')
  expect(await ruleOf(card)).toBe('╌')
  await said($, 'a1')
  expect(await ruleOf(card)).toBe('╭')
})

test('a split reply and a reply whose text comes late draw the │ line once', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const empty = await said($, 'a0', '')
  await empty.unmount()
  const reply = await said($, 'a1', '━━━━\n\n**TL;DR** x\n\n──\n\nmore')
  expect(await replyGaps(reply)).toEqual({ marginTop: -1, bars: 1 })
})

test('outside fullscreen the reply link gives no ╭ and no overlay', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const full = await prompt($, 'look [Image #2]')
  const fullReply = await said($, 'a1')
  await full.unmount()
  await fullReply.unmount()
  const flat1 = { ...VIEW, isFullscreen: false }
  const card = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p1',
    props: { text: 'look [Image #2]', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: false } })
  const reply = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1', props: { text: 'ok', isFirstOfReply: true }, viewport: flat1 })
  expect(await ruleOf(card)).toBe('╌')
  expect((await reply.findAll({ type: 'Text', text: '│' })).length).toBe(0)
  expect((await reply.find({ type: 'Box' }))?.props.marginTop).toBeUndefined()
})

test('a group the engine re-keys keeps the image overlay', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #2]')
  const live = await mountGroup($, 'collapsed-toolu_x000', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await live.unmount()
  const final = await mountGroup($, 'collapsed-uuid', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  expect(await gaps(final)).toEqual({ marginTop: -1, gaps: 2 })
})

for (const [name, second, running] of [
  ['Bash call', call('b2', 'Bash', { command: 'echo 2' }), { isRunning: true }],
  ['failed Edit', call('b2', 'Edit', { file_path: '/x', old_string: 'a', new_string: 'b' }, { isErrored: true, output: 'boom' }), { isRunning: true, isErrored: false, output: undefined }],
] as const) {
  test(`a regrouped ${name} placed while its live group still draws leaves the image overlay on the visible fold`, async ($, on) => {
    native(on)
    nativePrompt(on)
    await prompt($, 'look [Image #2]')
    const first = call('b1', 'Bash', { command: 'false' }, { isErrored: true })
    const live = await mountGroup($, 'collapsed-toolu_b1', [first], { isActive: true })
    await live.unmount()
    const fold = await mountGroup($, 'collapsed-m1', [first])
    // The next reply's call draws in its live group, and its stored group is placed before that draw records the call.
    await Promise.all([mountGroup($, 'collapsed-toolu_b2', [{ ...second, ...running }], { isActive: true }), mountGroup($, 'collapsed-m2', [second])])
    expect(await gaps(fold)).toEqual({ marginTop: -1, gaps: 2 })
  })
}

test('a regrouped second read leaves the wrapped prompt rail on the visible fold', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow, att('hook_system_message', {
    hookName: 'UserPromptSubmit', hookEvent: 'UserPromptSubmit', content: 'alpha beta gamma delta '.repeat(9).trim(),
  })])
  const card = await prompt($, 'hi', 64)
  await card.find({ type: 'Text', text: stamp(0) })
  const [a, b] = reads('r1', 'r2')
  const first = await mountGroup($, 'first', [a!], {}, 64)
  expect(await gaps(first)).toEqual({ marginTop: -4, gaps: 5 })
  const second = await mountGroup($, 'second-live', [b!], {}, 64)
  await second.unmount()
  const hidden = await mountGroup($, 'second-done', [b!], {}, 64)
  await first.redraw()
  expect(await gaps(first)).toEqual({ marginTop: -4, gaps: 5 })
  expect((await gaps(hidden)).gaps).toBe(0)
})

for (const [from, to, oldHeight, newHeight] of [[100, 66, 3, 5], [66, 100, 5, 3]] as const) {
  test(`a fold resizing from ${from} to ${to} paints the exact hook height before the card redraws`, async ($, on) => {
    native(on)
    nativePrompt(on)
    mock.clock(on, { now: 0 })
    transcript(on, '/t/s.jsonl', [sentRow, att('hook_system_message', {
      hookName: 'UserPromptSubmit', hookEvent: 'UserPromptSubmit', content: 'x '.repeat(120).trim(),
    }), { type: 'assistant', uuid: 'done' }])
    const fold = (columns: number) => mountGroup($, 'group', reads('r1', 'r2'), {}, columns)
    const card = await prompt($, 'hi', from)
    await card.find({ type: 'Text', text: stamp(0) })
    const old = await fold(from)
    expect(await gaps(old)).toEqual({ marginTop: -oldHeight, gaps: oldHeight + 1 })
    await card.unmount()
    await old.unmount()
    const resized = await fold(to)
    expect(await gaps(resized)).toEqual({ marginTop: -newHeight, gaps: newHeight + 1 })
    await prompt($, 'hi', to)
    expect(await gaps(resized)).toEqual({ marginTop: -newHeight, gaps: newHeight + 1 })
  })
}

test('traces which row joins an image prompt card, and its re-key', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio')
  await prompt($, 'look [Image #2]')
  const live = await mountGroup($, 'collapsed-toolu_x000', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await live.unmount()
  await mountGroup($, 'collapsed-uuid', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await $.session.end({ reason: 'other' })
  expect(rows().filter(r => r.event === 'folio.join').map(r => r.data)).toEqual([
    { step: 'card', prompt: 'p1', row: 'p1', corner: '╌' },
    { step: 'take', prompt: 'p1', row: 'collapsed-toolu_x000', frame: true },
    { step: 'join', prompt: 'p1', row: 'collapsed-toolu_x000', imgs: 1 },
    { step: 'card', prompt: 'p1', row: 'p1', corner: '╭' },
    { step: 'move', prompt: 'p1', row: 'collapsed-uuid', from: 'collapsed-toolu_x000' },
    { step: 'join', prompt: 'p1', row: 'collapsed-uuid', imgs: 1 },
  ])
})

test('traces a plain prompt card, the row that joins it, and its corner', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio')
  await prompt($, 'hi')
  await mountGroup($, 'collapsed-toolu_x000', [call('b1', 'Bash', { command: 'echo 1' }), call('b2', 'Bash', { command: 'echo 2' })])
  await $.session.end({ reason: 'other' })
  const steps = rows().filter(r => r.event === 'folio.join').map(r => r.data)
  expect(steps.slice(0, 3)).toEqual([
    { step: 'card', prompt: 'p1', row: 'p1', corner: '╌' },
    { step: 'take', prompt: 'p1', row: 'collapsed-toolu_x000', frame: true },
    { step: 'join', prompt: 'p1', row: 'collapsed-toolu_x000', imgs: 0 },
  ])
  expect(steps).toContainEqual({ step: 'card', prompt: 'p1', row: 'p1', corner: '╭' })
})

test('a group drawn with only thinking draws its line on the rail and joins the card', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const rows = sink(on, 'folio', DETAILED)
  await startRows($, on)
  await prompt($, 'hi')
  const thinking = await mountGroup($, 'collapsed-thinking', [])
  expect(await rail(thinking, GAP)).toBe(1)
  expect(await rail(thinking, /^│ \n│ $/)).toBe(1)
  const bash = await mountGroup($, 'collapsed-bash', [call('b1', 'Bash', { command: 'echo 1' })])
  expect(await rail(bash, OWN)).toBe(1)
  await $.session.end({ reason: 'other' })
  const steps = rows().filter(r => r.event === 'folio.join').map(r => r.data)
  expect(steps).toContainEqual({ step: 'join', prompt: 'p1', row: 'collapsed-thinking', imgs: 0 })
  expect(steps.filter(s => s.row === 'collapsed-bash')).toEqual([])
  expect(steps).toContainEqual({ step: 'card', prompt: 'p1', row: 'p1', corner: '╭' })
})

for (const [text, want] of [['look [Image #2]', [{ step: 'reply', prompt: 'p1', row: 'a1', imgs: 1 }]], ['hi', []]] as const) {
  test(`a reply after "${text}" traces ${want.length ? 'its join' : 'no reply join'}`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    const rows = sink(on, 'folio')
    await prompt($, text)
    await said($, 'a1')
    await $.session.end({ reason: 'other' })
    expect(rows().filter(r => r.event === 'folio.join' && r.data.step === 'reply').map(r => r.data)).toEqual(want)
  })
}

const replyGaps = async (reply: any) => {
  const root = await reply.find({ type: 'Box' })
  return { marginTop: root.props.marginTop, bars: root.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length }
}
for (const [name, text, top, bars] of [
  ['the reply after a one-image prompt paints │ over the image row', 'look [Image #2]', -1, 1],
  ['two images: the reply paints over both', 'a [Image #1] [Image #2]', -2, 2],
  ['a reply after a plain prompt is unchanged', 'hi', undefined, 0],
] as const) {
  test(name, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await prompt($, text)
    const reply = await said($, 'a1')
    const root = await reply.find({ type: 'Box' }).catch(() => undefined)
    if (!bars) expect(root === undefined || (await replyGaps(reply)).bars === 0).toBe(true)
    else expect(await replyGaps(reply)).toEqual({ marginTop: top, bars })
  })
}

const onScreenReply = ($: any, id: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
  props: { text: 'done', isFirstOfReply: true, onScreen: { first: 0, last: 1, of: 2 } }, viewport: VIEW })
// The rail is one width-1 Box that nets 0 rows: height n, marginTop top, marginBottom -(top + n).
const railBox = async (ui: any) => {
  const b = (await ui.findAll({ type: 'Box' })).find((x: any) => x.props.width === 1 && x.props.marginTop !== undefined)
  if (!b) return undefined
  const { height, marginTop: top, marginBottom, flexDirection } = b.props
  expect(flexDirection).toBe('column')
  expect(marginBottom).toBe(-(top + height))
  expect(b.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length).toBe(height)
  return { n: height as number, top: top as number }
}
const barsIn = async (ui: any, w?: number) => {
  const boxes = await ui.findAll({ type: 'Box' })
  return boxes.filter((b: any) => w === undefined || b.props.width === w)
    .reduce((n: number, b: any) => n + b.children.filter((k: any) => k.type === 'Text' && flat(k) === '│').length, 0)
}
for (const [name, want, setup] of [
  ['a card above', 1, async ($: any) => { await prompt($, 'hi') }],
  ['an open tool row above', 1, async ($: any) => { await prompt($, 'hi'); await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1') }],
  ['a reply above', 1, async ($: any) => { await said($, 'a1') }],
  ['nothing above', 0, async () => {}],
  ['a slash command above', 0, async ($: any) => { await prompt($, '/foo') }],
] as const) {
  test(`the gap row above a reply draws │ for ${name}: ${want}`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await setup($, on)
    const ui = await onScreenReply($, name === 'a reply above' ? 'a2' : 'm1')
    expect((await railBox(ui))?.top).toBe(want ? 0 : 1)
  })
}

const monitorInput = { input: { description: 'CI checks', command: 'gh pr checks' } }
const monitorResult = ($: any, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'm1',
    props: { tool_use_id: 'm1', tool: 'Monitor', output: { taskId: 'k1', timeoutMs: 1000, persistent: false }, isErrored: false }, viewport })
// A Monitor event names no call; its last notification does, with a status.
const monitorEvent = ($: any, task: object = { id: 'k1' }, viewport: object = VIEW) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task }, viewport })

// A rail as tall as the engine's row, whose text may wrap: anchored to its top and bottom, and cut there.
const fitted = async (ui: any) => (await ui.findAll({ type: 'Box' })).filter(({ props: p, text }: any) =>
  p.position === 'absolute' && p.top === 0 && p.bottom === 0 && p.overflow === 'hidden' && /^│(\n│)+$/.test(text)).length

test('a Monitor call keeps its native row and result row on the rail and gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  const row = await mountRow($, 'Monitor', { taskId: 'k1' }, monitorInput, '', 'm1')
  // The engine's row holds its own blank line above, so the rail adds no gap row.
  expect(await fitted(row)).toBe(1)
  expect(await rail(row, GAP)).toBe(0)
  const result = await monitorResult($)
  expect(await fitted(result)).toBe(1)
  expect(await rail(result, GAP)).toBe(0)
  expect(await ruleOf(card)).toBe('╭')
})

test('a failed Monitor call has one blank row above it, as a running one', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  const row = await mountRow($, 'Monitor', 'Error: no such command', { ...monitorInput, isErrored: true }, '', 'm1')
  expect(await fitted(row)).toBe(1)
  expect(await rail(row, GAP)).toBe(0)
})

test('a running Monitor call sits on the rail', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'hi')
  const row = await mountRow($, 'Monitor', undefined, { ...monitorInput, isRunning: true }, '', 'm1')
  expect(await fitted(row)).toBe(1)
})

for (const [name, task] of [
  ['a Monitor event', { id: 'k1' }],
  ["a Monitor's last notification", { id: 'k1', toolUseId: 'm1', status: 'completed' }],
] as const) {
  test(`${name} keeps its native row on the rail`, async ($, on) => {
    native(on)
    nativePrompt(on)
    await prompt($, 'hi')
    await mountRow($, 'Monitor', { taskId: 'k1' }, monitorInput, '', 'm1')
    const row = await monitorEvent($, task)
    expect(await fitted(row)).toBe(1)
    expect(await rail(row, GAP)).toBe(0)
  })
}

test('the gap row above a reply draws │ for a Monitor event above', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  await said($, 'a1')
  await monitorEvent($)
  expect((await railBox(await onScreenReply($, 'a2')))?.top).toBe(0)
})

test('Monitor rows off the fullscreen layout stay native', async ($, on) => {
  native(on)
  nativePrompt(on)
  const view = { columns: 80, rows: 20, isFullscreen: false }
  const rows = [await mountRow($, 'Monitor', { taskId: 'k1' }, monitorInput, '', 'm1', view), await monitorResult($, view), await monitorEvent($, { id: 'k1' }, view)]
  for (const row of rows) expect(await row.find({ type: 'Box' }).catch(() => undefined)).toBeUndefined()
})

test('after a reload, the gap row above a reply that is the first row drawn draws │', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'hi' }] }) as any)
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test('the gap row above a reply draws │ for a finish row above: 1', async ($, on) => {
  finished(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'sleep 1', run_in_background: true } as any)
  await prompt($, 'hi')
  await finishRow($, 's1', { status: 'completed', durationMs: 1000 })
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test('a placeholder row placed before a reply leaves its gap rail on the row above', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  // After a reload the engine's stand-in row for the typed command can draw before the reply above it.
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'placeholder',
    props: { text: '/reload-plugins', origin: { kind: 'composer' } }, viewport: VIEW })
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm1',
    props: { text: `${'━'.repeat(20)}\n\n**TL;DR:** done`, isFirstOfReply: true, onScreen: { first: 0, last: 5, of: 6 } }, viewport: VIEW })
  expect((await railBox(ui))?.top).toBe(0)
})

test('a reply with no known row count draws no gap rail', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  expect(await barsIn(await said($, 'a1'))).toBe(0)
})

const replyAt = ($: any, id: string, onScreen: any, columns = 80, props: any = {}) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
  props: { text: 'done', isFirstOfReply: true, onScreen, ...props }, viewport: { ...VIEW, columns } })
const below = async (ui: any) => (await railBox(ui))?.n ?? 0
const onScr = (of: number) => ({ first: 0, last: of - 1, of })
const railSetup = (on: any) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
}

test('with no gap the rail starts under ●: of 4 gives 3 from row 1', async ($, on) => {
  railSetup(on)
  expect(await railBox(await replyAt($, 'a1', onScr(4)))).toEqual({ n: 3, top: 1 })
})

test("a reply framed by rules, with a gap, anchors the rail at row 0 and runs to the reply's last row", async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\nbody\n\n━━━━' })
  expect(await railBox(ui)).toEqual({ n: 10, top: 0 })
})

test('a TL;DR reply with no gap starts the rail at its label row, 2 rows down', async ($, on) => {
  railSetup(on)
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\n**TL;DR:** x\n\n──\n\nbody' })
  expect(await railBox(ui)).toEqual({ n: 8, top: 2 })
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === 2 && /^● TL;DR ━+$/.test(b.text))).toBe(true)
})

test("a TL;DR label right under a prompt card gets one more row, as the card's time row takes the first", async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\n**TL;DR:** x\n\n──\n\nbody' })
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === 3 && /^● TL;DR ━+$/.test(b.text))).toBe(true)
})

test('a TL;DR reply to a slash command gets 2 rows, as no prompt card sits above it', async ($, on) => {
  railSetup(on)
  await prompt($, '/foo')
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\n**TL;DR:** x\n\n──\n\nbody' })
  expect(await railBox(ui)).toEqual({ n: 8, top: 2 })
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === 2 && /^● TL;DR ━+$/.test(b.text))).toBe(true)
})

test('a reply with a leading rule and no gap starts the rail at row 2 * lead + 1', async ($, on) => {
  railSetup(on)
  const ui = await replyAt($, 'a1', onScr(10), 80, { text: '━━━━\n\nbody' })
  expect(await railBox(ui)).toEqual({ n: 7, top: 3 })
})

test('a reply after a summary row gets a gap', async ($, on) => {
  railSetup(on)
  await replyAt($, 'a0', onScr(4), 80, { isSummary: true })
  expect(await railBox(await replyAt($, 'a1', onScr(4)))).toEqual({ n: 4, top: 0 })
})

for (const [name, component, props] of breakRows) {
  test(`a reply under ${name} gets a second blank line, with no rail up into it`, async ($, on) => {
    railSetup(on)
    await replyAt($, 'a0', onScr(4))
    await breakRow($, component, props)
    const ui = await replyAt($, 'a1', onScr(4))
    expect(await railBox(ui)).toEqual({ n: 3, top: 1 })
    expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(1)
  })
}

test('the rail Box is the first child of its wrapper, before the reply tree', async ($, on) => {
  railSetup(on)
  const ui = await replyAt($, 'a1', onScr(4))
  const wrap = await ui.find({ type: 'Box', props: { flexDirection: 'column' } })
  expect(wrap.children[0].props.width).toBe(1)
  expect(wrap.children[0].props.marginTop).toBe(1)
})

test('a reply drawn with onScreen null reads its row count from the cache', async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const first = await replyAt($, 'a1', onScr(4))
  expect(await below(first)).toBe(4)
  await first.unmount()
  const again = await replyAt($, 'a1', null)
  expect(await railBox(again)).toEqual({ n: 4, top: 0 })
})

test('the row count is cached per width: a new width draws nothing until it is known', async ($, on) => {
  railSetup(on)
  await replyAt($, 'a1', onScr(4), 80).then((u: any) => u.unmount())
  const blind = await replyAt($, 'a1', null, 44)
  expect(await below(blind)).toBe(0)
  await blind.unmount()
  expect(await below(await replyAt($, 'a1', onScr(4), 44))).toBe(3)
})

test('a fresh onScreen overwrites the cached row count', async ($, on) => {
  railSetup(on)
  await replyAt($, 'a1', onScr(4)).then((u: any) => u.unmount())
  expect(await below(await replyAt($, 'a1', onScr(6)))).toBe(5)
})

test('reach rows do not come off the rail: it is of long under hook rows', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  transcript(on, '/t/s.jsonl', [sentRow, ...hookSaid('r1', TWO)])
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const ui = await replyAt($, 'm1', onScr(6))
  await ui.redraw()
  expect(await below(ui)).toBe(6)
})

test('each reply keeps its own row count for its rail', async ($, on) => {
  railSetup(on)
  await prompt($, 'hi')
  const a1 = await replyAt($, 'a1', onScr(4))
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const a2 = await replyAt($, 'a2', onScr(6))
  expect(await below(a1)).toBe(4)
  expect(await below(a2)).toBe(6)
})

test('no rail beside text for {"isFirstOfReply":false}', async ($, on) => {
  railSetup(on)
  expect(await below(await replyAt($, 'a1', onScr(4), 80, { isFirstOfReply: false }))).toBe(0)
})

test('a summary block gets the rail beside its text', async ($, on) => {
  railSetup(on)
  expect(await railBox(await replyAt($, 'a1', onScr(4), 80, { isSummary: true }))).toEqual({ n: 3, top: 1 })
})

test('outside fullscreen the reply text has no rail', async ($, on) => {
  railSetup(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1',
    props: { text: 'done', isFirstOfReply: true, onScreen: onScr(4) }, viewport: { columns: 80, rows: 20, isFullscreen: false } })
  expect(await below(ui)).toBe(0)
})

test('an image prompt reply holds the reach bar and a rail of its own rows', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'look [Image #2]')
  const ui = await onScreenReply($, 'a1')
  expect(await barsIn(ui)).toBe(3)
  expect(await barsIn(ui, 1)).toBe(2)
})

test('an image prompt card draws no rail line under its rule', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'look [Image #2]')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const outer = await card.find({ type: 'Box', props: { width: '100%' } })
  expect(outer.children.map(flat).filter((k: string) => k === '│')).toEqual([])
  expect((await ruleOf(card))).toBe('╭')
})

test("a prompt queued before the first tool row leaves ╭ to the turn's prompt", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const card = await prompt($, 'hi')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const q = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q1',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(q)).toBe('╌')
})

test('a prompt queued after the turn joined its rail takes ╭ for the rows below it', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  const card = await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const preview = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q1',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await step()
  const q = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q2',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(q)).toBe('╭')
})

test('a prompt sent after a cancelled one takes ╭ when its first step lands before its row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  await $.prompt.submit({ text: 'hi' } as any)
  await prompt($, 'hi')
  await step()
  // Esc before any reply: the cancelled card keeps no row below it.
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  await $.prompt.submit({ text: 'oke' } as any)
  await step()
  const card = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p2',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: VIEW })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
})

test("a resume that keeps the chat on screen: old rows redrawn after the next prompt's card leave it ╭", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('session.end', () => ({ sessionId: 's1' }))
  const old = await prompt($, 'old')
  const oldRow = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.session.end({ reason: 'resume' } as any)
  const card = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p2',
    props: { text: 'new', origin: { kind: 'composer' } }, viewport: VIEW })
  // The rows above keep their ids, so they first redraw after the new card.
  await old.redraw()
  await oldRow.redraw()
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(old)).toBe('╭')
})

test("after a resume into another chat, its first tool row draws its own fold, not into the old chat's run", async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  await setRows($, on, 'detailed')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.session.end({ reason: 'resume' } as any)
  const row = await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await textOf(row, 'r2')).toBe('◼ Read (1 file)')
})

test("a prompt queued with the text of the turn's re-keyed prompt still waits: its card keeps ╌", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  const mount = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId,
    props: { text: 'go', origin: { kind: 'composer' } }, viewport: VIEW })
  // The engine draws a placeholder before the first prompt's submit, then re-keys it to the real row.
  await mount('placeholder')
  await $.prompt.submit({ text: 'go' } as any)
  await step()
  const card = await mount('p1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'go', turnId: 't1' } as any)
  const q = await mount('q1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(q)).toBe('╌')
})

test("a peer message waiting before the first tool row leaves ╭ to the turn's prompt", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await setRows($, on, 'detailed')
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await step()
  // A waiting peer message draws a preview row before the turn's first row; its chat row draws once delivered.
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'm1',
    props: { text: 'ping', origin: { kind: 'peer' } }, viewport: VIEW })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'm2',
    props: { text: 'ping', origin: { kind: 'peer' } }, viewport: VIEW })
  const fold = await twoReads($, 'r2', 'r3')
  expect(await ruleOf(card)).toBe('╭')
  expect(await rail(fold, OWN)).toBe(1)
})

test('a group that swallows a lone ToolSearch row keeps the join: the card gives ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  await mountRow($, 'ToolSearch', 'x', { input: { query: 'select:a' } }, '', 'ts1')
  await mountGroup($, 'g1', [call('ts1', 'ToolSearch', { query: 'select:a' }), call('m1', 'mcp__a__b', {})])
  expect(await ruleOf(card)).toBe('╭')
})

test('a ToolSearch group re-keyed under a new id keeps the rail over the image row', async ($, on) => {
  native(on)
  nativePrompt(on)
  await prompt($, 'look [Image #1]')
  // Claude Code 2.1.351 first draws the lone call as a group keyed by its zeroed call id, then by its message id.
  await mountGroup($, 'collapsed-ts1', [call('ts1', 'ToolSearch', { query: 'select:a' })])
  const row = await mountGroup($, 'collapsed-m1', [call('ts1', 'ToolSearch', { query: 'select:a' })])
  expect(await gaps(row)).toEqual({ marginTop: -1, gaps: 2 })
})

test('a row after a group that swallowed a lone ToolSearch row and a folded row still draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  await setRows($, on, 'detailed')
  await prompt($, 'hi')
  await mountRow($, 'ToolSearch', 'x', { input: { query: 'select:a' } }, '', 'ts1')
  await mountRow($, 'mcp__a__b', {}, { input: {} }, '', 'm1')
  await mountGroup($, 'g1', [call('ts1', 'ToolSearch', { query: 'select:a' }), call('m1', 'mcp__a__b', {})])
  const later = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await textOf(later, 'r1')).toContain('Read')
})

test('a prompt drawn before and after its submit takes ╭ on its chat row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text: 'oke', origin: { kind: 'composer' } }, viewport: view })
  // Drawn once before its submit lands in `queued`, twice more as previews, then as its chat row once delivered.
  await mount('q1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await mount('q2')
  await mount('q3')
  await step()
  const q4 = await mount('q4')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(q4)).toBe('╭')
})

test('of two prompts queued in a row, only the later one takes ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string, text: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'composer' } }, viewport: view })
  await mount('w1', 'oke')
  await mount('w2', 'also')
  await step()
  const q1 = await mount('q1', 'oke')
  const q2 = await mount('q2', 'also')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(q1)).toBe('╌')
  expect(await ruleOf(q2)).toBe('╭')
})

test('a prompt queued after a delivered one leaves ╭ to the delivered card', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string, text: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'composer' } }, viewport: view })
  // Each queued prompt draws once before its submit lands; the first is delivered into the turn under its stored key.
  await mount('a1', 'oke')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await mount('a2', 'oke')
  await step()
  const delivered = await mount('a3', 'oke')
  await mount('b1', 'also')
  await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
  const waiting = await mount('b2', 'also')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(delivered)).toBe('╭')
  expect(await ruleOf(waiting)).toBe('╌')
})

// A waiting prompt draws as preview rows under new keys; at delivery the request goes out first, then the batch draws its chat row.
const queuedRow = ($: any, requestId: string, text = 'oke') => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId,
  props: { text, origin: { kind: 'composer' } }, viewport: VIEW })

test("a notification delivered with a queued prompt joins none of its previews: they keep ╌, the chat row takes ╭", async ($, on) => {
  finished(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const previews = [await queuedRow($, 'q1'), await queuedRow($, 'q2')]
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  const card = await queuedRow($, 'd1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  for (const preview of previews) expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(card)).toBe('╭')
})

test('a Monitor event delivered with a queued prompt leaves ╭ to its chat row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const preview = await queuedRow($, 'q1')
  await step()
  await monitorEvent($)
  const card = await queuedRow($, 'd1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(card)).toBe('╭')
})

test('a preview drawn before its submit lands keeps ╌ when a notification is delivered with its prompt', async ($, on) => {
  finished(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const preview = await queuedRow($, 'q1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q2')
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  const card = await queuedRow($, 'd1')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(preview)).toBe('╌')
  expect(await ruleOf(card)).toBe('╭')
})

test('a prompt queued before any reply takes ╭ when its chat row draws before the aborted turn completes', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  const previews = [await queuedRow($, 'q1')]
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  previews.push(await queuedRow($, 'q2'))
  // The turn aborts with no reply and the prompt starts the next one: its row draws before the abort lands, and the
  // transcript shows it only after.
  const chat = await queuedRow($, 'd1')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await chat.redraw()
  await chat.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(card)).toBe('╌')
  for (const preview of previews) expect(await ruleOf(preview)).toBe('╌')
})

test('a prompt queued before any reply takes ╭ when the transcript writes its row only after its card draws', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  const clock = mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await queuedRow($, 'q1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q2')
  const chat = await queuedRow($, 'd1')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: true, turnId: 't1', reason: 'aborted' } as any)
  // The card's own scan ran before the row reached the file, and nothing redraws the card before the next tool row.
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await clock.advance(200)
  await chat.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(card)).toBe('╌')
})

test('a prompt delivered between two live calls takes ╭: the call after it starts a run of its own', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', undefined, {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const preview = await queuedRow($, 'q1')
  // The engine hands the prompt to the turn after the call's result: its row draws before the next request goes out.
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  const chat = await queuedRow($, 'd1')
  await chat.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', undefined, {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(preview)).toBe('╌')
})

for (const order of [['d1', 'd2'], ['d2', 'd1']]) {
  test(`of two queued prompts delivered in one batch, the lower chat row takes ╭ when the transcript confirms ${order.join(' then ')}`, async ($, on) => {
    native(on)
    nativePrompt(on)
    on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
    const step = mainSteps($, on)
    const clock = mock.clock(on, { now: 0 })
    let file = JSON.stringify(sentRow) + '\n'
    on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
    on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
    await $.prompt.submit({ text: 'hi' } as any)
    const card = await prompt($, 'hi')
    await card.find({ type: 'Text', text: stamp(0) })
    await step()
    await mountRow($, 'Read', undefined, {}, '/p/a.txt', 'r1')
    await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
    await queuedRow($, 'q1')
    await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
    await queuedRow($, 'q2', 'also')
    // Both chat rows draw before the request that takes them; the transcript holds them only after, one scan apart.
    const first = await queuedRow($, 'd1')
    const second = await queuedRow($, 'd2', 'also')
    const rows: Record<string, any> = { d1: first, d2: second }
    for (const uuid of order) {
      file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid, timestamp: sentRow.timestamp }) + '\n'
      await clock.advance(100)
      await rows[uuid].find({ type: 'Text', text: stamp(0) })
    }
    await step()
    await mountRow($, 'Read', undefined, {}, '/p/b.txt', 'r2')
    expect(await ruleOf(first)).toBe('╌')
    expect(await ruleOf(second)).toBe('╭')
  })
}

// A running turn that prompts queue over; the transcript holds a card only once `confirm` writes it.
const queuedTurn = async ($: any, on: any, pin = false) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  const clock = mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: pin && e.path === '/.claude/claudzilla.json' ? DETAILED : file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  if (pin) await startRows($, on)
  await $.prompt.submit({ text: 'hi' } as any)
  const first = await prompt($, 'hi')
  await step()
  const confirm = async (uuid: string, card: any) => {
    file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'user', uuid, timestamp: sentRow.timestamp }) + '\n'
    await clock.advance(100)
    await card.find({ type: 'Text', text: stamp(0) })
  }
  const queue = async (text: string, preview: string) => { await $.prompt.submit({ text, turnId: 't1' } as any); await queuedRow($, preview, text) }
  return { first, step, confirm, queue }
}

for (const where of ['after a reply', 'under a live group']) {
  test(`a background shell's finish row delivered under a queued prompt joins its card, ${where}`, async ($, on) => {
    const { step, confirm, queue } = await queuedTurn($, on, true)
    const above = await liveBash($, 'b1', 'make build')
    if (where === 'after a reply') { await endBash(above, 'b1', 'make build'); await said($, 'm1') }
    await queue('oke', 'q1')
    // The whole batch draws before its request goes out and before the transcript holds the card.
    const card = await queuedRow($, 'd1')
    const fin = await shellNotice($, undefined, npmTest, DONE)
    await confirm('d1', card)
    await step()
    const below = await liveBash($, 'b2', 'ls docs')
    await endBash(below, 'b2', 'ls docs')
    expect(await textOf(fin, 'n1')).toBe('◼ Finished (1) · Ran (1 command)')
    expect(await ruleOf(card)).toBe('╭')
  })
}

for (const when of ['after', 'before']) {
  test(`of two queued prompts over a finish row, only the lower card takes ╭ when the upper is confirmed ${when} the row draws`, async ($, on) => {
    const { confirm, queue } = await queuedTurn($, on)
    await liveBash($, 'b1', 'make build')
    await queue('oke', 'q1')
    await queue('also', 'q2')
    const upper = await queuedRow($, 'd1')
    const lower = await queuedRow($, 'd2', 'also')
    if (when === 'before') await confirm('d1', upper)
    await shellNotice($, undefined, npmTest, DONE)
    if (when === 'after') await confirm('d1', upper)
    await confirm('d2', lower)
    expect(await Promise.all([upper, lower].map(ruleOf))).toEqual(['╌', '╭'])
  })
}

test("a turn's prompt with no row of its own leaves ╭ to a queued card that a finish row draws under", async ($, on) => {
  const { first, confirm, queue } = await queuedTurn($, on)
  await queue('oke', 'q1')
  const card = await queuedRow($, 'd1')
  await shellNotice($, undefined, npmTest, DONE)
  await confirm('d1', card)
  expect(await Promise.all([first, card].map(ruleOf))).toEqual(['╌', '╭'])
})

test('a request sent while a queued prompt runs its submit hooks leaves ╭ to its chat row, not to a preview', async ($, on) => {
  native(on)
  nativePrompt(on)
  let hooks: Promise<void> | undefined
  on('prompt.submit', async (_$: any, e: any) => { await hooks; return { text: e.text } })
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  let ran!: () => void
  hooks = new Promise(r => { ran = r })
  const submit = $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q1')
  // The engine queues the prompt only once its submit hooks ran: a request sent meanwhile goes without it.
  await step()
  const preview = await queuedRow($, 'q2')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  ran()
  await submit
  await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r3')
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'attachment', attachment: { type: 'queued_command', prompt: 'oke' }, uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await step()
  const chat = await queuedRow($, 'd1')
  await chat.find({ type: 'Text', text: stamp(0) })
  await reply($, 'm2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(chat)).toBe('╭')
  expect(await ruleOf(preview)).toBe('╌')
})

test('a queued prompt delivered before its submit hooks return takes ╭ on its chat row', async ($, on) => {
  native(on)
  nativePrompt(on)
  let hooks: Promise<void> | undefined
  on('prompt.submit', async (_$: any, e: any) => { await hooks; return { text: e.text } })
  const step = mainSteps($, on)
  mock.clock(on, { now: 0 })
  let file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('fs.read', (_: any, e: any) => ({ value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) }))
  await $.prompt.submit({ text: 'hi' } as any)
  const card = await prompt($, 'hi')
  await card.find({ type: 'Text', text: stamp(0) })
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  let ran!: () => void
  hooks = new Promise(r => { ran = r })
  const submit = $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await step()
  // The engine queued the prompt and the next request took it before folio heard its submit return.
  file += JSON.stringify({ parentUuid: sentRow.uuid, type: 'attachment', attachment: { type: 'queued_command', prompt: 'oke' }, uuid: 'd1', timestamp: sentRow.timestamp }) + '\n'
  await step()
  const chat = await queuedRow($, 'd1')
  await chat.find({ type: 'Text', text: stamp(0) })
  ran()
  await submit
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(chat)).toBe('╭')
})

test('two previews drawn before their submits land keep ╌ when a notification is delivered with their prompts', async ($, on) => {
  finished(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const previews = [await queuedRow($, 'w1', 'oke'), await queuedRow($, 'w2', 'also')]
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.prompt.submit({ text: 'also', turnId: 't1' } as any)
  await step()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  await queuedRow($, 'd1', 'oke')
  await queuedRow($, 'd2', 'also')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  for (const preview of previews) expect(await ruleOf(preview)).toBe('╌')
})

test("a prompt queued again with a delivered one's text leaves ╭ to the delivered card", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q1')
  await step()
  const card = await queuedRow($, 'd1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
})

test("a row with a delivered prompt's text drawn after its chat row takes no join", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await queuedRow($, 'q1')
  await queuedRow($, 'q2')
  await step()
  const card = await queuedRow($, 'd1')
  const later = await queuedRow($, 'd2')
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(card)).toBe('╭')
  expect(await ruleOf(later)).toBe('╌')
})

test('a prompt queued during the last reply takes ╭ when it starts the next turn under a new key', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  const step = mainSteps($, on)
  await prompt($, 'hi')
  await step()
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  const view = { columns: 80, rows: 20, isFullscreen: true }
  const mount = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId, props: { text: 'oke', origin: { kind: 'composer' } }, viewport: view })
  await mount('q1')
  await $.turn.complete({ turnId: 't1', reason: 'answer' } as any)
  const next = await mount('q2')
  await step()
  await mountRow($, 'Read', 'y', {}, '/p/b.txt', 'r2')
  expect(await ruleOf(next)).toBe('╭')
})

test('an agent row forks once a row drawn above a waiting queued prompt joins its section', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  const step = mainSteps($, on)
  await step()
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q1', props: { text: 'oke', origin: { kind: 'composer' } }, viewport: VIEW })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await rail(agent, /^├─$/)).toBe(1)
})

test('a prompt queued in one turn opens its own section once the turn completes', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))
  await prompt($, 'hi')
  await $.prompt.submit({ text: 'oke', turnId: 't1' } as any)
  await $.turn.complete({ turnId: 't1', reason: 'answer' } as any)
  const next = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'q2',
    props: { text: 'oke', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(next)).toBe('╭')
})

test('a prompt keeps ─ outside fullscreen', async ($, on) => {
  native(on)
  nativePrompt(on)
  const card = await prompt($, 'hi')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1', { ...VIEW, isFullscreen: false })
  expect(await ruleOf(card)).toBe('╌')
})

test("Claude's text then a tool row gives ╭", async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  await said($, 'a1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
})

test('a reply whose text comes after its tool row takes the join: ╭ and │ on its gap row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const card = await prompt($, 'hi')
  const empty = await said($, 'm1', '')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await ruleOf(card)).toBe('╭')
  await empty.unmount()
  const reply = await said($, 'm1', 'later')
  expect(await ruleOf(card)).toBe('╭')
  await reply.unmount()
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test('a prompt redrawn under a new key after an empty reply still takes the late reply join: ╭', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const step = mainSteps($, on)
  const mountPrompt = (requestId: string) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId,
    props: { text: 'go', origin: { kind: 'composer' } }, viewport: VIEW })
  await mountPrompt('p0')
  await $.prompt.submit({ text: 'go' } as any)
  await step()
  const empty = await said($, 'm1', '')
  const card = await mountPrompt('p1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await empty.unmount()
  await said($, 'm1', 'later')
  expect(await ruleOf(card)).toBe('╭')
})

test('a reply whose text lands after the tool row below it draws │ on its gap row', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await prompt($, 'hi')
  await mountRow($, 'Write', 'x', {}, '/p/a.txt', 'r1')
  const empty = await said($, 'm1', '')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await empty.unmount()
  expect((await railBox(await onScreenReply($, 'm1')))?.top).toBe(0)
})

test("a group of margin's hidden intent and one failed call folds with the denial's reason", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const denied = 'Permission to use Bash has been denied because Claude Code is running in don\'t ask mode.\nIMPORTANT: stop.'
  const ui = await group($, [call('i1', 'mcp__margin__intent', {}, { output: 'ok' }), call('b1', 'Bash', { command: 'cat x' }, { isErrored: true, output: denied })])
  expect(await textOf(ui, `fold:g${groups}`)).toBe('◼ Ran (1 command) · 1 failed')
  await click(ui, `fold:g${groups}`)
  expect(await ui.find({ type: 'Text', text: "    Permission to use Bash has been denied because Claude Code is running in don't ask mode." })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '    … +1 lines' })).toBeDefined()
})

test("a failed call drawn on its own, then regrouped with margin's hidden intent, keeps its fold", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const denied = 'Permission to use Bash has been denied because Claude Code is running in don\'t ask mode.\nIMPORTANT: stop.'
  const b1 = call('b1', 'Bash', { command: 'cat x' }, { isErrored: true, output: denied })
  await useRow($, b1)
  const ui = await group($, [call('i1', 'mcp__margin__intent', {}, { output: 'ok' }), b1])
  expect(await textOf(ui, `fold:g${groups}`)).toBe('◼ Ran (1 command) · 1 failed')
})

test('a group with one failed call among others still folds with its count', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: 'false' }, { isErrored: true, output: { stderr: 'x' } })]))
    .toBe('◼ Read (1 file) · Ran (1 command) · 1 failed')
})

test('a failed row keeps `failed` on screen under a long command, and wraps a long error to 3 rows', async ($, on) => {
  native(on)
  const command = `npm run build -- --filter ${'x'.repeat(120)}`
  const ui = await mountRow($, 'Bash', { stderr: 'y '.repeat(400) }, { input: { command }, isErrored: true }, '', 'b1', { ...VIEW, isFullscreen: false })
  const title = (await ui.find({ type: 'Text', text: /^● Bash/ }))?.text ?? ''
  expect(title.endsWith('…)  failed')).toBe(true)
  expect(title.length).toBeLessThanOrEqual(78)
  const rows = (await ui.findAll({ type: 'Text' })).filter((t: any) => t.props?.color === 'error' && !['●', 'failed'].includes(t.text)).map((t: any) => t.text)
  expect(rows.length).toBe(4)
  expect(rows.slice(0, 3).every((r: string) => r.length <= 74)).toBe(true)
  expect(rows[3]).toMatch(/^… \+\d+ lines$/)
})

test('a denial that names the command shows only its reason', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Bash', 'Permission to use Bash with command rm x has been denied.\nIMPORTANT: stop.', { input: { command: 'rm x' }, isErrored: true }, '', 'b1', { ...VIEW, isFullscreen: false })
  expect(await ui.find({ type: 'Text', text: 'Permission to use Bash with command rm x has been denied.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '… +1 lines' })).toBeDefined()
})

test('a wrapped refusal keeps the native row', async ($, on) => {
  native(on)
  expect(await drawn($, 'Edit', "<tool_use_error>The user doesn't want to proceed with this tool use.</tool_use_error>", { isErrored: true })).toBe('native')
})

test('splitAsk cuts at the last ask heading', () => {
  expect(splitAsk("a\n\n## User's ask\n\nb\n\n## User's ask\n\nc")).toEqual({ note: "a\n\n## User's ask\n\nb", ask: 'c' })
})
test('splitAsk without a heading keeps the whole text as the note', () => {
  expect(splitAsk('# Handoff from s0\nnote')).toEqual({ note: '# Handoff from s0\nnote', ask: '' })
})
test('foldLines leaves 12 lines whole', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `l${i}`)
  expect(foldLines(lines, 10)).toEqual({ shown: lines, hidden: 0 })
})
test('foldLines keeps 10 of 13 and counts 3 hidden', () => {
  const lines = Array.from({ length: 13 }, (_, i) => `l${i}`)
  expect(foldLines(lines, 10)).toEqual({ shown: lines.slice(0, 10), hidden: 3 })
})

const SAMPLE = `@@ -40,4 +40,4 @@ function check(token)
 const exp = token.exp
-if (now < exp) {
+if (now <= exp) {
   return true
 }
@@ -12,3 +12,4 @@ const defaults = {
   timeout: 5,
-  retries: 1,
+  retries: 3,
+  backoff: 'exponential',
   // keep the default
@@ -20,1 +21,1 @@ ## Test
-Run the fast tests first, then lint.
+Run the full suite first, then lint.
@@ -88,2 +89,4 @@
 ## Install
+Run \`./install.sh\` from the clone root.
+It links \`~/.claude\` into the clone.
@@ -3,1 +3,1 @@ # Title
-A plugin that draws tables in the chat.
+Folio redraws chat rows: tables, code cards, folds and diffs.`
const fence = (body: string) => '```diff\n' + body + '\n```'
const mountDiff = ($: any, requestId: string, text: string, columns: number) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20 } })
const count = async (ui: any, { text, ...props }: { text?: string; [k: string]: unknown }) =>
  (await ui.findAll({ type: 'Text' })).filter((x: any) => (text === undefined || x.text === text) && Object.entries(props).every(([k, v]) => x.props[k] === v)).length

test('a diff fence at 140 columns draws 4 pairs and 1 one-sided card', async ($, on) => {
  const ui = await mountDiff($, 'd1', fence(SAMPLE), 140)
  expect(await count(ui, { text: 'Before', bold: true })).toBe(4)
  expect(await count(ui, { text: 'After', bold: true })).toBe(5)
  expect(await count(ui, { text: ' → ' })).toBe(4)
  expect(await count(ui, { backgroundColor: 'diffRemovedWord' })).toBe(4)
  expect(await count(ui, { backgroundColor: 'diffAddedWord' })).toBe(7)
  expect(await count(ui, { color: '#808286' })).toBe(4)
  expect(await count(ui, { color: 'promptBorder' })).toBeGreaterThan(0)
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.marginTop === 1)).toHaveLength(5)
})
const copyKeys = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key).filter((k: string) => k.startsWith('copy:'))
test('each diff card has its own Copy, hidden until hover, that copies its side', async ($, on) => {
  const w = fenced(on)
  const ui = await mountDiff($, 'd2', fence(SAMPLE), 140)
  const sides = ['0:l', '0:r', '1:l', '1:r', '2:l', '2:r', '3:r', '4:l', '4:r']
  expect(await copyKeys(ui)).toEqual(sides.map(s => `copy:d2:0:${s}`))
  // The test tree carries no hover props, so the reveal on hover is checked live.
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none' && b.children.some((c: any) => c.type === 'Button'))).toHaveLength(9)
  for (const s of ['0:l', '0:r', '3:r']) await ui.press({ key: `copy:d2:0:${s}` })
  expect(w.copied).toEqual([
    'const exp = token.exp\nif (now < exp) {\n  return true\n}',
    'const exp = token.exp\nif (now <= exp) {\n  return true\n}',
    '## Install\nRun `./install.sh` from the clone root.\nIt links `~/.claude` into the clone.',
  ])
})
test('at 80 columns each stacked card copies its own side', async ($, on) => {
  const w = fenced(on)
  const ui = await mountDiff($, 'd8', fence(SAMPLE), 80)
  const sides = ['0:l', '0:r', '1:l', '1:r', '2:l', '2:r', '3:r', '4:l', '4:r']
  expect(await copyKeys(ui)).toEqual(sides.map(s => `copy:d8:0:${s}`))
  await ui.press({ key: 'copy:d8:0:0:l' })
  expect(w.copied).toEqual(['const exp = token.exp\nif (now < exp) {\n  return true\n}'])
})
test('a tab draws as 2 spaces, and Copy keeps the tab', async ($, on) => {
  const w = fenced(on)
  const ui = await mountDiff($, 'd11', fence('-\tfoo()\n+\tbar()'), 140)
  expect((await ui.findAll({ type: 'Text' })).some((x: any) => x.text.includes('\t'))).toBe(false)
  expect((await ui.findAll({ type: 'Text' })).some((x: any) => x.text.startsWith('  bar()'))).toBe(true)
  await ui.press({ key: 'copy:d11:0:0:r' })
  expect(w.copied).toEqual(['\tbar()'])
})
test('a diff card ends its top edge with no gap', async ($, on) => {
  const ui = await mountDiff($, 'd9', fence(SAMPLE), 140)
  expect(await count(ui, { text: ' ─╮' })).toBe(0)
  expect(await count(ui, { text: '─╮' })).toBe(9)
})
test('diff card lines take the default colour, as reply text does', async ($, on) => {
  const ui = await mountDiff($, 'd10', fence(SAMPLE), 140)
  expect(await count(ui, { wrap: 'truncate-end', color: 'text' })).toBe(0)
})
test('at 80 columns a hunk draws Before above After, joined by a down arrow', async ($, on) => {
  const ui = await mountDiff($, 'd3', fence(SAMPLE), 80)
  expect(await count(ui, { text: 'Before', bold: true })).toBe(4)
  expect(await count(ui, { text: 'After', bold: true })).toBe(5)
  expect(await count(ui, { text: '↓', color: 'promptBorder' })).toBe(4)
  expect(await count(ui, { text: ' → ' })).toBe(0)
  expect(await count(ui, { text: '- ' })).toBe(0)
  expect(await count(ui, { backgroundColor: 'diffRemovedWord' })).toBe(4)
  expect(await count(ui, { backgroundColor: 'diffAddedWord' })).toBe(7)
  expect(await count(ui, { text: '## Test', color: '#808286' })).toBe(1)
})
test('a box-drawing line too wide for its side card stacks the hunk', async ($, on) => {
  const art = (n: number) => '└' + '─'.repeat(n - 2) + '┘'
  const ui = await mountDiff($, 'd14', fence(`-${art(69)}\n+${art(70)}`), 108)
  expect(await count(ui, { text: '↓', color: 'promptBorder' })).toBe(1)
  expect(await count(ui, { text: ' → ' })).toBe(0)
  expect(await diffRowsOf(ui, '─')).toHaveLength(2)
})
test('a headerless fence draws one pair', async ($, on) => {
  const ui = await mountDiff($, 'd4', fence('-  timeout: 5\n+  timeout: 10\n   retries: 3'), 140)
  expect(await count(ui, { text: 'Before', bold: true })).toBe(1)
  expect(await count(ui, { text: 'After', bold: true })).toBe(1)
  expect(await count(ui, { text: ' → ' })).toBe(1)
})
test('a diff fence with a quote line keeps the code card', async ($, on) => {
  fenced(on)
  const ui = await mountDiff($, 'd5', fence('> note\n-a\n+b'), 140)
  expect(await count(ui, { text: 'Before' })).toBe(0)
  expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key)).toContain('copy:d5:0')
})
test('a diff fence followed by text gives the text no bullet', async ($, on) => {
  const firsts: boolean[] = []
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => { firsts.push(e.props.isFirstOfReply); return { type: 'Text' as const, children: [e.props.text] } })
  await mountDiff($, 'd6', fence('-a\n+b') + '\n\nafter', 140)
  expect(firsts).toEqual([false])
})
const LONG = Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ')
const diffRowsOf = async (ui: any, word: string) =>
  (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.wrap === 'truncate-end' && x.text.includes(word)).map((x: any) => x.text as string)
test('a line wider than its card wraps, the shading follows it, and the other side pads to its height', async ($, on) => {
  const ui = await mountDiff($, 'd7', fence('-' + LONG + '\n+y'), 140)
  const rows = await diffRowsOf(ui, 'w')
  // 140 columns leave 62 cells inside the Before card.
  expect(rows).toHaveLength(3)
  expect(rows.every(r => r.length <= 62)).toBe(true)
  expect(rows.join('')).toBe(LONG)
  expect(await count(ui, { backgroundColor: 'diffRemovedWord' })).toBe(3)
  // The space a row breaks at stays plain, so shading never ends in a blank cell.
  expect((await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.backgroundColor && x.text.endsWith(' '))).toHaveLength(0)
  expect(await count(ui, { text: ' → ' })).toBe(1)
  expect(await count(ui, { text: '│ ' })).toBe(6)
})
test('a stacked line wraps inside its full-width card', async ($, on) => {
  const ui = await mountDiff($, 'd12', fence('-' + LONG + '\n+y'), 80)
  const rows = await diffRowsOf(ui, 'w')
  // 80 columns leave 72 cells inside a stacked card.
  expect(rows).toHaveLength(3)
  expect(rows.every(r => r.length <= 72)).toBe(true)
  expect(rows.join('')).toBe(LONG)
})
test('a pair draws one arrow, on its middle row', async ($, on) => {
  const ui = await mountDiff($, 'd13', fence(' keep1\n-old1\n+new1\n keep2\n-old2\n+new2\n keep3'), 140)
  expect(await count(ui, { text: ' → ' })).toBe(1)
  // keep2 is row 2 of 5 and no changed line, so a per-line arrow would miss it.
  const arrowRows = (await ui.findAll({ type: 'Box' })).filter((b: any) => b.text.includes(' → ') && b.text.includes('│'))
  expect(arrowRows.length).toBeGreaterThan(0)
  expect(arrowRows.every((b: any) => b.text.includes('keep2'))).toBe(true)
})

test("the turn line closes the reply rail, with the transcript's done time", async ($, on) => {
  engineTurn(on)
  const at = Date.parse('2026-12-12T19:48:37Z')
  transcript(on, '/t/s.jsonl', [{ type: 'system', subtype: 'turn_duration', uuid: 't1', timestamp: new Date(at).toISOString(), durationMs: 89000 }])
  const ui = await mountTurn($, 't1', {})
  const turn = (await ui.find({ type: 'Text', text: `✻ Crunched for 1m 29s · done ${doneAt(at)} ` }))?.props
  expect(turn?.color).toBe(DEFAULTS.shared.muted)
  expect(await ui.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'engine line' })).toBeUndefined()
})

test('a waiting turn line ends the rail and counts what it waits on', async ($, on) => {
  engineTurn(on)
  const agents = [{ id: 'a1', agentType: 'general-purpose' }, { id: 'a2', agentType: 'taster' }]
  const ui = await mountTurn($, 'q1', { waitingFor: { agents, workflows: 1 } })
  expect(await ui.find({ type: 'Text', text: 'engine line' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: '╰┄' }))?.props.color).toBe('promptBorder')
  expect((await ui.find({ type: 'Text', text: '◌' }))?.props.color).toBe('claude')
  for (const n of ['2', '1']) {
    const count = await ui.find({ type: 'Text', text: n })
    expect([count?.props.color, count?.props.bold]).toEqual(['claude', true])
  }
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.text.startsWith('╰┄◌ Waiting on 2 agents + 1 workflow ┄'))).toBe(true)
  const one = await mountTurn($, 'q2', { waitingFor: { agents: [agents[0]], workflows: 0 } })
  expect((await one.findAll({ type: 'Box' })).some((b: any) => b.text.startsWith('╰┄◌ Waiting on 1 agent ┄'))).toBe(true)
  const flow = await mountTurn($, 'q3', { waitingFor: { agents: [], workflows: 1 } })
  expect((await flow.findAll({ type: 'Box' })).some((b: any) => b.text.startsWith('╰┄◌ Waiting on 1 workflow ┄'))).toBe(true)
})

test("ctrl+o, windowed and empty waiting turn lines stay the engine's", async ($, on) => {
  engineTurn(on)
  const cases = [[{ waitingFor: { agents: [], workflows: 0 } }, VIEW], [{ isExpanded: true }, VIEW], [{}, { columns: 80, rows: 20 }]] as const
  for (const [i, [props, viewport]] of cases.entries()) {
    const ui = await mountTurn($, `w${i}`, props, viewport)
    expect(await ui.find({ type: 'Text', text: 'engine line' })).toBeDefined()
  }
})

test("the turn line's Copy shows on hover and copies the turn's last reply", async ($, on) => {
  engineTurn(on)
  const copied: string[] = []
  const clock = mock.clock(on, { now: 0 })
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  transcript(on, '/t/copy.jsonl', [
    { type: 'assistant', uuid: 'r1', message: { content: [{ type: 'text', text: 'final **md**' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: 'c1', timestamp: '1970-01-01T00:00:00.000Z', durationMs: 3000 },
  ])
  const ui = await mountTurn($, 'c1', {})
  expect((await ui.find({ key: 'copy:turn:c1' }))?.text).toBe('⧉ Copy')
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none').map((b: any) => b.children.find((c: any) => c.type === 'Button')?.props.key)).toContain('copy:turn:c1')
  await ui.press({ key: 'copy:turn:c1' })
  expect(copied).toEqual(['final **md**'])
  await ui.redraw()
  expect((await ui.find({ key: 'copy:turn:c1' }))?.text).toBe('✓ Copied')
  await clock.advance(2000)
  await ui.redraw()
  expect((await ui.find({ key: 'copy:turn:c1' }))?.text).toBe('⧉ Copy')
})

// A turn whose agent was launched in the background, so its finish row may draw after the turn line.
const turnThenAgent = async ($: any, on: any, props: object = {}, out: { clock?: any } = {}) => {
  engineTurn(on)
  const clock = mock.clock(on, { now: 0 })
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const turn = await mountTurn($, 't1', props)
  // The line counts as the last one a timer tick after its draw.
  await clock.advance(1)
  out.clock = clock
  return turn
}
const finish = ($: any) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
  props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })

test('a finish row right below the turn line forks its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('a finish row below a prompt cancelled with Esc still forks the turn line above it', async ($, on) => {
  const turn = await turnThenAgent($, on)
  // Esc takes the prompt's row off the screen and tells folio nothing.
  await head($, 'p1')
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('a finish row below a live prompt with no rows yet leaves the turn line above it closed', async ($, on) => {
  const step = mainSteps($, on)
  const turn = await turnThenAgent($, on)
  await head($, 'p1')
  await step()
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

// The band hears a switch of transcript only after the new view's first rows are placed, as measured live.
// The engine draws one band, so a test unmounts the old one before the switch: a redraw would replay its view.
const band = ($: any, id: string, view: object) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AbovePrompt', requestId: id, props: { view } as any, viewport: VIEW })

test("an agent's rows, the first placed before its view is known, leave the turn line's fork to the finish row", async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const out: { clock?: any } = {}
  const turn = await turnThenAgent($, on, {}, out)
  await mountRow($, 'Edit', patch('+b'), {}, '/p/agent.txt', 'e1')
  const v1 = await band($, 'v1', { agentId: 'x1' })
  await mountRow($, 'Edit', patch('+c'), {}, '/p/agent.txt', 'e2')
  // Its view's later rows are placed long before the switch back.
  await out.clock.advance(1000)
  await v1.unmount()
  await band($, 'v2', {})
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('a finish row placed back in the main view before the band knows it still forks the turn line', async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on)
  const v1 = await band($, 'v1', { agentId: 'x1' })
  await finish($)
  await breakRow($, 'Placed', breakRows[1][2], 'p1')
  await v1.unmount()
  await band($, 'v2', {})
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test("a reply placed back in the main view before the band knows it keeps the turn line's corner", async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on)
  const v1 = await band($, 'v1', { agentId: 'x1' })
  await said($, 'm2')
  await finish($)
  await v1.unmount()
  await band($, 'v2', {})
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test("an agent's finish row placed before its view is known takes back the fork it made", async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on)
  await finish($)
  await band($, 'v1', { agentId: 'x1' })
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test('a waiting turn line forks over its finish row and keeps the fork when it turns final', async ($, on) => {
  const waiting = await turnThenAgent($, on, { waitingFor: { agents: [{ id: 'x1', agentType: 'general-purpose', tool_use_id: 'a1' }], workflows: 0 } })
  expect(await waiting.find({ type: 'Text', text: '╰┄' })).toBeDefined()
  await finish($)
  await waiting.redraw()
  expect(await waiting.find({ type: 'Text', text: '├┄' })).toBeDefined()
  // The engine reads `waitingFor` when the row mounts, so the final form comes with a remount.
  await waiting.unmount()
  const final = await mountTurn($, 't1', {})
  expect(await final.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('after a reload, rows drawn in the same pass as the turn line leave its corner alone', async ($, on) => {
  engineTurn(on)
  finished(on)
  const clock = mock.clock(on, { now: 0 })
  // The transcript read takes a round trip, as in the engine: the turn line's own draw comes back first.
  on('session.messages', (async () => { await new Promise(r => setTimeout(r, 20)); return { value: [{ role: 'user', text: 'hi' }] } }) as any)
  const [, turn] = await Promise.all([mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1'), mountTurn($, 't1', {})])
  await clock.advance(1)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
  // The pass may have drawn rows below the line too, so a later row does not fork it either.
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test('a Monitor event right below the turn line forks its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  await monitorEvent($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test("an agent's rows drawn before its view is known leave the turn line's fork to a Monitor event", async ($, on) => {
  const out: { clock?: any } = {}
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  const turn = await turnThenAgent($, on, {}, out)
  await mountRow($, 'Edit', patch('+b'), {}, '/p/agent.txt', 'e1')
  const view = await band($, 'v1', { agentId: 'x1' })
  await out.clock.advance(1000)
  await view.unmount()
  await band($, 'v2', {})
  await monitorEvent($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '├─ ' })).toBeDefined()
})

test('an old tool row first drawn after the turn line, as on a scroll up, keeps its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r9')
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

test('a reply between the turn line and a finish row keeps its corner', async ($, on) => {
  const turn = await turnThenAgent($, on)
  await said($, 'm2')
  await finish($)
  await turn.redraw()
  expect(await turn.find({ type: 'Text', text: '╰─ ' })).toBeDefined()
})

const LEDGER = 'Error: ledger: /p/a.txt was edited by another session 26 min ago, maybe still in progress. That session has been told and replies only if it is still changing the file. Re-read the file and run git diff on it.'
const LEDGER_REASON = 'ledger: /p/a.txt was edited by another session 26 min ago, maybe still in progress.'
const STEWARD = 'PreToolUse:Bash hook error: steward: Third search this turn with no Agent call. Delegate the lookup.'
const textsOf = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((x: any) => x.text)

test('a lone failed Edit folds with its failure, hides its block, and shows its reason when open', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'Edit', LEDGER, { isErrored: true }, '/p/a.txt', 'e1')
  expect(await textOf(ui, 'fold:e1')).toBe('◼ Edited (1 file) · 1 failed')
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: 'fold:e1' }))?.props.color).toBe('error')
  expect(await block($, 'Edit', LEDGER, { isErrored: true }, 'e2')).toBeUndefined()
  await click(ui, 'fold:e1')
  const texts = await textsOf(ui)
  expect(texts).toContain('  └ Edit (a.txt)  failed')
  expect(texts).toContain(`    ${LEDGER_REASON}`)
  expect(texts).toContain('    … +1 lines')
})

test('a lone hook-blocked Bash folds with its failure and opens to the hook reason alone', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'Bash', STEWARD, { isErrored: true, input: { command: 'grep x' } }, '', 'b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · 1 failed')
  await click(ui, 'fold:b1')
  const texts = await textsOf(ui)
  expect(texts).toContain('    steward: Third search this turn with no Agent call.')
  expect(texts.some((t: string) => t.includes('hook error'))).toBe(false)
})

test('a failed Edit between two Reads stays in the one fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Edit', LEDGER, { isErrored: true }, '/p/c.txt', 'e1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files) · Edited (1 file) · 1 failed')
})

test('a Bash write that then fails folds with its counts, and its block draws nothing', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, call('b1', 'Bash', { command }, { isErrored: true, output: { stdout: '', stderr: 'boom' } }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stderr: 'boom', bashEditDiff: { files: [] } }, isErrored: true }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  expect(await textsOf(ui)).toContain('    boom')
})

test('off the fullscreen layout a lone failed Read still draws its failed row', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Read', 'Error: nope', { isErrored: true }, '/p/a.txt', 'r1', { columns: 80, rows: 20, isFullscreen: false })
  expect((await ui.find({ type: 'Text', text: /failed$/ }))?.text).toBe('● Read (a.txt)  failed')
})
