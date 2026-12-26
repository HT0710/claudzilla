// Tool, edit, group and agent rows, plus the prompt and handoff cards.
import { expect, mock, test } from 'claude-code/testing'

import { cells, stamp } from '../hooks/prompt'
import { agentLabel, cutPath, durationText, writeTargets } from '../hooks/register'
import {
  DETAILED_FILE, DONE, GAP, OWN, VIEW, agentDone, bash, bashFs, block, breakRow, breakRows, call, click, colored,
  configured, drawn, endBash, engineTurn, finishRow, finished, group, groupOf, groups, head, launched, leafText, litLabels,
  liveBash, mainSteps, mountGroup, mountRow, mountTurn, native, nativePrompt, npmTest, off, patch, prompt, rail, reads, said,
  sentRow, setRows, shellNotice, start, startRows, textOf, transcript, treeOf, twoReads, useRow,
  sxSettle,
} from './folio-helpers'

const created = (content: string) => ({ type: 'create', filePath: '/p/b.txt', content, structuredPatch: [] })

for (const [name, tool, output, want] of [
  ['an edit', 'Edit', patch(' a', '-b', '-c', '+d'), '◼ Edited (1 file)  +1 −2'],
  ['hunks added together', 'Edit', { structuredPatch: [{ lines: ['+a'] }, { lines: ['+b', '-c'] }] }, '◼ Edited (1 file)  +2 −1'],
  ['only added lines', 'Edit', patch(' a', '+b'), '◼ Edited (1 file)  +1'],
  ['only removed lines', 'Edit', patch(' a', '-b'), '◼ Edited (1 file)  −1'],
  ['an overwrite', 'Write', patch('-a', '+b'), '◼ Wrote (1 file)  +1 −1'],
  ['a new file', 'Write', created('a\nb\nc\n'), '◼ Wrote (1 file)  +3'],
  ['a new file with no last newline', 'Write', created('a\nb'), '◼ Wrote (1 file)  +2'],
  ['an empty new file', 'Write', created(''), '◼ Wrote (1 file)'],
] as const) {
  test(`${name} draws its counts on the row`, async ($, on) => {
    const seen = native(on)
    await setRows($, on, 'detailed')
    expect(await drawn($, tool, output)).toBe(want)
    expect(seen.calls).toBeGreaterThan(0)
  })
}

test('the whole fold row lights under the pointer, and goes dark again', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await ui.resize({ columns: 60, rows: 1, in: 'fold:e1' })
  const back = async () => (await ui.find({ type: 'Box', in: 'fold:e1' }))?.props.backgroundColor
  expect(await back()).toBeUndefined()
  await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'fold:e1' })
  expect(await back()).toBe('#0f1c28')
  expect((await ui.find({ type: 'Text', text: /^Edited$/, in: 'fold:e1' }))?.props.color).toBeUndefined()
  await ui.pointer({ type: 'leave', x: 0, y: 0, in: 'fold:e1' })
  expect(await back()).toBeUndefined()
})

test('the fold row takes the full width, so a press anywhere on it counts', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect((await ui.find({ type: 'Client' }))?.props.width).toBe('100%')
})

test('a run of edits folds into its first row, with one blank line above it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  const third = await mountRow($, 'Edit', patch('-d'), {}, '/p/a.txt', 'e3')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2 −2')
  expect((await first.find({ type: 'Box' }))?.props.marginTop).toBe(1)
  expect(await textOf(second, 'e2')).toBeUndefined()
  expect(await textOf(third, 'e3')).toBeUndefined()
})

test('one file edited twice reads as one file', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/a.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (1 file)  +2')
})

test('a tool group between two edits joins their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  const grp = await mountGroup($, 'c1', reads('c2', 'c3'))
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Read (2 files)  +2')
  expect(await textOf(grp, 'c1')).toBeUndefined()
  expect(await grp.find({ type: 'Box' })).toBeDefined()
  expect(await textOf(second, 'e2')).toBeUndefined()
})

test('a group that comes first owns the fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const grp = await mountGroup($, 'c1', reads('c2', 'c3'))
  const edit = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect(await textOf(grp, 'c1')).toBe('◼ Read (2 files) · Edited (1 file)  +1')
  expect(await textOf(edit, 'e1')).toBeUndefined()
})

test('a live Edit in a mixed run draws inside the fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const edit = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/a.txt', 'e1')
  await mountRow($, 'Read', undefined, { isRunning: true }, '/p/b.txt', 'r1')
  expect(await textOf(edit, 'e1')).toBe('◼ Editing (1 file) · Reading (1 file)')
})

test('an errored Edit joins the run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r1')
  const cut = await mountRow($, 'Edit', 'Error: no.', { isErrored: true }, '/p/c.txt', 'e3')
  const after = await mountRow($, 'Read', 'x', {}, '/p/d.txt', 'r2')
  expect(await textOf(cut, 'e3')).toBeUndefined()
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Read (2 files) · 1 failed  +1')
  expect(await textOf(after, 'r2')).toBeUndefined()
})

test('a refused Edit cuts the run and keeps its native row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const refused = await mountRow($, 'Edit', "<tool_use_error>The user doesn't want to proceed with this tool use.</tool_use_error>", { isErrored: true }, '/p/b.txt', 'e1')
  const after = await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await nativeText(refused)).toBe('native')
  expect(await textOf(after, 'r2')).toBe('◼ Read (1 file)')
})

test('two old Reads fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
  expect(await textOf(second, 'r2')).toBeUndefined()
})

test('an empty assistant message between two Reads keeps them in one fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1', props: { text: '' }, viewport: VIEW })
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
  expect(await textOf(second, 'r2')).toBeUndefined()
})

// A message first drawn empty, as while it streams; its text comes with a later redraw.
const lateText = ($: any) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'a1', props: { text: '' }, viewport: VIEW })

test('a message whose text comes after the row below it keeps that row and the next in one fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const msg = await lateText($)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await msg.redraw({ text: 'late' })
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
  expect(await textOf(second, 'r2')).toBeUndefined()
})

test('a row drawn under a message whose text comes late leaves the fold above that message', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await msg.redraw({ text: 'late' })
  const third = await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r3')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(second, 'r2')).toBe('◼ Read (2 files)')
  expect(await textOf(third, 'r3')).toBeUndefined()
})

test('a group drawn under a message whose text comes late draws its own fold on the rail', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  await head($, 'h1')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  const group = await mountGroup($, 'g1', [call('c2', 'Read', { file_path: '/p/b.txt' }), call('c3', 'Read', { file_path: '/p/c.txt' })])
  await msg.redraw({ text: 'late' })
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(group, 'g1')).toBe('◼ Read (2 files)')
  expect(await rail(group, OWN)).toBe(1)
})

test('a call a re-keyed group gains under a message whose text comes late leaves the fold above it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  const group = await mountGroup($, 'g1', [call('r2', 'Read', { file_path: '/p/b.txt' }), call('r3', 'Read', { file_path: '/p/c.txt' })])
  await msg.redraw({ text: 'late' })
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(group, 'g1')).toBe('◼ Read (2 files)')
})

test('rows under a message whose text comes late leave the fold above it past an unfolded row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const msg = await lateText($)
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await mountRow($, 'TodoWrite', 'x', {}, '/p/t.txt', 't1')
  await mountRow($, 'Read', 'x', {}, '/p/c.txt', 'r3')
  await msg.redraw({ text: 'late' })
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  expect(await textOf(second, 'r2')).toBe('◼ Read (1 file)')
})

test('a lone row is a fold already, and a second member joins it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file)')
  await mountRow($, 'Grep', 'x', {}, '/p/a.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file) · Searched (1 pattern)')
})

test('a finished member redraws the fold it sits in', async ($, on) => {
  native(on)
  blinks(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', undefined, { isRunning: true }, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Grep', undefined, { isRunning: true }, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Reading (1 file) · Searching (1 pattern)')
  await second.redraw({ tool_use_id: 'r2', tool: 'Grep', input: { file_path: '/p/b.txt' }, output: 'x', isRunning: false, isErrored: false, isInterrupted: false })
  expect(await textOf(first, 'r1')).toBe('◼ Reading (1 file) · Searched (1 pattern)')
})

test('a click on a mixed fold opens a tree that draws an Edit as its file row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r1')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (1 file) · Read (1 file)  +1')
  expect(await treeOf(first)).toEqual(['  ├ Updated (a.txt)  +1', '  └ Read (b.txt)'])
})

test('hideEditDiff false keeps mixed Reads native', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  const second = await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('native')
  expect(await textOf(second, 'r2')).toBe('native')
})

test('a prompt heads a section: the rail runs through the gap under it', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await head($, 'h1')
  const fold = await twoReads($)
  expect(await rail(fold, OWN)).toBe(1)
  expect(await rail(fold, GAP)).toBe(1)
})
// The card's bottom edge row, found by the Copy it holds.
const edgeOf = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) =>
  b.children.some((c: any) => c.type === 'Box' && c.children.some((x: any) => x.type === 'Button' && x.props.key === 'copy:p1')))
// The card sits right of a margin, so the blank cells left of it are outside its hover scope.
const cardPad = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) => b.props.marginLeft !== undefined)?.props.marginLeft
const width = (s: string) => [...s].reduce((n, c) => n + (/[\u1100-\uffff]/.test(c) && c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)

for (const columns of [62, 80]) {
  test(`a prompt draws as a card at the right edge (${columns} cols)`, async ($, on) => {
    native(on)
    nativePrompt(on)
    const ui = await prompt($, 'hello there '.repeat(12), columns)
    const lines = await colored(ui, '#e0a878')
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(width(l.text) + 4).toBeLessThanOrEqual(Math.floor(0.8 * columns))
    const pad = await cardPad(ui)
    expect((await ui.find({ type: 'Text', text: /^╌+$/ }))?.text).toBe('╌'.repeat(pad))
    expect(await ui.find({ type: 'Text', text: /^┴─+$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '─╯' })).toBeDefined()
  })
}

test('a long prompt shows in full', async ($, on) => {
  native(on)
  nativePrompt(on)
  const words = Array.from({ length: 80 }, (_, i) => `w${i}`)
  const ui = await prompt($, words.join(' '))
  const got = (await colored(ui, '#e0a878')).map((t: any) => t.text).join(' ').split(/\s+/).filter(Boolean)
  expect(got).toEqual(words)
})

test('CJK and tab lines keep the border aligned', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, '日本語のテキスト\n\tindented\nplain')
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text).toBe('╭' + '─'.repeat(18) + '╮')
  expect((await colored(ui, '#e0a878')).map((t: any) => t.text)).toEqual(['日本語のテキスト', ' indented', 'plain'])
  expect((await ui.find({ type: 'Text', text: /^╌+$/ }))?.text).toBe('╌'.repeat(60))
  expect(await ui.find({ type: 'Text', text: '─╯' })).toBeDefined()
  expect((await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.flexDirection === 'row')).toHaveLength(3)
  expect(await cardPad(ui)).toBe(60)
})

test('a prompt card keeps Copy hidden in its bottom edge until hover, and copies the prompt without paste tags', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  const copied: string[] = []
  on('ui.copy', (_: any, e: any) => { copied.push(e.text); return { value: { isCopied: true } } })
  const ui = await prompt($, 'look:\n<pasted_content id="a1">\n\tone\n</pasted_content id="a1">')
  // The test tree carries no hover props, so the reveal on hover is checked live.
  const hidden = async () => (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.display === 'none').map((b: any) => b.children.find((c: any) => c.type === 'Button')?.props.key)
  expect(await hidden()).toEqual(['copy:p1'])
  // In the edge row, not over it: a row drawn over the edge leaves Copy's cells on screen once it hides.
  expect((await edgeOf(ui)).children.map((c: any) => c.type)).toEqual(['Box', 'Text'])
  await ui.press({ key: 'copy:p1' })
  expect(copied).toEqual(['look:\n\tone'])
  await ui.redraw()
  expect(await hidden()).toEqual([])
  expect((await ui.find({ key: 'copy:p1' }))?.text).toBe('✓ Copied')
})

// The edge left of Copy, which clips from its right end while Copy shows.
const clipOf = async (ui: any) => (await ui.findAll({ type: 'Box' })).find((b: any) =>
  b.children.some((c: any) => c.type === 'Box' && c.children.some((t: any) => t.type === 'Text' && /^┴/.test(t.children.join('')))))

test('a card too narrow for Copy still keeps it right before ─╯, over its own clipped ┴', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'go')
  const edge = await edgeOf(ui)
  expect(edge.children.map((c: any) => c.type)).toEqual(['Box', 'Text'])
  expect(edge.children[1].children.join('')).toBe('─╯')
  const clip = await clipOf(ui)
  expect(clip.props).toMatchObject({ overflow: 'hidden' })
  expect(clip.children.map((c: any) => [c.props.flexShrink, c.children[0].children.join('')])).toEqual([[0, '╌'.repeat(74)], [0, '┴───']])
})

// The test tree has no layout: a growing edge with no width asks for the whole row, so the ╌ run left of it shrinks and wraps.
test('a wide card grows its bottom edge from one cell, so the ╌ run keeps its width', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'a prompt wide enough for Copy')
  expect((await clipOf(ui)).props).toMatchObject({ width: 1, flexGrow: 1 })
})
for (const columns of [62, 80]) {
  test(`the card shows the time under its rule (${columns} cols)`, async ($, on) => {
    native(on)
    nativePrompt(on)
    mock.clock(on, { now: 0 })
    transcript(on, '/t/s.jsonl', [sentRow])
    const ui = await prompt($, 'hi', columns)
    const time = stamp(0)
    await ui.find({ type: 'Text', text: time })
    const row = (await ui.findAll({ type: 'Box' })).find((b: any) => b.text.includes(time) && b.children.length === 1 && b.props.paddingLeft !== undefined)
    expect(row?.props.paddingLeft).toBe(columns - 1 - cells(time))
  })
}

test('a handoff from primer draws as a card labelled handoff', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow])
  const ui = await prompt($, '# Handoff from s0', 80, { origin: { kind: 'plugin', name: 'primer', asUser: true } })
  const tag = `handoff · ${stamp(0)}`
  await ui.find({ type: 'Text', text: tag })
  expect((await colored(ui, '#e0a878')).map((t: any) => t.text)).toEqual(['# Handoff from s0'])
  const row = (await ui.findAll({ type: 'Box' })).find((b: any) => b.text.includes(tag) && b.children.length === 1 && b.props.paddingLeft !== undefined)
  expect(row?.props.paddingLeft).toBe(80 - 1 - cells(tag))
})

const numbered = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')
const HANDOFF = { origin: { kind: 'plugin', name: 'primer', asUser: true } }
const NOTE = '# Handoff from s0\nn1\nn2\nn3'
const ASK = "\n\n## User's ask\n\n"
const texts = async (ui: any) => (await colored(ui, '#e0a878')).map((t: any) => t.text)
const keys = async (ui: any) => [...(await ui.findAll({ type: 'Client' })), ...(await ui.findAll({ type: 'Button' }))].map((c: any) => c.key).filter((k: string) => !k?.startsWith('close:') && !k?.startsWith('copy:'))
const setup = (on: any) => { native(on); nativePrompt(on) }

