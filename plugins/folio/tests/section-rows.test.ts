import { expect, mock, test } from 'claude-code/testing'

import { cells, foldFill, framePieces, opensInView, shouldScroll } from '../hooks/prompt'
import { DEFAULTS } from '../hooks/palette'
import { drawnHash } from '../hooks/drawn-hash.mjs'
import { locate } from '../hooks/peekcard'
import { jumpTo, pressRef, scrollToRow } from '../hooks/register'
import {
  LINE, TF_VIEW, VIEW, cardBox, cardLines, click, colored, configured, files, flat, forge, gaps, leafText,
  litLabels, mount, mountTurn, nativePrompt, prompt, refFixes, refGo, refKeys, refReply, refTable, rows, rtId,
  rtSeen, rtTable, ruleLines, seenText, shell, sink, start, str, sxDrawn, sxFresh, sxId, sxMount, sxMounted,
  sxReply, sxRow, sxSettle, sxSetup, sxShown, sxWait, textOf, tfCard, tfEngine, tfPress, tfSettle, transcript,
  walked,
} from './folio-helpers'

test('a reply placed during a turn gets a row per section and one for the end line', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'A', '## A\n\nbody\n\n## B\n\nmore\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('A')}-s1`, `${sxId('A')}-s2`, `${sxId('A')}-e`])
})

test('a reply first drawn with no turn running places nothing and draws whole', async ($, on) => {
  const placed = await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'B', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(placed).toEqual([])
  expect(await sxShown(ui)).toContain('body')
})

test('a reply with one section places a row for it', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'C', 'lead\n\n## A\n\nbody')
  await sxSettle()
  expect(placed).toEqual([`${sxId('C')}-s1`])
})

test('the reply row keeps only the preamble', async ($, on) => {
  await sxSetup($, on)
  const ui = await sxReply($, 'D', 'TL;DR: x\n\n## A\n\nbody\n\n## B\n\nmore')
  const text = await sxShown(ui)
  expect(text).toContain('TL;DR: x')
  expect(text).not.toContain('body')
})

test('an empty preamble draws the reply row with no text', async ($, on) => {
  await sxSetup($, on)
  const ui = await sxReply($, 'E', '## A\n\nbody\n\n## B\n\nmore')
  expect(await sxShown(ui)).toBe('')
})

test('an isPlaced false answer draws the reply whole and no row', async ($, on) => {
  const placed = await sxSetup($, on, () => ({ isPlaced: false, reason: 'no' }))
  await sxReply($, 'F', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxReply($, 'F', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  expect(await sxShown(ui)).toContain('body')
  expect(placed).toHaveLength(1)
})

test('placement keeps order while text grows', async ($, on) => {
  const placed = await sxSetup($, on, undefined, true, 15)
  await sxReply($, 'G', '## A\n\na\n\n## B\n\nb')
  await sxReply($, 'G', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxReply($, 'G', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc\n\n## D\n\nd')
  await sxWait(150)
  expect(placed).toEqual([1, 2, 3, 4].map(n => `${sxId('G')}-s${n}`))
})

test('an end row waits for Next or Nothing pending', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'H', '## A\n\na\n\n## B\n\nb\n\n*caveat*')
  await sxSettle()
  expect(placed).toEqual([`${sxId('H')}-s1`, `${sxId('H')}-s2`])
  await sxReply($, 'H', '## A\n\na\n\n## B\n\nb\n\n*caveat*\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('H')}-s1`, `${sxId('H')}-s2`, `${sxId('H')}-e`])
})

test("another plugin's row stops placement of later sections", async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'I', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-1', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'I', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxSettle()
  expect(placed).toEqual([`${sxId('I')}-s1`, `${sxId('I')}-s2`])
})

test('traces each decision', async ($, on) => {
  const rows = sink(on, 'folio')
  await sxSetup($, on)
  await sxReply($, 'J', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.session.end({ reason: 'other' } as any)
  const seen = rows().filter(r => r.event === 'folio.sections').map(r => r.data.decision)
  expect(seen).toContain('cut')
  expect(rows().find(x => x.data?.decision === 'placed')?.data.row).toBe(`${sxId('J')}-s1`)
  expect(seen).toContain('placed')
})

test('an end row that empties is traced and the prose joins the last section', async ($, on) => {
  const rows = sink(on, 'folio')
  const placed = await sxSetup($, on)
  await sxReply($, 'K', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  await sxReply($, 'K', '## A\n\na\n\n## B\n\nb\n\n**Next:** go\n\nmore prose')
  await sxSettle()
  await $.session.end({ reason: 'other' } as any)
  expect(placed).toEqual([`${sxId('K')}-s1`, `${sxId('K')}-s2`, `${sxId('K')}-e`])
  expect(rows().filter(r => r.event === 'folio.sections').map(r => r.data.decision)).toContain('emptied')
})

test('a heading after the end row is placed adds no row', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'L', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  await sxReply($, 'L', '## A\n\na\n\n## B\n\nb\n\n**Next:** go\n\n## C\n\nc')
  await sxSettle()
  expect(placed).toEqual([`${sxId('L')}-s1`, `${sxId('L')}-s2`, `${sxId('L')}-e`])
})

test('a foreign row before the first placement draws the reply whole', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'M', 'lead')
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-2', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  const ui = await sxReply($, 'M', 'lead\n\n## A\n\na\n\n## B\n\nb')
  await sxSettle()
  expect(placed).toEqual([])
  expect(await sxShown(ui)).toContain('b')
})

test('a file link keeps its colour when its reply sectioning failed', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  on('ui.place', () => ({ value: { isPlaced: false, reason: 'no' } }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'S', 'see `a.ts:65`\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxReply($, 'S', 'see `a.ts:65`\n\n## A\n\nbody\n\n## B\n\nmore')
  expect(await colored(ui, '#6cb6a8')).not.toHaveLength(0)
})

test('section rows redraw at a new width', async ($, on) => {
  await sxSetup($, on)
  const text = '## A\n\nbody\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n## B\n\nmore\n\n**Next:** go'
  for (const columns of [44, 84]) {
    await sxMounted.get('N')?.unmount()
    sxMounted.set('N', await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('N'),
      props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } }))
    await sxSettle()
    const ui = await sxRow($, `${sxId('N')}-s1`, columns)
    // Bare reply row: the first section carries the bullet and its 2 columns.
    expect((await ui.find({ type: 'Text', text: /^━+$/ }))?.text.length).toBe(columns - 4)
  }
})

test('non-lead section rows sit 2 columns in beside a rail, with no reach', async ($, on) => {
  await sxSetup($, on)
  const rule = '━'.repeat(70)
  await sxReply($, 'v', `## A\n\nbody\n\n## B\n\nmore\n\n${rule}\n\n**Next:** ${rule}`)
  await sxSettle()
  for (const id of [`${sxId('v')}-s2`, `${sxId('v')}-e`]) {
    const ui = await sxRow($, id)
    if (id.endsWith('-s2')) expect((await ui.find({ type: 'Text', text: /^━+$/ }))?.text.length).toBe(80)
    expect((await ui.findAll({ type: 'Box' })).some((n: any) => n.props.position === 'absolute')).toBe(true)
    // The body's wrapper lifts it into the heading line's row.
    expect((await ui.findAll({ type: 'Box' })).filter((n: any) => n.props.marginTop < 0).length).toBe(id.endsWith('-s2') ? 1 : 0)
  }
})

test('a ## section head sits 2 rows down, 1 after a group line or at the reply top, a ### head 1, and the Next label 2', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'u', '## A\n\na\n\n### B\n\nb\n\n┈┈\n\n## C\n\nc\n\n## D\n\nd\n\n**Next:** go')
  await sxSettle()
  const top = async (row: string) => (await (await sxRow($, `${sxId('u')}-${row}`)).findAll({ type: 'Box' })).find((b: any) => b.text.startsWith('▾') && b.props.marginTop !== undefined)?.props.marginTop
  // The first head opens the reply, so the engine's one row above it stays.
  expect([await top('s1'), await top('s2'), await top('s3'), await top('s4')]).toEqual([1, 1, 1, 2])
  const end = await (await sxRow($, `${sxId('u')}-e`)).findAll({ type: 'Box' })
  expect(end.some((b: any) => b.props.marginTop === 2 && /^Next ─+$/.test(b.text))).toBe(true)
})

test('the first ## head after a TL;DR sits 1 row down: the label closes in a group line', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'p', '━━━━\n\n**TL;DR:** x\n\n──\n\n## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const boxes = await (await sxRow($, `${sxId('p')}-s1`)).findAll({ type: 'Box' })
  expect(boxes.find((b: any) => b.text.startsWith('▾') && b.props.marginTop !== undefined)?.props.marginTop).toBe(1)
})

test('a section that ends in a separator draws it before Picks, and drops it before Next', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'k', '━━━━\n\n**TL;DR:** x\n\n──\n\n## A\n\na\n\n## B\n\nb\n\n──\n\n**Picks:** 1A\n\n**Next:** go')
  await sxReply($, 'n', '━━━━\n\n**TL;DR:** x\n\n──\n\n## A\n\na\n\n## B\n\nb\n\n──\n\n**Next:** go')
  await sxSettle()
  // The heading's line; the group line before Picks is promptBorder.
  expect(await ruleLines(await sxRow($, `${sxId('k')}-s2`))).toBe(1)
  expect(await ruleLines(await sxRow($, `${sxId('n')}-s2`))).toBe(1)
  const groups = async (id: string) => ((await (await sxRow($, `${sxId(id)}-s2`)).findAll({ type: 'Text', text: LINE })) as any[]).filter(t => t.props.color === 'promptBorder').length
  expect([await groups('k'), await groups('n')]).toEqual([1, 0])
})

test("a separator ending a reply's intro draws before its first section, which then sits 1 row down", async ($, on) => {
  await sxSetup($, on)
  const reply = await sxReply($, 'j', 'intro\n\n──\n\n## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  expect(await ruleLines(reply)).toBe(0)
  expect(((await reply.findAll({ type: 'Text', text: LINE })) as any[]).filter(t => t.props.color === 'promptBorder')).toHaveLength(1)
  const boxes = await (await sxRow($, `${sxId('j')}-s1`)).findAll({ type: 'Box' })
  expect(boxes.find((b: any) => b.text.startsWith('▾') && b.props.marginTop !== undefined)?.props.marginTop).toBe(1)
})

// A row cut by the view's top edge draws its rail all 200 rows down unless the row clips it.
test('a section row clips its rail to its own rows', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'w', '## A\n\nbody\n\n## B\n\nmore\n\n**Next:** go')
  await sxSettle()
  for (const id of [`${sxId('w')}-s1`, `${sxId('w')}-s2`, `${sxId('w')}-e`]) {
    const boxes = await (await sxRow($, id)).findAll({ type: 'Box' })
    const holder = boxes.find((b: any) => b.children?.some((k: any) => k.props?.position === 'absolute'))
    expect(holder?.props.overflow).toBe('hidden')
  }
})

test('a section row draws its own text', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'O', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('O')}-s2`)
  const drawn = await sxDrawn(ui)
  expect(await textOf(ui, `sec:${sxId('O')}-s2`)).toMatch(/^▾ B /)
  expect(drawn).not.toContain('## B')
  expect(drawn).toContain('more')
  expect(drawn).not.toContain('body')
})

test('a reply placed in this process draws its full text after a resume', async ($, on) => {
  // The harness fails a $.session.end call that nothing answers.
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = 'lead\n\n## A\n\nbody-a\n\n## B\n\nbody-b'
  await sxReply($, 'a', text)
  await sxSettle()
  expect(await sxShown(await sxReply($, 'a', text))).not.toContain('body-b')
  const before = placed.length
  await $.session.end({ reason: 'resume' } as any)
  const ui = await sxReply($, 'a', text)
  expect(await sxShown(ui)).toContain('body-a')
  expect(await sxShown(ui)).toContain('body-b')
  expect(placed).toHaveLength(before)
})

// A session under an id the test moves, as the engine does a beat after session.end.
const sxSessions = (on: any) => {
  const at = { id: 's1', store: new Map<string, any>() }
  on('session.end', () => ({ sessionId: at.id }))
  on('session.id', () => ({ value: at.id }))
  on('store.get', (_: any, e: any) => ({ value: structuredClone(at.store.get(e.key)) }))
  on('store.set', (_: any, e: any) => { at.store.set(e.key, structuredClone(e.value)); return { value: undefined } })
  return at
}
const sxLeave = ($: any, at: { id: string }) => $.session.end({ reason: 'resume', sessionId: at.id } as any)

test('a /branch keeps the section rows on screen and their folds', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on)
  const text = `lead\n\n${sxSplit}`
  await sxReply($, 'a', text)
  await sxSettle()
  const [s1, s2] = [`${sxId('a')}-s1`, `${sxId('a')}-s2`]
  await click(await sxRow($, s1), `sec:${s1}`)
  await sxSettle()
  await sxLeave($, at)
  at.id = 's2'
  expect(await sxDrawn(await sxRow($, s2))).toContain('body-b')
  expect(await textOf(await sxRow($, s1), `sec:${s1}`)).toMatch(/^▸ A/)
  expect(await sxShown(await sxReply($, 'a', text))).not.toContain('body-b')
})

test('an old reply drawn in the turn after a /branch places no rows again', async ($, on) => {
  const at = sxSessions(on)
  const placed = await sxSetup($, on)
  const text = `lead\n\n${sxSplit}`
  await sxReply($, 'a', text)
  await sxSettle()
  const before = [...placed]
  await sxLeave($, at)
  at.id = 's2'
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'a', text)
  await sxSettle()
  expect(placed).toEqual(before)
  expect(await sxDrawn(await sxRow($, `${sxId('a')}-s2`))).toContain('body-b')
  expect(await sxShown(await sxReply($, 'a', text))).not.toContain('body-b')
})

test('rows drawn before a resume lands do not stand in the new session', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on)
  const text = `lead\n\n${sxSplit}`
  await sxReply($, 'a', text)
  await sxSettle()
  await sxLeave($, at)
  await sxRow($, `${sxId('a')}-s2`)
  await sxReply($, 'a', text)
  // The new chat holds the same reply, as a branch does, and the engine dropped its rows.
  at.id = 's2'
  expect(await sxShown(await sxReply($, 'a', text))).toContain('body-b')
})

test('a redraw before a resume lands keeps each fold under its own session', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on, undefined, false)
  await sxPress($, 'a', sxSplit, sxHead('a', 1))
  await sxLeave($, at)
  await sxReply($, 'a', sxSplit)
  at.id = 's2'
  await sxPress($, 'b', sxSplit, sxHead('b', 1))
  expect(at.store.get('sections:s2').folded).toContain(`${sxId('b')}-s1`)
  expect(at.store.get('sections:s1').folded).toEqual([`${sxId('a')}-s1`])
  await sxLeave($, at)
  await sxReply($, 'b', sxSplit)
  at.id = 's1'
  expect(await textOf(await sxReply($, 'a', sxSplit), sxHead('a', 1))).toMatch(/^▸ A/)
})

test('a press on a folded heading opens it when nothing redrew since a resume', async ($, on) => {
  const at = sxSessions(on)
  await sxSetup($, on, undefined, false)
  const ui = await sxPress($, 'a', sxSplit, sxHead('a', 1))
  await sxLeave($, at)
  await click(ui, sxHead('a', 1))
  await sxSettle()
  expect(await textOf(await sxReply($, 'a', sxSplit), sxHead('a', 1))).toMatch(/^▾ A/)
})

test('a clear drops section rows', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  await sxSetup($, on)
  await sxReply($, 'a', 'lead\n\n## A\n\nbody\n\n## B\n\nmore\n\n## C\n\nmore\n\n## D\n\nmore')
  await sxSettle()
  await $.session.end({ reason: 'clear' } as any)
  expect(await sxDrawn(await sxRow($, `${sxId('a')}-s2`))).toBe('')
  const ui = await sxReply($, 'a', 'lead\n\n## A\n\nbody\n\n## B\n\nmore\n\n## C\n\nmore\n\n## D\n\nmore')
  expect(await textOf(ui, sxHead('a', 2))).toMatch(/^▾ B/)
})

test('a fold stays with its own session across a resume', async ($, on) => {
  let current = 's1'
  on('session.id', () => ({ value: current }))
  on('session.end', () => ({ sessionId: current }))
  mock.store(on)
  await sxSetup($, on)
  const f1 = `${sxId('a')}-s1`
  const f2 = `${sxId('b')}-s1`
  await sxReply($, 'a', sxSplit)
  await sxSettle()
  await click(await sxRow($, f1), `sec:${f1}`)
  await sxSettle()
  current = 's2'
  await $.session.end({ reason: 'resume' } as any)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'b', sxSplit)
  await sxSettle()
  await click(await sxRow($, f2), `sec:${f2}`)
  await sxSettle()
  // Goes to session `sid`, where reply `tag` draws its rows back from the store.
  const back = async (sid: string, tag: string, id: string) => {
    current = sid
    await $.session.end({ reason: 'resume' } as any)
    await sxRow($, id)
    await sxReply($, tag, sxSplit)
    await sxSettle()
    return sxRow($, id)
  }
  expect(await textOf(await back('s1', 'a', f1), `sec:${f1}`)).toMatch(/^▸ A/)
  await click(await sxRow($, f1), `sec:${f1}`)
  await sxSettle()
  await back('s2', 'b', f2)
  expect(await textOf(await back('s1', 'a', f1), `sec:${f1}`)).toMatch(/^▾ A/)
})

// A reload empties folio's memory and keeps the session id and the store; a clear under the same id stands in for it.
const sxReload = async ($: any) => $.session.end({ reason: 'clear' } as any)

test('after a reload a placed reply takes its section rows back once one draws, and keeps its folds', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = '## A\n\na\n\n## B\n\nbody-b\n\n## C\n\nbody-c'
  await sxReply($, 'q', text)
  await sxSettle()
  const s1 = `${sxId('q')}-s1`
  const s2 = `${sxId('q')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  await sxReload($)
  // No placed row has drawn yet to prove the saved rows still stand, so the reply draws whole, with its fold.
  const whole = await sxShown(await sxReply($, 'q', text))
  expect(whole).toContain('body-c')
  expect(whole).not.toContain('body-b')
  await sxRow($, s1)
  await sxSettle()
  expect(await sxShown(await sxReply($, 'q', text))).not.toContain('body-b')
  await sxSettle()
  expect(await textOf(await sxRow($, s1), `sec:${s1}`)).toMatch(/^▾ A/)
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▸ B/)
  expect(await sxDrawn(await sxRow($, s2))).toBe('')
  expect(placed).toEqual([s1, s2, `${sxId('q')}-s3`])
})

