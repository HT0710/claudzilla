import { expect, test } from 'claude-code/testing'

import { ICON } from '../hooks/kit'
import { resetNotes } from '../hooks/tab-notes'
import { resetSeeds } from '../hooks/tab-file'
import { hold, keyMatching, props, textOf, waitFor } from './explorer-helpers'
import { notesPane } from './notes-helpers'

test('the header reads Notes, and the field has its placeholder and submit label', async ($, on) => {
  const ui = await notesPane($, on)
  expect(textOf(await ui.find({ key: 'notes:title' }))).toBe('Notes')
  const field = (await ui.find({ key: (await keyMatching(ui, /^notes:field:\d+$/))! }))!.props
  expect(field.placeholder).toBe('Write a note. It saves as you type and stays across sessions.')
  expect(field.submitLabel).toBe('save')
})

test('the tab opens the newest note and says when it was saved', async ($, on) => {
  const ui = await notesPane($, on)
  const status = textOf(await ui.find({ key: 'notes:status' }))
  expect(status).toMatch(/saved \d\d:\d\d/)
  expect(status).toContain('20261212-140455.md')
  expect(await ui.find({ key: 'notes:at' })).toBeDefined()
})

test('with no note there is no @ button', async ($, on) => {
  const ui = await notesPane($, on, null)
  expect(await ui.find({ key: 'notes:at' })).toBeUndefined()
})

test('Notes is the last rail tab', async ($, on) => {
  const ui = await notesPane($, on)
  const cells = (await ui.findAll({ type: 'Box' })).map(b => b.key).filter(key => key?.startsWith('tab:'))
  expect(cells.at(-1)).toBe('tab:Notes')
  expect(ICON.Notes).toBe('\uEB26')
})

test('basic glyphs draw n for the Notes tab', async ($, on) => {
  on('fs.exists', (_, e) => ({ value: String((e as any).path ?? '').endsWith('.claudzilla-basic-glyphs') }))
  const ui = await notesPane($, on)
  expect(textOf(await ui.find({ key: 'tab:Notes' })).trim()).toBe('n')
})

test('a 40-column body keeps the status row inside 40 cells', async ($, on) => {
  const ui = await notesPane($, on, 'one', { ...props, bodyColumns: 44 })
  expect(textOf(await ui.find({ key: 'notes:status' })).length).toBeLessThanOrEqual(40)
  expect(await keyMatching(ui, /^notes:field:\d+$/)).toBeDefined()
})

test('draws that overlap the first load all show the note in the field', async ($, on) => {
  const ui = await notesPane($, on)
  resetNotes()
  resetSeeds()
  hold.reads = []
  const first = ui.redraw()
  await waitFor(() => hold.reads!.length > 0)
  const second = ui.redraw()
  await new Promise(done => setTimeout(done, 50))
  hold.reads.splice(0).forEach(release => release())
  hold.reads = undefined
  await Promise.all([first, second])
  const field = await ui.find({ key: (await keyMatching(ui, /^notes:field:\d+$/))! })
  expect(field!.props.value).toBe('one')
})
