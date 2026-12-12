import { expect, test } from 'claude-code/testing'

import { ICON } from '../hooks/kit'
import { resetNotes } from '../hooks/tab-notes'
import { resetSeeds } from '../hooks/tab-file'
import { clock, disk, hold, keyMatching, props, textOf, waitFor } from './explorer-helpers'
import { NOTE, notesPane, recordWrites } from './notes-helpers'
import { noteId } from '../hooks/notes-file'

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

type Ui = Awaited<ReturnType<typeof notesPane>>
const send = async (ui: Ui, text: string, kind: 'change' | 'submit') => ui.input({ key: (await keyMatching(ui, /^notes:field:\d+$/))!, text, kind })
const notesOnly = (writes: { path: string; text: string }[]) => writes.filter(w => w.path.includes('/.claude/notes/'))
const status = async (ui: Awaited<ReturnType<typeof notesPane>>) => textOf(await ui.find({ key: 'notes:status' }))

test('save: 1 s after the last change', async ($, on) => {
  const writes = recordWrites(on)
  const ui = await notesPane($, on)
  await send(ui, 'one a', 'change')
  await clock.advance(500)
  await send(ui, 'one ab', 'change')
  await clock.advance(999)
  expect(notesOnly(writes)).toHaveLength(0)
  await clock.advance(1)
  await waitFor(() => notesOnly(writes).length > 0)
  expect(notesOnly(writes)).toEqual([{ path: NOTE, text: 'one ab' }])
})

test('save: Enter saves at once', async ($, on) => {
  const writes = recordWrites(on)
  const ui = await notesPane($, on)
  await send(ui, 'one!', 'submit')
  await waitFor(() => notesOnly(writes).length > 0)
  expect(notesOnly(writes)).toEqual([{ path: NOTE, text: 'one!' }])
})

test('save: clearing the field saves an empty file', async ($, on) => {
  const writes = recordWrites(on)
  const ui = await notesPane($, on)
  await send(ui, '', 'change')
  await clock.advance(1000)
  await waitFor(() => notesOnly(writes).length > 0)
  expect(notesOnly(writes)).toEqual([{ path: NOTE, text: '' }])
})

test('save: a new note gets an id at the first save', async ($, on) => {
  const writes = recordWrites(on)
  const ui = await notesPane($, on, null)
  await send(ui, 'first', 'change')
  await clock.advance(1000)
  await waitFor(() => notesOnly(writes).length > 0)
  expect(notesOnly(writes)[0]!.path).toMatch(/\/\d{8}-\d{6}\.md$/)
  expect(notesOnly(writes)[0]!.path).toBe(`/repo/.claude/notes/${noteId(1000)}.md`)
})

test('save: a create whose second is taken takes the next second', async ($, on) => {
  const writes = recordWrites(on)
  const ui = await notesPane($, on, null)
  const taken = `/repo/.claude/notes/${noteId(1000)}.md`
  disk.set(taken, { text: 'theirs', mtimeMs: 1 })
  await send(ui, 'mine', 'change')
  await clock.advance(1000)
  await waitFor(() => notesOnly(writes).length > 0)
  expect(notesOnly(writes)).toEqual([{ path: `/repo/.claude/notes/${noteId(2000)}.md`, text: 'mine' }])
  expect(disk.get(taken)!.text).toBe('theirs')
})

test('save: a rejected write keeps the text, and the next change saves', async ($, on) => {
  let deny = true
  let denied = 0
  const writes: { path: string; text: string }[] = []
  on('fs.write', ((_, e: any) => {
    if (deny && e.path.includes('/.claude/notes/')) return (denied++, { deny: 'EACCES' })
    writes.push({ path: e.path, text: e.text })
    disk.set(e.path, { text: e.text, mtimeMs: Date.now() })
    return { value: undefined }
  }) as any)
  const ui = await notesPane($, on)
  await send(ui, 'one x', 'change')
  await clock.advance(1000)
  await ui.redraw()
  expect(denied).toBe(1)
  expect(notesOnly(writes)).toHaveLength(0)
  expect(disk.get(NOTE)!.text).toBe('one')
  expect(await status(ui)).toContain('typing')
  deny = false
  await send(ui, 'one xy', 'change')
  await clock.advance(1000)
  await waitFor(() => disk.get(NOTE)?.text === 'one xy')
})

test('status: typing until the save, then saved HH:MM', async ($, on) => {
  recordWrites(on)
  const ui = await notesPane($, on)
  await send(ui, 'one 2', 'change')
  await ui.redraw()
  expect(await status(ui)).toContain('typing')
  await clock.advance(1000)
  await waitFor(() => disk.get(NOTE)?.text === 'one 2')
  await ui.redraw()
  expect(await status(ui)).toMatch(/saved \d\d:\d\d/)
})

test('status: stays typing when text was typed during the write', async ($, on) => {
  const writes: string[] = []
  let release: (() => void) | undefined
  on('fs.write', ((_, e: any) => {
    if (!e.path.includes('/.claude/notes/')) return { value: undefined }
    writes.push(e.text)
    const put = () => (disk.set(e.path, { text: e.text, mtimeMs: Date.now() }), { value: undefined })
    return writes.length > 1 ? put() : new Promise(done => (release = () => done(put())))
  }) as any)
  const ui = await notesPane($, on)
  await send(ui, 'one a', 'change')
  await clock.advance(1000)
  await waitFor(() => writes.length === 1)
  await send(ui, 'one ab', 'change')
  release!()
  await waitFor(() => disk.get(NOTE)?.text === 'one a')
  await ui.redraw()
  expect(await status(ui)).toContain('typing')
  await clock.advance(1000)
  await waitFor(() => disk.get(NOTE)?.text === 'one ab')
  await ui.redraw()
  expect(await status(ui)).toMatch(/saved \d\d:\d\d/)
})