test('after a reload a ref links to a placed table again', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  await sxSetup($, on)
  const text = `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`
  const first = await refReply($, 'u', text)
  await sxSettle()
  await sxReload($)
  await first.unmount()
  await sxRow($, `${sxId('u')}-s1`)
  await sxSettle()
  await refReply($, 'u', text)
  await sxSettle()
  const w = await refReply($, 'w', 'see Fix 2')
  await w.press({ key: (await refKeys(w))[0].props.key })
  await sxSettle()
  await w.redraw()
  expect((await w.findAll({ type: 'Button' })).some((b: any) => String(b.props.key).startsWith('jump:'))).toBe(true)
})

// Session s1's store with reply `tag` saved as placed, as the place loop leaves it.
const sxSaved = (on: any, tag: string, folded: string[] = []) => {
  const rows = [{ id: `${sxId(tag)}-s1`, heading: '## A', requestId: 'row-1' }, { id: `${sxId(tag)}-s2`, heading: '## B', requestId: 'row-2' }]
  const store = new Map<string, any>([['sections:s1', { rows: { [sxId(tag)]: rows }, folded }]])
  on('store.get', (_: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_: any, e: any) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.delete', (_: any, e: any) => { store.delete(e.key); return { value: undefined } })
}
const sxHead = (tag: string, n: number) => `sec:${sxId(tag)}-s${n}`
// Reads after a press remount the reply. `folded` holds the fold, so the remount shows it.
const sxPress = async ($: any, tag: string, text: string, id: string) => {
  await click(await sxReply($, tag, text), id)
  await sxSettle()
  return sxReply($, tag, text)
}
const sxSplit = '## A\n\nbody-a\n\n## B\n\nbody-b'
// What a session start reads, with no config files; sxSetup answers process.run.
const sxStarts = (on: any) => {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
}

test('after a restart a saved reply draws whole', async ($, on) => {
  sxStarts(on)
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R')
  const placed = await sxSetup($, on, undefined, false)
  await $.session.start(start)
  const ui = await sxReply($, 'R', sxSplit)
  expect(await textOf(ui, sxHead('R', 1))).toMatch(/^▾ A/)
  expect(await sxShown(ui)).toContain('body-b')
  expect((await sxShown(ui)).split('body-a')).toHaveLength(2)
  await sxSettle()
  expect(placed).toEqual([])
})

// A resumed chat with nothing saved: reply R is under a finished turn, reply L is the running turn's.
const sxResumed = (on: any) => {
  on('session.end', () => ({ sessionId: 's1' }))
  const at = '1970-01-01T00:00:00.000Z'
  const reply = (tag: string) => ({ type: 'assistant', uuid: sxId(tag), timestamp: at, message: { content: [{ type: 'text', text: sxSplit }] } })
  transcript(on, '/t/s.jsonl', [
    { type: 'user', uuid: 'p1', timestamp: at, origin: { kind: 'human' }, message: { content: 'ask' } },
    reply('R'),
    { type: 'system', subtype: 'turn_duration', uuid: 'line-1', timestamp: at },
    { type: 'user', uuid: 'p2', timestamp: at, origin: { kind: 'human' }, message: { content: 'ask more' } },
    reply('L'),
  ])
}

test('an old reply first drawn mid-turn places nothing, before the transcript is read', async ($, on) => {
  sxResumed(on)
  const placed = await sxSetup($, on)
  await $.session.end({ reason: 'resume' } as any)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'R', sxSplit)
  await sxSettle()
  expect(placed).toEqual([])
  expect(await sxShown(await sxReply($, 'R', sxSplit))).toContain('body-b')
  await sxReply($, 'L', sxSplit)
  await sxSettle()
  expect(placed).toEqual([`${sxId('L')}-s1`, `${sxId('L')}-s2`])
})

test('an old reply draws whole at once when the transcript is read', async ($, on) => {
  sxResumed(on)
  const placed = await sxSetup($, on)
  await $.session.end({ reason: 'resume' } as any)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  // The live reply's placement reads the transcript.
  await sxReply($, 'L', sxSplit)
  await sxSettle()
  expect(await sxShown(await sxReply($, 'R', sxSplit))).toContain('body-b')
  await sxSettle()
  expect(placed).toEqual([`${sxId('L')}-s1`, `${sxId('L')}-s2`])
})

test('a saved reply drawn mid-turn before its rows draws whole, with no new placement', async ($, on) => {
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R')
  const placed = await sxSetup($, on)
  expect(await sxShown(await sxReply($, 'R', sxSplit))).toContain('body-b')
  await sxSettle()
  expect(placed).toEqual([])
})

test('after /resume a saved reply of the resumed session draws whole', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R')
  const placed = await sxSetup($, on, undefined, false)
  await $.session.end({ reason: 'resume' } as any)
  const ui = await sxReply($, 'R', sxSplit)
  expect(await textOf(ui, sxHead('R', 1))).toMatch(/^▾ A/)
  expect(await sxShown(ui)).toContain('body-b')
  expect((await sxShown(ui)).split('body-a')).toHaveLength(2)
  await sxSettle()
  expect(placed).toEqual([])
})

test('a press folds one whole-reply section, and a second press opens it', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = '## A\n\nbody-a\n\n## B\n\nbody-b\n\n## C\n\nbody-c'
  let ui = await sxPress($, 'H', text, sxHead('H', 2))
  expect(await textOf(ui, sxHead('H', 2))).toMatch(/^▸ B/)
  expect(await sxShown(ui)).not.toContain('body-b')
  expect(await sxShown(ui)).toContain('body-c')
  ui = await sxPress($, 'H', text, sxHead('H', 2))
  expect(await sxShown(ui)).toContain('body-b')
})

test('a fold saved before a resume draws folded', async ($, on) => {
  on('session.id', () => ({ value: 's1' }))
  sxSaved(on, 'R', [`${sxId('R')}-s2`])
  await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'R', sxSplit)
  expect(await textOf(ui, sxHead('R', 2))).toMatch(/^▸ B/)
  expect(await sxShown(ui)).not.toContain('body-b')
})

test('keeps the end lines when every section is folded', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = 'lead\n\n## A\n\nbody-a\n\n## B\n\nbody-b\nNothing pending.\n\n**Next:** go'
  await sxPress($, 'N', text, sxHead('N', 1))
  const ui = await sxPress($, 'N', text, sxHead('N', 2))
  expect(await sxShown(ui)).toContain('lead')
  expect(await sxShown(ui)).toContain('Nothing pending.')
  expect(await sxShown(ui)).toContain('go')
  expect(await sxShown(ui)).not.toContain('body-b')
})

test('a reply with only ### headings keeps its buttons when all are folded', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = '### A\n\nbody-a\n\n### B\n\nbody-b'
  await sxPress($, 'T', text, sxHead('T', 1))
  const ui = await sxPress($, 'T', text, sxHead('T', 2))
  expect(await textOf(ui, sxHead('T', 1))).toMatch(/^▸ A/)
  expect(await textOf(ui, sxHead('T', 2))).toMatch(/^▸ B/)
})

test('a folded heading with no body shows no count and still presses', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const text = '## A\n\n## B\n\nbody-b'
  let ui = await sxPress($, 'Z', text, sxHead('Z', 1))
  expect(await textOf(ui, sxHead('Z', 1))).toMatch(/^▸ A\s*$/)
  ui = await sxPress($, 'Z', text, sxHead('Z', 1))
  expect(await textOf(ui, sxHead('Z', 1))).toMatch(/^▾ A\s*$/)
})

test('a ## line inside a code fence is not a heading', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'F', '## A\n\nbody-a\n\n```text\n## not-a-heading\n```\n\n## B\n\nbody-b')
  expect(await ui.find({ key: sxHead('F', 2) })).toBeTruthy()
  expect(await ui.find({ key: sxHead('F', 3) })).toBeFalsy()
})

test('a ## a | b line under a table draws no folds (guard)', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const ui = await sxReply($, 'G', '## T\n\n| x | y |\n|---|---|\n| 1 | 2 |\n## a | b\n\nbody-b')
  expect(await ui.find({ key: sxHead('G', 1) })).toBeFalsy()
  expect(await sxShown(ui)).toContain('body-b')
})

test('a heading longer than the row wraps inside it', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const title = 'Long heading '.repeat(8).trim()
  const ui = await sxPress($, 'W', `## ${title}\n\nbody-a\n\n## B\n\nbody-b`, sxHead('W', 1))
  const lines = (await textOf(ui, sxHead('W', 1))).split('\n')
  expect(lines[0]!.startsWith('▸ ')).toBe(true)
  expect(lines.length).toBeGreaterThan(1)
  expect(lines.every(l => l.length <= 83)).toBe(true)
})

test('the code block under a folded section keeps its Run state', async ($, on) => {
  on('clock.now', () => ({ value: 0 }))
  await sxSetup($, on, undefined, false)
  const text = '## A\n\nbody-a\n\n## B\n\n```bash\necho hi\n```'
  const run = `run:${sxId('I')}:3`
  const ui = await sxReply($, 'I', text)
  await click(ui, run)
  await sxSettle()
  const after = await sxPress($, 'I', text, sxHead('I', 1))
  expect((await after.find({ key: run }))?.text).toBe('▶ Run? click again')
})

test('off the fullscreen layout the reply draws as today (guard)', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('O'),
    props: { text: sxSplit, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: false } })
  expect(await sxShown(ui)).toContain('body-b')
  expect(await ui.find({ key: sxHead('O', 2) })).toBeFalsy()
})

test('a heading part still reaches the hooks beneath folio (guard)', async ($, on) => {
  const seen: string[] = []
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => {
    seen.push(e.props.text)
    return { type: 'Text' as const, children: [e.props.text] }
  })
  await sxSetup($, on, undefined, false)
  await sxReply($, 'M', '## A\n\nbody-a')
  expect(seen.some(t => t.startsWith('## A'))).toBe(true)
})

test('the ctrl+o view draws no fold headings (guard)', async ($, on) => {
  await sxSetup($, on, undefined, false)
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-o1',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  const ui = await sxReply($, 'O', '## A\n\nbody-a\n\n## B\n\nbody-b')
  expect(await ui.find({ key: sxHead('O', 1) })).toBeFalsy()
  expect(await sxShown(ui)).toContain('body-b')
})

test("a run's output stays under its block after the section above folds", async ($, on) => {
  let now = 0
  on('clock.now', () => ({ value: now }))
  await sxSetup($, on, undefined, false)
  const ran = shell(on)
  const ui = await sxReply($, 'I', '## A\n\nbody-a\n\n## B\n\n```bash\ngit pull\n```')
  await ui.press({ key: `run:${sxId('I')}:3` })
  // A second press in the same 300 ms counts as a double-click and is ignored.
  now = 300
  await ui.press({ key: `run:${sxId('I')}:3` })
  await sxSettle()
  await ui.redraw()
  await click(ui, sxHead('I', 1))
  await sxSettle()
  await ui.redraw()
  expect(ran).toHaveLength(1)
  expect(await rows(ui, /^(main|abc fix)$/)).toEqual(['main', 'abc fix'])
})

test('folding a whole-reply section closes the peek card open on its ref', async ($, on) => {
  await sxSetup($, on, undefined, false)
  await refReply($, 'u', `## Fixes\n\n${refTable(['1', '2'])}`)
  const ui = await refReply($, 'p', '## Notes\n\nsee earlier Fix 2\n\n## Rest\n\nrest')
  await sxSettle()
  await ui.press({ key: (await refKeys(ui))[0].props.key })
  await sxSettle()
  await ui.redraw()
  expect((await cardLines(ui)).flat().length).toBeGreaterThan(0)
  await click(ui, sxHead('p', 1))
  await sxSettle()
  await ui.redraw()
  expect((await cardLines(ui)).flat()).toEqual([])
})

// The engine copies an unchanged rail cell from the frame before, with the arrow that sat over it.
test('a fold press gives the reply a new rail', async ($, on) => {
  await sxSetup($, on, undefined, false)
  const railKey = async () => {
    await sxMounted.get('L')?.unmount()
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('L'),
      props: { text: sxSplit, isFirstOfReply: true, onScreen: { from: 0, to: 9, of: 10 } }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
    sxMounted.set('L', ui)
    return (await ui.findAll({ type: 'Box' })).find((b: any) => String(b.props.key).startsWith('rail:'))?.props.key
  }
  const open = await railKey()
  expect(open).toBeDefined()
  await click(sxMounted.get('L'), sxHead('L', 1))
  await sxSettle()
  expect(await railKey()).not.toBe(open)
})

test('a session start keeps saved sections for its own and the newest 50 other sessions only', async ($, on) => {
  configured(on, {})
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  // A long session reloaded after 51 newer ones started: its own key is the oldest.
  on('session.id', () => ({ value: 's0' }))
  const store = new Map<string, unknown>([['open', true], ...Array.from({ length: 52 }, (_, i) => [`sections:s${i}`, {}] as const)])
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.delete', (_: any, e: any) => { store.delete(e.key); return { value: undefined } })
  await $.session.start(start)
  const keys = [...store.keys()]
  expect(keys.length).toBe(52)
  expect(keys.slice(0, 3)).toEqual(['open', 'sections:s0', 'sections:s2'])
})

test('a bare reply row shows the arrow where the bullet was', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'P', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('P')}-s1`)
  expect(await textOf(ui, `sec:${sxId('P')}-s1`)).toMatch(/^▾ /)
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeUndefined()
  expect(await sxDrawn(await sxRow($, `${sxId('P')}-s2`))).toContain('more')
  expect(await (await sxRow($, `${sxId('P')}-s2`)).find({ type: 'Text', text: '● ' })).toBeUndefined()
})

// An image prompt, then its turn starts, as a prompt drawn mid-turn would be a queued one.
const sxImagePrompt = async ($: any, on: any) => {
  nativePrompt(on)
  await sxSetup($, on, undefined, false)
  await prompt($, 'look [Image #2]')
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
}

test("a bare reply's first section paints the rail over the prompt's engine rows", async ($, on) => {
  await sxImagePrompt($, on)
  await sxReply($, '8', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const s1 = await sxRow($, `${sxId('8')}-s1`)
  expect(await sxDrawn(s1)).toContain('body')
  expect(await gaps(s1)).toEqual({ marginTop: -1, gaps: 1 })
  expect(await gaps(await sxRow($, `${sxId('8')}-s2`))).toEqual({ marginTop: undefined, gaps: 0 })
  // The empty reply row leaves the reach to s1, so the rail is not drawn twice.
  const reply = await sxReply($, '8', '## A\n\nbody\n\n## B\n\nmore')
  expect((await reply.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === -1)).toBe(false)
})

test('a section row after a lead reaches over no engine rows', async ($, on) => {
  await sxImagePrompt($, on)
  await sxReply($, '9', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const s1 = await sxRow($, `${sxId('9')}-s1`)
  expect(await sxDrawn(s1)).toContain('body')
  expect(await gaps(s1)).toEqual({ marginTop: undefined, gaps: 0 })
  const reply = await sxReply($, '9', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  expect((await reply.findAll({ type: 'Box' })).some((b: any) => b.props.marginTop === -1)).toBe(true)
})

test('the ctrl+o view draws the reply whole and no section row', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  const reply = await sxReply($, 'Q', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('Q')}-s1`))).toContain('body')
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-Q',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('Q')}-s1`))).toBe('')
  expect(await sxShown(reply)).toContain('body')
})

test('a closing line with no isExpanded brings section rows back', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  await sxReply($, 'e', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const line = (requestId: string, more: object) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId,
    props: { word: 'Cooked', durationMs: 1000, ...more }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await line('turn-e1', { isExpanded: true })
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('e')}-s1`))).toBe('')
  await line('turn-e2', {})
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('e')}-s1`))).toContain('body')
})

test('a failed reply draws no section row', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('-s2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'R', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('R')}-s1`))).toBe('')
})

test("another plugin's row leaves the later text in the last section row", async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'S', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-3', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'S', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('S')}-s2`))).toContain('## C')
})

test('an end row that empties draws no text', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'T', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('T')}-e`))).toContain('go')
  await sxReply($, 'T', '## A\n\na\n\n## B\n\nb\n\n**Next:** go\n\nmore prose')
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('T')}-e`))).toBe('')
})