test('a 13-line card folds to its first 10 and a fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  expect(await texts(ui)).toEqual(Array.from({ length: 10 }, (_, i) => `line ${i + 1}`))
  expect(await textOf(ui, 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('a 12-line card draws whole, with no fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(12))
  expect(await texts(ui)).toHaveLength(12)
  expect(await keys(ui)).toEqual([])
})

test('a press opens a folded card, and a second press folds it', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  expect(await texts(ui)).toHaveLength(13)
  expect(await textOf(ui, 'p1')).toBe('▾╌╌╌╌╌ fold ╌╌╌╌╌▾')
  await click(ui, 'fold:p1')
  expect(await texts(ui)).toHaveLength(10)
  expect(await textOf(ui, 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('a card draws whole outside fullscreen', async ($, on) => {
  setup(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'p1',
    props: { text: numbered(13), origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: false } })
  expect(await texts(ui)).toHaveLength(13)
  expect(await keys(ui)).toEqual([])
})

test('a 13-line card folds with hideEditDiff off', async ($, on) => {
  setup(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await textOf(await prompt($, numbered(13)), 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('a handoff without an ask folds to its header and a fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE, 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0'])
  await frame(ui, 'p1', '▸', '◂')
})

test('a handoff shows its ask after the fold line', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + 'fix the test', 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", 'fix the test'])
  await frame(ui, 'p1', '▸', '◂')
})

// A fold row's edges and its cell count against the card's border.
const frame = async (ui: any, id: string, left: string, right: string) => {
  const row = (await textOf(ui, id))!
  expect([...row][0]).toBe(left)
  expect([...row].at(-1)).toBe(right)
  expect(cells(row)).toBe(cells((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))!.text))
}

const lineRows = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`)

test('a handoff ask of 14 lines shows 10, and folds the rest under them', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
  await frame(ui, 'p1', '▸', '◂')
  await frame(ui, 'ask:p1', '▸', '◂')
})

test("a press on a handoff's note fold opens only the note", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  expect(await texts(ui)).toEqual(['# Handoff from s0', 'n1', 'n2', 'n3', '', "## User's ask", ...lineRows(10)])
  await frame(ui, 'p1', '▾', '▾')
  await frame(ui, 'ask:p1', '▸', '◂')
})

test("a press on a handoff's ask fold opens only the ask", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'ask:p1')
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(14)])
  await frame(ui, 'ask:p1', '▾', '▾')
  await frame(ui, 'p1', '▸', '◂')
})

test("a press on the ask's closing row closes only the ask", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'ask:p1')
  await ui.press({ key: 'close:ask:p1' })
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
  expect(await textOf(ui, 'ask:p1')).toMatch(/^▸╌+ 4 more lines ╌+◂$/)
  expect(await textOf(ui, 'p1')).toMatch(/^▸╌+ 3 more lines ╌+◂$/)
})

test("a press on the note's closing row closes only the note, above the ask", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  await ui.press({ key: 'close:p1' })
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
})

test("the ask's rails are as tall as its opened rows, and the note's are gone while it is closed", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'ask:p1')
  expect(await railRows(ui, 'railL:ask:p1')).toBe(4)
  expect(await ui.find({ key: 'railL:p1' })).toBeUndefined()
})

test("a press on the open note's rail closes only the note", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  await click(ui, 'railL:p1')
  expect(await texts(ui)).toEqual(['# Handoff from s0', '', "## User's ask", ...lineRows(10)])
  expect(await textOf(ui, 'ask:p1')).toMatch(/^▸╌+ 4 more lines ╌+◂$/)
})

test('a handoff with a one-line note and a long ask has only the ask fold', async ($, on) => {
  setup(on)
  const ui = await prompt($, '# Handoff from s0' + ASK + numbered(13), 80, HANDOFF)
  expect(await keys(ui)).toEqual(['ask:p1'])
})

test('a handoff header wider than the card wraps whole', async ($, on) => {
  setup(on)
  const ui = await prompt($, '# Handoff from ' + 'a'.repeat(36) + '\nn1\nn2\nn3', 62, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from', 'a'.repeat(36)])
  await frame(ui, 'p1', '▸', '◂')
})

test("a short card's fold line fits its border", async ($, on) => {
  setup(on)
  const ui = await prompt($, Array(13).fill('a').join('\n'))
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text.length).toBe(cells('▸╌ 3 more lines ╌◂'))
})

test('a card folds only at the width that wraps it past 12 rows', async ($, on) => {
  setup(on)
  const text = Array(12).fill('x'.repeat(50)).join('\n')
  const whole = await prompt($, text, 80)
  expect(await keys(whole)).toEqual([])
  await whole.unmount()
  const ui = await prompt($, text, 62)
  expect(await keys(ui)).toEqual(['fold:p1'])
  await frame(ui, 'p1', '▸', '◂')
})

test('a folded card on an 18-column chat is 17 wide, with its frame cut to fit', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13), 18)
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text.length).toBe(17)
  expect(await textOf(ui, 'p1')).toBe('▸ 3 more lines ╌◂')
  expect(await keys(ui)).toEqual(['fold:p1'])
})

test("a folded card's fold row is as wide as the card border", async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await frame(ui, 'p1', '▸', '◂')
})

const railRows = async (ui: any, key: string) => {
  const rail = await ui.find({ type: 'Button', key })
  return rail ? leafText(rail).split('\n').length : undefined
}

test('an opened card has a ╎ rail Button on each side, as tall as its rows', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  expect(await railRows(ui, 'railL:p1')).toBe(3)
  expect(await railRows(ui, 'railR:p1')).toBe(3)
  expect(leafText((await ui.find({ type: 'Button', key: 'railL:p1' }))!)).toBe('╎\n╎\n╎')
})

// Every part of one open fold holds a Text lit by the fold's shared hover group.
const frameLit = async (ui: any, key: string, scope: string) => {
  const all = (n: any): any[] => (n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : [c, ...all(c)])
  const lit = all((await ui.find({ type: 'Button', key }))!).filter((t: any) => t.hover?.scope === scope)
  expect(lit.length).toBeGreaterThan(0)
  for (const t of lit) expect(t.hover).toEqual({ scope, backgroundColor: '#0f1c28' })
}

test("an open fold's rows and rails light together", async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  for (const key of ['fold:p1', 'close:p1', 'railL:p1', 'railR:p1']) await frameLit(ui, key, 'frame:p1')
})

test("a handoff's note and ask folds light apart", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await click(ui, 'fold:p1')
  await click(ui, 'ask:p1')
  for (const key of ['fold:p1', 'close:p1', 'railL:p1', 'railR:p1']) await frameLit(ui, key, 'frame:p1')
  for (const key of ['ask:p1', 'close:ask:p1', 'railL:ask:p1', 'railR:ask:p1']) await frameLit(ui, key, 'frame:ask:p1')
})

test('a press on either rail folds an opened card', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  await click(ui, 'railL:p1')
  expect(await texts(ui)).toHaveLength(10)
  await click(ui, 'fold:p1')
  await click(ui, 'railR:p1')
  expect(await texts(ui)).toHaveLength(10)
})

test('the top fold row and the closing row are Buttons that light in one colour', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  expect(await ui.find({ type: 'Button', key: 'fold:p1' })).toBeTruthy()
  expect(await ui.find({ type: 'Client', key: 'fold:p1' })).toBeFalsy()
  await litLabels(ui, 'fold:p1')
  await ui.press({ key: 'fold:p1' })
  expect(await ui.find({ type: 'Button', key: 'close:p1' })).toBeTruthy()
  await litLabels(ui, 'close:p1')
})

test('the fold row Buttons hold Text only, since a Box makes a Button a card', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  const hasBox = (n: any): boolean => (n.children ?? []).some((c: any) => typeof c !== 'string' && (c.type === 'Box' || hasBox(c)))
  expect(hasBox((await ui.find({ type: 'Button', key: 'fold:p1' }))!)).toBe(false)
  await ui.press({ key: 'fold:p1' })
  expect(hasBox((await ui.find({ type: 'Button', key: 'close:p1' }))!)).toBe(false)
})

test('one press on a fold row toggles once', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await ui.press({ key: 'fold:p1' })
  expect(await texts(ui)).toHaveLength(13)
  await ui.press({ key: 'fold:p1' })
  expect(await texts(ui)).toHaveLength(10)
})

test("one press on a handoff's ask fold toggles once", async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + numbered(14), 80, HANDOFF)
  await ui.press({ key: 'ask:p1' })
  expect(await railRows(ui, 'railL:ask:p1')).toBe(4)
  await ui.press({ key: 'ask:p1' })
  expect(await ui.find({ key: 'railL:ask:p1' })).toBeUndefined()
})

test('the closing row folds an opened card', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13))
  await click(ui, 'fold:p1')
  await ui.press({ key: 'close:p1' })
  expect(await texts(ui)).toHaveLength(10)
  expect(await textOf(ui, 'p1')).toBe('▸╌ 3 more lines ╌◂')
})

test('an opened ask that no longer folds at a wider width draws no closing row', async ($, on) => {
  setup(on)
  const ask = Array(12).fill('x'.repeat(50)).join('\n')
  const narrow = await prompt($, NOTE + ASK + ask, 62, HANDOFF)
  await click(narrow, 'ask:p1')
  await narrow.unmount()
  const wide = await prompt($, NOTE + ASK + ask, 80, HANDOFF)
  expect(await keys(wide)).not.toContain('ask:p1')
  expect(await wide.find({ key: 'close:ask:p1' })).toBeFalsy()
})

test('a blank line in an opened card draws a space, so it keeps its row beside the rails', async ($, on) => {
  setup(on)
  const ui = await prompt($, [...numbered(10).split('\n'), '', 'x', 'y'].join('\n'))
  await click(ui, 'fold:p1')
  expect(await railRows(ui, 'railL:p1')).toBe(3)
  expect((await texts(ui)).slice(10)).toEqual([' ', 'x', 'y'])
})

test('a folded card at 14 columns is 13 wide, and its fold row keeps ◂', async ($, on) => {
  setup(on)
  const ui = await prompt($, numbered(13), 14)
  expect((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))?.text.length).toBe(13)
  const row = (await textOf(ui, 'p1'))!
  expect(row).toMatch(/◂$/)
  expect(cells(row)).toBe(cells((await ui.find({ type: 'Text', text: /^╭─*╮$/ }))!.text))
})

test('a blank ask draws no ask block', async ($, on) => {
  setup(on)
  const ui = await prompt($, NOTE + ASK + '   ', 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0'])
  await frame(ui, 'p1', '▸', '◂')
})

test('a header-only handoff with no ask draws whole', async ($, on) => {
  setup(on)
  const ui = await prompt($, '# Handoff from s0', 80, HANDOFF)
  expect(await texts(ui)).toEqual(['# Handoff from s0'])
  expect(await keys(ui)).toEqual([])
})

test('another plugin sent as the user is labelled sent, even before its time is read', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'hi', 80, { origin: { kind: 'plugin', name: 'other', asUser: true } })
  expect(await ui.find({ type: 'Text', text: /^╭─*╮$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'sent' })).toBeDefined()
})

test('an empty transcript path gives no time row', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '', [sentRow])
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: stamp(0) })).toBeUndefined()
  expect((await ui.find({ type: 'Box', props: { width: '100%' } }))?.props.marginBottom).toBe(0)
})

test('the placeholder prompt row draws no card', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'placeholder',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 80, rows: 20, isFullscreen: true } })
  expect(await ui.find({ type: 'Text', text: /^╭─*╮$/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'native' })).toBeUndefined()
})

test('the card draws without waiting on the session lookup', async ($, on) => {
  native(on)
  nativePrompt(on)
  on('session.info', () => new Promise(() => {}))
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: /^╭─*╮$/ })).toBeDefined()
})

test('after a session end the card reads the new transcript for its time', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  let path = '/t/a.jsonl'
  const file = JSON.stringify(sentRow) + '\n'
  on('session.info', () => ({ value: { transcriptPath: path } }))
  on('fs.read', (_: any, e: any) => (e.path === '/t/b.jsonl' ? { value: file.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? file.length)) } : { deny: 'ENOENT' }))
  on('session.end', () => ({ sessionId: 's1' }))
  await (await prompt($, 'hi')).unmount()
  await $.session.end({ reason: 'clear' })
  path = '/t/b.jsonl'
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: stamp(0) })).toBeDefined()
})

test('the card redraws once the lookup lands', async ($, on) => {
  native(on)
  nativePrompt(on)
  mock.clock(on, { now: 0 })
  transcript(on, '/t/s.jsonl', [sentRow])
  const ui = await prompt($, 'hi')
  expect(await ui.find({ type: 'Text', text: stamp(0) })).toBeDefined()
})

test('blank runs show once', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, 'a\n\n\n\nb')
  expect((await colored(ui, '#e0a878')).map((t: any) => t.text.trim())).toEqual(['a', '', 'b'])
})

test('the card draws with hideEditDiff off', async ($, on) => {
  native(on)
  nativePrompt(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect((await colored(await prompt($, 'hi'), '#e0a878'))[0]).toBeDefined()
})

test('a row after the prompt is railed', async ($, on) => {
  native(on)
  nativePrompt(on)
  await setRows($, on, 'detailed')
  await prompt($, 'hi')
  const fold = await twoReads($)
  expect(await rail(fold, GAP)).toBe(1)
})

for (const [name, text, extra, surface, columns] of [
  ['ctrl+o', 'hi', { isExpanded: true }, 'terminal', 80],
  ['a plugin prompt not sent as the user', 'hi', { origin: { kind: 'plugin', name: 'primer' } }, 'terminal', 80],
  ['a peer message', 'hi', { origin: { kind: 'peer' } }, 'terminal', 80],
  ['non-terminal', 'hi', {}, 'desktop', 80],
  ['too narrow', 'hi', {}, 'terminal', 6],
  ['a CJK glyph wider than the room', '日', {}, 'terminal', 7],
  ['blank', ' \n ', {}, 'terminal', 80],
  ['a slash command', '/context', {}, 'terminal', 80],
  ['a slash command with args', '/model opus', {}, 'terminal', 80],
] as const) {
  test(`${name} keeps the native prompt`, async ($, on) => {
    native(on)
    nativePrompt(on)
    const ui = await prompt($, text, columns, extra, surface)
    expect((await ui.find({ type: 'Text' }))?.text).toBe('native')
    expect((await colored(ui, '#e0a878'))[0]).toBeUndefined()
  })
}

test('a peer message keeps its native row and opens a section: the row after it is railed', async ($, on) => {
  native(on)
  nativePrompt(on)
  await setRows($, on, 'detailed')
  await prompt($, 'hi', 80, { origin: { kind: 'peer' } })
  const fold = await twoReads($)
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a prompt starting with a path still draws as a card', async ($, on) => {
  native(on)
  nativePrompt(on)
  const ui = await prompt($, '/home/x/a.ts fails', 80)
  expect((await colored(ui, '#e0a878'))[0]).toBeDefined()
})

test('shared.prompt follows claudzilla.json', async ($, on) => {
  native(on)
  nativePrompt(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { prompt: '#112233' } } }) })
  await $.session.start(start)
  expect((await colored(await prompt($, 'hi'), '#112233'))[0]).toBeDefined()
})

test("Claude's text opens a section: the rail runs through the gap above the row", async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const fold = await twoReads($)
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a text row draws no rail on any line', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await said($, 'a1', 'one\n\ntwo')
  expect(await rail(ui, GAP)).toBe(0)
  expect(await rail(ui, OWN)).toBe(0)
})

test('a second prompt starts a new section with the rail through its gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await head($, 'h1')
  await twoReads($)
  await head($, 'h2')
  const fold = await twoReads($, 'r3', 'r4')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a row with no section open sits 2 columns in with no Text beside it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
  expect((await fold.find({ type: 'Box' }))?.props.paddingLeft).toBe(2)
})

test('after a reload mid-session, the first row folio places sits inside the rail', async ($, on) => {
  native(on)
  // Rows drawn before the reload are gone from folio's record; the transcript still holds their messages.
  on('session.messages', () => ({ value: [{ role: 'user', text: 'hi' }] }) as any)
  await setRows($, on, 'detailed')
  const fold = await twoReads($)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a lone Read row sits inside the rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const ui = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await rail(ui, OWN)).toBe(1)
  expect(await textOf(ui, 'r1')).toBe('◼ Read (1 file)')
})

test('a row the engine draws keeps the rail on the next gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Skill', 'x', { isInterrupted: true }, '/p/c.txt', 's1')
  const fold = await twoReads($, 'r5', 'r6')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a notification the engine draws keeps the rail on the next gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['note'] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1', viewport: VIEW,
    props: { text: 'done', origin: { kind: 'task-notification' }, task: { toolUseId: 'none', status: 'completed' } } })
  const fold = await twoReads($, 'r5', 'r6')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

for (const [name, component, props] of breakRows) {
  test(`a row under ${name} sits two blank lines below it, with no rail between`, async ($, on) => {
    native(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await setRows($, on, 'detailed')
    await said($, 'a1')
    await breakRow($, component, props)
    const fold = await twoReads($)
    expect(await rail(fold, GAP)).toBe(0)
    expect(await rail(fold, OWN)).toBe(1)
    expect((await fold.find({ type: 'Box' }))?.props.marginTop).toBe(2)
  })
}

for (const [tool, output] of [['Agent', { status: 'async_launched' }], ['Skill', { success: true }]] as const) {
  test(`${tool}: a row first drawn before its output keeps the rail on the next gap`, async ($, on) => {
    native(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await setRows($, on, 'detailed')
    await said($, 'a1')
    const row = await mountRow($, tool, undefined, {}, '/p/a.txt', 't1')
    await row.redraw({ tool_use_id: 't1', tool, input: { file_path: '/p/a.txt' }, output, isRunning: false, isErrored: false, isInterrupted: false })
    const fold = await twoReads($)
    expect(await rail(fold, GAP)).toBe(1)
  })
}

test('an errored Edit in a run keeps the rail on the next gap', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const fold = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Edit', 'Error: no.', { isErrored: true }, '/p/c.txt', 'e3')
  await twoReads($, 'r5', 'r6')
  await textOf(fold, 'r1')
  expect(await rail(fold, GAP)).toBe(1)
  expect(await rail(fold, OWN)).toBe(1)
})

test('hideEditDiff false draws no rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  await said($, 'a1')
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
})

test("margin's hidden intent row does not break a run", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'mcp__margin__intent', {}, {}, '/p/a.txt', 'i1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2')
})

test('a failed edit joins the fold, which counts it as failed', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  const third = await mountRow($, 'Edit', 'Error: ledger: /p/c.txt was edited by another session 2m ago.', { isErrored: true }, '/p/c.txt', 'e3')
  expect(await textOf(third, 'e3')).toBeUndefined()
  expect(await textOf(first, 'e1')).toBe('◼ Edited (3 files) · 1 failed  +2')
})

test('a live edit never joins a run an old row started, so it keeps its own row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  await mountRow($, 'Edit', patch('+old'), {}, '/p/old.txt', 'e1')
  const running = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/new.txt', 'e2')
  await running.unmount()
  const live = await mountRow($, 'Edit', patch('+b'), {}, '/p/new.txt', 'e2')
  expect(await textOf(live, 'e2')).toBe('◼ Edited (1 file)  +1')
})

test('a finished row of a call a live run holds keeps the next live group in that run', async ($, on) => {
  native(on)
  blinks(on)
  bashFs(on, { ...DETAILED_FILE })
  const live = (id: string) => call(id, 'Bash', { command: `echo ${id}` }, { isRunning: true, output: undefined })
  await startRows($, on)
  const first = await mountGroup($, 'g1', [live('b1')], { isActive: true })
  const done = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', input: { command: 'echo b1' }, output: { stdout: '' }, isRunning: false, isErrored: false, isInterrupted: false }, viewport: VIEW })
  const second = await mountGroup($, 'g2', [live('b2')], { isActive: true })
  expect(await textOf(first, 'g1')).toBe('◼ Running (2 commands)')
  expect(await textOf(second, 'g2')).toBeUndefined()
  expect(await textOf(done, 'b1')).toBe('◼ Running (2 commands)')
})

test('a live run draws one running fold, then folds as its edits land', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const row = (file: string, id: string) => ({ tool_use_id: id, tool: 'Edit', input: { file_path: file }, output: patch('+b'), isRunning: false, isErrored: false, isInterrupted: false })
  const first = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/a.txt', 'e1')
  const second = await mountRow($, 'Edit', undefined, { isRunning: true }, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Editing (2 files)')
  expect(await textOf(second, 'e2')).toBeUndefined()
  await first.redraw(row('/p/a.txt', 'e1'))
  await second.redraw(row('/p/b.txt', 'e2'))
  await first.redraw(row('/p/a.txt', 'e1'))
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2')
})

// The arguments margin's `show` gets, for a margin the test stands in for.
const shows = (on: any) => {
  const list: unknown[] = []
  on('engine.create', async (_$: any, e: any, next: any) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { list.push(a) } } }))
  return list
}

test('a click on the fold opens its file tree, and another closes it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Write', created('a\n'), {}, '/p/sub/b.txt', 'e2')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (1 file) · Wrote (1 file)  +2 −1')
  expect(await textOf(first, 'file:e1:0')).toBe('  ├ Updated (a.txt)  +1 −1')
  expect(await textOf(first, 'file:e2:0')).toBe('  └ Created (sub/b.txt)  +1')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (1 file) · Wrote (1 file)  +2 −1')
})

test('a fold whose first edit made a new file draws closed and open', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Write', created('a\n'), {}, '/p/x.js', 'e1')
  await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Wrote (1 file) · Edited (1 file)  +2')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'file:e1:0')).toBe('  ├ Created (x.js)  +1')
  expect(await textOf(first, 'file:e2:0')).toBe('  └ Updated (a.txt)  +1')
})

test('the tree rows draw each file\'s own counts', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch(...Array(10).fill('+x'), '-y'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch(' a', '-b'), {}, '/p/b.txt', 'e2')
  await mountRow($, 'Edit', patch('+c', '-d'), {}, '/p/c.txt', 'e3')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (3 files)  +11 −3')
  expect(await textOf(first, 'file:e1:0')).toBe('  ├ Updated (a.txt)  +10 −1')
  expect(await textOf(first, 'file:e2:0')).toBe('  ├ Updated (b.txt)  −1')
  expect(await textOf(first, 'file:e3:0')).toBe('  └ Updated (c.txt)  +1 −1')
})

const hunk = (...lines: string[]) => ({ structuredPatch: [{ oldStart: 3, oldLines: 1, newStart: 3, newLines: 2, lines }] })

for (const [path, max, want] of [
  ['a.txt', 20, 'a.txt'],
  ['plugins/folio/hooks/register.tsx', 32, 'plugins/folio/hooks/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 28, 'plugins/…/hooks/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 24, 'plugins/…/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 20, '…/hooks/register.tsx'],
  ['plugins/folio/hooks/register.tsx', 16, '…/register.tsx'],
  ['/home/me/project/deep/a.txt', 16, '…/deep/a.txt'],
  ['plugins/folio/a-very-long-file-name.tsx', 12, '…le-name.tsx'],
] as const) {
  test(`cutPath fits ${path} in ${max}`, () => {
    expect(cutPath(path, max)).toBe(want)
    expect(cutPath(path, max).length).toBeLessThanOrEqual(max)
  })
}

test('a long path is cut at half the chat width in its tree row', async ($, on) => {
  native(on)
  const file = '/p/plugins/folio/hooks/register.tsx'
  const ui = await mountRow($, 'Edit', patch('+b'), {}, file, 'e1', { columns: 40, rows: 20, isFullscreen: true })
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (…/hooks/register.tsx)  +1')
})

test('a wide chat keeps the same path whole', async ($, on) => {
  native(on)
  const file = '/p/plugins/folio/hooks/register.tsx'
  const ui = await mountRow($, 'Edit', patch('+b'), {}, file, 'e1', { columns: 120, rows: 20, isFullscreen: true })
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (plugins/folio/hooks/register.tsx)  +1')
})

test('a very narrow chat keeps a floor for the name', async ($, on) => {
  native(on)
  const file = '/p/plugins/folio/hooks/register.tsx'
  const ui = await mountRow($, 'Edit', patch('+b'), {}, file, 'e1', { columns: 24, rows: 20, isFullscreen: true })
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (…/hooks/register.tsx)  +1')
})

test('the tree lines take the border colour', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  await first.resize({ columns: 60, rows: 1, in: 'file:e1:0' })
  expect((await first.find({ type: 'Text', text: /^  ├ $/, in: 'file:e1:0' }))?.props.color).toBe('promptBorder')
})

test('tree rows colour their brackets and path slashes too', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/sub/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  await first.resize({ columns: 60, rows: 1, in: 'file:e1:0' })
  for (const mark of [/^ \($/, /^\/$/, /^\)$/]) expect((await first.find({ type: 'Text', text: mark, in: 'file:e1:0' }))?.props.color).toBe('promptBorder')
  expect((await first.find({ type: 'Text', text: /^a\.txt$/, in: 'file:e1:0' }))?.props.color).toBeUndefined()
})

test('the header bolds only its verb, and colours the count', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  await first.resize({ columns: 60, rows: 1, in: 'fold:e1' })
  const piece = (text: RegExp) => first.find({ type: 'Text', text, in: 'fold:e1' })
  expect((await piece(/^Edited$/))?.props.bold).toBe(true)
  expect((await piece(/^2$/))?.props.color).toBe('claude')
  expect((await piece(/^ files$/))?.props.bold).toBeUndefined()
  expect((await piece(/^ \($/))?.props.color).toBe('promptBorder')
  expect((await piece(/^\)$/))?.props.color).toBe('promptBorder')
})

test('a press on a file row shows its edit in margin', async ($, on) => {
  native(on)
  const list = shows(on)
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', hunk(' a', '+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  expect(list).toEqual([])
  await click(first, 'file:e2:0')
  expect(list).toEqual([{ path: '/p/b.txt', diff: '@@ -3,1 +3,2 @@\n a\n+c' }])
  expect(await first.find({ type: 'Code' })).toBeUndefined()
})

test('a press on a file row with no margin part toasts once', async ($, on) => {
  native(on)
  const toasts: string[] = []
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  await click(first, 'file:e1:0')
  await click(first, 'file:e1:0')
  expect(toasts).toEqual(['folio: install the margin part to preview files; ctrl+click opens them'])
})

test('durationText takes milliseconds and keeps the units that are not zero', () => {
  expect(durationText(4000)).toBe('4s')
  expect(durationText(64000)).toBe('1m 4s')
  expect(durationText(3725000)).toBe('1h 2m 5s')
  expect(durationText(3605000)).toBe('1h 5s')
  expect(durationText(0)).toBe('0s')
})
test('agentLabel drops the namespace and cavecrew-, and names a missing type agent', () => {
  expect(agentLabel('caveman:cavecrew-builder')).toBe('builder')
  expect(agentLabel('cavecrew-investigator')).toBe('investigator')
  expect(agentLabel('general-purpose')).toBe('general')
  expect(agentLabel('Explore')).toBe('Explore')
  expect(agentLabel(undefined)).toBe('agent')
  expect(agentLabel('caveman:')).toBe('agent')
})

test('the last row keeps its corner when pressed', async ($, on) => {
  native(on)
  shows(on)
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', hunk(' a', '+c'), {}, '/p/b.txt', 'e2')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'file:e2:0')).toMatch(/^  └ /)
  await click(first, 'file:e2:0')
  expect(await textOf(first, 'file:e2:0')).toMatch(/^  └ /)
})

test('a file too big for a diff has no row to press, and shows nothing', async ($, on) => {
  native(on)
  const list = shows(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Write', created(`${'x'.repeat(100_000)}\n`), {}, '/p/a.txt', 'e1')
  expect(await textOf(first, 'e1')).toBe('◼ Wrote (1 file)  +1')
  await click(first, 'fold:e1')
  expect((await first.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual(['fold:e1'])
  expect(await textOf(first, 'e1')).toBe('◻ Wrote (1 file)  +1')
  expect(list).toEqual([])
})

test('a diff drops the control characters the Code element refuses', async ($, on) => {
  native(on)
  const list = shows(on)
  const first = await mountRow($, 'Edit', hunk(' a\f', '+b\r', '+\tc\u001b[0m'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  await click(first, 'file:e1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -3,1 +3,2 @@\n a\n+b\n+\tc[0m' }])
})

test('a press on a new file shows it as all added lines', async ($, on) => {
  native(on)
  const list = shows(on)
  const first = await mountRow($, 'Write', created('a\nb\n'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  await click(first, 'file:e1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -0,0 +1,2 @@\n+a\n+b' }])
})

test("a lone edit's row shows it in margin on a press", async ($, on) => {
  native(on)
  const list = shows(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', hunk(' a', '+b'), {}, '/p/a.txt', 'e1')
  await click(first, 'fold:e1')
  expect(await textOf(first, 'file:e1:0')).toBe('  └ Updated (a.txt)  +1')
  await click(first, 'file:e1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -3,1 +3,2 @@\n a\n+b' }])
  expect(await textOf(first, 'file:e1:0')).toBe('  └ Updated (a.txt)  +1')
  expect(await textOf(first, 'e1')).toBe('◻ Edited (1 file)  +1')
})

test('a surface other than the terminal keeps the native rows', async ($, on) => {
  native(on)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'desktop', component: 'ToolUse', requestId: 'e1',
    props: { tool_use_id: 'e1', tool: 'Edit', input: { file_path: '/p/a.txt' }, output: patch('+b'), isRunning: false, isErrored: false, isInterrupted: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('native')
})

test('a switch of transcript ends the run, so an edit in the chat keeps its row', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'Text' as const, children: ['band'] }))
  await setRows($, on, 'detailed')
  await mountRow($, 'Edit', patch('+b'), {}, '/p/agent.txt', 'e1')
  const band = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AbovePrompt', requestId: 'b1', props: { view: { agentId: 'a1' } } as any, viewport: VIEW })
  await band.unmount?.()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AbovePrompt', requestId: 'b2', props: { view: {} } as any, viewport: VIEW })
  expect(await textOf(await mountRow($, 'Edit', patch('+c'), {}, '/p/a.txt', 'e2'), 'e2')).toBe('◼ Edited (1 file)  +1')
})

test('a cwd that cannot be read leaves absolute paths whole', async ($, on) => {
  native(on, { deny: 'gone' })
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/x/a.txt', 'e1')
  await click(ui, 'fold:e1')
  expect(await textOf(ui, 'file:e1:0')).toBe('  └ Updated (/x/a.txt)  +1')
})

test('off the fullscreen layout each edit keeps its own row, as a printed row cannot change', async ($, on) => {
  native(on)
  const view = { columns: 80, rows: 20, isFullscreen: false }
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1', view)
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2', view)
  expect(await textOf(first, 'e1')).toBe('● Updated (a.txt)  +1')
  expect(await textOf(second, 'e2')).toBe('● Updated (b.txt)  +1')
})

const treeRow = async ($: any, file: string) => {
  const ui = await mountRow($, 'Edit', patch('-a', '+b'), {}, file, 'e1')
  await click(ui, 'fold:e1')
  return textOf(ui, 'file:e1:0')
}

test('a file outside the session folder keeps its full path', async ($, on) => {
  native(on)
  expect(await treeRow($, '/other/a.txt')).toBe('  └ Updated (/other/a.txt)  +1 −1')
})

test('a nested file keeps its path from the session folder', async ($, on) => {
  native(on)
  expect(await treeRow($, '/p/sub/a.txt')).toBe('  └ Updated (sub/a.txt)  +1 −1')
})

test('the engine block under a compact row draws nothing, open or closed', async ($, on) => {
  native(on)
  expect(await block($, 'Edit', patch('-a', '+b'), {}, 'b1')).toBeUndefined()
})

test('the engine block stays where the row stays native', async ($, on) => {
  native(on)
  expect(await block($, 'Edit', patch('-a', '+b'), { isExpanded: true }, 'b1')).toBe('native block')
})

test("the engine block of a lone refusal stays native", async ($, on) => {
  native(on)
  expect(await block($, 'Edit', "The user doesn't want to proceed.", { isErrored: true }, 'b2')).toBe('native block')
})

test("the engine block of a lone interrupted call stays native", async ($, on) => {
  native(on)
  expect(await block($, 'Edit', 'Error: cut.', { isErrored: true, isInterrupted: true }, 'b4')).toBe('native block')
})

test('a running edit draws its running row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await drawn($, 'Edit', undefined, { isRunning: true }, '/p/sub/a.txt')).toBe('● Updating (sub/a.txt)')
})

test('an interrupted call stays native', async ($, on) => {
  native(on)
  expect(await drawn($, 'Edit', 'Error: cut.', { isErrored: true, isInterrupted: true })).toBe('native')
})

test('the mark and counts take the theme colours', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'Edit', patch('-a', '+b'))
  await ui.resize({ columns: 60, rows: 1, in: 'fold:r1' })
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: 'fold:r1' }))?.props.color).toBe('success')
  expect((await ui.find({ type: 'Text', text: /^\+1$/, in: 'fold:r1' }))?.props.color).toBe('success')
  expect((await ui.find({ type: 'Text', text: /^−1$/, in: 'fold:r1' }))?.props.color).toBe('error')
})

for (const [name, tool, output, extra] of [
  ['the expanded view', 'Edit', patch('-a', '+b'), { isExpanded: true }],
  ['an expanded error', 'Edit', 'Error: String to replace not found in file.', { isErrored: true, isExpanded: true }],
  ['a refusal', 'Edit', "The user doesn't want to proceed with this tool use.", { isErrored: true }],
  ['an MCP error', 'mcp__x__y', 'Error: down', { isErrored: true }],
  ['another tool', 'TodoWrite', patch('-a', '+b'), {}],
] as const) {
  test(`${name} stays native`, async ($, on) => {
    native(on)
    expect(await drawn($, tool, output, extra)).toBe('native')
  })
}

const DENIAL = "Error: Permission to use Write has been denied because Claude Code is running in don't ask mode.\nIMPORTANT: You *may* attempt this\nanother way.\nLet the user decide."
for (const [name, tool, output, want] of [
  ['a tool error', 'Edit', 'Error: String to replace not found in file.', ['● Edit (a.txt)  failed', 'String to replace not found in file.']],
  ['a hook denial', 'Edit', 'Error: ledger: /p/a.txt was edited by another session 2m ago.', ['● Edit (a.txt)  failed', 'ledger: /p/a.txt was edited by another session 2m ago.']],
  ['a rule denial', 'Write', DENIAL, ['● Write (a.txt)  failed', 'Permission to use Write has been denied because Claude Code is running in', "don't ask mode.", '… +3 lines']],
  ['a long error', 'Write', 'Error: a\nb\nc\nd\ne\n', ['● Write (a.txt)  failed', 'a', 'b', 'c', '… +2 lines']],
  ['a failed command', 'Bash', { stdout: '', stderr: 'boom\n' }, ['● Bash (false)  failed', 'boom']],
  ['a failed fetch', 'WebFetch', 'Error: refused', ['● WebFetch (https://x.y)  failed', 'refused']],
] as const) {
  test(`${name} draws a failed row with its reason off the fullscreen layout, and hides the engine block`, async ($, on) => {
    native(on)
    const input = tool === 'Bash' ? { command: 'false' } : tool === 'WebFetch' ? { url: 'https://x.y' } : { file_path: '/p/a.txt' }
    const off = { ...VIEW, isFullscreen: false }
    const ui = await mountRow($, tool, output, { input, isErrored: true }, '/p/a.txt', 'r1', off)
    expect((await ui.findAll({ type: 'Text' })).filter((t: any) => t.props?.wrap || (t.props?.color === 'error' && !['●', 'failed'].includes(t.text))).map((t: any) => t.text)).toEqual(want)
    expect((await ui.find({ type: 'Text', text: /^●$/ }))?.props.color).toBe('error')
    expect((await ui.find({ type: 'Text', text: '└' }))?.props.color).toBe('promptBorder')
    const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'r1',
      props: { tool_use_id: 'r1', tool, output, isErrored: true }, viewport: off })
    expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  })
}

for (const [name, tool, output, want] of [
  ['a held edit', 'Edit', { ...patch('-a', '+b'), staged: true }, 'native'],
  ['a held new file', 'Write', { ...created('a\n'), staged: true }, 'native'],
  ['a write with no content', 'Write', { type: 'update', structuredPatch: [], originalFile: 'a' }, 'native'],
  ['a write too large to diff', 'Write', { type: 'update', structuredPatch: [], originalFile: null, content: 'a' }, 'native'],
] as const) {
  test(`${name} has no counts, so it keeps its native row`, async ($, on) => {
    native(on)
    expect(await drawn($, tool, output)).toBe(want)
  })
}

test('a write that changed nothing folds with no counts, so the rail runs past it', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await drawn($, 'Write', { type: 'update', structuredPatch: [], originalFile: 'a', content: 'a' })).toBe('◼ Wrote (1 file)')
})

const fetched = { bytes: 577, code: 200, codeText: 'OK', result: 'x', durationMs: 5, url: 'https://example.com/' }
const searched = { query: 'example domain', results: [], durationSeconds: 5, searchCount: 1 }
const stopped = { message: 'Successfully stopped task: b1 (sleep 9)', task_id: 'b1', task_type: 'local_bash', command: 'sleep 9\necho hi' }
for (const [name, tool, input, output, want] of [
  ['a fetch', 'WebFetch', { url: 'https://example.com/a?b' }, fetched, '◼ Fetched (1 page)'],
  ['a search', 'WebSearch', { query: 'example domain' }, searched, '◼ Searched (1 query)'],
  ['a stopped task', 'TaskStop', { task_id: 'b1' }, stopped, '◼ Stopped (1 task)'],
  ['a sent message', 'SendMessage', { to: 'nutmeg-owl', message: 'hi' }, { success: true, message: 'Resuming agent nutmeg-owl' }, '◼ Sent (1 message)'],
  ['a background agent', 'Agent', { description: 'Say hi', prompt: 'p' }, { status: 'async_launched', agentId: 'a1', description: 'Say hi', prompt: 'p', outputFile: '/o' }, '◇ working  agent (Say hi)'],
  ['a named agent', 'Agent', { description: 'Say hi', name: 'sleepy-lynx', prompt: 'p' }, { status: 'async_launched', agentId: 'a1', description: 'Say hi', prompt: 'p', outputFile: '/o' }, '◇ working  sleepy-lynx (Say hi)'],
  ['a finished agent', 'Agent', { description: 'Say hi', prompt: 'p' }, agentDone, '◆ done     agent (Say hi)'],
  ['a remote agent', 'Agent', { description: 'Say hi', prompt: 'p' }, { status: 'remote_launched', taskId: 't', sessionUrl: 'u', description: 'Say hi', prompt: 'p', outputFile: '/o' }, '◇ remote   agent (Say hi)'],
  ['a skill', 'Skill', { skill: 'caveman:caveman-help' }, { success: true, commandName: 'caveman:caveman-help' }, '✦ loaded   caveman-help (caveman)'],
  ['a forked skill', 'Skill', { skill: 's' }, { success: true, commandName: 's', status: 'forked', agentId: 'a', result: 'r' }, '✦ done     s'],
  ['a background skill', 'Skill', { skill: 's' }, { success: true, commandName: 's', status: 'forked', agentId: 'a', result: 'r', background: true }, '✦ working  s'],
] as const) {
  test(`${name} draws a one-line row, and its engine block nothing`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    expect(await drawn($, tool, output, { input })).toBe(want)
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'r1',
      props: { tool_use_id: 'r1', tool, output, isErrored: false }, viewport: VIEW })
    expect(await ui.find({ type: 'Text' })).toBeUndefined()
  })
}

const PRINTED = { columns: 80, rows: 20, isFullscreen: false }
for (const [name, tool, input, output, want] of [
  ['a fetch', 'WebFetch', { url: 'https://example.com/a?b' }, fetched, '● Fetched (example.com)  200 · 577 B'],
  ['a big fetch', 'WebFetch', { url: 'https://example.com' }, { ...fetched, bytes: 48_213 }, '● Fetched (example.com)  200 · 47 KB'],
  ['a fetch of a bad url', 'WebFetch', { url: 'nope' }, { ...fetched, code: 404 }, '● Fetched (nope)  404 · 577 B'],
  ['a search', 'WebSearch', { query: 'example domain' }, searched, '● Searched ("example domain")  1 search'],
  ['searches', 'WebSearch', { query: 'q' }, { ...searched, searchCount: 2 }, '● Searched ("q")  2 searches'],
  ['a search with no count', 'WebSearch', { query: 'q' }, { ...searched, searchCount: undefined }, '● Searched ("q")'],
] as const) {
  test(`off the fullscreen layout ${name} draws a one-line row`, async ($, on) => {
    native(on)
    expect(await textOf(await mountRow($, tool, output, { input }, '', 'r1', PRINTED))).toBe(want)
  })
}

for (const [name, tool, output, want] of [
  ['an edit', 'Edit', patch(' a', '-b', '-c', '+d'), '● Updated (a.txt)  +1 −2'],
  ['only removed lines', 'Edit', patch(' a', '-b'), '● Updated (a.txt)  −1'],
  ['an overwrite', 'Write', patch('-a', '+b'), '● Wrote (a.txt)  +1 −1'],
  ['a new file', 'Write', created('a\nb\nc\n'), '● Created (a.txt)  +3'],
  ['an empty new file', 'Write', created(''), '● Created (a.txt)  +0'],
] as const) {
  test(`off the fullscreen layout ${name} keeps its own row with counts`, async ($, on) => {
    native(on)
    expect(await textOf(await mountRow($, tool, output, {}, '/p/a.txt', 'e1', PRINTED), 'e1')).toBe(want)
  })
}

for (const [name, tool, input, output, extra] of [
  ['an expanded search', 'WebSearch', { query: 'q' }, searched, { isExpanded: true }],
  ['an interrupted agent', 'Agent', { description: 'd' }, 'Error: cut.', { isErrored: true, isInterrupted: true }],
  ['an agent of unknown shape', 'Agent', { description: 'd' }, { status: 'teammate_spawned' }, {}],
  ['a skill not found', 'Skill', { skill: 's' }, { success: false, commandName: 's' }, {}],
] as const) {
  test(`${name} stays native, engine block too`, async ($, on) => {
    native(on)
    const row = await mountRow($, tool, output, { input, ...extra })
    expect(await textOf(row)).toBe('native')
    await row.unmount()
    expect(await block($, tool, output, { input, ...extra })).toBe('native block')
  })
}

for (const [name, tool, input, want] of [
  ['a running fetch', 'WebFetch', { url: 'https://example.com/a' }, '● Fetching (example.com)'],
  ['a running search', 'WebSearch', { query: 'example domain' }, '● Searching ("example domain")'],
  ['a running agent', 'Agent', { description: 'Say hi' }, '◆ running  agent (Say hi)'],
  ['a running skill', 'Skill', { skill: 'caveman:caveman-help' }, '✦ loading  caveman-help (caveman)'],
  ['a running write', 'Write', { file_path: '/p/a.txt' }, '● Writing (a.txt)'],
  ['a running stop', 'TaskStop', { task_id: 'b1' }, '● Stopping (b1)'],
  ['a running send', 'SendMessage', { to: 'nutmeg-owl', message: 'hi' }, '● Sending (nutmeg-owl)'],
] as const) {
  test(`${name} draws its running row, and its engine block stays`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    const row = await mountRow($, tool, undefined, { input, isRunning: true })
    expect(await textOf(row)).toBe(want)
    await row.unmount()
    expect(await block($, tool, undefined, { input, isRunning: true })).toBe('native block')
  })
}

test('a running row takes the theme colours, its dot dim', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'WebFetch', undefined, { input: { url: 'https://example.com' }, isRunning: true })
  expect((await ui.find({ type: 'Text', text: /^●$/ }))?.props.color).toBe('inactive')
  expect((await ui.find({ type: 'Text', text: /^Fetching$/ }))?.props.bold).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^ \($/ }))?.props.color).toBe('promptBorder')
})
const notice = async ($: any, task: object, extra: object = {}) => {
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  return $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', ...task }, ...extra }, viewport: VIEW })
}

for (const [status, durationMs, want, dot] of [
  ['completed', 12_000, '◆ done     agent (Slow task) in 12s', 'success'],
  ['failed', 122_000, '◆ failed   agent (Slow task) in 2m 2s', 'error'],
  ['killed', 12_000, '◆ stopped  agent (Slow task) in 12s', 'inactive'],
  ['completed', 3_723_000, '◆ done     agent (Slow task) in 1h 2m 3s', 'success'],
  ['completed', undefined, '◆ done     agent (Slow task)', 'success'],
  ['completed', 0, '◆ done     agent (Slow task) in 0s', 'success'],
] as const) {
  test(`a ${status} background agent's notification reads ${want}`, async ($, on) => {
    const seen = finished(on)
    const ui = await notice($, { status, durationMs })
    expect(await textOf(ui)).toBe(want)
    expect((await ui.find({ type: 'Text', text: /^◆$/ }))?.props.color).toBe(dot)
    if (durationMs !== undefined) expect((await ui.find({ type: 'Text', text: /^in$/ }))?.props.color).toBe('#4f5c68')
    expect(seen.calls).toBeGreaterThan(0)
  })
}