test('Run armed in a section row shows its label on the redraw', async ($, on) => {
  on('clock.now', () => ({ value: 0 }))
  await sxSetup($, on)
  await sxReply($, 'b', '## A\n\nbody\n\n## B\n\n```bash\necho hi\n```')
  await sxSettle()
  const ui = await sxRow($, `${sxId('b')}-s2`)
  expect((await ui.find({ key: `run:row-${sxId('b')}-s2:0` }))?.text).toBe('▶ Run')
  await ui.press({ key: `run:row-${sxId('b')}-s2:0` })
  await ui.redraw()
  expect((await ui.find({ key: `run:row-${sxId('b')}-s2:0` }))?.text).toBe('▶ Run? click again')
})

test('a press on a heading folds its section, and a second press opens it', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'r', '## A\n\na\n\n## B\n\nbody-b\n\n## C\n\nc')
  await sxSettle()
  const s2 = `${sxId('r')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▸ /)
  expect(await sxDrawn(await sxRow($, s2))).toBe('')
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(await sxDrawn(await sxRow($, s2))).toContain('body-b')
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▾ /)
})

test("a bare reply's first section folds to ▸ with no bullet", async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 's', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const s1 = `${sxId('s')}-s1`
  await click(await sxRow($, s1), `sec:${s1}`)
  await sxSettle()
  const ui = await sxRow($, s1)
  expect(await textOf(ui, `sec:${s1}`)).toMatch(/^▸ /)
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeUndefined()
  expect(await sxDrawn(ui)).toBe('')
})

test('a folded section that holds end lines still draws them', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 't', '## A\n\na\n\n## B\n\nb-body\n\n*caveat*')
  await sxSettle()
  const s2 = `${sxId('t')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  const row = await sxRow($, s2)
  expect((await walked(row)).some((n: any) => leafText(n) === 'caveat')).toBe(true)
  expect(await sxDrawn(row)).not.toContain('b-body')
})

test('a folded section keeps folding while its text grows', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'u', '## A\n\na\n\n## B\n\nb-body')
  await sxSettle()
  const s2 = `${sxId('u')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxReply($, 'u', '## A\n\na\n\n## B\n\nb-body\n\nmore-body')
  await sxSettle()
  const ui = await sxRow($, s2)
  expect(await sxDrawn(ui)).toBe('')
  expect(await textOf(ui, `sec:${s2}`)).toMatch(/^▸ /)
})

test('a row with several headings folds as one, arrow on its first heading only', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'x', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'herald', surface: 'terminal', component: 'Placed', requestId: 'herald-fold', props: { id: 'x', plugin: 'herald' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'x', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc-body')
  await sxSettle()
  const s2 = `${sxId('x')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  let ui = await sxRow($, s2)
  expect(await textOf(ui, `sec:${s2}`)).toMatch(/^▸ /)
  expect(await sxDrawn(ui)).not.toContain('c-body')
  expect(await sxDrawn(ui)).not.toContain('## C')
  await click(ui, `sec:${s2}`)
  await sxSettle()
  ui = await sxRow($, s2)
  expect(await sxDrawn(ui)).toContain('## C')
  expect((await ui.findAll({ type: 'Button' })).filter((n: any) => String(n.key ?? n.props?.key).startsWith('sec:')).length).toBe(1)
})

const sxFold = async ($: any, on: any, tag: string, reply: string) => {
  await sxSetup($, on)
  await sxReply($, tag, reply)
  await sxSettle()
  const s2 = `${sxId(tag)}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  return { s2, ui: await sxRow($, s2) }
}

test('a folded heading ends in a fill and its hidden line count', async ($, on) => {
  const { s2, ui } = await sxFold($, on, '8', '## A\n\na\n\n## B\n\nb-body\n\nmore-body')
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/^▸ B ╌{3,} 2 lines$/)
  const texts = await ui.findAll({ type: 'Text' })
  for (const part of [/^ ╌{3,}$|^╌{3,}$/, /^ 2$/, /^ lines$/]) {
    const t = texts.find((n: any) => part.test(String(n.text)))
    expect(t?.props.color).toBe(DEFAULTS.shared.tableLine)
  }
})

test('a folded paragraph counts its rows at the body width', async ($, on) => {
  const para = 'word '.repeat(40).trim()
  const { s2 } = await sxFold($, on, 'P', `## A\n\na\n\n## B\n\n${para}`)
  expect((await textOf(await sxRow($, s2, 84), `sec:${s2}`)).split('\n')[0]).toMatch(/ 3 lines$/)
  expect((await textOf(await sxRow($, s2, 44), `sec:${s2}`)).split('\n')[0]).toMatch(/ 5 lines$/)
})

test('a folded section at 72 columns: 70 cells fill one row', async ($, on) => {
  const { s2 } = await sxFold($, on, 'Y', `## A\n\na\n\n## B\n\n${'x'.repeat(70)}`)
  expect((await textOf(await sxRow($, s2, 72), `sec:${s2}`)).split('\n')[0]).toMatch(/ 1 line$/)
})

test('a folded section at 72 columns: 71 cells take two rows', async ($, on) => {
  const { s2 } = await sxFold($, on, 'Z', `## A\n\na\n\n## B\n\n${'x'.repeat(71)}`)
  expect((await textOf(await sxRow($, s2, 72), `sec:${s2}`)).split('\n')[0]).toMatch(/ 2 lines$/)
})

test('a folded section at 72 columns: a 92-word paragraph takes 7 rows', async ($, on) => {
  const { s2 } = await sxFold($, on, 'W', `## A\n\na\n\n## B\n\n${'word '.repeat(92).trim()}`)
  expect((await textOf(await sxRow($, s2, 72), `sec:${s2}`)).split('\n')[0]).toMatch(/ 7 lines$/)
})

test('a folded link line counts the rows of its shown text', async ($, on) => {
  const { s2, ui } = await sxFold($, on, 'L', `## A\n\na\n\n## B\n\nsee [docs](https://${'x'.repeat(200)})`)
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/ 1 line$/)
})

test('one hidden line reads 1 line', async ($, on) => {
  const { s2, ui } = await sxFold($, on, '9', '## A\n\na\n\n## B\n\nb')
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/ 1 line$/)
})

test('an open heading has no fill', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, '0', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const s2 = `${sxId('0')}-s2`
  const text = await textOf(await sxRow($, s2), `sec:${s2}`)
  expect(text).not.toContain('╌')
  expect(text.split('\n')[0]).toMatch(/^▾ B {2,}$/)
})

test('a folded section with nothing hidden has no fill', async ($, on) => {
  const { s2, ui } = await sxFold($, on, '_', '## A\n\na\n\n## B')
  const text = await textOf(ui, `sec:${s2}`)
  expect(text).not.toContain('╌')
  expect(text).not.toContain('line')
})

const heads = ['## ' + 'word '.repeat(30), '## ' + '見出し'.repeat(20), '## see ' + 'x'.repeat(120)]

test('every heading row is as wide as the chat, open and folded', async ($, on) => {
  await sxSetup($, on)
  for (const heading of heads) {
    const tag = 'D'
    await sxReply($, tag, `## A\n\na\n\n${heading.trim()}\n\nbody`)
    await sxSettle()
    const s2 = `${sxId(tag)}-s2`
    for (const folded of [false, true]) {
      if (folded) await click(await sxRow($, s2), `sec:${s2}`)
      const rows = (await textOf(await sxRow($, s2), `sec:${s2}`)).split('\n')
      for (const row of rows) expect(cells(row)).toBe(83)
      for (const row of rows.slice(1)) expect(row.startsWith('│ ')).toBe(true)
    }
  }
})

test('a folded long heading keeps the count on its first row', async ($, on) => {
  const { s2, ui } = await sxFold($, on, 'N', `## A\n\na\n\n${heads[0]!.trim()}\n\nb-body\n\nmore-body`)
  const rows = (await textOf(ui, `sec:${s2}`)).split('\n')
  expect(rows[0]).toMatch(/ 2 lines$/)
  for (const row of rows.slice(1)) expect(row).not.toContain('╌')
})

test('every heading piece lights under the pointer', async ($, on) => {
  const { s2, ui } = await sxFold($, on, 'B', '## A\n\na\n\n## B\n\nb-body\n\nmore-body')
  await litLabels(ui, `sec:${s2}`)
  await click(ui, `sec:${s2}`)
  await sxSettle()
  await litLabels(await sxRow($, s2), `sec:${s2}`)
})

test('a heading draws its text, not its Markdown', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'C', '## A\n\na\n\n## Glob `*.ts` and [docs](https://x.y)\n\nbody')
  await sxSettle()
  const s2 = `${sxId('C')}-s2`
  const ui = await sxRow($, s2)
  expect((await textOf(ui, `sec:${s2}`)).split('\n')[0]).toMatch(/^▾ Glob \*\.ts and docs /)
  expect((await ui.findAll({ type: 'Text' })).find((n: any) => String(n.text).startsWith('Glob'))?.props.bold).toBe(true)
})

test('a fold and an open are traced', async ($, on) => {
  const rows = sink(on, 'folio')
  await sxSetup($, on)
  await sxReply($, 'y', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const s2 = `${sxId('y')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await click(await sxRow($, s2), `sec:${s2}`)
  await $.session.end({ reason: 'other' } as any)
  const seen = rows().filter(r => r.event === 'folio.sections').map(r => r.data.decision)
  expect(seen).toContain('fold')
  expect(seen).toContain('open')
})

test('a clear drops the folds', async ($, on) => {
  // The harness fails a $.session.end call that nothing answers.
  on('session.end', () => ({ sessionId: 's1' }))
  await sxSetup($, on)
  const text = 'lead\n\n## A\n\na\n\n## B\n\nb-body\n\n## C\n\nc'
  await sxReply($, 'z', text)
  await sxSettle()
  const s2 = `${sxId('z')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▸ /)
  await $.session.end({ reason: 'clear' } as any)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'z', text)
  await sxSettle()
  expect(await textOf(await sxRow($, s2), `sec:${s2}`)).toMatch(/^▾ /)
})

test('a heading press never scrolls', async ($, on) => {
  const scrolled = sxJump(on)
  await sxSetup($, on)
  await sxReply($, '1', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const s2 = `${sxId('1')}-s2`
  await click(await sxRow($, s2), `sec:${s2}`)
  await sxSettle()
  expect(scrolled).toEqual([])
})

test('the opening lines and the end row never fold', async ($, on) => {
  await sxSetup($, on)
  const reply = await sxReply($, '2', 'TL;DR: x\n\n## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  for (const n of [1, 2]) {
    const id = `${sxId('2')}-s${n}`
    await click(await sxRow($, id), `sec:${id}`)
  }
  await sxSettle()
  expect(await sxShown(reply)).toContain('TL;DR')
  const end = await sxRow($, `${sxId('2')}-e`)
  expect(await sxDrawn(end)).toContain('go')
  expect(await end.find({ key: `sec:${sxId('2')}-e` })).toBeUndefined()
})

test("a fold in one reply leaves another reply's section open", async ($, on) => {
  await sxSetup($, on)
  await sxReply($, '3', '## A\n\na\n\n## B\n\nb')
  await sxReply($, '4', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  const g = `${sxId('3')}-s2`
  await click(await sxRow($, g), `sec:${g}`)
  await sxSettle()
  const h = `${sxId('4')}-s2`
  expect(await textOf(await sxRow($, h), `sec:${h}`)).toMatch(/^▾ /)
})

test('a section heading is a fold row: ▾ beside its title', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'l', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('l')}-s2`)
  expect(await textOf(ui, `sec:${sxId('l')}-s2`)).toMatch(/^▾ B /)
  expect(await sxDrawn(ui)).toContain('more')
})

test('a heading with inline code draws its code as plain text', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'm', '## A\n\nbody\n\n## Use `x` here\n\nmore')
  await sxSettle()
  expect(await textOf(await sxRow($, `${sxId('m')}-s2`), `sec:${sxId('m')}-s2`)).toMatch(/^▾ Use x here /)
})

test('a ## heading row keeps its blank row and gets a second', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'n', '## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  const boxes = await (await sxRow($, `${sxId('n')}-s2`)).findAll({ type: 'Box' })
  const holder = boxes.find((b: any) => b.children?.some((k: any) => k.props?.key === `sec:${sxId('n')}-s2`))
  expect(holder?.props.marginTop).toBe(2)
})

test('a long heading wraps under its arrow', async ($, on) => {
  await sxSetup($, on)
  const heading = '## ' + 'word '.repeat(30)
  await sxReply($, 'o', `## A\n\nbody\n\n${heading.trim()}\n\nmore`)
  await sxSettle()
  const ui = await sxRow($, `${sxId('o')}-s2`)
  const rows = (await textOf(ui, `sec:${sxId('o')}-s2`)).split('\n')
  expect(rows[0]).toMatch(/^▾ word /)
  expect(rows.length).toBeGreaterThan(1)
})

test('a section with no body draws its heading row alone', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'p', '## A\n\na\n\n## B')
  await sxSettle()
  const ui = await sxRow($, `${sxId('p')}-s2`)
  expect(await textOf(ui, `sec:${sxId('p')}-s2`)).toMatch(/^▾ /)
  expect(await sxDrawn(ui)).toBe('')
})

test('the end row has no fold row', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'q', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  expect(await (await sxRow($, `${sxId('q')}-e`)).find({ key: `sec:${sxId('q')}-e` })).toBeUndefined()
})

test('a TurnDuration from another surface leaves section rows drawing', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  const reply = await sxReply($, 'c', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'desktop', component: 'TurnDuration', requestId: 'turn-c',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  expect(await sxDrawn(await sxRow($, `${sxId('c')}-s1`))).toContain('body')
  expect(await sxShown(reply)).not.toContain('body')
})

test('a reply first placed after its turn ended draws whole', async ($, on) => {
  on('turn.complete', () => ({ text: '' }))
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const placed = await sxSetup($, on)
  const fullscreen = { columns: 84, rows: 20, isFullscreen: true }
  const open = (isExpanded: boolean) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-d',
    props: { word: 'Cooked', durationMs: 1000, isExpanded }, viewport: fullscreen })
  const text = 'lead\n\n## A\n\nbody\n\n## B\n\nmore'
  const turn = await open(true)
  expect(await sxShown(await sxReply($, 'd', text))).toContain('body')
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't1', reason: 'done' } as any)
  await turn.unmount()
  await open(false)
  const again = await sxReply($, 'd', `${text}\n\nmore`)
  await sxSettle()
  expect(placed).toEqual([])
  expect(await sxShown(again)).toContain('body')
})

test('a turn line stops a reply placing more rows', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const placed = await sxSetup($, on)
  await sxReply($, 'f', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-f',
    props: { word: 'Cooked', durationMs: 1000 }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await sxReply($, 'f', '## A\n\na\n\n## B\n\nb\n\n## C\n\nthird\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('f')}-s1`, `${sxId('f')}-s2`])
  const last = await sxDrawn(await sxRow($, `${sxId('f')}-s2`))
  expect(last).toContain('third')
  expect(last).toContain('go')
})

test('the turn ends only after a section row on its way has landed', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  const placed = await sxSetup($, on, undefined, true, 30)
  await sxReply($, 'h', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  expect(placed).toEqual([`${sxId('h')}-s1`, `${sxId('h')}-s2`, `${sxId('h')}-e`])
})

test('a Stop that runs before the reply first draws waits for its section rows, not for another row', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  const placed = await sxSetup($, on, undefined, true, 30)
  await sxReply($, '7', 'hi')
  const text = '## A\n\na\n\n## B\n\nb\n\n**Next:** go'
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxReply($, '7', 'hi')
  await sxReply($, '6', text)
  await stop
  expect(placed).toEqual([`${sxId('6')}-s1`, `${sxId('6')}-s2`, `${sxId('6')}-e`])
})

test('a Stop waits for no reply draw while no chat draws live', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  await sxSetup($, on)
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: '## A\n\na\n\n## B\n\nb' } as any)
  expect(await Promise.race([stop.then(() => 'ended'), sxWait(200).then(() => 'held')])).toBe('ended')
})

test('a slow section row holds the turn for one second at most', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  await sxSetup($, on, undefined, true, 900, (_, e) => (e.ms === 1000 ? { value: undefined } : new Promise(() => {})))
  await sxReply($, 'i', '## A\n\na\n\n## B\n\nb')
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  expect(await Promise.race([stop.then(() => 'ended'), sxWait(500).then(() => 'held')])).toBe('ended')
})

test('a section row that never lands holds its own turn only', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  let limits = 0
  await sxSetup($, on, undefined, true, 2000, (_, e) => (e.ms === 1000 && limits++ === 0 ? { value: undefined } : new Promise(() => {})))
  await sxReply($, 'j', '## A\n\na\n\n## B\n\nb')
  const stop = () => $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  await stop()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-j',
    props: { word: 'Cooked', durationMs: 1000 }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  expect(await Promise.race([stop().then(() => 'ended'), sxWait(500).then(() => 'held')])).toBe('ended')
})

test('a reply that grows after its turn ended places no more rows', async ($, on) => {
  on('turn.complete', () => ({ text: '' }))
  const placed = await sxSetup($, on)
  await sxReply($, 'g', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't1', reason: 'done' } as any)
  await sxReply($, 'g', '## A\n\na\n\n## B\n\nb\n\n## C\n\nthird\n\n**Next:** go')
  await sxSettle()
  expect(placed).toEqual([`${sxId('g')}-s1`, `${sxId('g')}-s2`])
  const last = await sxDrawn(await sxRow($, `${sxId('g')}-s2`))
  expect(last).toContain('third')
  expect(last).toContain('go')
})

test('a section row shows a link that missed on its first draw once the retry is due', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = {}
  const w = files(on, kinds)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'V', '## A\n\nsee `a.ts:65`\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('V')}-s1`)
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
  kinds['/r/a.ts'] = 'file'
  await w.advance(5000)
  await ui.redraw()
  expect(leafText((await colored(ui, '#6cb6a8'))[0])).toBe('a.ts:65')
})

test('a section-row list item links a file that missed once the retry is due', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = {}
  const w = files(on, kinds)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.root', () => ({ value: '/r' }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, '5', '## A\n\n- see `a.ts:65`\n- other\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('5')}-s1`)
  expect(await colored(ui, '#6cb6a8')).toHaveLength(0)
  kinds['/r/a.ts'] = 'file'
  await w.advance(5000)
  await ui.redraw()
  expect(leafText((await colored(ui, '#6cb6a8'))[0])).toBe('a.ts:65')
})

test('a section-row list draws its bullets', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'U', '## A\n\n- a\n- b\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('U')}-s1`)
  expect((await ui.findAll({ type: 'Text', text: '•' })).length).toBe(2)
})

test('a section row links a PR, and a commit once it is pushed', async ($, on) => {
  const pushed: string[] = []
  const w = files(on, {})
  forge(on, { origin: 'git@github.com:o/r.git', pushed })
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.messages', () => ({ value: [] }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'k', '## A\n\nPR #5 at `908b54be`\n\n## B\n\nmore')
  await sxSettle()
  const ui = await sxRow($, `${sxId('k')}-s1`)
  const hrefs = async () => (await ui.findAll({ type: 'Link' })).map((l: any) => l.props.href)
  expect(await hrefs()).toContain('https://github.com/o/r/pull/5')
  expect(await hrefs()).not.toContain('https://github.com/o/r/commit/908b54be')
  pushed.push('908b54be')
  await w.advance(5_000)
  await ui.redraw()
  expect(await hrefs()).toContain('https://github.com/o/r/commit/908b54be')
})

test('a folio row under an unlisted id leaves later sections placing', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'W', '## A\n\na\n\n## B\n\nb')
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'Placed', requestId: 'unlisted-W',
    props: { id: `${sxId('W')}-s1`, plugin: 'folio', onScreen: null }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxReply($, 'W', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc')
  await sxSettle()
  expect(placed).toEqual([`${sxId('W')}-s1`, `${sxId('W')}-s2`, `${sxId('W')}-s3`])
})

const sxJump = (on: any) => {
  const scrolled: unknown[] = []
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'CLAUDZILLA_PROBE' ? '1' : undefined }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('ui.scroll', (_: any, e: any) => { scrolled.push(e); return { value: {} } })
  return scrolled
}

test('folio-jump 3 answers {} once the engine has no window for the row', async ($, on) => {
  sxJump(on)
  await sxSetup($, on, undefined, false)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'Y', '## A\n\na\n\n## B\n\nb\n\n## C\n\nc\n\n## D\n\nd\n\n**Next:** go')
  await sxSettle()
  // shortcut: the harness has no window for a transcript row, so the scroll arguments are not asserted here, assert the scroll call once the harness can reveal a transcript row
  expect(await $.command.run({ command: 'folio-jump', args: '3' } as any)).toEqual({})
})

test('folio-jump to a section that does not exist scrolls nowhere', async ($, on) => {
  const scrolled = sxJump(on)
  await sxSetup($, on, undefined, false)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
  await sxReply($, 'Z', '## A\n\na\n\n## B\n\nb\n\n**Next:** go')
  await sxSettle()
  await $.command.run({ command: 'folio-jump', args: '3' } as any)
  expect(scrolled).toEqual([])
})

test('folio-jump is not registered without CLAUDZILLA_PROBE', async ($, on) => {
  const names: string[] = []
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('command.register', (_: any, e: any) => { names.push(e.name); return { value: { command: e.name } } })
  on('fs.read', () => ({ deny: 'ENOENT' }))
  await $.session.start(start)
  expect(names).toEqual(['folio-quote', 'folio-copy'])
})

test('folio-jump registers when CLAUDZILLA_PROBE is set', async ($, on) => {
  const names: string[] = []
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'CLAUDZILLA_PROBE' ? '1' : undefined }))
  on('command.register', (_: any, e: any) => { names.push(e.name); return { value: { command: e.name } } })
  on('fs.read', () => ({ deny: 'ENOENT' }))
  await $.session.start(start)
  expect(names).toEqual(['folio-quote', 'folio-copy', 'folio-jump'])
})

const REF = 'file:///folio-ref/'
const refHrefs = async (ui: any): Promise<string[]> => (await ui.findAll({ type: 'Markdown' })).flatMap((n: any) => (n.props.pressableLinks ?? []).filter((h: string) => h.startsWith(REF)))
const refRow = ($: any, id: string, columns = 84) => sxMount($, id, columns)
const refBlock = ($: any, n: number, text: string, first: boolean) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `${sxId('B')}-b${n}`,
  props: { text, isFirstOfReply: first }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
async function sxFiles($: any, on: any, kinds: Record<string, 'file' | 'dir'>) {
  files(on, kinds)
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.root', () => ({ value: '/r' }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.step', async function* (_: any, e: any) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [] } } as any)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as any));
}

test('a prose ref and a Picks ref link to their section rows', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('c')
  await refReply($, 'c', `## Notes\n\nsee Fix 2\n\n${refFixes}\n\n### Decision 1 — retry\n\n${refTable(['A', 'B'])}\n\n**Picks:** 1B\n\n**Next:** go`)
  await sxSettle()
  const prose = await refRow($, `${R}-s1`)
  const end = await refRow($, `${R}-e`)
  expect(await refBtns(prose)).toEqual(['Fix 2'])
  expect(await refBtns(end)).toEqual(['1B'])
  await refGo(prose)
  await refGo(end)
})
const refBtns = async (ui: any): Promise<string[]> => (await refKeys(ui)).map((b: any) => b.text)
const cardHotHead = async (ui: any): Promise<string> => seenText((await walked(ui)).find((b: any) => b.type === 'Box' && b.props?.marginBottom !== undefined && /^╭/.test(leafText(b.children?.[0] ?? {}))).children[0], true)

const refText = async (ui: any, text: string) => (await ui.findAll({ type: 'Text' })).find((t: any) => t.text === text)

test('a prose ref is a Button in the ref colour, not a Markdown link', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('4')
  await refReply($, '4', `## Notes\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 2')).toBe(true)
  expect((await refText(ui, 'Fix 2'))?.props.color).toBe('#c8b88a')
  expect(await refHrefs(ui)).toEqual([])
})

test('a list item ref is a Button in the ref colour', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('5')
  await refReply($, '5', `## Notes\n\n- Fix 2 beats the rest\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 2')).toBe(true)
  expect((await refText(ui, 'Fix 2'))?.props.color).toBe('#c8b88a')
  expect(await refHrefs(ui)).toEqual([])
})

test('a paragraph with no ref stays a Markdown element beside a ref paragraph', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('6')
  await refReply($, '6', `## Notes\n\nplain words here\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await ui.findAll({ type: 'Markdown' })).some((m: any) => String(m.props.text).includes('plain words here'))).toBe(true)
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 2')).toBe(true)
})

test('a ref Button in a long-id reply keeps its text and a key within 64 characters', async ($, on) => {
  await sxSetup($, on)
  const id = `${sxId('B')}-b1-${'x'.repeat(26)}`
  const text = `${Array.from({ length: 11 }, (_, n) => `para ${n}`).join('\n\n')}\n\nsee Fix 2`
  const one = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refBlock($, 2, `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`, false)
  await sxSettle()
  await one.redraw()
  const buttons = await refKeys(one)
  expect(buttons.map((b: any) => b.text)).toEqual(['Fix 2'])
  expect(buttons[0].props.key.length).toBeLessThanOrEqual(64)
})

test('a ref the wrap would split stays one Button', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('2')
  await refReply($, '2', `## Notes\n\naaaaaaaaaaaa Fix 2 ok\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`, 18)
  expect(await refBtns(ui)).toEqual(['Fix 2'])
})

test('an indented block with a ref draws no folio rows', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('3')
  await refReply($, '3', `## Notes\n\nintro\n\n    see Fix 2\n\n${refFixes}`)
  await sxSettle()
  expect(await refBtns(await refRow($, `${R}-s1`))).toEqual([])
})

test('a ref to a table with no # column draws a Button', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('1')
  await refReply($, '1', `## Notes\n\n### Decision 1 — retry\n\n| option | tradeoff |\n|---|---|\n| A | fast |\n| B | safe |\n\n**Picks:** 1B\n\n**Next:** go`)
  await sxSettle()
  const ui = await refRow($, `${R}-e`)
  expect(await refBtns(ui)).toEqual(['1B'])
})

test('a table-cell ref is a Button keyed to its drawing row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('d')
  await refReply($, 'd', `## Overview\n\n| # | what |\n|---|---|\n| 1 | Fix 2 |\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1t1`)
  const button = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === 'Fix 2')
  expect(button?.props.key.startsWith(`ref:row-${R}-s1t1:`)).toBe(true)
  expect((await refText(ui, 'Fix 2'))?.props.color).toBe('#c8b88a')
})

test('a table cell keeps its text around a ref', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('f')
  await refReply($, 'f', `## Overview\n\n| # | what |\n|---|---|\n| 1 | see Finding 2 |\n\n### Findings\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  for (const columns of [84, 44]) {
    const ui = await refRow($, `${R}-s1t1`, columns)
    expect(await ui.find({ type: 'Text', text: 'see ' })).toBeDefined()
    const button = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === 'Finding 2')
    expect(button?.props.key.startsWith(`ref:row-${R}-s1t1:`)).toBe(true)
    await ui.unmount()
  }
})

test('a ref with no matching row draws plain', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('g')
  await refReply($, 'g', `## Notes\n\nsee Fix 9\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect(await refBtns(ui)).toEqual([])
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === 'Fix 9')).toBe(false)
})

test('a table in a later block links on a redraw of the first block', async ($, on) => {
  await sxSetup($, on)
  const one = await refBlock($, 1, 'see Fix 2', true)
  await sxSettle()
  expect(await refBtns(one)).toEqual([])
  await refBlock($, 2, `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`, false)
  await sxSettle()
  await one.redraw()
  expect(await refBtns(one)).toEqual(['Fix 2'])
})

test('a ref in the ctrl+o view draws plain', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  await sxSetup($, on)
  const reply = await refReply($, 'h', `## Notes\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  expect(await refBtns(await refRow($, `${sxId('h')}-s1`))).toEqual(['Fix 2'])
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-h',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await reply.redraw()
  expect(await refBtns(reply)).toEqual([])
})

test('a ref in a reply with a refused section draws plain, and a later reply\'s ref to it gives a peek with no jump', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('-s2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  const R = await refReply($, 'i', `## Fixes\n\nsee Fix 2\n\n${refTable(['1', '2'])}\n\n## B\n\nb`)
  await sxSettle()
  expect(await refBtns(R)).toEqual([])
  expect(await refBtns(await refRow($, `${sxId('i')}-s1`))).toEqual([])
  const Q = await refReply($, 'j', 'see Fix 2')
  await sxSettle()
  expect(await refBtns(Q)).toEqual(['▸ Fix 2'])
  await refGo(Q)
  expect((await cardLines(Q)).join('\n')).toContain('what: x')
  expect((await Q.findAll({ type: 'Button' })).some((b: any) => b.text === '↑ Jump')).toBe(false)
})

const sandBoxes = async (ui: any) => (await ui.findAll({ type: 'Box' })).filter((b: any) => b.props.backgroundColor === '#c8b88a')

test('a press on a prose ref opens its folded table row and flashes that row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('m')
  await refReply($, 'm', `## Notes\n\nsee Fix 2\n\n## Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |\n\n## End\n\nx`)
  await sxSettle()
  const s2 = `${R}-s2`
  const heading = await refRow($, s2)
  await click(heading, `sec:${s2}`)
  await sxSettle()
  const row1 = await refRow($, `${s2}t1`)
  const row2 = await refRow($, `${s2}t2`)
  await row2.redraw()
  expect(await sxShown(row2)).not.toContain('marker-cell')
  await refGo(await refRow($, `${R}-s1`))
  await heading.redraw()
  await row1.redraw()
  await row2.redraw()
  expect(await sxShown(row2)).toContain('marker-cell')
  expect((await sandBoxes(row2)).length).toBeGreaterThan(0)
  expect((await sandBoxes(row1)).length).toBe(0)
})

test('a ref to a table that did not split lands on the heading, with no flash', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('o')
  await refReply($, 'o', `## Notes\n\nsee Fix 2\n\n## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  await refGo(await refRow($, `${R}-s1`))
  expect((await sandBoxes(await refRow($, `${R}-s2`))).length).toBe(0)
})

test('a ref to an unsplit table in a rest row lands on that row, with no flash', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('p')
  const many = refTable(Array.from({ length: 41 }, (_, i) => String(i + 1)))
  await refReply($, 'p', `## Notes\n\nsee Fix 41\n\n## Fixes\n\n${refTable(['1', '2'])}\n\nmiddle\n\n${many}\n\n## End\n\nx`)
  await sxSettle()
  const prose = await refRow($, `${R}-s1`)
  expect(await refBtns(prose)).toEqual(['Fix 41'])
  await refGo(prose)
  expect((await sandBoxes(await refRow($, `${R}-s2r1`))).length).toBe(0)
})

test('a range ref lights every row it names', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('w')
  await refReply($, 'w', `## Notes\n\nsee Fixes 2–3\n\n## Fixes\n\n${refTable(['1', '2', '3', '4'])}\n\n## End\n\nx`)
  await sxSettle()
  await refGo(await refRow($, `${R}-s1`))
  const lit = []
  for (const n of [1, 2, 3, 4]) {
    const row = await refRow($, `${R}-s2t${n}`)
    await row.redraw()
    lit.push((await sandBoxes(row)).length > 0)
  }
  expect(lit).toEqual([false, true, true, false])
})

test('listed numbers are Buttons of their own, the number in the ref colour and its neighbours plain', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('x')
  await refReply($, 'x', `## Notes\n\naaaaaaaaa Fixes 1, 2 and 3.\n\n### Fixes\n\n${refTable(['1', '2', '3'])}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`, 24)
  expect(await refBtns(ui)).toEqual(['Fixes 1', ' 2 ', ' 3.'])
  expect((await refText(ui, '3'))?.props.color).toBe('#c8b88a')
  expect((await refText(ui, '.'))?.props.color).toBeUndefined()
})

test('a ref drawn before its table splits still flashes the row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('q')
  const text = '## Notes\n\nsee Fix 2\n\n## Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |'
  const first = await refReply($, 'q', text)
  await sxSettle()
  const prose = await refRow($, `${R}-s1`)
  expect(await refBtns(prose)).toEqual(['Fix 2'])
  await first.unmount()
  await refReply($, 'q', `${text}\n\n## End\n\nx`)
  await sxSettle()
  await refGo(prose)
  const row2 = await refRow($, `${R}-s2t2`)
  await row2.redraw()
  expect((await sandBoxes(row2)).length).toBeGreaterThan(0)
})

test('two refs in one quote get their own links', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('r')
  await refReply($, 'r', `## Notes\n\n> see Fix 1 and Fix 2\n\n## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect((await colored(ui, '#c8b88a')).map(leafText)).toEqual(['Fix 1', 'Fix 2'])
  const buttons = await ui.findAll({ type: 'Button' })
  expect(['Fix 1', 'Fix 2'].map(t => buttons.filter((b: any) => b.text === t).length)).toEqual([1, 1])
})

test('a press on a row in a folded turn unfolds the turn', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  const R = sxId('A')
  const reply = await sxReply($, 'A', '## Notes\n\nx\n\n## Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |\n\n## End\n\ny')
  await tfSettle()
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  const rowsOf = async () => [await sxRow($, `${R.slice(0, 24)}-s2t2`)]
  const [row] = await rowsOf()
  await tfPress(line, 'turn-T', reply, row!)
  expect(await sxDrawn(row!)).toBe('')
  // A later block of the same reply, so the ref jumps; a ref in a later reply peeks.
  const later = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: `${R}-b2`,
    props: { text: 'see Fix 2', isFirstOfReply: false }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(later)
  await row!.redraw()
  expect(await sxShown(row!)).toContain('marker-cell')
})

test('a file link and a ref in one reply each keep their press', async ($, on) => {
  const shown: unknown[] = []
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), margin: { show: async (a: unknown) => { shown.push(a) } } }))
  await sxFiles($, on, { '/r/a.ts': 'file' })
  const R = sxId('n')
  await refReply($, 'n', `## Notes\n\nsee \`a.ts:65\` and Fix 2\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect(await refBtns(ui)).toEqual(['Fix 2'])
  const file = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === 'a.ts:65')
  await ui.press({ key: file.props.key })
  expect(shown).toEqual([{ path: '/r/a.ts', line: 65 }])
  await ui.press({ key: (await refKeys(ui))[0].props.key })
  await sxSettle()
  expect(shown.length).toBe(1)
})

test('a paragraph of refs and file links draws every ref as a Button, with no cap', async ($, on) => {
  const kinds: Record<string, 'file' | 'dir'> = {}
  const spans = Array.from({ length: 250 }, (_, i) => { kinds[`/r/f${i}.ts`] = 'file'; return `\`f${i}.ts\`` })
  await sxFiles($, on, kinds)
  const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa']
  const R = sxId('o')
  const sections = names.map(n => `### ${n}s\n\n${refTable(['1'])}`)
  sections[9] += `\n\n${spans.join(' ')} ${names.map(n => `${n} 1`).join(' ')}`
  await refReply($, 'o', sections.join('\n\n'))
  await sxSettle()
  expect(await refBtns(await refRow($, `${R}-s10r1`))).toEqual(names.map(n => `${n} 1`))
})