for (const [name, task, extra] of [
  ['an unknown status', { status: 'paused', durationMs: 12_000 }, {}],
  ['an unknown call', { status: 'completed', toolUseId: 'b9' }, {}],
  ['no call id', { status: 'completed', toolUseId: undefined }, {}],
  ['an unknown agent id', { status: 'completed', toolUseId: undefined, id: 'g9' }, {}],
  ['an expanded row', { status: 'completed' }, { isExpanded: true }],
  ['another origin', { status: 'completed' }, { origin: { kind: 'user' } }],
  ['no task', { status: 'completed' }, { task: undefined }],
] as const) {
  test(`a notification with ${name} stays native`, async ($, on) => {
    finished(on)
    expect(await textOf(await notice($, task, extra))).toBe('native')
  })
}

test("a press on an agent's launch or finish row shows its transcript, and a refusal toasts", async ($, on) => {
  finished(on)
  const viewed: unknown[] = []
  const toasts: string[] = []
  on('ui.view', (_: any, e: any) => { viewed.push(e.agentId); return viewed.length > 2 ? { value: { deny: 'no agent' } } : { value: {} } })
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: {} } })
  const row = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  // Its words take margin's accent under the pointer, as a PLAN press row's do.
  const texts = (node: any): any[] => (node?.type === 'Text' ? [node, ...(node.children ?? []).flatMap(texts)] : (node?.children ?? []).flatMap(texts))
  const own = (t: any) => (t.children ?? []).filter((c: unknown) => typeof c === 'string').join('')
  const button = texts(await ui.find({ key: 'agent:n1' }))
  // The pad too, so the inverted tail takes the accent, not the plain foreground.
  expect(button.filter(own).every(t => t.hover?.color === 'claude')).toBe(true)
  // Padded to the rail's 78 columns, so the whole row lights.
  expect(button.map(own).join('')).toBe('◆ done     agent (Slow task)'.padEnd(78))
  await row.press({ key: 'agent:a1' })
  await ui.press({ key: 'agent:n1' })
  await ui.press({ key: 'agent:n1' })
  expect(viewed).toEqual(['x1', 'x1', 'x1'])
  expect(toasts).toEqual(['folio: no agent'])
})