test('a ref never links to a newer reply', async ($, on) => {
  await sxSetup($, on)
  const a = await refReply($, 'p', 'see Fix 2')
  await sxSettle()
  await refReply($, 'q', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  await a.redraw()
  expect(await refBtns(a)).toEqual([])
})

test('a ref never links to a reply from an earlier session', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  await sxSetup($, on)
  await refReply($, 'r', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  await $.session.end({ reason: 'clear' } as any)
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  const ui = await refReply($, 's', 'see Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual([])
  const later = await refReply($, 't', `## Notes\n\nsee Fix 2\n\n## Filler\n\nx`)
  await sxSettle()
  expect(await refBtns(later)).toEqual([])
  expect(await refBtns(await refRow($, `${sxId('t')}-s1`))).toEqual([])
})

test('a ref relinks when its own reply places a same-name table later', async ($, on) => {
  await sxSetup($, on)
  await refReply($, '7', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  const head = '## Notes\n\nsee Fix 2\n\n## Other\n\nx'
  const first = await refReply($, '8', head)
  await sxSettle()
  const row = await refRow($, `${sxId('8')}-s1`)
  await refGo(row)
  await first.unmount()
  await refReply($, '8', `${head}\n\n${refFixes}`)
  await sxSettle()
  await row.redraw()
  await refGo(row)
})

test('a new session leaves the ctrl+o view and sections place again', async ($, on) => {
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const placed = await sxSetup($, on)
  const turn = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-X',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await turn.unmount()
  await $.session.start(start)
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'm', messageCount: 1 } as any));
  const ui = await sxReply($, 'X', 'lead\n\n## A\n\nbody\n\n## B\n\nmore')
  await sxSettle()
  expect(placed).toEqual([`${sxId('X')}-s1`, `${sxId('X')}-s2`])
  expect(await sxShown(ui)).not.toContain('body')
})
const rtReply = `## A\n\n${rtTable}\n\nafter\n\n## B\n\nx`
// Text nodes nest, so a cell counts once, at the Text that holds the word itself.
const rtLeaves = async (ui: any, word: string) => (await ui.findAll({ type: 'Text' })).filter((t: any) => leafText(t).includes(word) && !(t.children ?? []).some((c: any) => typeof c !== 'string' && leafText(c).includes(word))).length

test('a same-reply ref jumps and draws no marker', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'D', `## Notes\n\nsee Fix 2\n\n${refFixes}`)
  await sxSettle()
  expect(await refBtns(await refRow($, `${sxId('D')}-s1`))).toEqual(['Fix 2'])
})

test('an earlier ref draws a marker, and a second press closes its peek', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'E', refFixes)
  await sxSettle()
  const ui = await refReply($, 'U', 'see earlier Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
  await refGo(ui)
  expect(await refBtns(ui)).toEqual(['▾ Fix 2'])
  await refGo(ui)
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('an earlier ref skips a table of its own reply with the same name', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'V', refFixes)
  await sxSettle()
  const ui = await refReply($, 'J', `see Fix 2 and earlier Fix 2\n\n## Fixes\n\n${refTable(['1'])}`)
  await sxSettle()
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('two identical earlier refs toggle their own peeks', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'F', refFixes)
  await sxSettle()
  const ui = await refReply($, 'Y', 'see earlier Fix 2 and earlier Fix 2')
  await sxSettle()
  await refGo(ui)
  expect(await refBtns(ui)).toEqual(['▾ Fix 2', '▸ Fix 2'])
})

test('an earlier ref to a reply the chat no longer holds draws plain', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  await sxSetup($, on)
  await refReply($, 'M', refFixes)
  await sxSettle()
  await sxReload($)
  const ui = await refReply($, 'N', 'see earlier Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual([])
})

test('an earlier table with no placed row still gives a peek', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'O', `## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  const ui = await refReply($, 'X', 'see earlier Fix 2')
  await sxSettle()
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('an earlier ref keeps its key within 64 characters', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'C', refFixes)
  await sxSettle()
  const id = `${sxId('B')}-b1-${'x'.repeat(26)}`
  const text = `${Array.from({ length: 11 }, (_, n) => `para ${n}`).join('\n\n')}\n\nsee earlier Fix 2`
  const one = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  const buttons = await refKeys(one)
  expect(buttons.map((b: any) => b.text)).toEqual(['▸ Fix 2'])
  expect(buttons.every((b: any) => b.props.key.length <= 64)).toBe(true)
})

test('a peek in a sectioned row redraws when opened', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'G', refFixes)
  await sxSettle()
  await refReply($, 'Z', '## Notes\n\nsee earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  await refGo(await sxRow($, `${sxId('Z')}-s1`))
  expect(await refBtns(await sxRow($, `${sxId('Z')}-s1`))).toEqual(['▾ Fix 2'])
  // The ref ends its row, so the card lies on the next one.
  const end = await sxRow($, `${sxId('Z')}-s2`)
  await end.redraw()
  expect((await cardLines(end)).length).toBeGreaterThan(0)
})

test('a plain ref turns into a jump when its own table lands', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'I', refFixes)
  await sxSettle()
  const first = await refReply($, 'K', '## Notes\n\nsee Fix 2 below\n\n## End\n\nx')
  await sxSettle()
  const row = await sxRow($, `${sxId('K')}-s1`)
  expect(await refBtns(row)).toEqual(['▸ Fix 2'])
  await refGo(row)
  expect(await refBtns(await sxRow($, `${sxId('K')}-s1`))).toEqual(['▾ Fix 2'])
  await first.unmount()
  const second = await refReply($, 'K', `## Notes\n\nsee Fix 2 below\n\n## End\n\nx\n\n${refFixes}`)
  await sxSettle()
  const jumped = await sxRow($, `${sxId('K')}-s1`)
  expect(await refBtns(jumped)).toEqual(['Fix 2'])
  expect(await cardLines(jumped)).toEqual([])
  // The card is plugin state the test cannot read, so drawing the peek again shows the jump closed it.
  await second.unmount()
  await refReply($, 'K', '## Notes\n\nsee Fix 2 below\n\n## End\n\nx')
  await sxSettle()
  expect(await refBtns(await sxRow($, `${sxId('K')}-s1`))).toEqual(['▸ Fix 2'])
})

test('a quote and a list item ref to a table with no placed row draw no link', async ($, on) => {
  await sxSetup($, on, id => (id.startsWith(sxId('L')) ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await refReply($, 'L', refFixes)
  await sxSettle()
  await refReply($, 'R', '## Notes\n\n> see earlier Fix 2\n\n- see earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  const ui = await refRow($, `${sxId('R')}-s1`)
  expect(await refHrefs(ui)).toEqual([])
  // The quote draws plain; the list item, a Button row as prose is, peeks (spec Design 4).
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('an earlier ref stays whole when its line wraps', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'S', refFixes)
  await sxSettle()
  await refReply($, 'T', '## Notes\n\naaaaaaaaaaaaaaaa earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  const ui = await refRow($, `${sxId('T')}-s1`, 20)
  const box = (await ui.findAll({ type: 'Box' })).find((b: any) => b.children.some((c: any) => c.type === 'Text' && leafText(c) === 'earlier '))
  expect(box?.children.some((c: any) => c.type === 'Button' && leafText(c) === '▸ Fix 2')).toBe(true)
})

test('a marker row stays within the columns', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'W', refFixes)
  await sxSettle()
  await refReply($, 'H', '## Notes\n\naaaa bbbb cccc earlier Fix 2\n\n## End\n\nx')
  await sxSettle()
  const ui = await refRow($, `${sxId('H')}-s1`, 24)
  const box = (await ui.findAll({ type: 'Box' })).find((b: any) => b.children.some((c: any) => c.type === 'Text' && leafText(c) === 'earlier '))
  // The row's frame lines are wide Texts clipped by their Box, so the width check is on the row that holds the ref.
  const texts = (n: any): any[] => [...(n.type === 'Text' ? [n] : []), ...(n.children ?? []).flatMap((c: any) => typeof c === 'string' ? [] : texts(c))]
  expect(texts(box).length).toBeGreaterThan(1)
  for (const t of texts(box)) expect(leafText(t).length).toBeLessThanOrEqual(24)
  expect(box?.children.some((c: any) => c.type === 'Button' && leafText(c) === '▸ Fix 2')).toBe(true)
})

test('a peek ref in a grid cell keeps the columns aligned', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'a', refFixes)
  await sxSettle()
  const ui = await refReply($, 'g', '| # | what | z |\n|---|---|---|\n| 1 | earlier Fix 2 | q |\n| 2 | plain words | q |')
  await sxSettle()
  // The header and body rows are the nodes that open with the lead and the # column; the marker cells count in the row.
  const rows = [...new Set((await ui.findAll({ type: 'Box' })).concat(await ui.findAll({ type: 'Text' })).map((n: any) => leafText(n)).filter((t: string) => /^ {2}[#12] .* [zq] *$/.test(t)))] as string[]
  expect(rows.length).toBe(3)
  expect(new Set(rows.map(t => t.length)).size).toBe(1)
  expect(new Set(rows.map(t => t.search(/[zq] *$/))).size).toBe(1)
})

const refPeek = async ($: any, on: any, a: string, b: string, columns = 84) => {
  await sxSetup($, on)
  await refReply($, 'f', a)
  await sxSettle()
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('b'),
    props: { text: b, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  return ui
}
const refWide = async (ui: any) => (await ui.findAll({ type: 'Text' })).map(leafText)

test('a peek shows its heading and each cell as a line', async ($, on) => {
  const ui = await refPeek($, on, refFixes, 'see earlier Fix 2')
  const lines = await cardLines(ui)
  expect(lines[0]).toMatch(/^╭─ Fixes ─+ ✕ ╮$/)
  const hot = await cardHotHead(ui)
  expect(hot).toMatch(/^╭─ Fixes ─+ ↑ Jump │ ✕ ╮$/)
  expect(cells(hot)).toBe(24)
  expect(lines.slice(1, -1).map(l => l.replace(/ +│$/, ''))).toEqual(['│ #: 2', '│ what: x'])
  expect(lines.at(-1)).toMatch(/^╰─+╯$/)
  expect(new Set(lines.map(cells))).toEqual(new Set([24]))
  expect((await refText(ui, '↑ Jump'))?.props.color).toBe('text')
  const box = await cardBox(ui)
  expect(box.children.every((c: any) => c.props.backgroundColor === undefined && c.props.width === 24)).toBe(true)
})

test('a range peek draws every row once under one header', async ($, on) => {
  const ui = await refPeek($, on, '### Fixes\n\n| # | what |\n|---|---|\n| 1 | aa |\n| 2 | bb |\n| 3 | cc |', 'see earlier Fixes 1–3')
  const lines = await cardLines(ui)
  expect(lines.filter(l => l.includes('Fixes'))).toHaveLength(1)
  for (const c of ['aa', 'bb', 'cc']) expect(lines.filter(l => l.includes(`what: ${c} `))).toHaveLength(1)
})

test('a peek line wider than the chat is cut with …', async ($, on) => {
  const ui = await refPeek($, on, `### Fixes\n\n| # | what |\n|---|---|\n| 2 | ${'y'.repeat(60)} |`, 'see earlier Fix 2', 40)
  const lines = await cardLines(ui)
  for (const l of lines) expect(cells(l)).toBe(34)
  expect(lines.some(l => l.includes('y…'))).toBe(true)
})

test('a cut card shows Wrap in its bottom edge on hover; a press wraps it, a second cuts it again', async ($, on) => {
  const long = Array.from({ length: 12 }, (_, n) => `word${n}`).join(' ')
  const ui = await refPeek($, on, `### Fixes\n\n| # | what |\n|---|---|\n| 2 | ${long} |`, 'see earlier Fix 2', 40)
  const hot = async () => seenText((await cardBox(ui))!.children.at(-1), true)
  const press = async () => {
    await ui.press({ key: (await ui.findAll({ type: 'Button' })).find((b: any) => /Wrap|Unwrap/.test(b.text)).props.key })
    await sxSettle()
  }
  const cut = await cardLines(ui)
  expect(cut.at(-1)).toMatch(/^╰─+╯$/)
  expect(await hot()).toMatch(/^╰─+ ↩ Wrap ─╯$/)
  await press()
  const wrapped = await cardLines(ui)
  expect(wrapped.join('\n')).toContain('word11')
  expect(wrapped.filter(l => /^│ {3}word/.test(l)).length).toBeGreaterThan(1)
  expect(new Set(wrapped.map(cells))).toEqual(new Set([34]))
  expect(await hot()).toMatch(/^╰─+ → Unwrap ─╯$/)
  await press()
  expect(await cardLines(ui)).toEqual(cut)
  // Closing forgets the wrap.
  await press()
  await refGo(ui)
  await refGo(ui)
  expect(await cardLines(ui)).toEqual(cut)
})

test('a row grows with its wrapped card, shrinks back, and settles', async ($, on) => {
  let redraws = 0
  on('ui.invalidate', (_: any, e: any, next: any) => (redraws++, next(e)))
  const text = 'see earlier Fix 2'
  const c = await cardOne($, on, text, 40, `| # | what |\n|---|---|\n| 2 | ${'word '.repeat(20).trim()} |`)
  const d = await cardFed(c, text)
  await refGo(c.ui)
  const [top, cut] = await d.feed()
  const press = async () => {
    await c.ui.press({ key: (await c.ui.findAll({ type: 'Button' })).find((b: any) => /Wrap|Unwrap/.test(b.text)).props.key })
    await sxSettle()
  }
  await press()
  const tall = (await d.at())[1]!
  expect(tall).toBeGreaterThan(cut!)
  for (let n = 0; n < 3; n++) expect(await d.feed()).toEqual([top, tall])
  const settled = redraws
  await d.feed()
  expect(redraws).toBe(settled)
  await press()
  for (let n = 0; n < 3; n++) expect(await d.feed()).toEqual([top, cut])
})

test('a card with no cut line draws no Wrap', async ($, on) => {
  const ui = await refPeek($, on, refFixes, 'see earlier Fix 2')
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text.includes('Wrap'))).toBe(false)
})

test('a peek with no placed row draws no jump', async ($, on) => {
  await sxSetup($, on, () => ({ isPlaced: false, reason: 'no' }))
  await refReply($, 'f', refFixes)
  await sxSettle()
  const ui = await refReply($, 'b', 'see earlier Fix 2')
  await sxSettle()
  await refGo(ui)
  expect((await cardLines(ui)).join('\n')).toContain('what: x')
  expect((await ui.findAll({ type: 'Button' })).some((b: any) => b.text === '↑ Jump')).toBe(false)
})

test("a peek's jump key stays within 64 characters", async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'f', `## Notes\n\nx\n\n${refFixes}\n\n## End\n\nx`)
  await sxSettle()
  const id = `${sxId('B')}-b1-${'x'.repeat(26)}`
  const one = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text: `${Array.from({ length: 11 }, (_, n) => `para ${n}`).join('\n\n')}\n\nsee earlier Fix 2`, isFirstOfReply: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(one)
  const buttons = await one.findAll({ type: 'Button' })
  expect(buttons.some((b: any) => b.text === '↑ Jump')).toBe(true)
  expect(buttons.every((b: any) => String(b.props.key).length <= 64)).toBe(true)
})

test('a peek header shows the full heading and the prompt card time', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  const sent = new Date()
  sent.setHours(17, 14, 0, 0)
  transcript(on, '/t/s.jsonl', [{ type: 'user', uuid: 'req_t1card', timestamp: sent.toISOString() }])
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  await refReply($, 'f', `## Notes\n\nx\n\n### Decision 1 — retry on flaky wifi\n\n| # | option |\n|---|---|\n| A | no |\n| B | yes |\n\n## End\n\nx`)
  await tfSettle()
  await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  for (const columns of [84, 40]) {
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(columns === 84 ? 'b' : 'c'),
      props: { text: 'see earlier 1A', isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
    await sxSettle()
    await refGo(ui)
    const head = (await cardLines(ui))[0]!
    expect(await cardHotHead(ui)).toContain('↑ Jump │ ✕ ╮')
    expect(cells(head)).toBeLessThanOrEqual(columns - 6)
    if (columns === 84) expect(head).toContain('╭─ Decision 1 — retry on flaky wifi · 17:14 ')
    else expect(head).toMatch(/╭─ [^·]*… /)
  }
})

const refTimed = async ($: any, on: any, days: number, a: string, b: string, tag: string, columns: number) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  const sent = new Date()
  sent.setDate(sent.getDate() - days)
  sent.setHours(17, 14, 0, 0)
  transcript(on, '/t/s.jsonl', [{ type: 'user', uuid: 'req_t1card', timestamp: sent.toISOString() }])
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await tfCard($, 'req_t1card')
  await refReply($, 'f', a)
  await tfSettle()
  await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
    props: { text: b, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  return ui
}
const refDecision = `## Notes\n\nx\n\n### Decision 1 — retry on flaky wifi\n\n| # | option |\n|---|---|\n| A | ${'no'.repeat(30)} |\n| B | yes |\n\n## End\n\nx`
test('a peek for a ref in a list item stays within the columns, with the heading and jump drawn', async ($, on) => {
  const ui = await refTimed($, on, 3, refDecision, '- see earlier 1A', '~', 40)
  const lines = await cardLines(ui)
  for (const l of lines) expect(cells(l)).toBeLessThanOrEqual(34)
  expect(lines[0]).toContain('Decision')
  expect(await cardHotHead(ui)).toContain('↑ Jump')
})

test('a peek header drops the time before the jump', async ($, on) => {
  const ui = await refTimed($, on, 0, refDecision, 'see earlier 1A', '^', 36)
  const head = (await cardLines(ui))[0]!
  expect(head).toContain('Decision')
  expect(await cardHotHead(ui)).toContain('↑ Jump')
  expect(head).not.toContain('17:14')
})

test('a peek for a ref in a table header cell draws in the reply row', async ($, on) => {
  const ui = await refPeek($, on, refFixes, '| # | earlier Fix 2 |\n|---|---|\n| 1 | other |')
  expect((await cardLines(ui)).join('\n')).toContain('what: x')
})

test('a peek heading with a code span draws no backticks', async ($, on) => {
  const ui = await refPeek($, on, '### Fixes for `api.ts`\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | b |', 'see earlier Fix 2')
  const lines = await cardLines(ui)
  expect(lines[0]).toContain('api.ts')
  expect(lines.join('')).not.toContain('`')
})

test('a peek for a ref in a table cell draws the card in that reply row', async ($, on) => {
  const ui = await refPeek($, on, refFixes, '| # | what |\n|---|---|\n| 1 | earlier Fix 2 |\n| 2 | other |')
  expect((await cardLines(ui)).join('\n')).toContain('what: x')
})

test('a peeked cell holding a ref draws no Button', async ($, on) => {
  const ui = await refPeek($, on, '### Fixes\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | see Fix 1 |', 'see earlier Fix 2')
  expect(await refBtns(ui)).toEqual(['▾ Fix 2'])
  expect((await cardLines(ui)).join('\n')).toContain('see Fix 1')
})

const refFindings = `### Findings\n\n${refTable(['1', '12'])}`
const refCols = (cell: string) => `| # | fix | why |\n|---|---|---|\n| 1 | ${cell} ok plus tail text | ${'lorem ipsum dolor sit amet '.repeat(5)} |\n| 2 | b | ${'lorem ipsum dolor sit amet '.repeat(5)} |`

for (const columns of [82, 83, 84]) {
  test(`a ref in a table column stays whole and opens its own row at ${columns} columns`, async ($, on) => {
    const ui = await refPeek($, on, refFindings, refCols('earlier Finding 12'), columns)
    expect(await refBtns(ui)).toEqual(['▾ Finding 12'])
    expect((await cardLines(ui)).join('\n')).toContain('what: x')
  })
}

const refAt = ($: any, tag: string, text: string, columns: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
  props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })

test('an open peek stays on its own ref when a resize rewraps the line', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'o', `### Findings\n\n${refTable(['1', '2', '3'])}`)
  await sxSettle()
  const text = 'aaaa earlier Finding 1 then bbbbbbbb earlier Finding 2 and cccccccc earlier Finding 3 to end'
  const first = await refAt($, 'p', text, 84)
  await sxSettle()
  await first.press({ key: (await refKeys(first))[2].props.key })
  await sxSettle()
  expect(await refBtns(first)).toEqual(['▸ Finding 1', '▸ Finding 2', '▾ Finding 3'])
  await first.unmount()
  for (const columns of [76, 60, 50, 44]) {
    const ui = await refAt($, 'p', text, columns)
    await sxSettle()
    expect(await refBtns(ui)).toEqual(['▸ Finding 1', '▸ Finding 2', '▾ Finding 3'])
    await ui.unmount()
  }
})

test('an open peek on a table cell stays open when the table turns stacked', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'q', refFixes)
  await sxSettle()
  const long = 'lorem ipsum dolor sit amet '.repeat(3)
  const text = `| # | what | why |\n|---|---|---|\n| 1 | a | ${long} |\n| 2 | earlier Fix 2 | ${long} |`
  const wide = await refAt($, 'r', text, 120)
  await sxSettle()
  await wide.press({ key: (await refKeys(wide))[0].props.key })
  await sxSettle()
  expect(await refBtns(wide)).toEqual(['▾ Fix 2'])
  await wide.unmount()
  const narrow = await refAt($, 'r', text, 44)
  await sxSettle()
  expect(await refBtns(narrow)).toEqual(['▾ Fix 2'])
})

test('earlier before a bold ref keeps its meaning and peeks the earlier reply', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'm', '### Findings\n\n| # | what |\n|---|---|\n| 1 | a |\n| 2 | marker-cell |')
  await sxSettle()
  await refReply($, 'n', `### Findings\n\n${refTable(['1', '2'])}\n\nsee earlier **Finding 2** now`)
  await sxSettle()
  const ui = await refRow($, rtId('n', 's1r1'))
  expect(await refBtns(ui)).toEqual(['▸ Finding 2'])
  await refGo(ui)
  expect((await cardLines(ui)).join('\n')).toContain('marker-cell')
})

const cardFixes = `### Fixes\n\n${refTable(['1', '2'])}`
const cardTall = Array.from({ length: 6 }, (_, n) => `para ${n}`).join('\n\n')
// A sectioned reply under an earlier one, its rows mounted; a press redraws every row twice, as heights settle over draws.
const cardReply = async ($: any, on: any, text: string, id = sxId('U'), columns = 84) => {
  await sxSetup($, on)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  const reply = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id,
    props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })
  await sxSettle()
  const key = id.slice(0, 24)
  const sections = text.split(/^## /m).length - 1
  const rows = [reply, ...(await Promise.all(Array.from({ length: sections }, (_, n) => sxMount($, `${key}-s${n + 1}`, columns))))]
  const redraw = async () => {
    for (let pass = 0; pass < 3; pass++) for (const r of rows) await r.redraw()
  }
  const press = async (row: any, nth = 0) => {
    await row.press({ key: (await refKeys(row))[nth].props.key })
    await sxSettle()
    await redraw()
  }
  return { rows, press, redraw, cards: () => Promise.all(rows.map(cardLines)) }
}
const cardMargins = async (ui: any) => {
  const box = await cardBox(ui)
  return box && { top: box.props.marginTop, count: box.children.length, bottom: box.props.marginBottom, left: box.props.marginLeft, width: box.props.width }
}

test('a card spans the rows under its ref', async ($, on) => {
  let redraws = 0
  on('ui.invalidate', (_: any, e: any, next: any) => (redraws++, next(e)))
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\nafter\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const slices = await c.cards()
  expect(slices[0]).toEqual([])
  const lines = slices.flat()
  expect(lines).toHaveLength(4)
  expect([lines[0]![0], lines[1]![0], lines[2]![0], lines[3]![0]]).toEqual(['╭', '│', '│', '╰'])
  expect(slices.filter(s => s.length).length).toBeGreaterThan(1)
  for (const row of c.rows.slice(1)) {
    const m = await cardMargins(row)
    if (m) expect(m.top + m.count + m.bottom).toBe(0)
  }
  // Settled rows drawn again with the same inputs ask for no further draw.
  const settled = redraws
  expect(settled).toBeGreaterThan(0)
  await c.redraw()
  expect(redraws).toBe(settled)
})

test('a card near the reply\'s end opens upward', async ($, on) => {
  const c = await cardReply($, on, `${cardTall}\n\nsee earlier Fix 2`)
  await c.press(c.rows[0])
  expect(await cardMargins(c.rows[0])).toMatchObject({ top: -5, count: 4, bottom: 1 })
  // A text that drops the ref closes the card, so the same ref comes back shut.
  const props = (text: string) => ({ text, isFirstOfReply: true })
  await c.rows[0].redraw(props('gone'))
  await c.rows[0].redraw(props(`${cardTall}\n\nsee earlier Fix 2`))
  expect(await refBtns(c.rows[0])).toEqual(['▸ Fix 2'])
})

test('a short reply grows only on its last row', async ($, on) => {
  const c = await cardReply($, on, '## Notes\n\nsee earlier Fixes 1–2\n\n## B\n\nb')
  const height = async (row: any) => locate(await row.drawn(), 'none', 84).height
  const before = [await height(c.rows[1]), await height(c.rows[2])]
  await c.press(c.rows[1])
  const [, one, two] = await c.cards()
  expect(one!.length + two!.length).toBe(6)
  expect(await height(c.rows[1])).toBe(before[0])
  expect(await height(c.rows[2])).toBeGreaterThan(before[1]!)
  expect(await cardMargins(c.rows[2])).toMatchObject({ bottom: 0, count: two!.length, top: -two!.length })
  await c.press(c.rows[1])
  expect(await height(c.rows[2])).toBe(before[1])
})

test('opening a second card closes the first', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 1\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  expect((await c.cards()).flat().join('')).toContain('#: 1')
  await c.press(c.rows[1], 1)
  const lines = (await c.cards()).flat()
  expect(await refBtns(c.rows[1])).toEqual(['▸ Fix 1', '▾ Fix 2'])
  expect(lines.filter(l => l.startsWith('╭'))).toHaveLength(1)
  expect(lines.join('')).toContain('#: 2')
  expect(lines.join('')).not.toContain('#: 1')
})

test('folding the ref\'s section closes the card', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  const sec = `sec:${sxId('U').slice(0, 24)}-s1`
  await c.press(c.rows[1])
  expect((await c.cards()).flat().length).toBeGreaterThan(0)
  await click(c.rows[1], sec)
  await sxSettle()
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
  await click(c.rows[1], sec)
  await sxSettle()
  await c.redraw()
  expect(await refBtns(c.rows[1])).toEqual(['▸ Fix 2'])
  expect((await c.cards()).flat()).toEqual([])
})

test('folding the ref\'s turn closes the card', async ($, on) => {
  tfEngine(on, false)
  on('clock.every', () => ({ value: undefined }))
  await sxSetup($, on, undefined, true, 0, () => ({ value: undefined }))
  await refReply($, 'E', cardFixes)
  await sxSettle()
  await tfCard($, 'req_t1card')
  const reply = await sxReply($, 'U', `see earlier Fix 2\n\n${cardTall}`)
  await tfSettle()
  const line = await mountTurn($, 'turn-T', {}, TF_VIEW)
  await tfSettle()
  await reply.redraw()
  await refGo(reply)
  expect((await cardLines(reply)).length).toBe(4)
  await click(line, 'turnfold:turn-T')
  await sxSettle()
  await click(line, 'turnfold:turn-T')
  await sxSettle()
  await reply.redraw()
  expect(await refBtns(reply)).toEqual(['▸ Fix 2'])
  expect(await cardLines(reply)).toEqual([])
})

test('a folded section under the card still takes its slice', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  const sec = `sec:${sxId('U').slice(0, 24)}-s2`
  await click(c.rows[2], sec)
  await sxSettle()
  expect(await textOf(c.rows[2], sec)).toMatch(/^▸ Rest/)
  await c.press(c.rows[1])
  expect((await c.cards())[2]!.length).toBeGreaterThan(0)
  expect((await c.cards()).flat()).toHaveLength(4)
})

test('a card in a reply whose id is longer than its key reaches the section rows', async ($, on) => {
  const c = await cardReply($, on, `see earlier Fix 2\n\n## Notes\n\n${cardTall}\n\n## Rest\n\nx`, `req_${'L'.repeat(32)}`)
  await c.press(c.rows[0])
  const slices = await c.cards()
  expect(slices.flat()).toHaveLength(4)
  expect(slices[1]!.length).toBeGreaterThan(0)
})

test('a card never covers column 0', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nearlier Fix 2\n\n## Rest\n\n${cardTall}`, sxId('U'), 40)
  await c.press(c.rows[1])
  const margins = (await Promise.all(c.rows.map(cardMargins))).filter(Boolean)
  expect(margins.length).toBeGreaterThan(0)
  for (const m of margins) {
    expect(m!.left).toBe(4)
    expect(m!.left + m!.width).toBeLessThanOrEqual(38)
  }
})

const cardLefts = async (c: any) => (await Promise.all(c.rows.map(cardMargins))).filter(Boolean) as { left: number; width: number }[]
test('a card is centred on its ref, the same in every slice', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\n${'x'.repeat(39)} earlier Fix 2\n\nafter\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const slices = await cardLefts(c)
  expect(slices.length).toBeGreaterThan(1)
  // The ref `▾ Fix 2` starts after a 2-cell indent, 39 letters and ` earlier `.
  for (const m of slices) expect(Math.abs(m.left + m.width / 2 - (2 + 39 + 9 + 3.5))).toBeLessThanOrEqual(1)
})

test('a card for a ref at the right edge stays inside the chat', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\n${'x'.repeat(61)} earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const slices = await cardLefts(c)
  expect(slices.length).toBeGreaterThan(0)
  for (const m of slices) expect(m.left + m.width).toBe(82)
})

test('a second press on the ref and the card\'s ✕ both close it', async ($, on) => {
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  const x = (await Promise.all(c.rows.map(r => r.findAll({ type: 'Button' })))).flatMap((bs, i) => bs.filter((b: any) => b.text === ' ✕ ').map((b: any) => [c.rows[i], b.props.key]))
  expect(x).toHaveLength(1)
  await (x[0]![0] as any).press({ key: x[0]![1] })
  await sxSettle()
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
  expect(await refBtns(c.rows[1])).toEqual(['▸ Fix 2'])
})

test('a measured row height places the card, and a redraw off screen keeps it', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  const shown = (of: number) => ({ text: 'see earlier Fix 2', isFirstOfReply: true, onScreen: { first: 0, last: of - 1, of } })
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props: shown(12), viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  await ui.redraw()
  const measured = await cardMargins(ui)
  expect(measured!.top + measured!.count + measured!.bottom).toBe(0)
  expect(measured!.bottom).toBeGreaterThan(5)
  await ui.redraw({ ...shown(12), onScreen: null })
  expect(await cardMargins(ui)).toEqual(measured)
})

for (const [name, text, of, line] of [
  ['a one-line intro', 'Intro line.\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d', 8, 3],
  ['a wrapped intro', `${'word '.repeat(30).trim()}\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d`, 9, 4],
  ['a one-line intro, plain text after it', 'Intro line.\n\n- see earlier Fix 2\n\nClosing line.\n\n- a\n- b\n- c', 10, 3],
  ['two `##` headings', '## A\n\npara a\n\n## B\n\npara b\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d', 15, 10],
  ['a wide-character intro', `${'字'.repeat(60)}\n\n- see earlier Fix 2\n- a\n- b\n- c\n- d`, 9, 4],
] as [string, string, number, number][]) test(`a card opens on the line under its ref, below ${name}`, async ($, on) => {
  // Without the setup's own Text draw, plain text stays an engine node, as in a live chat; with no turn running, headings place no rows.
  await sxSetup($, (event: string, ...rest: any[]) => (rest[0]?.component === 'AssistantMessage' ? undefined : on(event, ...rest)), undefined, false)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  const props = { text, isFirstOfReply: true, onScreen: { first: 0, last: of - 1, of } }
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  await ui.redraw(props)
  expect(of + (await cardMargins(ui))!.top).toBe(line + 1)
})

test('a card closes in the ctrl+o view', async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, () => ({ type: 'Text' as const, children: ['turn'] }))
  const c = await cardReply($, on, `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`)
  await c.press(c.rows[1])
  expect((await c.cards()).flat().length).toBeGreaterThan(0)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'TurnDuration', requestId: 'turn-h',
    props: { word: 'Cooked', durationMs: 1000, isExpanded: true }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
})

// One reply row under an earlier 5-row table, its `onScreen.of` fed from the lines of the previous draw.
const cardOne = async ($: any, on: any, text: string, columns = 84, table = refTable(['1', '2', '3', '4', '5'])) => {
  await sxSetup($, on)
  await refReply($, 'E', `### Fixes\n\n${table}`)
  await sxSettle()
  const props = (of?: number) => ({ text, isFirstOfReply: true, onScreen: of === undefined ? null : { first: 0, last: of - 1, of } })
  const mount = (cols: number, of?: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props: props(of), viewport: { columns: cols, rows: 20, isFullscreen: true } })
  const ui = await mount(columns)
  await sxSettle()
  const lines = async (row: any, cols = columns) => locate(await row.drawn(), 'none', cols).height
  const settle = async () => {
    for (let n = 0; n < 6; n++) await ui.redraw(props(await lines(ui)))
  }
  return { ui, mount, props, lines, settle }
}

test('a card follows a code card that wraps and unwraps under it', async ($, on) => {
  const c = await cardOne($, on, `see earlier Fixes 1–5\n\n\`\`\`text\n${'x'.repeat(250)}\n\`\`\``)
  const closed = await c.lines(c.ui)
  const key = `wrap:${sxId('U')}:1`
  // The slice's first line in the row, and the row's lines: line 2 is under the ref, and the card ends on line 14.
  const at = async () => {
    const full = await c.lines(c.ui)
    return [full + (await cardMargins(c.ui))!.top, full]
  }
  const wrap = async () => {
    await c.ui.press({ key })
    await c.settle()
  }
  await refGo(c.ui)
  await c.settle()
  expect(await at()).toEqual([2, Math.max(14, closed)])
  await wrap()
  expect(await at()).toEqual([2, Math.max(14, closed + 3)])
  await wrap()
  expect(await at()).toEqual([2, Math.max(14, closed)])
  await refGo(c.ui)
  await wrap()
  await refGo(c.ui)
  await c.settle()
  await wrap()
  expect(await at()).toEqual([2, Math.max(14, closed)])
})

test('a grown row whose first count at a new width is wrong takes the next one', async ($, on) => {
  const c = await cardOne($, on, 'see earlier Fixes 1–3')
  const closed = await c.lines(c.ui)
  await refGo(c.ui)
  await c.settle()
  const grown = await c.lines(c.ui)
  expect(grown).toBe(10)
  await c.ui.unmount()
  const narrow = await c.mount(60, grown)
  await sxSettle()
  expect(await c.lines(narrow, 60)).toBe(grown)
  // The engine counts two lines more than folio did, so the row needs two blank lines fewer.
  await narrow.redraw(c.props(grown + 2))
  expect(await c.lines(narrow, 60)).toBe(grown - 2)
  expect((await cardMargins(narrow))!.top).toBe(-8)
  expect(closed).toBe(2)
})