test('a row with no agent here to show takes no press: printed, remote, or a forked skill', async ($, on) => {
  finished(on)
  const remote = { status: 'remote_launched', taskId: 't', sessionUrl: 'u', description: 'd', prompt: 'p', outputFile: '/o' }
  const skill = { success: true, commandName: 's', status: 'forked', agentId: 'k', result: 'r' }
  const rows = [
    await mountRow($, 'Agent', launched, { input: { description: 'd', prompt: 'p' } }, '/p/a.txt', 'p1', { columns: 80, rows: 20, isFullscreen: false }),
    await mountRow($, 'Agent', remote, { input: { description: 'd', prompt: 'p' } }, '/p/a.txt', 'p2'),
    await mountRow($, 'Skill', skill, { input: { skill: 's' } }, '/p/a.txt', 'p3'),
  ]
  for (const [i, ui] of rows.entries()) expect(await ui.find({ key: `agent:p${i + 1}` })).toBeUndefined()
  const fin = await notice($, { status: 'completed', type: 'remote_agent', id: 't' })
  expect(await textOf(fin)).toBe('◆ done     agent (Slow task)')
  expect(await fin.find({ key: 'agent:n1' })).toBeUndefined()
})

test("an agent's later notification, sent with its agent id only, still draws its finish row on the rail", async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'g1' }) as any)
  await $.agent.spawn({ prompt: 'p', description: 'Slow task', tool_use_id: 'a1' } as any)
  await said($, 'm1')
  const ui = await notice($, { status: 'completed', toolUseId: undefined, id: 'g1', durationMs: 12_000 })
  expect(await rail(ui, /^◆ done     agent \(Slow task\) in 12s$/)).toBe(1)
  expect(await rail(ui, /^╰─$/)).toBe(1)
})

test("after a reload, an agent's later notification finds its launch row through the row's agent id", async ($, on) => {
  finished(on)
  const ui = await notice($, { status: 'completed', toolUseId: undefined, id: 'x1', durationMs: 12_000 })
  expect(await rail(ui, /^◆ done     agent \(Slow task\) in 12s$/)).toBe(1)
})

test("a background shell's notification reads its command's first line", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  const ui = await shellNotice($, undefined, { command: "cd /p; python3 - <<'EOF'\nprint(1)\nEOF", run_in_background: true }, { status: 'completed', durationMs: 12_000 })
  expect(await textOf(ui, 'n1')).toBe('◼ Ran (1 command)  done · 12s')
})

test("a click on a background shell's finish row opens it to its command's first line", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  const ui = await shellNotice($, undefined, { command: "cd /p; python3 - <<'EOF'\nprint(1)\nEOF", run_in_background: true }, { status: 'completed', durationMs: 12_000 })
  await click(ui, 'fold:n1')
  expect(await textOf(ui, 'n1')).toBe('◻ Ran (1 command)  done · 12s')
  expect((await ui.find({ type: 'Text', text: /└/ }))?.text).toBe("  └ cd /p; python3 - <<'EOF'")
})

test("off the fullscreen layout a background shell's finish row keeps its command, as a printed row cannot open", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'npm test', run_in_background: true } as any)
  const ui = await finishRow($, 's1', { status: 'completed', durationMs: 12_000 }, { columns: 80, rows: 20, isFullscreen: false })
  expect((await ui.find({ type: 'Text', text: /Bash/ }))?.text).toBe('◼ Bash (npm test)  done · 12s')
})

test("a background shell that wrote a file opens its finish row to its command, not the launch's files", async ($, on) => {
  finished(on)
  bashFs(on, { ...DETAILED_FILE }, files => { files['/p/out.txt'] = 'x\n' })
  await startRows($, on)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'npm run dev > out.txt', run_in_background: true } as any)
  const ui = await finishRow($, 's1', { status: 'completed' })
  expect(await textOf(ui, 'n1')).toBe('◼ Ran (1 command)  done')
  await click(ui, 'fold:n1')
  expect(await treeOf(ui)).toEqual(['  └ npm run dev > out.txt'])
})

test("a shell moved to the background after its timeout reads its command's first line", async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  expect(await textOf(await shellNotice($, undefined, { command: 'sleep 200\necho hi' }, { status: 'completed' }), 'n1')).toBe('◼ Ran (1 command)  done')
})

test('a background shell keeps its line through many later calls', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await $.tool.call({ tool: 'Bash', tool_use_id: 'old', command: 'npm run dev', run_in_background: true } as any)
  for (let i = 0; i < 600; i++) await $.tool.call({ tool: 'Bash', tool_use_id: `c${i}`, command: 'ls' } as any)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'old', status: 'completed' } }, viewport: VIEW })
  expect(await textOf(ui, 'n1')).toBe('◼ Ran (1 command)  done')
})

for (const [word, status, command, ms, time, colour] of [['done', 'completed', 'npm test', 12_000, '12s', 'success'], ['failed', 'failed', 'bun run lint', 6000, '6s', 'error'], ['stopped', 'killed', 'tail -f trace.log', 182_000, '3m 2s', 'inactive']] as const) {
  test(`a ${word} shell finish row sits on the rail with its state and time in the state colour`, async ($, on) => {
    finished(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
    await setRows($, on, 'detailed')
    await said($, 'm1')
    await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command, run_in_background: true } as any)
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
      props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 's1', status, durationMs: ms } }, viewport: VIEW })
    expect(await textOf(ui, 'n1')).toBe(`◼ Ran (1 command)  ${word} · ${time}`)
    expect(await rail(ui, /^│ $/)).toBe(1)
    const colours = (await ui.findAll({ type: 'Text', in: 'fold:n1' })).map((x: any) => x.props.color)
    expect(colours.filter((c: string) => c === colour).length).toBe(2)
  })
}

test('a finish row joins the run of live calls around it', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  const fin = await shellNotice($, undefined, npmTest, DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(a, 'b1', 'make build')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (2 commands) · Finished (1)')
  expect(await textOf(fin, 'n1')).toBeUndefined()
})

test('a finish row after reply text starts a run that the next live call joins', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  await said($, 'm1')
  const fin = await shellNotice($, undefined, npmTest, DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(fin, 'n1')).toBe('◼ Finished (1) · Ran (1 command)')
})

test('a finish row whose launch folio did not see live draws as today and ends the run', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await finishRow($, 'gone', DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(a, 'b1', 'make build')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command)')
  expect(await textOf(b, 'b2')).toBe('◼ Ran (1 command)')
})

const REFUSED = "<tool_use_error>The user doesn't want to proceed with this tool use.</tool_use_error>"

test('simple: a lone background finish row reads Used 1 tool with its state, faint', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'simple')
  const ui = await shellNotice($, undefined, npmTest, DONE)
  expect(await textOf(ui, 'n1')).toBe('◼ Used 1 tool  done · 12s')
  expect((await ui.find({ type: 'Text', text: /^done · 12s$/, in: 'fold:n1' }))?.props.color).toBe('#4f5c68')
})

test('simple: a finish row inside a run counts as one tool', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'simple')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, DONE)
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Used 2 tools')
})

test('simple: a failed finish row inside a run adds · 1 failed', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'simple')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, { status: 'failed', durationMs: 1000 })
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Used 2 tools · 1 failed')
})

test('simple is the default when folio.toolRows is not set', async ($, on) => {
  native(on)
  configured(on, {})
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
})

test('a bad toolRows value draws the simple rows', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ folio: { toolRows: 5 } }) })
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
})

test('simple: a refused Edit splits the run into two summaries', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await mountRow($, 'Edit', REFUSED, { isErrored: true }, '/p/c.txt', 'e1')
  const after = await mountRow($, 'Read', 'x', {}, '/p/d.txt', 'r3')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
  expect(await textOf(after, 'r3')).toBe('◼ Used 1 tool')
})

test('simple: a running call after a refused Edit gets the work line in its own segment', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' })])
  await mountRow($, 'Edit', REFUSED, { isErrored: true }, '/p/c.txt', 'e1')
  const after = await mountGroup($, 'r3', [call('r3', 'Read', { file_path: '/p/d.txt' }), call('b1', 'Bash', { command: 'npm test', description: 'Run the auth tests' }, { isRunning: true })])
  expect(await textOf(first, 'r1')).toBe('◼ Used 1 tool')
  expect(await textOf(after, 'r3')).toBe('┌ Used 1 tool')
  expect(await after.find({ type: 'Text', text: 'Run the auth tests' })).toBeDefined()
})

test('a group and a finish row mounted in one tick fold into the group, which owns the run', async ($, on) => {
  finished(on)
  blinks(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  await said($, 'm1')
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', ...npmTest } as any)
  await $.tool.call({ tool: 'Read', tool_use_id: 'r1', file_path: '/p/a.txt' } as any)
  const grp = mountGroup($, 'g1', [call('r1', 'Read', { file_path: '/p/a.txt' }, { isRunning: true, output: undefined })])
  const fin = finishRow($, 's1', DONE)
  const [row, owner] = await Promise.all([grp, fin])
  await row.redraw({ calls: [call('r1', 'Read', { file_path: '/p/a.txt' })], isActive: false, isExpanded: false })
  expect(await textOf(row, 'g1')).toBe('◼ Read (1 file) · Finished (1)')
  expect(await textOf(owner, 'n1')).toBeUndefined()
  expect(await owner.find({ type: 'Box' })).toBeDefined()
})

test('two finish rows in one run both count', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, DONE)
  await shellNotice($, undefined, { command: 'npm run lint', run_in_background: true }, DONE, 'n2', 's2')
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command) · Finished (2)')
})

const failBash = (ui: any, id: string, command: string) =>
  ui.redraw({ tool_use_id: id, tool: 'Bash', input: { command }, output: { stdout: '', stderr: 'x' }, isRunning: false, isErrored: true, isInterrupted: false })
const KILLED = { status: 'killed' }

test('a killed finish row counts as stopped in the header', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, KILLED)
  await endBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command) · Finished (1) · 1 stopped')
  expect((await a.find({ type: 'Text', text: /^◼$/, in: 'fold:b1' }))?.props.color).toBe('inactive')
})

test('a failed finish row counts with the failed calls', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'make build')
  await shellNotice($, undefined, npmTest, { status: 'failed' })
  await failBash(a, 'b1', 'make build')
  expect(await textOf(a, 'b1')).toBe('◼ Ran (1 command) · Finished (1) · 2 failed')
})

test('the open tree lists a finish row at its place in draw order', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'git status')
  await shellNotice($, undefined, { command: 'make build', run_in_background: true }, { status: 'failed', durationMs: 12_000 })
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(a, 'b1', 'git status')
  await endBash(b, 'b2', 'ls docs')
  await click(a, 'fold:b1')
  expect(await treeOf(a)).toEqual(['  ├ git status', '  ├ make build  failed · 12s', '  └ ls docs'])
})

test('a killed finish row with no duration shows its state alone in the tree', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'npm test')
  await shellNotice($, undefined, { command: 'tail -f trace.log', run_in_background: true }, KILLED)
  await endBash(a, 'b1', 'npm test')
  await click(a, 'fold:b1')
  expect((await treeOf(a)).at(-1)).toBe('  └ tail -f trace.log  stopped')
})

test('a long multi-line command in a finish row is clipped to its first line', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await said($, 'm0')
  const a = await liveBash($, 'b1', 'git status')
  await shellNotice($, undefined, { command: `echo ${'x'.repeat(200)}\nsecond line`, run_in_background: true }, DONE)
  await endBash(a, 'b1', 'git status')
  await click(a, 'fold:b1')
  const row = (await treeOf(a)).at(-1)!
  expect(row).toMatch(/^  [├└] .*…  done · 12s$/)
  expect(row).not.toContain('second line')
})

test('an old run placed first does not take a finish row, which starts its own run', async ($, on) => {
  finished(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await setRows($, on, 'detailed')
  await said($, 'm0')
  const old = await mountRow($, 'Bash', { stdout: '' }, { input: { command: 'npm run dev' } }, '/p/a.txt', 'b1')
  const fin = await shellNotice($, undefined, npmTest, DONE)
  const b = await liveBash($, 'b2', 'ls docs')
  await endBash(b, 'b2', 'ls docs')
  expect(await textOf(old, 'b1')).toBe('◼ Ran (1 command)')
  expect(await textOf(fin, 'n1')).toBe('◼ Finished (1) · Ran (1 command)')
})

for (const [tool, noun] of [['Bash', 'Ran (1 command)'], ['Read', 'Read (1 file)']] as const) {
  test(`a ${tool} call started by the engine and drawn with its output still counts as seen live`, async ($, on) => {
    finished(on)
    on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
    await setRows($, on, 'detailed')
    await said($, 'm0')
    await $.tool.call({ tool, tool_use_id: 'b1', command: 'ls', file_path: '/p/a.txt' } as any)
    const row = await mountRow($, tool, 'x', { input: { command: 'ls', file_path: '/p/a.txt' } }, '/p/a.txt', 'b1')
    await shellNotice($, undefined, npmTest, DONE)
    expect(await textOf(row, 'b1')).toBe(`◼ ${noun} · Finished (1)`)
  })
}

test('hideEditDiff false keeps the native shell finish row', async ($, on) => {
  finished(on)
  configured(on, { '/cfg/claudzilla.json': off })
  on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
  await $.session.start(start)
  await $.tool.call({ tool: 'Bash', tool_use_id: 's1', command: 'npm test', run_in_background: true } as any)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 's1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await textOf(ui)).toBe('native')
})

test('hideEditDiff false keeps the native notification row', async ($, on) => {
  finished(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await textOf(await notice($, { status: 'completed', durationMs: 12_000 }))).toBe('native')
})

// Counts the redraws the one blink timer asks for.
const blinks = (on: any) => {
  const w = { periods: 0, clock: mock.clock(on, { now: 0 }) }
  on('ui.invalidate', (_$: any, e: any, next: any) => (w.periods++, next(e)))
  return w
}

test("a running row's dot blinks with the clock", async ($, on) => {
  native(on)
  const { clock } = blinks(on)
  await setRows($, on, 'detailed')
  const ui = await mountRow($, 'WebSearch', undefined, { input: { query: 'q' }, isRunning: true })
  expect(await textOf(ui)).toBe('● Searching ("q")')
  await clock.advance(500)
  await ui.redraw()
  expect(await textOf(ui)).toBe('  Searching ("q")')
  await clock.advance(500)
  await ui.redraw()
  expect(await textOf(ui)).toBe('● Searching ("q")')
})

test('the blink timer stops once no running row is drawn, and never starts idle', async ($, on) => {
  native(on)
  const w = blinks(on)
  const ui = await mountRow($, 'WebSearch', searched, { input: { query: 'q' } })
  await w.clock.advance(2000)
  expect(w.periods).toBe(0)
  await ui.redraw({ tool_use_id: 'r1', tool: 'WebSearch', input: { query: 'q' }, output: undefined, isRunning: true, isErrored: false, isInterrupted: false })
  await w.clock.advance(500)
  expect(w.periods).toBeGreaterThan(0)
  await ui.redraw({ tool_use_id: 'r1', tool: 'WebSearch', input: { query: 'q' }, output: searched, isRunning: false, isErrored: false, isInterrupted: false })
  await w.clock.advance(1500)
  const stopped = w.periods
  await w.clock.advance(5000)
  expect(w.periods).toBe(stopped)
})

for (const [tool, output, input] of [
  ['Edit', patch('-a', '+b'), undefined],
  ['Write', created('a\n'), undefined],
  ['WebFetch', fetched, { url: 'https://example.com' }],
  ['WebSearch', searched, { query: 'q' }],
  ['Agent', agentDone, { description: 'd' }],
  ['Skill', { success: true, commandName: 's' }, { skill: 's' }],
] as const) {
  test(`an interrupted ${tool} with output, not errored, stays native`, async ($, on) => {
    native(on)
    expect(await drawn($, tool, output, { isInterrupted: true, ...(input && { input }) })).toBe('native')
  })
}

test('a fetch between edits joins their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  const web = await mountRow($, 'WebFetch', fetched, { input: { url: 'https://example.com' } }, '/p/a.txt', 'w1')
  const second = await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Fetched (1 page)  +2')
  expect(await textOf(web, 'w1')).toBeUndefined()
  expect(await textOf(second, 'e2')).toBeUndefined()
})

test('hideEditDiff false keeps the native fetch row', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'WebFetch', fetched, { input: { url: 'https://example.com' } })).toBe('native')
})
const on_ = JSON.stringify({ folio: { hideEditDiff: true } })

test('hideEditDiff false in the machine file keeps the native diff', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Edit', patch('-a', '+b'))).toBe('native')
})

test("a repo's local file wins over the shared and machine files", async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': on_, '/repo/.claude/claudzilla.json': on_, '/repo/.claude/claudzilla.local.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Edit', patch('-a', '+b'))).toBe('native')
})

test('hideEditDiff false keeps the native error row', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Edit', 'Error: it failed.', { isErrored: true })).toBe('native')
})

test('toolRows detailed in claudzilla.json draws today\'s row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Read (2 files)')
})

test('simple: finished calls fold to one faint Used line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/c.txt', 'e1')
  expect(await textOf(first, 'r1')).toBe('◼ Used 3 tools  +1')
  for (const text of [/^◼$/, /^Used 3 tools$/, /^\+1$/]) expect((await first.find({ type: 'Text', text, in: 'fold:r1' }))?.props.color).toBe('#4f5c68')
})

test('simple: a failed call adds · 1 failed in the same faint line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', { isErrored: true }, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools · 1 failed')
  expect((await first.find({ type: 'Text', text: /^1 failed$/, in: 'fold:r1' }))?.props.color).toBe('#4f5c68')
})

test('simple: an open summary keeps the tree and reads ◻', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Edit', patch('+b'), {}, '/p/b.txt', 'e1')
  await click(first, 'fold:r1')
  expect(await textOf(first, 'r1')).toBe('◻ Used 2 tools  +1')
  expect(await treeOf(first)).toEqual(['  ├ Read (a.txt)', '  └ Updated (b.txt)  +1'])
})

test('simple: between calls the last call keeps the work line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'c1', reads('c2', 'c3'), { isActive: true })
  expect(await textOf(grp, 'c1')).toBe('┌ Used 1 tool')
  expect(await grp.find({ type: 'Text', text: 'Reading b.txt' })).toBeDefined()
})

test('simple: between calls the held call keeps its failure and counts out of the summary', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const calls = [...reads('c2', 'c3'), call('e1', 'Edit', { file_path: '/p/c.txt' }, { output: patch('+b') })]
  const grp = await mountGroup($, 'c1', calls, { isActive: true })
  expect(await textOf(grp, 'c1')).toBe('┌ Used 2 tools')
  await grp.redraw({ calls, isActive: false, isExpanded: false })
  expect(await textOf(grp, 'c1')).toBe('◼ Used 3 tools  +1')
})

test('simple: calls that have not started are not counted', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const [first, second] = reads('r1', 'r2')
  const waiting = { output: undefined }
  const grp = await mountGroup($, 'r1', [first, { ...second, ...waiting }, call('r3', 'Read', { file_path: '/p/c.txt' }, waiting)], { isActive: true })
  expect(await textOf(grp, 'r1')).toBe('┌ Used 1 tool')
  expect(await grp.find({ type: 'Text', text: 'Reading c.txt' })).toBeDefined()
})

test("simple: a call with no input yet leaves the last call's work line up", async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'r1', [...reads('r1', 'r2'), call('r3', 'Read', {}, { output: undefined })], { isActive: true })
  expect(await textOf(grp, 'r1')).toBe('┌ Used 1 tool')
  expect(await grp.find({ type: 'Text', text: 'Reading b.txt' })).toBeDefined()
})

// Edits draw as rows of their own, with no live flag: the turn's own steps tell a pause from the end.
const pausedEdits = async ($: any, on: any, chunks: object[] = []) => {
  native(on)
  let sent: object[] = []
  on('turn.complete', () => ({ text: '' }))
  on('turn.step', async function* (_: any, e: any) { yield* sent; return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  await setRows($, on, 'simple')
  const step = async () => { for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any)); }
  await step()
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  sent = chunks
  return { first, step }
}

test('simple: between edits the last edit keeps the work line until the turn ends', async ($, on) => {
  const { first } = await pausedEdits($, on)
  expect(await textOf(first, 'e1')).toBe('┌ Used 1 tool  +1')
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeDefined()
  await $.turn.complete({ turnId: 't1', reason: 'answer' } as any)
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
})

test("simple: a lone Edit that has not started draws its work line, not Claude Code's row", async ($, on) => {
  native(on)
  const step = mainSteps($, on)
  await setRows($, on, 'simple')
  await step()
  const ui = await mountRow($, 'Edit', undefined, {}, '/p/a.txt', 'e1')
  expect(await ui.find({ type: 'Text', text: 'Updating a.txt' })).toBeDefined()
  expect(await nativeText(ui)).toBeUndefined()
})

test("simple: the held work line goes at the streamed reply's first line break", async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Done.' }, { kind: 'text', index: 0, text: '\n\nBoth files' }])
  await step()
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeUndefined()
})