test('the rows a card adds hold no text, which would paint over the rail', async ($, on) => {
  const c = await cardOne($, on, 'see earlier Fixes 1–5')
  const shut = await c.lines(c.ui)
  await refGo(c.ui)
  await c.settle()
  const { top, bottom } = (await cardMargins(c.ui))!
  const isSlice = (k: any) => k.props?.marginTop === top && k.props.marginBottom === bottom
  const { children } = (await c.ui.findAll({ type: 'Box' })).find((b: any) => b.children.some(isSlice))
  const added = children[children.findIndex(isSlice) - 1]
  expect(added.type).toBe('Box')
  expect(added.props.height).toBe(await c.lines(c.ui) - shut)
  expect(flat(added)).toBe('')
})

test('a card with wide characters draws lines of one width', async ($, on) => {
  const ui = await refPeek($, on, `### Fixes\n\n| # | what |\n|---|---|\n| 2 | ${'日本語'.repeat(30)} |`, 'see earlier Fix 2', 40)
  const lines = await cardLines(ui)
  expect(lines).toHaveLength(4)
  expect(new Set(lines.map(cells))).toEqual(new Set([34]))
})

test('a row under a command\'s output counts its blank line out of the row\'s lines', async ($, on) => {
  on('ui.render', { component: 'CommandOutput' }, () => ({ type: 'Text' as const, children: ['command'] }))
  await sxSetup($, on)
  await refReply($, 'E', cardFixes)
  await sxSettle()
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'CommandOutput', requestId: 'cmd1', props: { command: 'rename', args: 'x', text: 'x', isErrored: false }, viewport: VIEW })
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId('U'),
    props: { text: 'see earlier Fix 2', isFirstOfReply: true, onScreen: { first: 0, last: 12, of: 13 } }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await refGo(ui)
  const m = (await cardMargins(ui))!
  // 12 lines of its own, the card on lines 2 to 5.
  expect([12 + m.top, m.bottom]).toEqual([2, 6])
})

// Feeds each draw the lines of the one before, and returns where the card starts and the row's lines.
const cardFed = async (c: Awaited<ReturnType<typeof cardOne>>, text: string) => {
  let of = await c.lines(c.ui)
  const at = async () => {
    of = await c.lines(c.ui)
    return [of + (await cardMargins(c.ui))!.top, of]
  }
  const feed = async (next = text) => {
    await c.ui.redraw({ ...c.props(of), text: next })
    await sxSettle()
    return at()
  }
  // The engine has counted the shut row before the press.
  await c.ui.redraw(c.props(of))
  return { at, feed }
}

test('a grown card stays on its line on every draw around a Wrap and an Unwrap', async ($, on) => {
  const text = `see earlier Fixes 1–5\n\n\`\`\`text\n${'x'.repeat(250)}\n\`\`\``
  const c = await cardOne($, on, text)
  const d = await cardFed(c, text)
  await refGo(c.ui)
  expect(await d.at()).toEqual([2, 14])
  expect(await d.feed()).toEqual([2, 14])
  for (const _ of ['wrap', 'unwrap']) {
    await c.ui.press({ key: `wrap:${sxId('U')}:1` })
    await sxSettle()
    expect(await d.at()).toEqual([2, 14])
    for (let n = 0; n < 3; n++) expect(await d.feed()).toEqual([2, 14])
  }
})

test('a text change under a grown card ends on its line and asks for no more draws', async ($, on) => {
  let redraws = 0
  on('ui.invalidate', (_: any, e: any, next: any) => (redraws++, next(e)))
  const [short, long] = ['see earlier Fixes 1–5\n\na', 'see earlier Fixes 1–5\n\na\n\nb']
  const c = await cardOne($, on, short)
  expect(await c.lines(c.ui)).toBe(4)
  const d = await cardFed(c, short)
  await refGo(c.ui)
  expect(await d.at()).toEqual([2, 14])
  expect(await d.feed()).toEqual([2, 14])
  for (let n = 0; n < 3; n++) expect(await d.feed(long)).toEqual([2, 14])
  const settled = redraws
  expect(await d.feed(long)).toEqual([2, 14])
  expect(redraws).toBe(settled)
  // The row's own lines are the longer text's: the card shut, it has 6.
  await refGo(c.ui)
  expect(await c.lines(c.ui)).toBe(6)
})

// shortcut: the harness has no way to raise ui.key, so Escape is checked live only; test it here once it has one.
const cardNotes = `## Notes\n\nsee earlier Fix 2\n\n## Rest\n\n${cardTall}`

test('the jump in a card closes the card', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'E', `## Notes\n\nx\n\n## Fixes\n\n${refTable(['1', '2'])}`)
  await sxSettle()
  const ui = await refReply($, 'U', `see earlier Fix 2\n\n${cardTall}`)
  await sxSettle()
  await refGo(ui)
  const jump = (await ui.findAll({ type: 'Button' })).find((b: any) => b.text === '↑ Jump')
  expect(jump).toBeDefined()
  await ui.press({ key: jump!.props.key as string })
  await sxSettle()
  expect(await cardLines(ui)).toEqual([])
  expect(await refBtns(ui)).toEqual(['▸ Fix 2'])
})

test('a new session id closes the card when no session.end arrives', async ($, on) => {
  let id = 's1'
  on('session.id', () => ({ value: id }))
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  const c = await cardReply($, on, cardNotes)
  await c.press(c.rows[1])
  id = 's2'
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u9',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  await c.redraw()
  expect((await c.cards()).flat()).toEqual([])
})

test('a card in a reply that still streams stays under its ref', async ($, on) => {
  const c = await cardOne($, on, 'see earlier Fixes 1–5')
  await refGo(c.ui)
  await c.settle()
  let text = 'see earlier Fixes 1–5'
  for (const more of [' and then', ' some', '\n\nnext', ' words', '\n\n- a list', '\n- goes on']) {
    text += more
    for (let n = 0; n < 4; n++) await c.ui.redraw({ ...c.props(await c.lines(c.ui)), text })
    const m = (await cardMargins(c.ui))!
    expect((await c.lines(c.ui)) + m.top).toBe(2)
    expect(await refBtns(c.ui)).toEqual(['▾ Fixes 1–5'])
  }
})

test('a plain ref stops at own table without its row', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'Q', refFixes)
  await sxSettle()
  const ui = await refReply($, 'k', `## Fixes\n\n${refTable(['1'])}\n\nsee Fix 2`)
  await sxSettle()
  expect(await refBtns(ui)).toEqual([])
})

test('a ref table places one row per body row, then the next section', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's1t1'), rtId('P', 's1t2'), rtId('P', 's2')])
})

test('text after a ref table places as a rest row', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', `## A\n\n${refTable(['1'])}\n\nafter the table\n\n## B\n\nx`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's1t1'), rtId('P', 's1r1'), rtId('P', 's2')])
  expect(await rtSeen(await sxRow($, rtId('P', 's1r1')))).toContain('after the table')
})

test('a table still streaming stays in its section row', async ($, on) => {
  const placed = await sxSetup($, on)
  const head = `## A\n\nx\n\n## B\n\n${refTable(['1'])}`
  await sxReply($, 'P', head)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  await sxReply($, 'P', `${head}\n\nafter`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2'), rtId('P', 's2t1'), rtId('P', 's2r1')])
})

test('a non-ref table stays in its section row', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', '## A\n\n| name | what |\n|---|---|\n| Foo | x |\n\nafter\n\n## B\n\nx')
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
})

test('a table above the first heading stays in the preamble', async ($, on) => {
  const placed = await sxSetup($, on)
  await sxReply($, 'P', `${refTable(['1'])}\n\n## A\n\nx\n\n## B\n\ny`)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
})

test('a split table keeps each body row once at 44 columns', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const first = await sxRow($, rtId('P', 's1t1'), 44)
  const second = await sxRow($, rtId('P', 's1t2'), 44)
  expect((await rtLeaves(first, 'alpha')) + (await rtLeaves(second, 'alpha'))).toBe(1)
  expect((await rtLeaves(first, 'beta')) + (await rtLeaves(second, 'beta'))).toBe(1)
})

test('split body rows share one table width', async ($, on) => {
  await sxSetup($, on)
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const widest = async (id: string) => Math.max(...(await (await sxRow($, id, 84)).findAll({ type: 'Box' })).map((b: any) => Number(b.props.width) || 0))
  const w = await widest(rtId('P', 's1t1'))
  expect(w).toBeGreaterThan(0)
  expect(await widest(rtId('P', 's1t2'))).toBe(w)
})

test('Copy sits on the last body row only', async ($, on) => {
  const copies: string[] = []
  on('ui.copy', (_: any, e: any) => { copies.push(e.text); return { value: { isCopied: true } } })
  await sxSetup($, on)
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const copyKeys = async (id: string) => (await (await sxRow($, id)).findAll({ type: 'Button' })).map((b: any) => String(b.props.key)).filter((k: string) => k.startsWith('copy:table:'))
  expect(await copyKeys(rtId('P', 's1t1'))).toEqual([])
  const keys = await copyKeys(rtId('P', 's1t2'))
  expect(keys).toHaveLength(1)
  await (await sxRow($, rtId('P', 's1t2'))).press({ key: keys[0]! })
  expect(copies.join('')).toContain('alpha')
  expect(copies.join('')).toContain('beta')
})

test('after a reload a split table draws its rows again', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  await sxReply($, 'q', rtReply)
  await sxSettle()
  await sxReload($)
  await sxReply($, 'q', rtReply)
  await sxSettle()
  expect(await sxShown(await sxRow($, rtId('q', 's1t2')))).toContain('beta')
  expect(placed).toEqual([rtId('q', 's1'), rtId('q', 's1t1'), rtId('q', 's1t2'), rtId('q', 's1r1'), rtId('q', 's2')])
})

test('rows saved before this change draw their tables as text', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  const rows = [{ id: rtId('Q', 's1'), heading: '## A', requestId: 'row-1' }, { id: rtId('Q', 's2'), heading: '## B', requestId: 'row-2' }]
  mock.store(on, { 'sections:s1': { rows: { [sxId('Q')]: rows }, folded: [] } })
  const placed = await sxSetup($, on)
  await sxRow($, rtId('Q', 's2'))
  await sxSettle()
  await sxReply($, 'Q', '## A\n\nx\n\n## B\n\n| # | what |\n|---|---|\n| 1 | alpha |\n\nafter')
  await sxSettle()
  expect(await sxShown(await sxRow($, rtId('Q', 's2')))).toContain('alpha')
  expect(placed).toEqual([])
})

test('a table that ends the reply splits when Stop marks it ended', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  const placed = await sxSetup($, on)
  const text = `## A\n\nx\n\n## B\n\n${refTable(['1', '2'])}`
  const ui = await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxSettle()
  // The harness does not redraw on invalidate; the engine does, and the Stop wait ends with that redraw.
  await ui.redraw()
  await stop
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2'), rtId('P', 's2t1'), rtId('P', 's2t2')])
})

test('Stop waits for every row of a whole first reply, past the store read', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  mock.store(on)
  on('session.id', async () => { await sxWait(30); return { value: 's1' } })
  const placed = await sxSetup($, on, undefined, true, 5)
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u1', props: { text: 'hi' }, viewport: { columns: 84, rows: 20, isFullscreen: true } })
  await sxSettle()
  const text = `### F\n\n${refTable(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])}\n\n## N\n\nnote`
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxReply($, 'P', text)
  await stop
  const atStop = placed.length
  await sxWait(400)
  expect(`${atStop}/${placed.length}`).toBe('12/12')
})

test("a reply's key skips the rule lines drawn around its TL;DR", () => {
  expect(drawnHash('━━━━\n\n**TL;DR:** x\n\n────\n\n## A\n\nb')).toBe(drawnHash('**TL;DR:** x\n\n## A\n\nb'))
})

test("a reply's key reads <br> as ' · ' and skips group lines and ---", () => {
  expect(drawnHash('| a<br>b |\n\n┈┈\n\nc')).toBe(drawnHash('| a · b |\n\n---\n\nc'))
})

test('a streamed, a resumed and a framed reply draw the same', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const N = '\u00a0'
  const seen = async (id: string, text: string) => {
    const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: id, props: { text, isFirstOfReply: true }, viewport: { columns: 44, rows: 20, isFullscreen: true } })
    return (await ui.findAll({ type: 'Box' })).map((b: any) => [b.text, b.props.marginTop, b.props.height])
  }
  const framed = await seen('sf1', '━━━━\n\n**TL;DR:** x\n\n──\n\n\na\n\n┈┈\n\n## H\n\nb')
  expect(framed.length).toBeGreaterThan(3)
  expect(await seen('sf2', '**TL;DR:** x\n\na\n\n---\n\n## H\n\nb')).toEqual(framed)
  expect(await seen('sf3', `**TL;DR**${N}${'━'.repeat(34)}\n${N}\nx\n${N}\n${'─'.repeat(38)}${N}${N}\n\n${N}\na\n\n${N}${N}${N}\n**H**${N}\n${'─'.repeat(39)}${N}\nb`)).toEqual(framed)
})

test('a summary block keeps its text', async ($, on) => {
  on('ui.render', { component: 'AssistantMessage' }, (_$, e) => ({ type: 'Text' as const, children: [e.props.text] }))
  const ui = await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: 'sf4', props: { text: 'a\n\n---\n\nb', isFirstOfReply: true, isSummary: true }, viewport: { columns: 44, rows: 20 } })
  expect(await ui.find({ type: 'Text', text: 'a\n\n---\n\nb' })).toBeDefined()
})

test('a live prompt draw writes the placing file before any reply', async ($, on) => {
  const files = new Map<string, string>()
  on('ui.render', { component: 'UserMessage' }, () => ({ type: 'Text' as const, children: ['you'] }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { files.set(e.path, e.text); return { value: undefined } })
  on('process.run', (_: any, e: any) => ({ value: { exitCode: 0, stdout: e.argv.at(-1) === '/t' ? '/t/claudzilla-rules-7' : '', stderr: '' } }))
  await $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'UserMessage', requestId: 'u1',
    props: { text: 'hi', origin: { kind: 'composer' } }, viewport: { columns: 103, rows: 20, isFullscreen: true } })
  await sxSettle()
  expect(files.get('/t/claudzilla-rules-7/placing-s1')).toBe('0')
})

test('the placing file stays busy until every row is placed, for the command Stop hook', async ($, on) => {
  const files = new Map<string, string>()
  const seen: string[] = []
  on('env.get', (_: any, e: any) => ({ value: e.name === 'TMPDIR' ? '/t' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', (_: any, e: any) => { files.set(e.path, e.text); return { value: undefined } })
  const placed = await sxSetup($, on, undefined, true, 5)
  const text = `### F\n\n${refTable(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])}\n\n## N\n\nnote`
  await sxReply($, 'P', text)
  const at = () => files.get('/t/claudzilla-rules-7/placing-s1')
  for (let i = 0; i < 40 && placed.length < 12; i++) { seen.push(`${at()?.[0]}:${placed.length}`); await sxWait(5) }
  await sxSettle()
  expect([seen.some(s => s.startsWith('1:')), seen.some(s => s.startsWith('0:'))]).toEqual([true, false])
  expect(at()).toBe(`0 ${drawnHash(text)}`)
})

test('after a reload a Stop-split table keeps its rows', async ($, on) => {
  on('classic.Stop', () => ({}) as any)
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = `## A\n\nx\n\n## B\n\n${rtTable}`
  const ui = await sxReply($, 'P', text)
  await sxSettle()
  const stop = $.classic.Stop({ stop_hook_active: false, background_tasks: [], last_assistant_message: text } as any)
  await sxSettle()
  await ui.redraw()
  await stop
  await sxSettle()
  await sxReload($)
  await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2'), rtId('P', 's2t1'), rtId('P', 's2t2')])
  expect(await rtSeen(await sxRow($, rtId('P', 's2')))).not.toContain('beta')
  expect(await rtSeen(await sxRow($, rtId('P', 's2t2')))).toContain('beta')
})

const rtWide = (cells: string[]) => `| # | aaaaaaaaaa | bbbbbbbbbb | cccccccccc | dddddddddd |\n|---|---|---|---|---|\n${cells.map(c => `| ${c} | eeeeeeeeee | ffffffffff | gggggggggg | hhhhhhhhhh |`).join('\n')}`
const rtAt = ($: any, tag: string, text: string, columns: number) => $.ui.mount({ plugin: 'folio', surface: 'terminal', component: 'AssistantMessage', requestId: sxId(tag),
  props: { text, isFirstOfReply: true }, viewport: { columns, rows: 20, isFullscreen: true } })

test('a table split at one width draws once after a narrower redraw', async ($, on) => {
  const placed = await sxSetup($, on)
  const text = `## A\n\n${rtWide(['1'])}\n\nafter\n\n## B\n\nx`
  await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's1t1'), rtId('P', 's1r1'), rtId('P', 's2')])
  await (await sxMounted.get('P')).unmount()
  const narrow = await rtAt($, 'P', text, 44)
  await sxSettle()
  expect(placed).toHaveLength(4)
  expect(await rtLeaves(await sxRow($, rtId('P', 's1'), 44), 'eeeeeeeeee')).toBe(0)
  expect(await rtLeaves(await sxRow($, rtId('P', 's1t1'), 44), 'eeeeeeeeee')).toBe(1)
  await narrow.unmount()
})