test('simple: a one-line status sentence keeps the held work line while it streams', async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Now c.txt.' }])
  await step()
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeDefined()
})

test('simple: a status sentence after a call does not count the line break before it', async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Now c.txt.\n\n' }, { kind: 'tool', index: 1, id: 'e3', name: 'Edit' }, { kind: 'text', index: 2, text: 'Now d.txt.' }])
  await step()
  expect(await first.find({ type: 'Text', text: 'Updating b.txt' })).toBeDefined()
})

test('simple: a call after a longer text does not bring the held work line back', async ($, on) => {
  const { first, step } = await pausedEdits($, on, [{ kind: 'text', index: 0, text: 'Done.\n\nNow c.txt.' }, { kind: 'tool', index: 1, id: 'e3', name: 'Edit' }])
  await step()
  await first.unmount()
  const redrawn = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect(await textOf(redrawn, 'e1')).toBe('◼ Used 2 tools  +2')
})

test('simple: the held work line goes once another row ends the run', async ($, on) => {
  const { first } = await pausedEdits($, on)
  await mountRow($, 'Agent', undefined, { isRunning: true, input: { description: 'Fix it', prompt: 'x' } }, '/p/a.txt', 'a1')
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
})

test('simple: a refused Edit ends the hold on the calls above it', async ($, on) => {
  const { first } = await pausedEdits($, on)
  await mountRow($, 'Edit', REFUSED, { isErrored: true }, '/p/c.txt', 'e3')
  expect(await textOf(first, 'e1')).toBe('◼ Used 2 tools  +2')
})

test('simple: with no frame the rows still reserve 2 columns', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect((await first.findAll({ type: 'Box' })).some((b: any) => b.props.width === 2)).toBe(true)
  expect(await textOf(first, 'r1')).toBe('◼ Used 2 tools')
})

const flatText = (n: any): string[] => typeof n === 'string' ? [n] : n.type === 'Text' ? [(n.children ?? []).join('')] : (n.children ?? []).flatMap(flatText)
// Label table. One running call alone in a group, so only the work line draws.
for (const [name, tool, input, want] of [
  ['a read', 'Read', { file_path: '/p/a.txt' }, 'Reading a.txt'],
  ['a grep', 'Grep', { pattern: 'TODO' }, 'Searching TODO'],
  ['an edit', 'Edit', { file_path: '/p/a.txt' }, 'Updating a.txt'],
  ['an edit with no input', 'Edit', {}, 'Updating'],
  ['a write', 'Write', { file_path: '/p/b.txt' }, 'Writing b.txt'],
  ['a fetch', 'WebFetch', { url: 'https://example.com/a?b' }, 'Fetching example.com'],
  ['a search', 'WebSearch', { query: 'example domain' }, 'Searching "example domain"'],
  ['a command with a description', 'Bash', { command: 'npm test', description: 'Run the auth tests' }, 'Run the auth tests'],
  ['a command without one', 'Bash', { command: 'npm test\necho hi' }, 'npm test'],
  ['a command with no input', 'Bash', {}, 'Running'],
  ['an MCP call', 'mcp__easel__chart', {}, 'Calling chart'],
  ['a message', 'SendMessage', { to: 'nutmeg-owl', message: 'hi' }, 'Sending nutmeg-owl'],
  ['a stop', 'TaskStop', { task_id: 'b1' }, 'Stopping b1'],
  ['a tool the fold does not know', 'ToolSearch', { query: 'x' }, 'ToolSearch'],
  ['a blank description', 'Bash', { command: 'npm test', description: ' \n ' }, 'npm test'],
] as const) {
  test(`simple: a running ${name} names its work`, async ($, on) => {
    native(on)
    await setRows($, on, 'simple')
    const grp = await mountGroup($, 'g1', [call('c1', tool, input, { isRunning: true })])
    expect(await grp.find({ type: 'Text', text: want })).toBeDefined()
    expect(await keys(grp)).toEqual([])
  })
}

test('simple: a finished Read and a running Bash make a corner and a work line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const first = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: 'npm test', description: 'Run the auth tests' }, { isRunning: true })])
  expect(await textOf(first, 'r1')).toBe('┌ Used 1 tool')
  expect((await first.find({ type: 'Text', text: /^┌$/, in: 'fold:r1' }))?.props.color).toBe('promptBorder')
  expect((await first.find({ type: 'Text', text: 'Run the auth tests' }))?.props.color).toBe('#808286')
})

test('simple: the work line mark is claude-coloured and blinks off', async ($, on) => {
  native(on)
  const { clock } = blinks(on)
  await setRows($, on, 'simple')
  const first = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' }), call('r2', 'Read', { file_path: '/p/b.txt' }, { isRunning: true })])
  expect((await first.find({ type: 'Text', text: '◼' }))?.props.color).toBe('claude')
  await clock.advance(500)
  await first.redraw()
  expect(await first.find({ type: 'Text', text: '◼' })).toBeUndefined()
})

test('simple: with a section open, the rail cell is │ and the work mark is ◼ or blank', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'simple')
  await head($, 'h1')
  const fold = await mountGroup($, 'r1', [call('r1', 'Read', { file_path: '/p/a.txt' }), call('r2', 'Read', { file_path: '/p/b.txt' }, { isRunning: true })])
  const cell = (await fold.findAll({ type: 'Box' })).find((b: any) => b.props.width === 2)
  const marks = flatText(cell)
  expect(marks[0]).toBe('│')
  expect(['◼', ' ']).toContain(marks[1])
})

test('simple: a running command starting with a blank line names its first real line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'g1', [call('c1', 'Bash', { command: '\necho hi' }, { isRunning: true })])
  expect(await grp.find({ type: 'Text', text: 'echo hi' })).toBeDefined()
  expect(await grp.find({ type: 'Text', text: /Used/ })).toBeUndefined()
})

test('simple: a long work line is cut with an ellipsis at 40 columns', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'g1', [call('c1', 'Bash', { command: 'x', description: 'Run '.repeat(30) }, { isRunning: true })], {}, 40)
  const text = (await grp.findAll({ type: 'Text' })).map((t: any) => t.text).find((t: string) => t.startsWith('Run '))
  expect(text?.endsWith('…')).toBe(true)
  expect(width(text)).toBeLessThanOrEqual(38)
})

test('simple: a multi-line description is cut to its first line', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const grp = await mountGroup($, 'g1', [call('c1', 'Bash', { command: 'x', description: '  First line\nsecond line' }, { isRunning: true })])
  expect(await grp.find({ type: 'Text', text: /second line/ })).toBeUndefined()
  expect(await grp.find({ type: 'Text', text: 'First line' })).toBeDefined()
})

for (const mode of ['simple', 'detailed'] as const) {
  test(`${mode}: a group of only hidden calls draws nothing`, async ($, on) => {
    native(on)
    await setRows($, on, mode)
    const grp = await mountGroup($, 'g1', [call('i1', 'mcp__margin__intent', {})])
    expect(await grp.find({ type: 'Text', text: /◼|Used|Ran/ })).toBeUndefined()
    expect(await grp.find({ type: 'Client' })).toBeUndefined()
  })
}

test('simple: a lone running Bash that writes keeps its work line after the edits are recorded', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'a\nb\n'))
  await startRows($, on)
  await bash($, 'echo b >> a.txt')
  const ui = await useRow($, call('b1', 'Bash', { command: 'echo b >> a.txt' }, { isRunning: true, output: undefined }))
  expect(await ui.find({ type: 'Text', text: 'echo b >> a.txt' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'native' })).toBeUndefined()
})

test('simple: between calls the held work line keeps blinking', async ($, on) => {
  native(on)
  const w = blinks(on)
  await setRows($, on, 'simple')
  await mountGroup($, 'r1', [...reads('r1', 'r2')], { isActive: true })
  const before = w.periods
  await w.clock.advance(500)
  expect(w.periods).toBeGreaterThan(before)
})

test('rows drawn before the config read redraw once it changes toolRows', async ($, on) => {
  native(on)
  const w = blinks(on)
  await setRows($, on, 'detailed')
  expect(w.periods).toBeGreaterThan(0)
})

test('simple: a lone running Edit draws its work line, not a dot row', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Edit', undefined, { isRunning: true, input: { file_path: '/p/a.txt' } }, '/p/a.txt', 'e1')
  expect(await ui.find({ type: 'Text', text: 'Updating a.txt' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '●' })).toBeUndefined()
})

test('simple: a lone running Read draws Reading, not a dot', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Read', undefined, { isRunning: true, input: { file_path: '/p/a.txt' } }, '/p/a.txt', 'r1')
  expect(await ui.find({ type: 'Text', text: 'Reading a.txt' })).toBeDefined()
})

test('simple: a lone running Bash draws its description in place of Claude Code\'s row', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Bash', undefined, { isRunning: true, input: { command: 'npm test', description: 'Run the auth tests' } }, '/p/a.txt', 'b1')
  expect(await ui.find({ type: 'Text', text: 'Run the auth tests' })).toBeDefined()
  expect(await nativeText(ui)).toBeUndefined()
})

test('simple: a running Bash with no command draws Running, never undefined', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Bash', undefined, { isRunning: true, input: {} }, '/p/a.txt', 'b1')
  expect(await ui.find({ type: 'Text', text: 'Running' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /undefined/ })).toBeUndefined()
})

test('simple: a lone running SendMessage names its recipient', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'SendMessage', undefined, { isRunning: true, input: { to: 'nutmeg-owl', message: 'hi' } }, '/p/a.txt', 's1')
  expect(await ui.find({ type: 'Text', text: 'Sending nutmeg-owl' })).toBeDefined()
})

test('simple: a running margin intent call draws no work line', async ($, on) => {
  native(on)
  engineTurn(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'mcp__margin__intent', undefined, { isRunning: true, input: {} }, '/p/a.txt', 'i1')
  expect(await ui.find({ type: 'Text', text: /^Calling/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '◼' })).toBeUndefined()
})

test('simple: off fullscreen a lone running Edit keeps its dot row', async ($, on) => {
  native(on)
  await setRows($, on, 'simple')
  const ui = await mountRow($, 'Edit', undefined, { isRunning: true, input: { file_path: '/p/a.txt' } }, '/p/a.txt', 'e1', PRINTED)
  expect(await textOf(ui)).toBe('● Updating (a.txt)')
})

test('hideEditDiff false wins over toolRows simple', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ folio: { hideEditDiff: false, toolRows: 'simple' } }) })
  await $.session.start(start)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'Read', 'x', {}, '/p/b.txt', 'r2')
  expect(await textOf(first, 'r1')).toBe('native')
})

// /reload-plugins runs no session.start: the first row drawn reads the config.
for (const [name, folio, want] of [
  ['hideEditDiff false', { hideEditDiff: false }, 'native'],
  ['toolRows detailed', { toolRows: 'detailed' }, '◼ Edited (1 file)  +1 −1'],
] as const) {
  test(`${name} holds with no session.start`, async ($, on) => {
    native(on)
    configured(on, { '/cfg/claudzilla.json': JSON.stringify({ folio }) })
    const ui = await mountRow($, 'Edit', patch('-a', '+b'))
    await sxSettle()
    await ui.redraw()
    expect(await textOf(ui)).toBe(want)
  })
}

test('a bad config file or value leaves the default', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': '{ nope', '/repo/.claude/claudzilla.json': JSON.stringify({ folio: { hideEditDiff: 'no', toolRows: 'detailed' } }) })
  await $.session.start(start)
  expect(await drawn($, 'Edit', patch('-a', '+b'))).toBe('◼ Edited (1 file)  +1 −1')
})

const lit = async ($: any) => {
  const ui = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await ui.resize({ columns: 60, rows: 1, in: 'fold:e1' })
  await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'fold:e1' })
  return (await ui.find({ type: 'Box', in: 'fold:e1' }))?.props.backgroundColor
}

test('a palette lit colours the fold row under the pointer', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { lit: '#112233' } } }) })
  await $.session.start(start)
  expect(await lit($)).toBe('#112233')
})

test('a palette faint colours an agent row as and effort', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { faint: '#112233' } } }) })
  await spawnAgent($, on, 'claude-opus-5-5', 'high')
  await $.session.start(start)
  const ui = await mountRow($, 'Agent', undefined, { input: { description: 'Fix login bug' }, isRunning: true }, '/p/a.txt', 'a1')
  for (const part of [/^as$/, /^high$/]) expect((await ui.find({ type: 'Text', text: part }))?.props.color).toBe('#112233')
})

test('a palette in a repo file is not read', async ($, on) => {
  native(on)
  configured(on, { '/repo/.claude/claudzilla.json': JSON.stringify({ palette: { shared: { lit: '#112233' } } }) })
  await $.session.start(start)
  expect(await lit($)).toBe('#0f1c28')
})

test('a bad palette value keeps the default, silently', async ($, on) => {
  const toasts: string[] = []
  native(on)
  configured(on, { '/cfg/claudzilla.json': JSON.stringify({ palette: { shared: { lit: 'red' } } }) })
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  await $.session.start(start)
  expect(await lit($)).toBe('#0f1c28')
  expect(toasts).toEqual([])
})

for (const [command, want] of [
  ["sed -i 's/a/b/' a.txt", ['a.txt']],
  ["sed -i.bak -e 's/a/b/' -e 's/c/d/' a.txt b.txt", ['a.txt', 'b.txt']],
  ["sed -Ei 's/a/b/' a.txt", ['a.txt']],
  ['echo x > a.txt', ['a.txt']],
  ['echo x >> a.txt && echo y >b.txt', ['a.txt', 'b.txt']],
  ['printf x > "my file.txt"', ['my file.txt']],
  ['echo x | tee -a a.txt b.txt', ['a.txt', 'b.txt']],
  ["cat > a.txt <<'EOF'\nline > not.txt\nEOF", ['a.txt']],
  ['cat <<EOF > a.txt\nx\nEOF\necho done', ['a.txt']],
  ["cd sub && sed -i 's/a/b/' ./a.txt", ['sub/a.txt']],
  ['cd /abs && echo x > a.txt', ['/abs/a.txt']],
  ["cd sub; sed -i 's/a/b/' a.txt", ['sub/a.txt']],
  ['ls 2>/dev/null; echo x >&2; echo y > /dev/null', []],
  ["sed 's/a/b/' a.txt", []],
  ['grep -n x a.txt | head', []],
  ['echo "a > b"', []],
  ["echo 'x >> y' | cat", []],
] as const) {
  test(`writeTargets finds ${JSON.stringify(want)} in ${JSON.stringify(command)}`, () => {
    expect(writeTargets(command)).toEqual([...want])
  })
}

test('writeTargets expands a leading cd to ~ with the home folder', () => {
  expect(writeTargets('cd ~/w; echo x >> a.txt', '/home/u')).toEqual(['/home/u/w/a.txt'])
  expect(writeTargets('cd ~ && echo x > a.txt', '/home/u')).toEqual(['/home/u/a.txt'])
})
const rowsOf = async (ui: any) => (await ui.findAll({ type: 'Text', text: /^● / })).map((t: any) => t.text)

for (const [name, command, before, after, want] of [
  ['an edit', "sed -i 's/a/b/' a.txt", { '/p/a.txt': 'a\nc\n' }, { '/p/a.txt': 'b\nc\n' }, ['◼ Ran (1 command) · Edited (1 file)  +1 −1']],
  ['a new file', 'printf "x\\ny\\n" > new.txt', {}, { '/p/new.txt': 'x\ny\n' }, ['◼ Ran (1 command) · Edited (1 file)  +2']],
  ['two files', 'echo x | tee a.txt sub/b.txt', { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\nx\n', '/p/sub/b.txt': 'x\n' }, ['◼ Ran (1 command) · Edited (2 files)  +2']],
  ['a cd first', 'cd sub && echo x >> b.txt', { '/p/sub/b.txt': 'a\nb\n' }, { '/p/sub/b.txt': 'x\n' }, ['◼ Ran (1 command) · Edited (1 file)  +1 −2']],
  // The same name under the session root stays untouched: the write lands in the cd target.
  ['a cd to ~ then ;', 'cd ~/w; echo x >> b.txt', { '/home/u/w/b.txt': 'a\n', '/p/b.txt': 'a\n' }, { '/home/u/w/b.txt': 'a\nx\n' }, ['◼ Ran (1 command) · Edited (1 file)  +1']],
] as const) {
  test(`a Bash call that writes ${name} folds into a Ran header that counts its files`, async ($, on) => {
    native(on)
    on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
    bashFs(on, { ...DETAILED_FILE, ...before }, files => Object.assign(files, after))
    await startRows($, on)
    await bash($, command)
    expect([await textOf(await useRow($, call('b1', 'Bash', { command })), 'fold:b1')]).toEqual([...want])
  })
}

// A standalone Bash call that wrote two files, folded.
async function twoWrites($: any, on: any, viewport: object = VIEW, pin = false) {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n', ...(pin ? DETAILED_FILE : {}) }, files => Object.assign(files, { '/p/a.txt': 'a\nx\n', '/p/sub/b.txt': 'x\n' }))
  if (pin) await startRows($, on)
  await bash($, 'echo x | tee a.txt sub/b.txt')
  return $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1', props: call('b1', 'Bash', { command: 'echo x | tee a.txt sub/b.txt' }), viewport })
}

test('a press on a standalone Bash write of two files opens a tree of them, and a file row shows its diff', async ($, on) => {
  const list = shows(on)
  const ui = await twoWrites($, on, VIEW, true)
  expect(await treeOf(ui)).toEqual([])
  await click(ui, 'fold:b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◻ Ran (1 command) · Edited (2 files)  +2')
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1', '  └ Created (sub/b.txt)  +1'])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,1 +1,2 @@\n a\n+x' }])
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual([])
})

test('a press on a standalone Bash write of one file shows its diff', async ($, on) => {
  native(on)
  const list = shows(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt')
  const ui = await useRow($, call('b1', 'Bash', { command: 'echo b > a.txt' }))
  await click(ui, 'fold:b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◻ Ran (1 command) · Edited (1 file)  +1 −1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  expect(list).toEqual([])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,1 +1,1 @@\n-a\n+b' }])
})

test('a Ran header draws its counts apart from the cut, so a narrow row never cuts them', async ($, on) => {
  const ui = await twoWrites($, on, VIEW, true)
  await ui.resize({ columns: 20, rows: 1, in: 'fold:b1' })
  const texts = await ui.findAll({ type: 'Text', in: 'fold:b1' })
  expect(texts.find((t: any) => t.props?.wrap === 'truncate-end')?.text).toBe('◼ Ran (1 command) · Edited (2 files)')
  expect(texts.find((t: any) => t.props?.wrap === 'truncate')?.text).toBe('  +2')
})

test('a standalone Bash write of one file too big for a diff opens a plain file row', async ($, on) => {
  native(on)
  const list = shows(on)
  bashFs(on, { '/p/a.txt': lines(2100) }, files => (files['/p/a.txt'] = lines(2100, 4)))
  await bash($, "sed -i 's/l5/X/' a.txt")
  const ui = await useRow($, call('b1', 'Bash', { command: "sed -i 's/l5/X/' a.txt" }))
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  expect(list).toEqual([])
})

test('off the fullscreen layout a standalone Bash write keeps a plain row per file', async ($, on) => {
  const ui = await twoWrites($, on, { columns: 80, rows: 20 })
  expect(await rowsOf(ui)).toEqual(['● Updated (a.txt)  +1', '● Created (sub/b.txt)  +1'])
})

test('a group holding a Bash edit folds into one row with its counts', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n', ...DETAILED_FILE }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, "sed -i 's/a/b/' a.txt", 'b1')
  const calls = [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: "sed -i 's/a/b/' a.txt" }), call('b2', 'Bash', { command: 'ls' })]
  const ui = await group($, calls)
  expect(await textOf(ui, `fold:g${groups}`)).toBe('◼ Read (1 file) · Ran (2 commands) · Edited (1 file)  +1 −1')
  expect((await ui.find({ type: 'Box' }))?.props.marginTop).toBe(1)
  expect(await treeOf(ui)).toEqual([])
})

test('a group whose Bash write changed nothing still folds, with no counts', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/c.txt': 'c\n' })
  await startRows($, on)
  await bash($, "sed -i 's/x/y/' c.txt", 'b2')
  expect(await groupOf($, [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b2', 'Bash', { command: "sed -i 's/x/y/' c.txt" })])).toBe('◼ Read (1 file) · Ran (1 command)')
})

test('a click on the group opens a tree of its calls, and another closes it', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, files => {
    if (files['/p/a.txt'] === 'a\n') Object.assign(files, { '/p/a.txt': 'b\n', '/p/sub/b.txt': 'x\n' })
  })
  await startRows($, on)
  await bash($, 'echo x | tee a.txt sub/b.txt', 'b1')
  await bash($, "sed -i 's/x/y/' c.txt", 'b2')
  const long = `echo ${'x'.repeat(200)}`
  const calls = [call('b1', 'Bash', { command: 'echo x | tee a.txt sub/b.txt' }), call('b2', 'Bash', { command: "sed -i 's/x/y/' c.txt" }),
    call('b3', 'Bash', { command: 'ls -la\nmore' }), call('r1', 'Read', { file_path: '/p/sub/a.txt' }), call('g1', 'Grep', { pattern: 'foo', path: '/p' }),
    call('b4', 'Bash', { command: long }), call('b5', 'Bash', { command: 'false' }, { isErrored: true }),
    call('b6', 'Bash', { command: 'sleep 9' }, { isInterrupted: true })]
  const ui = await group($, calls)
  const at = `fold:g${groups}`
  await click(ui, at)
  expect(await textOf(ui, at)).toBe('◻ Ran (6 commands) · Edited (2 files) · Read (1 file) · Searched (1 pattern) · 1 failed  +2 −1')
  const rows = await treeOf(ui)
  expect(rows.slice(0, 6)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  ├ Created (sub/b.txt)  +1', "  ├ sed -i 's/x/y/' c.txt", '  ├ ls -la', '  ├ Read (sub/a.txt)', '  ├ Grep (foo)'])
  expect(rows[6]).toMatch(/^  ├ echo x+…$/)
  expect(rows[6]!.length).toBeLessThanOrEqual(VIEW.columns)
  expect(rows.slice(7)).toEqual(['  ├ false  failed', '  └ sleep 9  interrupted'])
  expect((await ui.find({ type: 'Text', text: /^failed$/ }))?.props.color).toBe('error')
  await click(ui, at)
  expect(await textOf(ui, at)).toBe('◼ Ran (6 commands) · Edited (2 files) · Read (1 file) · Searched (1 pattern) · 1 failed  +2 −1')
  expect(await treeOf(ui)).toEqual([])
})

// A group of a Bash edit of b1 and an ls, folio's fold opened.
const bashTree = async ($: any, on: any, before: Record<string, string>, command: string, write: Record<string, string>) => {
  native(on)
  bashFs(on, { ...before }, files => Object.assign(files, write))
  await bash($, command, 'b1')
  const ui = await group($, [call('b2', 'Bash', { command: 'ls' }), call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command })])
  await click(ui, `fold:g${groups}`)
  return ui
}
const lines = (n: number, at = -1) => Array.from({ length: n }, (_, i) => (i === at ? 'X' : `l${i + 1}`)).join('\n') + '\n'

test('a press on a Bash edit row in a group shows its diff in margin', async ($, on) => {
  const list = shows(on)
  const ui = await bashTree($, on, { '/p/a.txt': lines(9) }, "sed -i 's/l5/X/' a.txt", { '/p/a.txt': lines(9, 4) })
  expect(list).toEqual([])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -2,7 +2,7 @@\n l2\n l3\n l4\n-l5\n+X\n l6\n l7\n l8' }])
})

test('a Bash edit diff splits changes far apart into hunks', async ($, on) => {
  const list = shows(on)
  const ui = await bashTree($, on, { '/p/a.txt': lines(20) }, 'x > a.txt', { '/p/a.txt': lines(20).replace('l2\n', 'Y\n').replace('l19\n', '') })
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,5 +1,5 @@\n l1\n-l2\n+Y\n l3\n l4\n l5\n@@ -16,5 +16,4 @@\n l16\n l17\n l18\n-l19\n l20' }])
})

test('a file a Bash call made shows as all added lines', async ($, on) => {
  const list = shows(on)
  const ui = await bashTree($, on, {}, 'printf "x\\ny\\n" > a.txt', { '/p/a.txt': 'x\ny\n' })
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -0,0 +1,2 @@\n+x\n+y' }])
})

test("a group's last Bash edit row keeps its corner when pressed", async ($, on) => {
  shows(on)
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n' }, 'echo b > a.txt', { '/p/a.txt': 'b\n' })
  expect(await treeOf(ui)).toEqual(['  ├ ls', '  ├ Read (a.txt)', '  └ Updated (a.txt)  +1 −1'])
  await click(ui, 'file:b1:0')
  expect((await treeOf(ui))[2]).toBe('  └ Updated (a.txt)  +1 −1')
})

test('only Bash edit rows in a group take a press: commands and reads stay plain text', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n' }, 'echo b > a.txt', { '/p/a.txt': 'b\n' })
  expect((await ui.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual([`fold:g${groups}`, 'file:b1:0'])
})

test('closing a group closes its file rows', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n' }, 'echo b > a.txt', { '/p/a.txt': 'b\n' })
  await click(ui, `fold:g${groups}`)
  expect(await treeOf(ui)).toEqual([])
})

test('a Bash edit of a file too big to diff keeps its row, which opens nothing', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': lines(2001) }, "sed -i 's/l5$/X/' a.txt", { '/p/a.txt': lines(2001, 4) })
  expect(await treeOf(ui)).toEqual(['  ├ ls', '  ├ Read (a.txt)', '  └ Updated (a.txt)  +1 −1'])
  expect((await ui.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual([`fold:g${groups}`])
})

test('emptying a long file takes the cheap count, with no line-by-line diff', async ($, on) => {
  const ui = await bashTree($, on, { '/p/a.txt': 'a\n'.repeat(25_000) }, ': > a.txt', { '/p/a.txt': '' })
  expect((await treeOf(ui)).at(-1)).toBe('  └ Updated (a.txt)  −25000')
  expect((await ui.findAll({ type: 'Client' })).map((x: any) => x.key)).toEqual([`fold:g${groups}`])
})

test('a live group reads Running with a blinking dot, then Ran once done', async ($, on) => {
  native(on)
  const { clock } = blinks(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt', 'b1')
  const edit = call('b1', 'Bash', { command: 'echo b > a.txt' })
  const sleep = call('b2', 'Bash', { command: 'sleep 9' }, { isRunning: true, output: undefined })
  const ui = await group($, [edit, sleep], { isActive: true })
  const at = `fold:g${groups}`
  expect(await textOf(ui, at)).toBe('◼ Running (2 commands) · Edited (1 file)  +1 −1')
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: at }))?.props.color).toBe('claude')
  await clock.advance(500)
  await ui.redraw()
  expect(await textOf(ui, at)).toBe('  Running (2 commands) · Edited (1 file)  +1 −1')
  await click(ui, at)
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  └ sleep 9'])
  await ui.redraw({ calls: [edit, { ...sleep, isRunning: false, output: { stdout: '' } }], isActive: false, isExpanded: false })
  expect(await textOf(ui, at)).toBe('◻ Ran (2 commands) · Edited (1 file)  +1 −1')
  expect((await ui.find({ type: 'Text', text: /^◻$/, in: at }))?.props.color).toBe('success')
})

test('a group with no Bash write folds too, one part per tool kind in first-call order', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  await startRows($, on)
  await bash($, 'ls', 'b3')
  const calls = [call('r1', 'Read', { file_path: '/p/a.txt' }), call('g1', 'Grep', { pattern: 'foo' }), call('b3', 'Bash', { command: 'ls' }),
    call('g2', 'Glob', { pattern: '*.ts' }), call('r2', 'Read', { file_path: '/p/b.txt' }), call('w1', 'WebFetch', { url: 'https://x.dev' })]
  expect(await groupOf($, calls)).toBe('◼ Read (2 files) · Searched (2 patterns) · Ran (1 command) · Fetched (1 page)')
})

test('a mixed group header says Running for the kind still going and the done label for the rest', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolGroup', requestId: 'c1',
    props: { calls: [call('c2', 'Bash', { command: 'a' }, { isRunning: true }), call('c3', 'Read', { file_path: '/p/a.txt' })], isActive: false, isExpanded: false }, viewport: VIEW })
  expect(await textOf(ui, 'c1')).toBe('◼ Running (1 command) · Read (1 file)')
})

test('a group with a failed call counts it after the kinds and colours the mark error', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await group($, [call('c2', 'Bash', { command: 'a' }, { isErrored: true }), call('c3', 'Read', { file_path: '/p/a.txt' })])
  const at = `fold:g${groups}`
  expect(await textOf(ui, at)).toBe('◼ Ran (1 command) · Read (1 file) · 1 failed')
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: at }))?.props.color).toBe('error')
})

test('a failed call mid-tree keeps the trunk beside its error lines', async ($, on) => {
  native(on)
  const ui = await group($, [call('c2', 'Bash', { command: 'a' }, { isErrored: true, output: { stderr: 'e1\ne2' } }), call('c3', 'Read', { file_path: '/p/a.txt' })])
  await click(ui, `fold:g${groups}`)
  const rows = (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.wrap === 'truncate-end').map((x: any) => x.text)
  expect(rows).toEqual(['  ├ a  failed', '  │ e1', '  │ e2', '  └ Read (a.txt)'])
})

test('a done group mark is the success colour', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const ui = await group($, [call('c2', 'Read', { file_path: '/p/a.txt' }), call('c3', 'Read', { file_path: '/p/b.txt' })])
  expect((await ui.find({ type: 'Text', text: /^◼$/, in: `fold:g${groups}` }))?.props.color).toBe('success')
})

test('two web fetches read Fetched (2 pages)', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('c2', 'WebFetch', { url: 'https://a.dev' }), call('c3', 'WebFetch', { url: 'https://b.dev' })])).toBe('◼ Fetched (2 pages)')
})

test('a group of searches and mcp calls keeps the kinds apart', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const calls = [call('c1', 'Grep', { pattern: 'x' }), call('c2', 'WebSearch', { query: 'y' }), call('c3', 'mcp__a__b', {})]
  expect(await groupOf($, calls)).toBe('◼ Searched (1 pattern) · Searched (1 query) · Called (1 tool)')
})

test('hideEditDiff false keeps the native group', async ($, on) => {
  native(on)
  on('ui.render', { component: 'ToolGroup' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [`expanded:${e.props.isExpanded}`] }))
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await groupOf($, [call('c2', 'Read', { file_path: '/p/a.txt' }), call('c3', 'Bash', { command: 'a' })])).toBe('expanded:false')
})

test('a group names its edits and writes in the past tense', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  const calls = [call('e1', 'Edit', { file_path: '/p/a.txt' }), call('e2', 'Edit', { file_path: '/p/b.txt' }), call('w1', 'Write', { file_path: '/p/c.txt' })]
  await startRows($, on)
  expect(await groupOf($, calls)).toBe('◼ Edited (2 files) · Wrote (1 file)')
})

test('a live read-only group reads each kind in its running form', async ($, on) => {
  native(on)
  blinks(on)
  bashFs(on, { ...DETAILED_FILE })
  const calls = [call('r1', 'Read', { file_path: '/p/a.txt' }, { isRunning: true, output: undefined }), call('g1', 'Grep', { pattern: 'foo' }, { isRunning: true, output: undefined })]
  await startRows($, on)
  expect(await groupOf($, calls, { isActive: true })).toBe('◼ Reading (1 file) · Searching (1 pattern)')
})

test('a group with no calls stays the engine line', async ($, on) => {
  native(on)
  bashFs(on, {})
  expect(await groupOf($, [])).toBe('expanded:false')
})

test('an expanded group, as ctrl+o or --verbose draw it, stays native', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt', 'b1')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'echo b > a.txt' })], { isExpanded: true })).toBe('expanded:true')
})

test('off the fullscreen layout a group keeps the engine line, as a printed row cannot change', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt', 'b1')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'echo b > a.txt' })], {}, { columns: 80, rows: 20 })).toBe('expanded:false')
})

test("a folded group's calls as ctrl+o rows, one each, stay native", async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt', 'b1')
  await bash($, "sed -i 's/x/y/' c.txt", 'b2')
  const calls = [call('b1', 'Bash', { command: 'echo b > a.txt' }), call('b2', 'Bash', { command: "sed -i 's/x/y/' c.txt" }),
    call('b3', 'Bash', { command: 'ls' }), call('r1', 'Read', { file_path: '/p/a.txt' })]
  await groupOf($, calls)
  for (const c of calls) expect(await textOf(await useRow($, c, { isExpanded: true }), c.tool_use_id)).toBe('native')
})

test('a running Bash call drawn as its own row keeps its native row', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await drawn($, 'Bash', undefined, { isRunning: true, input: { command: 'sleep 9' } })).toBe('native')
})

test('an errored Bash edit folds with its writes counted and hides the engine block', async ($, on) => {
  const seen = seenResult(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, call('b1', 'Bash', { command }, { isErrored: true }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stderr: 'boom', bashEditDiff: { files: [] } }, isErrored: true }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  expect(seen.at(-1)).toEqual({ stderr: 'boom' })
})

test('a group of one errored Bash call reads failed, with its writes counted', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  expect(await groupOf($, [call('b1', 'Bash', { command }, { isErrored: true })])).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
})

test('the same errored Bash call as a row, then in a group, joins one run once', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await startRows($, on)
  await bash($, command)
  await useRow($, call('b1', 'Bash', { command }, { isErrored: true }))
  expect(await groupOf($, [call('b1', 'Bash', { command }, { isErrored: true })])).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
})

test('a live call as a row, then in a finished group with a new call, folds both calls on the rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await useRow($, call('b1', 'Bash', { command: 'ls' }, { isRunning: true, output: undefined }))
  const grp = await group($, [call('b1', 'Bash', { command: 'ls' }), call('b2', 'Bash', { command: 'pwd' })])
  expect(await textOf(grp, `fold:g${groups}`)).toBe('◼ Ran (2 commands)')
  expect(await rail(grp, OWN)).toBe(1)
})

test('a group of Edit calls in a run draws its calls through the fold', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const grp = await mountGroup($, 'c1', [call('c2', 'Edit', { file_path: '/p/a.txt' }, { output: patch('+b') }), call('c3', 'Edit', { file_path: '/p/b.txt' }, { output: patch('+c') })])
  await mountRow($, 'Edit', patch('+d'), {}, '/p/c.txt', 'e1')
  expect(await textOf(grp, 'c1')).toBe('◼ Edited (3 files)  +3')
})

test('an errored Bash edit off the fullscreen layout keeps its native row, not a success row', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  const command = 'echo b > a.txt; false'
  await bash($, command)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1',
    props: call('b1', 'Bash', { command }, { isErrored: true }), viewport: { ...VIEW, isFullscreen: false } })
  expect(await rowsOf(ui)).toEqual([])
})

test('an errored Bash edit off the fullscreen layout keeps the engine diff in its result', async ($, on) => {
  const seen = seenResult(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'), true)
  await bash($, 'echo b > a.txt; false')
  const output = { stderr: 'boom', bashEditDiff: { files: [] } }
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output, isErrored: true }, viewport: { ...VIEW, isFullscreen: false } })
  expect(seen.at(-1)).toEqual(output)
})

test('a parsed Bash write whose engine diff names its file by another path stays one row, not a script', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  const command = 'echo b > a.txt'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, call('b1', 'Bash', { command }, { output: { stdout: '', bashEditDiff: { files: [{ filePath: '/real/p/a.txt', hunks: [HUNK] }] } } }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
})

test('a reloaded errored Bash edit folds from the engine diff with its writes counted', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await textOf(await useRow($, reloaded('python fix.py', [HUNK], {}), { isErrored: true }), 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1')
})

test('a Bash write whose record the 500 cap dropped draws a Ran header, not the native row', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] += 'x\n'))
  await startRows($, on)
  await bash($, 'echo x >> a.txt', 'b0')
  for (let i = 1; i <= 501; i++) await bash($, 'echo x >> a.txt', `b${i}`)
  expect(await textOf(await useRow($, call('b0', 'Bash', { command: 'echo x >> a.txt' })), 'fold:b0')).toBe('◼ Ran (1 command)')
})

test('a group whose call ran and was interrupted reads done, not Running', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  await startRows($, on)
  expect(await groupOf($, [call('b1', 'Bash', { command: 'sleep 9' }, { isRunning: true, isInterrupted: true })])).toBe('◼ Ran (1 command) · interrupted')
})

test('a standalone Bash write that changed nothing folds as a plain command', async ($, on) => {
  native(on)
  bashFs(on, { '/p/c.txt': 'c\n' })
  await bash($, "sed -i 's/x/y/' c.txt")
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: "sed -i 's/x/y/' c.txt" })))).toEqual([])
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: '' }, isErrored: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBeUndefined()
})

test('a Bash write folio holds no record of, as after a reload, draws one Ran header and drops the engine block', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  const command = "sed -i 's/a/b/' a.txt\nmore"
  await startRows($, on)
  expect(await textOf(await useRow($, call('b1', 'Bash', { command })), 'fold:b1')).toBe('◼ Ran (1 command)')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: '' }, isErrored: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBeUndefined()
  expect(await rowsOf(await useRow($, call('b2', 'Bash', { command: 'ls' })))).toEqual([])
})

test('an errored Bash write folio holds no record of keeps its native row', async ($, on) => {
  native(on)
  bashFs(on, {})
  const command = "sed -i 's/a/b/' a.txt\nmore"
  expect(await textOf(await useRow($, call('b3', 'Bash', { command }, { isErrored: true })), 'b3')).toBe('native')
})

test('a Bash edit in ctrl+o outside a group, and its engine block, stay native', async ($, on) => {
  native(on)
  bashFs(on, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt')
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: 'x' }), { isExpanded: true }))).toEqual([])
  const result = async (extra: object) => {
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
      props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: '' }, isErrored: false, ...extra }, viewport: VIEW })
    const text = (await ui.find({ type: 'Text' }))?.text
    await ui.unmount()
    return text
  }
  expect(await result({ isExpanded: true })).toBe('native block')
  expect(await result({})).toBeUndefined()
})

test('a Bash call with no write target reads no file', async ($, on) => {
  native(on)
  const seen = bashFs(on, {})
  await bash($, 'ls -la | grep x')
  expect(seen.reads).toBe(0)
})

// Git repos at /p and /q: `head` is HEAD's text per file; status and show answer from it and the live files.
function gitFs(on: any, head: Record<string, string>, files: Record<string, string>, run: (files: Record<string, string>) => void = () => {}) {
  const seen = bashFs(on, files, run)
  const git = { statuses: 0, noRepo: false }
  on('process.run', (_: any, e: any) => {
    const argv: string[] = e.argv
    const top = argv[argv.indexOf('-C') + 1]!.startsWith('/q') ? '/q' : '/p'
    const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '' } })
    if (argv.includes('rev-parse')) return git.noRepo ? { value: { exitCode: 128, stdout: '', stderr: 'not a git repository' } } : ok(`${top}\n`)
    if (argv.includes('status')) {
      git.statuses++
      const rel = (f: string) => f.slice(top.length + 1)
      const rows = [...new Set([...Object.keys(head), ...Object.keys(files)])].filter(f => f.startsWith(`${top}/`)).flatMap(f =>
        !(f in head) ? [`?? ${rel(f)}`] : !(f in files) ? [` D ${rel(f)}`] : head[f] !== files[f] ? [` M ${rel(f)}`] : [])
      return ok(rows.map(r => `${r}\0`).join(''))
    }
    const shown = argv.find(a => a.startsWith('HEAD:'))
    if (shown) return `${top}/${shown.slice(5)}` in head ? ok(head[`${top}/${shown.slice(5)}`]!) : { value: { exitCode: 128, stdout: '', stderr: 'bad' } }
    return { value: { exitCode: 1, stdout: '', stderr: '' } }
  })
  return { seen, git }
}

test('a script that edits a clean tracked file keeps its command and output, and a press shows its diff from HEAD', async ($, on) => {
  native(on)
  const list = shows(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'python fix.py')
  const ui = await useRow($, call('b1', 'Bash', { command: 'python fix.py' }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/a.txt', diff: '@@ -1,1 +1,1 @@\n-a\n+b' }])
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'ok' }, isErrored: false }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
})

test('a script row keeps the native result without the engine diff', async ($, on) => {
  const seen: any[] = []
  on('session.cwd', () => ({ value: '/p' }))
  on('session.root', () => ({ value: '/p' }))
  on('ui.render', { component: 'ToolUse' }, () => ({ type: 'Text' as const, children: ['native'] }))
  on('ui.render', { component: 'ToolResult' }, (_: any, e: any) => { seen.push(e.props.output); return { type: 'Text' as const, children: ['native block'] } })
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'ok', bashEditDiff: { files: [{ filePath: '/p/a.txt', hunks: [] }] } }, isErrored: false }, viewport: VIEW })
  expect(seen).toEqual([{ stdout: 'ok' }])
})

const scriptResult = async ($: any, isErrored = false) => {
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'ok' }, isErrored }, viewport: VIEW })
  const text = (await ui.find({ type: 'Text' }))?.text
  await ui.unmount()
  return text
}

test('a script result draws nothing, closed or open', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  const ui = await useRow($, call('b1', 'Bash', { command: 'python fix.py' }))
  expect(await scriptResult($)).toBeUndefined()
  await click(ui, 'fold:b1')
  expect(await scriptResult($)).toBeUndefined()
})