test('a section placed at one width gains no rows after a wider redraw', async ($, on) => {
  const placed = await sxSetup($, on)
  const text = `## A\n\n${rtWide(['1'])}\n\nafter\n\n## B\n\nx`
  const first = await rtAt($, 'P', text, 44)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  await first.unmount()
  const wide = await rtAt($, 'P', text, 84)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  expect(await rtLeaves(await sxRow($, rtId('P', 's1'), 84), 'eeeeeeeeee')).toBe(1)
  await wide.unmount()
})

test('after a reload at another width a split table draws once', async ($, on) => {
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.id', () => ({ value: 's1' }))
  mock.store(on)
  const placed = await sxSetup($, on)
  const text = `## A\n\n${rtWide(['1'])}\n\nafter\n\n## B\n\nx`
  await (await rtAt($, 'q', text, 84)).unmount()
  await sxSettle()
  await sxReload($)
  await rtAt($, 'q', text, 44)
  await sxSettle()
  expect(placed).toHaveLength(4)
  expect(await rtLeaves(await sxRow($, rtId('q', 's1'), 44), 'eeeeeeeeee')).toBe(0)
  expect(await rtLeaves(await sxRow($, rtId('q', 's1t1'), 44), 'eeeeeeeeee')).toBe(1)
})

test('a heading row placed with no requestId is kept', async ($, on) => {
  const placed = await sxSetup($, on, id => ({ isPlaced: true, requestId: undefined }))
  const text = '## A\n\na\n\n## B\n\nb'
  await sxReply($, 'P', text)
  await sxSettle()
  expect(placed).toEqual([rtId('P', 's1'), rtId('P', 's2')])
  expect(await sxShown(await sxReply($, 'P', text))).not.toContain('## A')
})

test('a refused table row joins the rows after it to the last placed row', async ($, on) => {
  const placed = await sxSetup($, on, id => (id.endsWith('t2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const row = await sxRow($, rtId('P', 's1t1'))
  const shown = await rtSeen(row)
  expect(shown).toContain('beta')
  expect(shown).toContain('after')
  expect(await rtLeaves(row, 'alpha')).toBe(1)
  expect(await rtLeaves(row, 'beta')).toBe(1)
  expect(placed).not.toContain(rtId('P', 's1r1'))
  expect(placed).not.toContain(rtId('P', 's2'))
})

test('a join after a refused first table row shows the table once', async ($, on) => {
  await sxSetup($, on, id => (id.endsWith('t1') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await sxReply($, 'P', rtReply)
  await sxSettle()
  const row = await sxRow($, rtId('P', 's1'))
  expect(await rtLeaves(row, 'alpha')).toBe(1)
  expect(await rtLeaves(row, 'beta')).toBe(1)
})

test('jumpTo scrolls to the nth heading row at the window top', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  const id = 'req_CCCCCCCCCCCCCCCCCCCC'
  const rows = [`${id}-s1`, `${id}-s2`, `${id}-s3`, `${id}-s4`, `${id}-e`].map(r => ({ id: r, heading: r.endsWith('-e') ? undefined : 'H', requestId: `row-${r}`, text: '' }))
  expect(await jumpTo($, rows, 3)).toBe(true)
  expect(calls).toEqual([{ to: { requestId: `row-${id}-s3` }, block: 'start' }])
})

test('jumpTo returns false and never scrolls for the end row, an unplaced row or no rows', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  const rows = [{ id: 'p-s1', heading: 'H', requestId: 'row-p-s1', text: '' }, { id: 'p-s2', heading: 'H', text: '' }, { id: 'p-e', requestId: 'row-p-e', text: '' }]
  expect(await jumpTo($, rows, 3)).toBe(false)
  expect(await jumpTo($, rows, 2)).toBe(false)
  expect(await jumpTo($, undefined, 1)).toBe(false)
  expect(calls).toEqual([])
})

test('scrollToRow scrolls to a requestId and reports it', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  expect(await scrollToRow($, 'row-x')).toBe(true)
  expect(calls).toEqual([{ to: { requestId: 'row-x' }, block: 'start' }])
})

test('scrollToRow never scrolls without a requestId', async () => {
  const calls: unknown[] = []
  const $ = { ui: { scroll: async (a: unknown) => { calls.push(a); return {} } } } as any
  expect(await scrollToRow($, undefined)).toBe(false)
  expect(calls).toEqual([])
})

const pressSetup = (over: Partial<Record<string, any>> = {}) => {
  const scrolls: unknown[] = []
  const timers: { ms: number; fn: () => void }[] = []
  const $ = { ui: { scroll: (a: unknown) => { scrolls.push(a); return Promise.resolve({}) }, invalidate: () => {} }, clock: { after: (ms: number, fn: () => void) => { timers.push({ ms, fn }); return Promise.resolve() } }, session: { id: () => Promise.resolve('s') }, store: { get: () => Promise.resolve(undefined), set: () => Promise.resolve() } } as any
  const view = { folded: new Set(['k-s2']), foldedTurns: new Set(['turn-t']), flashed: {} as { row?: string }, turnOf: () => 'turn-t', requestOf: (r: string) => `row-${r}`, shows: () => false, ...over }
  return { $, view, scrolls, timers }
}

test('pressRef unfolds the section, centres the row, and flashes it', async () => {
  const { $, view, scrolls, timers } = pressSetup()
  expect(await pressRef($, { row: 'k-s2t2', flash: true }, view)).toBe(true)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2t2' }, block: 'center' }])
  expect(view.folded.size).toBe(0)
  expect(view.foldedTurns.size).toBe(0)
  expect(view.flashed.row).toBe('k-s2t2')
  expect(timers.map(t => t.ms)).toEqual([1500])
})

test('pressRef issues the scroll before any await', async () => {
  const { $, view, scrolls } = pressSetup()
  const done = pressRef($, { row: 'k-s2t2', flash: true }, view)
  expect(scrolls.length).toBe(1)
  await done
})

test('pressRef clears the flash after 1500 ms, only for the same row', async () => {
  const { $, view, timers } = pressSetup()
  await pressRef($, { row: 'k-s2t1', flash: true }, view)
  await pressRef($, { row: 'k-s2t2', flash: true }, view)
  timers[0]!.fn()
  expect(view.flashed.row).toBe('k-s2t2')
  timers[1]!.fn()
  expect(view.flashed.row).toBeUndefined()
})

test('pressRef on a heading never flashes', async () => {
  const { $, view, timers } = pressSetup()
  await pressRef($, { row: 'k-s2', flash: false }, view)
  expect(timers.length).toBe(0)
  expect(view.flashed.row).toBeUndefined()
})

test('pressRef scrolls nothing without a requestId', async () => {
  const { $, view, scrolls } = pressSetup({ requestOf: () => undefined })
  expect(await pressRef($, { row: 'k-s2t2', flash: true }, view)).toBe(false)
  expect(scrolls).toEqual([])
})

test('pressRef on a row already in view lights it and never scrolls', async () => {
  const { $, view, scrolls } = pressSetup({ folded: new Set(), foldedTurns: new Set(), shows: () => true })
  expect(await pressRef($, { row: 'k-s2t2', flash: true }, view)).toBe(true)
  expect(scrolls).toEqual([])
  expect(view.flashed.row).toBe('k-s2t2')
})

test('pressRef scrolls to a heading in view, since a heading never lights', async () => {
  const { $, view, scrolls } = pressSetup({ folded: new Set(), foldedTurns: new Set(), shows: () => true })
  await pressRef($, { row: 'k-s2', flash: false }, view)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2' }, block: 'center' }])
})

test('pressRef scrolls for a range when any of its rows is out of view', async () => {
  const { $, view, scrolls } = pressSetup({ folded: new Set(), foldedTurns: new Set(), shows: (r: string) => r !== 'k-s2t3' })
  await pressRef($, { row: 'k-s2t1', flash: true, rows: ['k-s2t1', 'k-s2t2', 'k-s2t3'] }, view)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2t1' }, block: 'center' }])
})

test('pressRef still scrolls to a row in view when the press unfolds rows above it', async () => {
  const { $, view, scrolls } = pressSetup({ shows: () => true })
  await pressRef($, { row: 'k-s2t2', flash: true }, view)
  expect(scrolls).toEqual([{ to: { requestId: 'row-k-s2t2' }, block: 'center' }])
})

test('foldFill splits the rule evenly, the odd cell on the right', () => {
  expect(foldFill(18, 12)).toEqual({ left: 1, right: 1 })
  expect(foldFill(19, 12)).toEqual({ left: 1, right: 2 })
})

test('foldFill gives no rule when the label leaves no room', () => {
  expect(foldFill(12, 12)).toEqual({ left: 0, right: 0 })
})

test('framePieces joins to the width, the label centred and the end arrow last', () => {
  const f = framePieces(18, '▸', [{ text: '3 more lines' }], '◂')
  expect([...f.head, ...f.tail].map(p => p.text).join('')).toBe('▸╌ 3 more lines ╌◂')
  expect(f.tail[f.tail.length - 1]?.text).toBe('◂')
})

test('framePieces at 17 columns keeps the label whole', () => {
  const f = framePieces(17, '▸', [{ text: '3 more lines' }], '◂')
  expect([...f.head, ...f.tail].map(p => p.text).join('')).toBe('▸ 3 more lines ╌◂')
})

// shortcut: the harness has no window for a transcript row, so the open press's scroll call is not asserted, assert it once the harness can reveal a transcript row
test('opensInView scrolls an open only when the pressed fold row stays in the window', () => {
  expect(opensInView(13, 30)).toBe(true)
  expect(opensInView(13, undefined)).toBe(true)
  expect(opensInView(30, 30)).toBe(false)
  expect(opensInView(45, 30)).toBe(false)
})

test('shouldScroll asks for a scroll only when the top fold row is above the window', () => {
  expect(shouldScroll(null, 11)).toBe(false)
  expect(shouldScroll(undefined, 11)).toBe(false)
  expect(shouldScroll({ first: 2 }, 11)).toBe(false)
  expect(shouldScroll({ first: 11 }, 11)).toBe(false)
  expect(shouldScroll({ first: 20 }, 11)).toBe(true)
})

test('a bullet per depth, no bare dash', async ($) => {
  const ui = await mount($, 'd1', { text: '- a\n  - b\n    - c' })
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '◦' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '▪' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '-' })).toBeUndefined()
})

test('a list marker is bold and in the text colour', async ($) => {
  const ui = await mount($, 'd2', { text: '- one' })
  expect((await ui.find({ type: 'Text', text: '•' }))?.props).toMatchObject({ bold: true, color: 'text' })
})

test('numbers draw by kind and depth', async ($) => {
  const ui = await mount($, 'd3', { text: '1. one\n2. two\n   1. nested' })
  expect(await ui.find({ type: 'Text', text: '1.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '2.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'a.' })).toBeDefined()
})

test('a list-led reply draws its dot and the first bullet', async ($) => {
  const ui = await mount($, 'd4', { text: '- one', isFirstOfReply: true })
  expect(await ui.find({ type: 'Text', text: '● ' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
})

test('a lone dash draws its bullet and does not throw', async ($) => {
  const ui = await mount($, 'd5', { text: '-' })
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
})

test('a loose item gets one blank row above it', async ($) => {
  const loose = await mount($, 'd6', { text: '- a\n\n- b' })
  const tight = await mount($, 'd7', { text: '- a\n- b' })
  expect((await loose.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(2)
  expect((await tight.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(1)
})

test('a list right under a text line has no blank row above it', async ($) => {
  const tight = await mount($, 'tl1', { text: 'Intro:\n- a' })
  const spaced = await mount($, 'tl2', { text: 'Intro:\n\n- a' })
  expect((await tight.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(0)
  expect((await spaced.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(1)
})

test('a kind change stays one list with no blank row', async ($) => {
  const ui = await mount($, 'd8', { text: '1. a\n- b' })
  expect(await ui.find({ type: 'Text', text: '1.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '•' })).toBeDefined()
  expect((await ui.findAll({ type: 'Box' })).filter(b => b.props.marginTop === 1).length).toBe(1)
})

test('a nested item at 44 columns sits at its parent text column and wraps at its own width', async ($) => {
  // Not a first reply: indent 0, room = max(44 - 0 - 2, 4) = 42, child col 4, textCol 6, width max(42 - 6, 4) = 36.
  const ui = await mount($, 'd9', { text: '- one\n  - nested' })
  const boxes = await ui.findAll({ type: 'Box' })
  expect(boxes.some(b => b.props.paddingLeft === 4)).toBe(true)
  expect(boxes.some(b => b.props.width === 36)).toBe(true)
})

test('item links stay on their own item', async ($, on) => {
  files(on, { '/r/a.ts': 'file' })
  const ui = await mount($, 'd10', { text: '- see `a.ts:65`\n- other' })
  const first = await ui.find({ type: 'Markdown', text: /\]\(file:\/\/\/r\/a\.ts#L65\)/ })
  const second = await ui.find({ type: 'Markdown', text: 'other' })
  expect(first?.props.pressableLinks).toEqual(['file:///r/a.ts#L65'])
  expect(second?.props.pressableLinks).toEqual([])
})

test('a list on a desktop surface passes its text to the engine', async ($, on) => {
  const seen: string[] = []
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => (seen.push(e.props.text), { type: 'Text' as const, children: [e.props.text] }))
  const ui = await mount($, 'd11', { text: '- one' }, 'desktop')
  expect(seen).toContain('- one')
  expect(await ui.find({ type: 'Text', text: '•' })).toBeUndefined()
})

test('an unplaced table blocks an older reply\'s table', async ($, on) => {
  await sxSetup($, on)
  await refReply($, 'u', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  const v = await refReply($, 'v', `### Fixes\n\n${refTable(['1', '2'])}\n\nsee Fix 2`)
  await sxSettle()
  expect(await refBtns(v)).toEqual([])
})

test('a failed reply\'s table blocks an older reply\'s table', async ($, on) => {
  await sxSetup($, on, id => (id.startsWith(sxId('k')) && id.endsWith('-s2') ? { isPlaced: false, reason: 'no' } : { isPlaced: true, requestId: `row-${id}` }))
  await refReply($, 'l', `## Fixes\n\n${refTable(['1', '2'])}\n\n## Filler\n\nx`)
  await sxSettle()
  await refReply($, 'k', `## Fixes\n\n${refTable(['1'])}\n\n## Filler\n\nx`)
  await sxSettle()
  const z = await refReply($, 'z', 'see Fix 2')
  await sxSettle()
  expect(await refBtns(z)).toEqual([])
})

test('a ref in a list item links to its row', async ($, on) => {
  await sxSetup($, on)
  const R = sxId('e')
  await refReply($, 'e', `## Notes\n\n- **Why:** Fix 2 beats the rest\n\n${refFixes}`)
  await sxSettle()
  const ui = await refRow($, `${R}-s1`)
  expect(await refBtns(ui)).toEqual(['Fix 2'])
  await refGo(ui)
})

// One string per row of the paragraph: the innermost column Box of several rows holding it.
const paragraphRows = async (ui: any) => {
  const boxes = (await ui.findAll({ type: 'Box' })).filter((n: any) => n.props.flexDirection === 'column' && n.children.length > 1 && str(n).includes('alpha beta'))
  const inner = boxes.sort((a: any, b: any) => str(a).length - str(b).length)[0]
  return inner.children.map(str)
}

test('a section drawn again from the tree cache records its lines', async ($, on) => {
  const copies: string[] = []
  let picked = ''
  on('ui.selection', () => ({ value: { text: picked } }) as any)
  on('ui.copy', (_: any, e: any) => { copies.push(e.text); return { value: { isCopied: true } } as any })
  await sxSetup($, on)
  sxFresh()
  const para = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma https://example.com/x tau upsilon phi chi psi omega'
  await sxReply($, '0', `## A\n\n${para}\n\n## B\n\nmore\n\n**Next:** go`)
  await sxSettle()
  const s1 = `${sxId('0')}-s1`
  const first = await paragraphRows(await sxRow($, s1, 84))
  await sxRow($, s1, 60)
  await sxRow($, s1, 84)
  picked = first.join('\n')
  await $.command.run({ command: 'folio-copy' } as any)
  expect(copies).toEqual([para])
})

const sxPlain = async ($: any, n: number) => {
  for (let i = 0; i < n; i++) await (await sxReply($, String.fromCharCode(0x4e00 + i), `r${i}`)).unmount()
}

test('a placed reply still draws its preamble only once 500 later replies drew', { timeoutMs: 20_000 }, async ($, on) => {
  on('turn.complete', () => ({ text: '' }))
  await sxSetup($, on)
  await sxReply($, 'a', `lead\n\n${sxSplit}`)
  await sxSettle()
  await sxPlain($, 502)
  await $.turn.complete({ turnId: 't1', answer: '', isAborted: false } as any)
  expect(await sxShown(await sxReply($, 'a', `lead\n\n${sxSplit}`))).not.toContain('body-b')
})

test('a redraw of many replies shares the shell starts', { timeoutMs: 20_000 }, async ($, on) => {
  sxMounted.clear()
  const seen = { sh: 0 }
  on('env.get', () => ({ value: undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.write', () => ({ value: undefined }))
  on('ui.render', { component: 'AssistantMessage' }, (_$: any, e: any) => ({ type: 'Text' as const, children: [e.props.text] }))
  on('process.run', async () => { seen.sh++; await sxWait(100); return { value: { exitCode: 0, stdout: '/t/claudzilla-rules-7', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  await sxPlain($, 25)
  await sxWait(3000)
  expect(seen.sh).toBeLessThan(15)
})