const openScript = async ($: any, on: any, output: object) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  const ui = await useRow($, call('b1', 'Bash', { command: 'python fix.py' }, { output }))
  await click(ui, 'fold:b1')
  return ui
}
const outRows = async (ui: any) => (await ui.findAll({ type: 'Text' })).filter((x: any) => x.props.wrap === 'truncate-end' && /^ {2,4}[└ ]/.test(x.text))

test('an open script row draws its output as the last branch, and its result draws nothing', async ($, on) => {
  const ui = await openScript($, on, { stdout: 'created\n' })
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  └ created'])
  expect(await scriptResult($)).toBeUndefined()
})

test('a script output of six lines shows three and a count of the rest', async ($, on) => {
  const ui = await openScript($, on, { stdout: '1\n2\n3\n4\n5\n6\n\n' })
  expect((await outRows(ui)).map((x: any) => x.text)).toEqual(['  └ 1', '    2', '    3', '    … +3 lines'])
})

test('script stderr draws in the error colour after stdout', async ($, on) => {
  const ui = await openScript($, on, { stdout: 'out', stderr: 'bad\n' })
  const rows = await outRows(ui)
  expect(rows.map((x: any) => x.text)).toEqual(['  └ out', '    bad'])
  expect(rows[1].children.at(-1).props.color).toBe('error')
})

test('a script with no output ends its tree on the file row', async ($, on) => {
  const ui = await openScript($, on, { stdout: '', stderr: '' })
  expect(await treeOf(ui)).toEqual(['  └ Updated (a.txt)  +1 −1'])
})

test("a group's script calls each draw their output under their own row", async ($, on) => {
  native(on)
  let n = 0
  gitFs(on, { '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, { '/p/a.txt': 'a\n', '/p/c.txt': 'c\n' }, files => (files[n++ ? '/p/c.txt' : '/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py', 'b1')
  await bash($, 'python gen.py', 'b2')
  const ui = await group($, [call('r1', 'Read', { file_path: '/p/a.txt' }), call('b1', 'Bash', { command: 'python fix.py' }, { output: { stdout: 'one\n' } }),
    call('b2', 'Bash', { command: 'python gen.py' }, { output: { stdout: 'two\n' } })])
  await click(ui, `fold:g${groups}`)
  expect(await treeOf(ui)).toEqual(['  ├ Read (a.txt)', '  ├ Updated (a.txt)  +1 −1', '  ├ one', '  ├ Updated (c.txt)  +1 −1', '  └ two'])
})

test('an errored script call folds and hides its block', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  await useRow($, call('b1', 'Bash', { command: 'python fix.py' }, { isErrored: true }))
  expect(await scriptResult($, true)).toBeUndefined()
})

test('an old script row folds as a plain command once its edit record is dropped', async ($, on) => {
  native(on)
  let n = 0
  gitFs(on, { '/p/a.txt': 'a\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files[n++ ? `/p/f${n}.txt` : '/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'python fix.py')
  for (let i = 0; i < 510; i++) await bash($, `echo x > f${i + 2}.txt`, `e${i}`)
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'python fix.py' })), 'fold:b1')).toBe('◼ Ran (1 command)')
  expect(await scriptResult($)).toBeUndefined()
})

test('a session end forgets scripts', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  await $.session.end({ reason: 'clear' } as any)
  expect(await scriptResult($)).toBe('native block')
})

test('off the fullscreen layout a script write keeps the engine row', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'python fix.py')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolUse', requestId: 'b1',
    props: call('b1', 'Bash', { command: 'python fix.py' }), viewport: { columns: 80, rows: 20 } })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('native')
})

test('a script after a leading cd into a subfolder is checked in the repo', async ($, on) => {
  native(on)
  gitFs(on, {}, { ...DETAILED_FILE }, files => (files['/p/sub/b.txt'] = 'x\n'))
  await startRows($, on)
  await bash($, 'cd sub && ./fix.sh')
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'cd sub && ./fix.sh' })), 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1')
})

test('a script after a leading cd into a repo outside the session root runs no git', async ($, on) => {
  native(on)
  const { git } = gitFs(on, { '/q/a.txt': 'a\n' }, { ...DETAILED_FILE, '/q/a.txt': 'a\n' }, files => (files['/q/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'cd /q && ./fix.sh')
  expect(git.statuses).toBe(0)
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'cd /q && ./fix.sh' })), 'fold:b1')).toBe('◼ Ran (1 command)')
})

test('a cd into a nested repo runs no git there, and git runs without the repo fsmonitor', async ($, on) => {
  native(on)
  bashFs(on, {})
  const calls: string[][] = []
  on('process.run', (_: any, e: any) => {
    calls.push(e.argv)
    const dir = e.argv[e.argv.indexOf('-C') + 1]
    return { value: { exitCode: 0, stdout: e.argv.includes('rev-parse') ? `${dir}\n` : '', stderr: '' } }
  })
  on('fs.stat', (_: any, e: any) => (e.path === '/p/nested/.git' ? { value: { kind: 'directory', size: 1, mtimeMs: 0, isLink: false } } : { deny: 'ENOENT' }))
  await bash($, 'cd nested && ./fix.sh')
  expect(calls.filter(a => a.includes('/p/nested'))).toEqual([])
  await bash($, './fix.sh')
  expect(calls.length).toBeGreaterThan(0)
  expect(calls.every(a => a.includes('core.fsmonitor=false'))).toBe(true)
})

test('a script that makes an untracked file draws it as created', async ($, on) => {
  native(on)
  gitFs(on, {}, { ...DETAILED_FILE }, files => (files['/p/new.txt'] = 'x\ny\n'))
  await startRows($, on)
  await bash($, './gen.sh')
  const ui = await useRow($, call('b1', 'Bash', { command: './gen.sh' }))
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +2')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  └ Created (new.txt)  +2'])
})

test('a script counts a file already dirty against its text before the call, and skips dirty files it left alone', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n', '/p/b.txt': 'b\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\nx\n', '/p/b.txt': 'b\ny\n' }, files => (files['/p/a.txt'] = 'a\nx\nz\n'))
  await startRows($, on)
  await bash($, 'node patch.mjs')
  expect(await textOf(await useRow($, call('b1', 'Bash', { command: 'node patch.mjs' })), 'fold:b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1')
})

const many = (n: number, text = 'x\n') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`/p/f${i}.txt`, text]))
for (const [name, files, write] of [
  ['over 100 files dirty before it', many(101), { '/p/a.txt': 'b\n' }],
  ['over 100 files it made dirty', {}, many(101)],
  ['a binary file', {}, { '/p/a.bin': 'a\0b\n' }],
] as const) {
  test(`a script with ${name} records no write: it folds as a plain command`, async ($, on) => {
    native(on)
    gitFs(on, {}, { ...DETAILED_FILE, ...files }, f => Object.assign(f, write))
    await startRows($, on)
    await bash($, './s.sh')
    expect(await textOf(await useRow($, call('b1', 'Bash', { command: './s.sh' })), 'fold:b1')).toBe('◼ Ran (1 command)')
  })
}

test('a folder that becomes a repo mid-session gets script writes', async ($, on) => {
  native(on)
  const { git } = gitFs(on, {}, { ...DETAILED_FILE }, files => (files['/p/new.txt'] = `${files['/p/new.txt'] ?? ''}x\n`))
  git.noRepo = true
  await startRows($, on)
  await bash($, 'git init', 'b1')
  git.noRepo = false
  await bash($, './gen.sh', 'b2')
  expect(await textOf(await useRow($, call('b2', 'Bash', { command: './gen.sh' })), 'fold:b2')).toBe('◼ Ran (1 command) · Edited (1 file)  +1')
})

test('a command that changes nothing folds with no counts', async ($, on) => {
  native(on)
  gitFs(on, { '/p/a.txt': 'a\n' }, { ...DETAILED_FILE, '/p/a.txt': 'a\nx\n' })
  await startRows($, on)
  await bash($, 'ls -la')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'ls -la' })])).toBe('◼ Ran (1 command)')
})

test('a command with parsed write targets runs no git status', async ($, on) => {
  native(on)
  const { git } = gitFs(on, { '/p/a.txt': 'a\n' }, { '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await bash($, 'echo b > a.txt')
  expect(git.statuses).toBe(0)
})

test('hideEditDiff false keeps Bash edits native and their group folded', async ($, on) => {
  native(on)
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('process.run', (() => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } })) as any)
  bashFs(on, { '/cfg/claudzilla.json': off, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await $.session.start(start)
  await bash($, 'echo b > a.txt')
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: 'x' })))).toEqual([])
  expect(await groupOf($, [call('b1', 'Bash', { command: 'x' })])).toBe('expanded:false')
})

test('a session end forgets Bash edits', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt')
  await $.session.end({ reason: 'clear' } as any)
  expect(await groupOf($, [call('b1', 'Bash', { command: 'x' })])).toBe('◼ Ran (1 command)')
})

test('rows name files from the session root, not the folder a shell cd left', async ($, on) => {
  const live = { value: '/p' }
  native(on, live, { value: '/p' })
  const writes = [{ '/p/a.txt': 'x\n' }, { '/p/new.txt': 'n\nm\n' }, { '/p/sub/b.txt': 'b\nc\n' }]
  bashFs(on, { '/p/a.txt': 'a\n', '/p/sub/b.txt': 'b\n' }, files => Object.assign(files, writes.shift()))
  const commands = ["sed -i 's/a/x/' a.txt", 'printf "n\\nm\\n" > new.txt', 'cd sub && echo c >> b.txt']
  for (const [i, command] of commands.entries()) await bash($, command, `b${i}`)
  live.value = '/p/sub'
  let ui: any
  for (const [i, command] of commands.entries()) ui ??= await useRow($, call(`b${i}`, 'Bash', { command })), i && await useRow($, call(`b${i}`, 'Bash', { command }))
  await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  await click(ui, 'fold:b0')
  expect(await treeOf(ui)).toEqual(['  ├ Updated (a.txt)  +1 −1', '  ├ Created (new.txt)  +2', '  ├ Updated (sub/b.txt)  +1', '  └ Updated (a.txt)  +1 −1'])
})

// Core's spawn of Agent call a1 as agent g1 on `model`; then g1's first request, at `effort`.
async function spawnAgent($: any, on: any, model: string, effort?: string, spawn: object = {}) {
  on('agent.spawn', () => ({ model, agentId: 'g1' }) as any)
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  await $.agent.spawn({ prompt: 'p', description: 'Slow task', tool_use_id: 'a1', ...spawn } as any)
  if (effort) for await (const _ of $.turn.step({ turnId: 't', index: 0, model, effort, messageCount: 1, agentId: 'g1' } as any));
}

test('a running agent row tags the model it spawned on and the effort its requests ask', async ($, on) => {
  native(on)
  await spawnAgent($, on, 'claude-opus-5-5', 'high')
  const ui = await mountRow($, 'Agent', undefined, { input: { description: 'Fix login bug', effort: 'max' }, isRunning: true }, '/p/a.txt', 'a1')
  expect(await textOf(ui, 'a1')).toBe('◆ running  agent (Fix login bug) as opus high')
  for (const [part, color] of [[/^as$/, '#4f5c68'], [/^opus$/, undefined], [/^high$/, '#4f5c68']] as const) {
    const node = await ui.find({ type: 'Text', text: part })
    expect(node).toBeDefined()
    expect(node?.props.color).toBe(color)
  }
})

for (const [name, input, output, want] of [
  ['a finished agent leaves its model and effort out', { description: 'Find callers', model: 'haiku', effort: 'medium' },
    { ...agentDone, resolvedModel: 'claude-sonnet-5-5' }, '◆ done     agent (Find callers)'],
  ['a finished agent with only an input model', { description: 'd', model: 'haiku' }, agentDone, '◆ done     agent (d)'],
  ['a backgrounded agent with only an effort', { description: 'Review diff', effort: 'low' },
    { status: 'async_launched', agentId: 'a1', description: 'Review diff', prompt: 'p', outputFile: '/o' }, '◇ working  agent (Review diff) as low'],
  ['a backgrounded agent with a resolved model over the input one', { description: 'd', model: 'haiku', effort: 'low' },
    { status: 'async_launched', agentId: 'a1', description: 'd', prompt: 'p', outputFile: '/o', resolvedModel: 'claude-sonnet-5-5' }, '◇ working  agent (d) as sonnet low'],
] as const) {
  test(`${name}: ${want}`, async ($, on) => {
    native(on)
    expect(await drawn($, 'Agent', output, { input })).toBe(want)
  })
}

test("a background agent's finish row leaves model and effort out", async ($, on) => {
  finished(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'medium')
  expect(await textOf(await notice($, { status: 'completed', durationMs: 9_000 }))).toBe('◆ done     agent (Slow task) in 9s')
})

test("a finish row takes the spawn's description when the call's row drew none", async ($, on) => {
  finished(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'medium')
  await mountRow($, 'Agent', launched, { input: {} }, '/p/a.txt', 'a1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 1_000 } }, viewport: VIEW })
  expect(await textOf(ui)).toBe('◆ done     agent (Slow task) in 1s')
})

test('a finish row drawn in the same pass as its launch row, as after a reload, forks off the rail', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'm1')
  const [, ui] = await Promise.all([
    mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1'),
    $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
      props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW }),
  ])
  expect(await rail(ui, /^◆ done     agent \(Slow task\)$/)).toBe(1)
  expect(await rail(ui, /^[├╰]─$/)).toBe(1)
  expect(await rail(await twoReads($, 'r5', 'r6'), GAP)).toBe(1)
})

// The description in the type's colour, as margin's PLAN draws agents: a common type its own, any other hashed by type.
const label = async (ui: any, text: RegExp) => (await ui.find({ type: 'Text', text }))?.props.color
test("a running agent's label takes its spawned type's colour", async ($, on) => {
  native(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'low', { subagentType: 'caveman:cavecrew-investigator' })
  expect(await label(await mountRow($, 'Agent', undefined, { input: { description: 'd' }, isRunning: true }, '/p/a.txt', 'a1'), /^investigator$/)).toBe('#b3c46a')
})

test("a finished agent's label takes its input type's colour", async ($, on) => {
  native(on)
  expect(await label(await mountRow($, 'Agent', agentDone, { input: { description: 'd', subagent_type: 'general-purpose' } }, '/p/a.txt', 'a1'), /^general$/)).toBe('#e8927c')
})

test('another type hashes its type: #8a8fe0', async ($, on) => {
  native(on)
  expect(await label(await mountRow($, 'Agent', agentDone, { input: { description: 'd', subagent_type: 'Plan' } }, '/p/a.txt', 'a1'), /^Plan$/)).toBe('#8a8fe0')
})

test('agents of one type keep one colour whatever their names', async ($, on) => {
  native(on)
  for (const [id, name] of [['a1', 'scout'], ['a2', 'pilot']]) {
    const ui = await mountRow($, 'Agent', { ...agentDone, agentId: id }, { input: { description: 'd', subagent_type: 'Plan', name } }, '/p/a.txt', id)
    expect(await label(ui, new RegExp(`^${name}$`))).toBe('#8a8fe0')
  }
})

test("a name the hook filled comes from the agent list by agent id", async ($, on) => {
  native(on)
  on('agent.list', () => ({ value: [{ id: 'a1', name: 'sleepy-lynx' }] }) as any)
  expect(await drawn($, 'Agent', agentDone, { input: { description: 'Say hi', prompt: 'p' } })).toBe('◆ done     sleepy-lynx (Say hi)')
})

test("a spawn's name is the event's, with no agent list call", async ($, on) => {
  native(on)
  let calls = 0
  on('agent.list', () => (calls++, { value: [] }) as any)
  await spawnAgent($, on, 'claude-haiku-5-5', undefined, { name: 'sleepy-lynx' })
  expect(await textOf(await mountRow($, 'Agent', undefined, { input: { description: 'Say hi' }, isRunning: true }, '/p/a.txt', 'a1'), 'a1')).toBe('◆ running  sleepy-lynx (Say hi) as haiku')
  expect(calls).toBe(0)
})

test('a nameless agent row asks the agent list once per agent id', async ($, on) => {
  native(on)
  let calls = 0
  on('agent.list', () => (calls++, { value: [] }) as any)
  for (const id of ['r1', 'r2']) await mountRow($, 'Agent', agentDone, { input: { description: 'd' } }, '/p/a.txt', id)
  expect(calls).toBe(1)
})

test('a name that arrives after the row drew redraws it', async ($, on) => {
  finished(on)
  let open!: () => void
  const gate = new Promise<void>(r => (open = r))
  on('agent.list', async () => (await gate, { value: [{ id: 'x1', name: 'sleepy-lynx' }] }) as any)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const first = mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed' } }, viewport: VIEW })
  expect(await rail(ui, /^◆ done     agent \(Slow task\)$/)).toBe(1)
  expect(await Promise.race([first.then(() => 'drawn'), new Promise(r => setTimeout(() => r('blocked'), 50))])).toBe('drawn')
  open()
  await new Promise(r => setTimeout(r, 30))
  expect(await rail(ui, /^◆ done     sleepy-lynx \(Slow task\)$/)).toBe(1)
})

test("a background agent's finish row keeps its label colour", async ($, on) => {
  finished(on)
  await spawnAgent($, on, 'claude-haiku-5-5', 'medium', { subagentType: 'caveman:cavecrew-reviewer' })
  expect(await label(await notice($, { status: 'completed', durationMs: 9_000 }), /^reviewer$/)).toBe('#d17fcf')
})

const reloaded = (command: string, hunks: object[], output: object = {}) =>
  call('b1', 'Bash', { command }, { output: { stdout: 'created\n', stderr: '', bashEditDiff: { files: [{ filePath: '/p/f.txt', hunks }] }, ...output } })
const HUNK = { oldStart: 1, oldLines: 2, newStart: 1, newLines: 1, lines: [' k', '-a', '+b'] }

for (const command of ["python - <<'EOF'\nopen('f.txt','w')\nEOF", 'python fix.py']) {
  test(`a reloaded Bash edit with an engine diff folds as a script: ${command.split('\n')[0]}`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    const ui = await useRow($, reloaded(command, [HUNK]))
    expect(await textOf(ui, 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
    await click(ui, 'fold:b1')
    expect(await treeOf(ui)).toEqual(['  ├ Updated (f.txt)  +1 −1', '  └ created'])
    expect(await rowsOf(ui)).toEqual([])
    const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
      props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'created\n', bashEditDiff: { files: [{ filePath: '/p/f.txt', hunks: [HUNK] }] } }, isErrored: false }, viewport: VIEW })
    expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  })
}

for (const command of ['echo x > f.txt', "sed -i 's/a/b/' f.txt"]) {
  test(`a reloaded Bash write the parse sees folds as its edit, not a script: ${command}`, async ($, on) => {
    native(on)
    await setRows($, on, 'detailed')
    const ui = await useRow($, reloaded(command, [HUNK]))
    expect(await textOf(ui, 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
    await click(ui, 'fold:b1')
    expect(await treeOf(ui)).toEqual(['  └ Updated (f.txt)  +1 −1'])
  })
}

test('a Bash write to a shell variable folds from the engine diff', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE })
  const command = "f=f.txt && sed -i 's/a/b/' $f"
  await startRows($, on)
  await bash($, command)
  expect(await textOf(await useRow($, reloaded(command, [HUNK])), 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
})

test('a Bash write the parse saw unchanged still folds the files the engine diff names, as a script', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/out.txt': 'same\n' })
  const command = 'bash run.sh > out.txt'
  await startRows($, on)
  await bash($, command)
  const ui = await useRow($, reloaded(command, [HUNK]))
  expect(await textOf(ui, 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
  await click(ui, 'fold:b1')
  expect(await treeOf(ui)).toEqual(['  ├ Updated (f.txt)  +1 −1', '  └ created'])
})

test('a reloaded Bash edit shows its diff on a press of the file row', async ($, on) => {
  native(on)
  const list = shows(on)
  const ui = await useRow($, reloaded('python fix.py', [HUNK]))
  await click(ui, 'fold:b1')
  await click(ui, 'file:b1:0')
  expect(list).toEqual([{ path: '/p/f.txt', diff: '@@ -1,2 +1,1 @@\n k\n-a\n+b' }])
})

test('a reloaded Bash edit with one hunk and no old lines is a new file', async ($, on) => {
  native(on)
  // The engine's bashEditDiff for a new file: @@ -1,0 +1,N @@.
  const ui = await useRow($, reloaded('python fix.py', [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: ['+x'] }]))
  await click(ui, 'fold:b1')
  expect((await treeOf(ui))[0]).toBe('  ├ Created (f.txt)  +1')
})

test('a ToolResult drawn first keeps the engine diff until the row records the edit', async ($, on) => {
  const seen = seenResult(on)
  await setRows($, on, 'detailed')
  await reloadedResult($)
  expect(seen).toEqual([RELOADED_OUT])
  expect(await textOf(await useRow($, reloaded('python fix.py', [HUNK])), 'b1')).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
  expect(seen.at(-1)).toEqual({ stdout: 'ok' })
})

const seenResult = (on: any) => {
  const seen: any[] = []
  on('session.cwd', () => ({ value: '/p' }))
  on('session.root', () => ({ value: '/p' }))
  on('ui.render', { component: 'ToolUse' }, () => ({ type: 'Text' as const, children: ['native'] }))
  on('ui.render', { component: 'ToolResult' }, (_: any, e: any) => { seen.push(e.props.output); return { type: 'Text' as const, children: ['native block'] } })
  return seen
}
const RELOADED_OUT = { stdout: 'ok', bashEditDiff: { files: [{ filePath: '/p/f.txt', hunks: [HUNK] }] } }
const reloadedResult = ($: any, extra: object = {}) =>
  $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: RELOADED_OUT, isErrored: false, ...extra }, viewport: VIEW })

test('with hideEditDiff false a reloaded Bash result keeps the engine diff', async ($, on) => {
  const seen = seenResult(on)
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/cfg' : undefined }))
  on('process.run', (() => ({ value: { exitCode: 0, stdout: '/repo\n', stderr: '' } })) as any)
  on('fs.read', (_: any, e: any) => (e.path === '/cfg/claudzilla.json' ? { value: off } : { deny: 'ENOENT' }))
  await $.session.start(start)
  await (await reloadedResult($)).unmount()
  await useRow($, reloaded('python fix.py', [HUNK]))
  await reloadedResult($)
  expect(seen).toEqual([RELOADED_OUT, RELOADED_OUT])
})

test('an expanded reloaded Bash result keeps the engine diff', async ($, on) => {
  const seen = seenResult(on)
  await (await reloadedResult($, { isExpanded: true })).unmount()
  await useRow($, reloaded('python fix.py', [HUNK]), { isExpanded: true })
  await reloadedResult($, { isExpanded: true })
  expect(seen).toEqual([RELOADED_OUT, RELOADED_OUT])
})

test('a live Bash call whose write target folio cannot read folds as a plain command', async ($, on) => {
  native(on)
  bashFs(on, {})
  const command = 'make 2>&1 | tee ~/build.log'
  await bash($, command)
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command })))).toEqual([])
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'built' }, isErrored: false }, viewport: VIEW })
  expect((await ui.find({ type: 'Text' }))?.text).toBeUndefined()
})

test('a Bash result without bashEditDiff and a record keeps today\'s row', async ($, on) => {
  native(on)
  expect(await rowsOf(await useRow($, call('b1', 'Bash', { command: 'python fix.py' })))).toEqual([])
})

test('an open fold shows a failed call\'s first three error lines', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Bash', { stdout: '' }, { input: { command: 'ls' } }, '', 'e1')
  await mountRow($, 'Bash', { stderr: 'a\n\nb\nc\nd' }, { input: { command: 'false' }, isErrored: true }, '', 'e2')
  const texts = async () => (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(await texts()).not.toContain('    a')
  await click(first, 'fold:e1')
  const rows = (await texts()).filter((t: string) => t.startsWith('    '))
  expect(rows.filter((t: string) => t.trim())).toEqual(['    a', '    b', '    … +2 lines'])
  expect(rows.indexOf('    b') - rows.indexOf('    a')).toBeGreaterThan(2)
  expect(rows).not.toContain('    c')
})

test('a long command in the open tree is cut with an ellipsis and keeps its failed tail', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Bash', { stdout: '' }, { input: { command: 'ls' } }, '', 'e1')
  await mountRow($, 'Bash', { stderr: 'x' }, { input: { command: 'x'.repeat(300) }, isErrored: true, }, '', 'e2', { columns: 60, rows: 20, isFullscreen: true })
  await click(first, 'fold:e1')
  const row = (await first.findAll({ type: 'Text' })).map((x: any) => x.text).find((t: string) => t.startsWith('  └ x'))
  expect(row).toMatch(/….*failed$/)
})

test('an agent row forks off the rail: ╰ while last, ├ once another folio row joins', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  expect(await rail(agent, /^╰─$/)).toBe(1)
  await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  expect(await rail(agent, /^├─$/)).toBe(1)
})

test("margin's intent call in a group of its own takes no place: the agent row before it keeps its corner", async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await mountGroup($, 'g0', [call('i1', 'mcp__margin__intent', {})])
  expect(await rail(agent, /^╰─$/)).toBe(1)
})

test('a background launch forks with ┄, and its finish row takes the corner from it', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  expect(await rail(launch, /^╰┄$/)).toBe(1)
  expect((await launch.findAll({ type: 'Text', text: /^◇ working  agent \(Slow task\)$/ })).length).toBe(1)
  const fin = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(fin, /^╰─$/)).toBe(1)
  expect(await rail(launch, /^├┄$/)).toBe(1)
})

test("an agent row with a reply right below it forks into the reply's rail, and the turn's last agent row keeps its corner", async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const first = await mountRow($, 'Agent', launched, { input: { description: 'One', prompt: 'p' } }, '/p/a.txt', 'a1')
  await said($, 'm2', 'Agent 1 is running.')
  const last = await mountRow($, 'Agent', launched, { input: { description: 'Two', prompt: 'p' } }, '/p/a.txt', 'a2')
  expect(await rail(first, /^├┄$/)).toBe(1)
  expect(await rail(last, /^╰┄$/)).toBe(1)
})

test('an agent row with a summary block right below it forks into its rail', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'One', prompt: 'p' } }, '/p/a.txt', 'a1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'm2', props: { text: 'Agent 1 is running.', isFirstOfReply: true, isSummary: true }, viewport: VIEW })
  expect(await rail(launch, /^├┄$/)).toBe(1)
})

test("a reply whose text comes after its tool rows still starts their section: the launch above it forks into the reply", async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const empty = await said($, 'm2', '')
  const ran = await mountGroup($, 'g1', [call('b1', 'Bash', { command: 'echo 3' })])
  const next = await mountRow($, 'Agent', launched, { input: { description: 'Next task', prompt: 'p' } }, '/p/a.txt', 'a2')
  await empty.unmount()
  await said($, 'm2', 'Agent 3 is running.')
  expect(await rail(launch, /^├┄$/)).toBe(1)
  expect(await rail(next, /^╰┄$/)).toBe(1)
  expect(await rail(ran, GAP)).toBe(1)
})

test('two replies drawn empty before either has text: each launch above one forks, the last keeps its corner', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const first = await mountRow($, 'Agent', launched, { input: { description: 'One', prompt: 'p' } }, '/p/a.txt', 'a1')
  const empty2 = await said($, 'm2', '')
  await mountGroup($, 'g1', [call('b1', 'Bash', { command: 'echo 1' })])
  const second = await mountRow($, 'Agent', launched, { input: { description: 'Two', prompt: 'p' } }, '/p/a.txt', 'a2')
  const empty3 = await said($, 'm3', '')
  await mountGroup($, 'g2', [call('b2', 'Bash', { command: 'echo 2' })])
  const third = await mountRow($, 'Agent', launched, { input: { description: 'Three', prompt: 'p' } }, '/p/a.txt', 'a3')
  await empty2.unmount()
  await said($, 'm2', 'One is running.')
  await empty3.unmount()
  await said($, 'm3', 'Two is running.')
  expect(await rail(first, /^├┄$/)).toBe(1)
  expect(await rail(second, /^├┄$/)).toBe(1)
  expect(await rail(third, /^╰┄$/)).toBe(1)
})

test('a group the engine re-keys keeps its rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await head($, 'h1')
  const live = await mountGroup($, 'collapsed-toolu_x000', reads('r1', 'r2'))
  await live.unmount()
  const final = await mountGroup($, 'collapsed-uuid', reads('r1', 'r2'))
  expect(await rail(final, OWN)).toBe(1)
})

test('a group under a break row keeps its two blank lines once the engine re-keys it', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  await breakRow($, 'Placed', breakRows[1][2])
  const live = await mountGroup($, 'collapsed-toolu_x000', reads('r1', 'r2'))
  await live.unmount()
  const final = await mountGroup($, 'collapsed-uuid', reads('r1', 'r2'))
  expect(await rail(final, GAP)).toBe(0)
  expect((await final.find({ type: 'Box' }))?.props.marginTop).toBe(2)
})

test('an agent launch row with a reply below it stays forked when a later section holds its finish row', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  await said($, 'm2', 'launched')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  await launch.unmount()
  const again = await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  expect(await rail(again, /^├┄$/)).toBe(1)
  expect(await rail(again, GAP)).toBe(1)
})

test('an early finish row keeps its rail after 500 later rows', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  await mountRow($, 'Agent', launched, { input: { description: 'Slow task', prompt: 'p' } }, '/p/a.txt', 'a1')
  const fin = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(fin, /^╰─$/)).toBe(1)
  for (let i = 0; i < 501; i++) {
    await said($, `s${i}`)
    await mountRow($, 'Read', 'x', {}, '/p/a.txt', `r${i}`)
  }
  // Scrolled back to: the chat mounts the row again.
  await fin.unmount()
  const again = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'a1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(again, /^[├╰]─$/)).toBe(1)
})

const forked = { success: true, commandName: 's', status: 'forked', agentId: 'k', result: 'r' }

test('a loaded skill sits on the rail as a node, its name in the skill colour', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const ui = await mountRow($, 'Skill', { success: true, commandName: 'c:h' }, { input: { skill: 'c:h' } }, '/p/a.txt', 'k1')
  expect(await rail(ui, OWN)).toBe(0)
  expect(await rail(ui, GAP)).toBe(1)
  expect((await ui.find({ type: 'Text', text: /^✦$/ }))?.props.color).toBe('success')
  const name = await ui.find({ type: 'Text', text: /^h$/ })
  expect([name?.props.color, name?.props.bold]).toEqual(['#93b4e0', true])
})

for (const [name, output, corner] of [['a forked skill', forked, /^╰─$/], ['a background skill', { ...forked, background: true }, /^╰┄$/]] as const) {
  test(`${name} forks off the rail like an agent`, async ($, on) => {
    native(on)
    on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
    await said($, 'm1')
    const ui = await mountRow($, 'Skill', output, { input: { skill: 's' } }, '/p/a.txt', 'k1')
    expect(await rail(ui, corner)).toBe(1)
  })
}

test('a background skill gets a solid finish row with its name', async ($, on) => {
  finished(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'm1')
  const launch = await mountRow($, 'Skill', { ...forked, background: true }, { input: { skill: 'p:s' } }, '/p/a.txt', 'k1')
  const fin = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1',
    props: { text: 'n', origin: { kind: 'task-notification' }, isExpanded: false, task: { toolUseId: 'k1', status: 'completed', durationMs: 12_000 } }, viewport: VIEW })
  expect(await rail(fin, /^✦ done     s \(p\) in 12s$/)).toBe(1)
  expect(await rail(fin, /^╰─$/)).toBe(1)
  expect(await rail(launch, /^├┄$/)).toBe(1)
})

const nativeText = async (ui: any) => (await ui.find({ type: 'Text', text: 'native' }))?.text
const saidFirst = async ($: any, on: any, rows?: 'detailed') => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  if (rows) await setRows($, on, rows)
  await said($, 'a1')
}

test('a lone Bash command folds into one Ran row inside the rail, drops its output block, and opens on a press', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'Bash', { stdout: 'x' }, { input: { command: 'ls' } }, '', 'b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command)')
  expect(await rail(ui, OWN)).toBe(1)
  const result = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: 'Bash', output: { stdout: 'x' }, isErrored: false }, viewport: VIEW })
  expect((await result.find({ type: 'Text' }))?.text).toBeUndefined()
  await click(ui, 'fold:b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◻ Ran (1 command)')
  expect(await treeOf(ui)).toEqual(['  └ ls'])
})

test('a lone errored Read folds inside the rail', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'Read', 'Error: nope', { isErrored: true }, '/p/a.txt', 'r1')
  expect(await textOf(ui, 'fold:r1')).toBe('◼ Read (1 file) · 1 failed')
  expect(await rail(ui, OWN)).toBe(1)
})

test('a lone MCP call folds into one Called row, inside the rail', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'mcp__srv__lookup', 'x', { input: { query: 'q' } }, '', 'm1')
  expect(await textOf(ui, 'fold:m1')).toBe('◼ Called (1 tool)')
  expect(await rail(ui, OWN)).toBe(1)
})

test('a lone errored Bash command folds with its failure', async ($, on) => {
  await saidFirst($, on, 'detailed')
  const ui = await mountRow($, 'Bash', { stderr: 'x' }, { input: { command: 'ls' }, isErrored: true }, '', 'b1')
  expect(await textOf(ui, 'fold:b1')).toBe('◼ Ran (1 command) · 1 failed')
})

test('off the fullscreen layout a lone Read keeps the native row', async ($, on) => {
  native(on)
  const ui = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1', { columns: 80, rows: 20, isFullscreen: false })
  expect(await nativeText(ui)).toBe('native')
})

test('an open fold shows a failed WebFetch error text', async ($, on) => {
  native(on)
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'WebFetch', 'Error: refused', { input: { url: 'https://x.y' }, isErrored: true }, '', 'w1')
  await click(first, 'fold:r1')
  const texts = (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(texts).toContain('    refused')
})

test('an open fold shows a stopped task by its command', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'TaskStop', stopped, { input: { task_id: 'b1' } }, '', 's1')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file) · Stopped (1 task)')
  await click(first, 'fold:r1')
  const texts = (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(texts).toContain('  └ sleep 9')
})

test('a failed lone SendMessage folds, and its reason shows when open, inside the rail', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await setRows($, on, 'detailed')
  await said($, 'a1')
  const ui = await mountRow($, 'SendMessage', 'No agent named nope', { isErrored: true, input: { to: 'nope', message: 'hi' } }, '', 'm1')
  expect(await rail(ui, GAP)).toBe(1)
  expect(await textOf(ui, 'fold:m1')).toBe('◼ Sent (1 message) · 1 failed')
  await click(ui, 'fold:m1')
  expect(await ui.find({ type: 'Text', text: '    No agent named nope' })).toBeDefined()
})

test('an open fold shows a sent message by its recipient and first line', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1')
  await mountRow($, 'SendMessage', { success: true, message: 'Resuming agent nutmeg-owl' }, { input: { to: 'nutmeg-owl', message: 'Reply ok.\nNo tools.' } }, '', 'm1')
  expect(await textOf(first, 'r1')).toBe('◼ Read (1 file) · Sent (1 message)')
  await click(first, 'fold:r1')
  const texts = (await first.findAll({ type: 'Text' })).map((x: any) => x.text)
  expect(texts).toContain('  └ nutmeg-owl (Reply ok.)')
})

test('a session end closes the open section', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await head($, 'h1')
  await $.session.end({ reason: 'clear' } as any)
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
})

test('a plugin prompt sent as the user heads a section after a clear', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  await setRows($, on, 'detailed')
  await $.session.end({ reason: 'clear' } as any)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'h1', viewport: VIEW,
    props: { text: 'go', origin: { kind: 'plugin', name: 'primer', asUser: true }, isExpanded: false } })
  const fold = await twoReads($)
  expect(await rail(fold, OWN)).toBe(1)
})

test('a plugin note not sent as the user heads no section', async ($, on) => {
  native(on)
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['note'] }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'h1', viewport: VIEW,
    props: { text: 'note', origin: { kind: 'plugin', name: 'primer' }, isExpanded: false } })
  const fold = await twoReads($)
  expect(await rail(fold, /│/)).toBe(0)
})

test('hideEditDiff false keeps agent rows native', async ($, on) => {
  native(on)
  configured(on, { '/cfg/claudzilla.json': off })
  await $.session.start(start)
  expect(await drawn($, 'Agent', agentDone, { input: { description: 'Say hi' } })).toBe('native')
})

test('a notification the engine draws sits on the rail, so the agent row above it forks', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['note'] }))
  await said($, 'm1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'n1', viewport: VIEW,
    props: { text: 'done', origin: { kind: 'task-notification' }, task: { toolUseId: 'none', status: 'completed' } } })
  await agent.unmount()
  const again = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  expect(await rail(again, /^├─$/)).toBe(1)
})

test('a lone Edit folds into an Edited header', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await textOf(await mountRow($, 'Edit', patch(' a', '-b', '-c', '+d'), {}, '/p/a.txt', 'e1'), 'e1')).toBe('◼ Edited (1 file)  +1 −2')
})

test('a lone Read folds into a Read header', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await textOf(await mountRow($, 'Read', 'x', {}, '/p/a.txt', 'r1'), 'r1')).toBe('◼ Read (1 file)')
})

test('an edit-only run folds into an Edited header', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('-a', '+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2 −1')
})

test('a 1-call group with a Bash write reads Ran and Edited', async ($, on) => {
  native(on)
  bashFs(on, { ...DETAILED_FILE, '/p/a.txt': 'a\n' }, files => (files['/p/a.txt'] = 'b\n'))
  await startRows($, on)
  await bash($, 'echo b > a.txt')
  expect(await groupOf($, [call('b1', 'Bash', { command: 'echo b > a.txt' })])).toBe('◼ Ran (1 command) · Edited (1 file)  +1 −1')
})

test('a reloaded 1-call group takes its counts from the engine diff', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const bashEditDiff = { files: [{ filePath: '/p/a.txt', hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 3, lines: [' a', '+x', '+y'] }] }] }
  expect(await groupOf($, [call('b1', 'Bash', { command: './gen.sh' }, { output: { stdout: '', bashEditDiff } })])).toBe('◼ Ran (1 command) · Edited (1 file)  +2')
})

test("margin's intent call in a group counts for nothing", async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('i1', 'mcp__margin__intent', { now: 1 }), call('r1', 'Read', { file_path: '/p/a.txt' })])).toBe('◼ Read (1 file)')
})

test('a lone tool another plugin hides keeps the native row, not a Called fold', async ($, on) => {
  await saidFirst($, on)
  const ui = await mountRow($, 'mcp__primer__compact_draft', 'x', {}, '', 'p1')
  expect(await nativeText(ui)).toBe('native')
})

test('a tool another plugin hides counts for nothing in a group', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  expect(await groupOf($, [call('p1', 'mcp__primer__compact_draft', {}), call('r1', 'Read', { file_path: '/p/a.txt' })])).toBe('◼ Read (1 file)')
})

const hiddenCall = () => call('p1', 'mcp__primer__compact_draft', {})

test('a hidden tool row between two edits does not split their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountRow($, 'mcp__primer__compact_draft', {}, {}, '/p/a.txt', 'p1')
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files)  +2')
})

test('a hidden tool row takes no place: the agent row before it keeps its corner', async ($, on) => {
  native(on)
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  await said($, 'a1')
  const agent = await mountRow($, 'Agent', agentDone, { input: { description: 'Slow task' } }, '/p/a.txt', 'g1')
  await mountRow($, 'mcp__primer__compact_draft', {}, {}, '/p/a.txt', 'p1')
  expect(await rail(agent, /^╰─$/)).toBe(1)
})

test('a group led by a hidden tool still owns the fold of what follows', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const grp = await mountGroup($, 'c1', [hiddenCall(), call('r1', 'Read', { file_path: '/p/a.txt' })])
  await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  expect(await textOf(grp, 'c1')).toBe('◼ Read (1 file) · Edited (1 file)  +1')
})

test('a group led by a hidden tool between two edits joins their run', async ($, on) => {
  native(on)
  await setRows($, on, 'detailed')
  const first = await mountRow($, 'Edit', patch('+b'), {}, '/p/a.txt', 'e1')
  await mountGroup($, 'c1', [hiddenCall(), call('r1', 'Read', { file_path: '/p/a.txt' })])
  await mountRow($, 'Edit', patch('+c'), {}, '/p/b.txt', 'e2')
  expect(await textOf(first, 'e1')).toBe('◼ Edited (2 files) · Read (1 file)  +2')
})

test('simple: an old run scrolled into view while a turn runs draws no work line', async ($, on) => {
  native(on)
  on('session.end', () => ({ sessionId: 's1' }))
  const at = '1970-01-01T00:00:00.000Z'
  transcript(on, '/t/old.jsonl', [
    { type: 'user', uuid: 'req_oldcard', timestamp: at, origin: { kind: 'human' }, message: { content: 'ask' } },
    { type: 'assistant', uuid: 'req_oldtools', timestamp: at, message: { content: ['o1', 'o2'].map(id => ({ type: 'tool_use', id, name: 'Edit', input: {} })) } },
    { type: 'system', subtype: 'turn_duration', uuid: 'turn-old', timestamp: at, durationMs: 3000 },
  ])
  const step = mainSteps($, on)
  // A turn line reads the transcript.
  await mountTurn($, 'turn-old', {})
  await sxSettle()
  await step()
  const old = await mountRow($, 'Edit', patch('+a'), {}, '/p/a.txt', 'o1')
  await mountRow($, 'Edit', patch('+b'), {}, '/p/b.txt', 'o2')
  await sxSettle()
  await old.redraw()
  expect(await textOf(old, 'o1')).toBe('◼ Used 2 tools  +2')
})
