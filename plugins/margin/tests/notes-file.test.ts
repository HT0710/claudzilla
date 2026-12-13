import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import { cleanName, createDraft, createNamed, ensureExclude, isUnnamed, listNotes, noteRoot, readNote, removeNote, renameNote, resetFallback, saveNote, statNote, sweepTrash, timeId, trashNote, trashText } from '../hooks/notes-file'

type Ran = { exitCode: number; stdout: string }
type Disk = Map<string, { text: string; mtimeMs: number; version?: number }>
type Entry = { name: string; kind: 'file' | 'dir'; size: number; mtimeMs: number }

// The test client has no fs, process or session; this stands for the engine `$` the file layer takes.
const engine = (over: { disk?: Disk; writes?: string[]; renames?: string[]; failRead?: string; reads?: string[]; write?: 'versioned' | 'ignored' | 'refused'; run?: (argv: string[], cwd?: string) => Ran; list?: Entry[]; root?: string } = {}) => {
  resetFallback()
  const $ = {
    process: { run: async (argv: string[], init?: { cwd?: string }) => over.run?.(argv, init?.cwd) ?? { exitCode: 0, stdout: '' } },
    session: { root: async () => over.root ?? '/repo', cwd: async () => over.root ?? '/repo' },
    fs: {
      stat: async (path: string) => {
        const f = over.disk?.get(path)
        if (!f) throw new Error('ENOENT')
        return { kind: 'file', size: f.text.length, mtimeMs: f.mtimeMs, isLink: false, ...(f.version === undefined ? {} : { version: f.version }) }
      },
      read: async (path: string) => {
        over.reads?.push(path)
        if (path === over.failRead) throw new Error('EIO')
        const f = over.disk?.get(path)
        if (!f) throw new Error('ENOENT')
        return f.text
      },
      write: async (path: string, text: string, opts?: { ifVersion: number }) => {
        over.writes?.push(path)
        if (opts && over.write === 'refused') return { isSet: false, version: 9 }
        over.disk!.set(path, { text, mtimeMs: (over.disk!.get(path)?.mtimeMs ?? 0) + 1 })
        return opts && over.write !== 'ignored' ? { isSet: true, version: 5 } : undefined
      },
      rename: async (from: string, to: string) => {
        over.renames?.push(to)
        const f = over.disk?.get(from)
        if (!f) throw new Error('ENOENT')
        over.disk!.delete(from)
        over.disk!.set(to, f)
      },
      remove: async (path: string, opts?: { ifVersion?: number }) => {
        const f = over.disk?.get(path)
        if (!f) throw new Error('ENOENT')
        if (opts?.ifVersion !== undefined && f.version !== opts.ifVersion) return { isDeleted: false }
        over.disk!.delete(path)
        return { isDeleted: true }
      },
      list: async () => { if (!over.list) throw new Error('ENOENT'); return over.list },
    },
  } as unknown as EngineInterface
  return $
}

test('noteRoot: a worktree gets the main clone', async () => {
  const $ = engine({ run: argv => (argv.includes('--git-common-dir') ? { exitCode: 0, stdout: '/repo/.git\n' } : { exitCode: 1, stdout: '' }), root: '/repo-wt' })
  expect(await noteRoot($)).toBe('/repo')
})

test('noteRoot: outside git gets the project root', async () => {
  const $ = engine({ run: () => ({ exitCode: 128, stdout: '' }), root: '/home/me/proj' })
  expect(await noteRoot($)).toBe('/home/me/proj')
})

test('noteRoot: a submodule gets its own top level', async () => {
  const $ = engine({ run: argv => (argv.includes('--git-common-dir') ? { exitCode: 0, stdout: '/super/.git/modules/sub\n' } : argv.includes('--show-toplevel') ? { exitCode: 0, stdout: '/super/sub\n' } : { exitCode: 1, stdout: '' }), root: '/super/sub' })
  expect(await noteRoot($)).toBe('/super/sub')
})

const file = (name: string, mtimeMs: number): Entry => ({ name, kind: 'file', size: 1, mtimeMs })
const N = '/repo/.claude/notes'
const notes = (...rows: [string, string, number][]): Disk => new Map(rows.map(([n, text, mtimeMs]) => [`${N}/${n}`, { text, mtimeMs }]))

test('listNotes: newest change first, named without .md', async () => {
  const disk = notes(['a.md', 'A', 1], ['b.md', 'B', 3], ['c.md', 'C', 2])
  const $ = engine({ disk, list: [file('a.md', 1), file('b.md', 3), file('c.md', 2)] })
  const rows = await listNotes($, '/repo')
  expect(rows.map(r => r.name)).toEqual(['b', 'c', 'a'])
  expect(rows[0]).toEqual({ path: `${N}/b.md`, name: 'b', text: 'B', stamp: { mtimeMs: 3, size: 1 } })
})

test('listNotes: skips folders and non-.md files', async () => {
  const disk = notes(['a.md', 'A', 1], ['x.txt', 'X', 2])
  const $ = engine({ disk, list: [file('a.md', 1), file('x.txt', 2), { name: 'd.md', kind: 'dir', size: 0, mtimeMs: 3 }] })
  expect((await listNotes($, '/repo')).map(r => r.name)).toEqual(['a'])
})

test('listNotes: no folder gives []', async () => {
  expect(await listNotes(engine(), '/repo')).toEqual([])
})

test('listNotes: reads text again only for a note whose size or mtime changed', async () => {
  const disk = notes(['a.md', 'A', 1], ['b.md', 'B', 2])
  const reads: string[] = []
  const $ = engine({ disk, reads, list: [file('a.md', 1), file('b.md', 2)] })
  const first = await listNotes($, '/repo')
  expect(reads.length).toBe(2)
  reads.length = 0
  expect(await listNotes($, '/repo', first)).toEqual(first)
  expect(reads).toEqual([])
  disk.set(`${N}/a.md`, { text: 'AA', mtimeMs: 5 })
  const next = await listNotes($, '/repo', first)
  expect(reads).toEqual([`${N}/a.md`])
  expect(next.find(r => r.name === 'a')!.text).toBe('AA')
})

test('statNote: keeps the version the engine answers', async () => {
  const $ = engine({ disk: new Map([[P, { text: 'hi', mtimeMs: 4, version: 7 }]]) })
  expect(await statNote($, P)).toEqual({ version: 7, mtimeMs: 4, size: 2 })
})

const P = '/repo/.claude/notes/a.md'
const at = (text: string, mtimeMs = 1): Disk => new Map([[P, { text, mtimeMs }]])

test('readNote: stats then reads', async () => {
  const $ = engine({ disk: at('hi', 7) })
  expect(await readNote($, P)).toEqual({ text: 'hi', stamp: { mtimeMs: 7, size: 2 } })
  expect(await statNote($, '/none')).toBeUndefined()
  expect(await readNote($, '/none')).toBeUndefined()
})

test('saveNote: a create onto an existing file misses and writes nothing', async () => {
  const disk = at('old')
  const writes: string[] = []
  expect(await saveNote(engine({ disk, writes }), P, 'new', 0)).toBe('miss')
  expect(writes).toEqual([])
  expect(disk.get(P)!.text).toBe('old')
})

test('saveNote: a create lands and returns a stamp', async () => {
  const disk: Disk = new Map()
  const out = await saveNote(engine({ disk, write: 'versioned' }), P, 'new', 0)
  expect(out).toEqual({ stamp: { version: 5, mtimeMs: 1, size: 3 }, ignored: false })
  expect(disk.get(P)!.text).toBe('new')
})

test('saveNote: isSet false answers miss', async () => {
  const disk = at('old')
  expect(await saveNote(engine({ disk, write: 'refused' }), P, 'new', { version: 3, mtimeMs: 1, size: 3 })).toBe('miss')
  expect(disk.get(P)!.text).toBe('old')
})

test('saveNote: an undefined answer lands, reports ignored, and later saves use the fallback', async () => {
  const disk: Disk = new Map()
  const $ = engine({ disk, write: 'ignored' })
  const first = await saveNote($, P, 'one', 0)
  expect(first).toMatchObject({ ignored: true })
  expect(disk.get(P)!.text).toBe('one')
  const { stamp } = first as { stamp: { mtimeMs: number; size: number } }
  disk.set(P, { text: 'other', mtimeMs: 50 })
  expect(await saveNote($, P, 'two', { version: 5, ...stamp })).toBe('miss')
  expect(disk.get(P)!.text).toBe('other')
})

test('saveNote: no version, mtime moved since the read, misses and writes nothing', async () => {
  const disk = at('old', 9)
  expect(await saveNote(engine({ disk }), P, 'new', { mtimeMs: 1, size: 3 })).toBe('miss')
  expect(disk.get(P)!.text).toBe('old')
})

test('saveNote: no version, nothing moved, writes plainly', async () => {
  const disk = at('old', 1)
  const out = await saveNote(engine({ disk }), P, 'new!', { mtimeMs: 1, size: 3 })
  expect(out).toMatchObject({ ignored: false, stamp: { size: 4 } })
  expect(disk.get(P)!.text).toBe('new!')
})

const gitRun = (o: { top?: number; listed?: string; ignored?: number } = {}) => (argv: string[]): Ran =>
  argv.includes('--git-path') ? { exitCode: o.top ?? 0, stdout: '.git/info/exclude\n' }
  : argv.includes('ls-files') ? { exitCode: 0, stdout: o.listed ?? '' }
  : argv.includes('check-ignore') ? { exitCode: o.ignored ?? 1, stdout: '' }
  : { exitCode: 0, stdout: '' }
const EX = '/repo/.git/info/exclude'

test('ensureExclude: appends .claude/notes/ once', async () => {
  const disk: Disk = new Map([[EX, { text: '*.log', mtimeMs: 1 }]])
  const writes: string[] = []
  const $ = engine({ disk, writes, run: gitRun() })
  await ensureExclude($, '/repo')
  await ensureExclude($, '/repo')
  expect(writes).toEqual([EX])
  expect(disk.get(EX)!.text).toBe('*.log\n.claude/notes/\n')
})

test('ensureExclude: skips a folder git ignores', async () => {
  const writes: string[] = []
  await ensureExclude(engine({ disk: new Map(), writes, run: gitRun({ ignored: 0 }) }), '/repo')
  expect(writes).toEqual([])
})

test('ensureExclude: skips a folder git tracks', async () => {
  const writes: string[] = []
  await ensureExclude(engine({ disk: new Map(), writes, run: gitRun({ listed: '.claude/notes/a.md\n' }) }), '/repo')
  expect(writes).toEqual([])
})

test('ensureExclude: outside git writes nothing and does not throw', async () => {
  const writes: string[] = []
  await ensureExclude(engine({ disk: new Map(), writes, run: gitRun({ top: 128 }) }), '/repo')
  expect(writes).toEqual([])
})

test('saveNote: a create after the flag is set does not report ignored again', async () => {
  const disk: Disk = new Map()
  const $ = engine({ disk, write: 'ignored' })
  expect(await saveNote($, P, 'one', 0)).toMatchObject({ ignored: true })
  const Q = '/repo/.claude/notes/b.md'
  expect(await saveNote($, Q, 'two', 0)).toMatchObject({ ignored: false })
  expect(disk.get(Q)!.text).toBe('two')
})

test('ensureExclude: an unreadable exclude file is left alone', async () => {
  const disk: Disk = new Map([[EX, { text: '*.log\n', mtimeMs: 1 }]])
  const writes: string[] = []
  await ensureExclude(engine({ disk, writes, failRead: EX, run: gitRun() }), '/repo')
  expect(writes).toEqual([])
  expect(disk.get(EX)!.text).toBe('*.log\n')
})

test('ensureExclude: a missing exclude file gets just the line', async () => {
  const disk: Disk = new Map()
  const writes: string[] = []
  await ensureExclude(engine({ disk, writes, run: gitRun() }), '/repo')
  expect(writes).toEqual([EX])
  expect(disk.get(EX)!.text).toBe('.claude/notes/\n')
})

test('cleanName: trims, drops a .md ending and leading dots', () => {
  expect(cleanName('  .Ideas.md ')).toBe('Ideas')
})

test('cleanName: removes slashes and control characters', () => {
  expect(cleanName('a/b\u0007c')).toBe('abc')
})

test('cleanName: keeps at most 100 characters', () => {
  expect(cleanName('x'.repeat(150))).toHaveLength(100)
})

test('cleanName: nothing left gives an empty name', () => {
  expect(cleanName('../.md')).toBe('')
})

test('isUnnamed: Untitled, Untitled 2 and a time id are unnamed', () => {
  expect(isUnnamed('Untitled')).toBe(true)
  expect(isUnnamed('Untitled 2')).toBe(true)
  expect(isUnnamed('20261213-101500')).toBe(true)
  expect(isUnnamed('Ideas')).toBe(false)
  expect(isUnnamed('Untitled notes')).toBe(false)
})

test('cleanName: never splits an emoji at the 100 character cut', () => {
  expect(cleanName('x'.repeat(99) + '😀😀')).toBe('x'.repeat(99) + '😀')
})

test('createDraft: an empty folder gives Untitled.md', async () => {
  const disk: Disk = new Map()
  const out = await createDraft(engine({ disk, list: [] }), '/repo', 'hi')
  expect(out?.path).toBe(`${N}/Untitled.md`)
  expect(disk.get(`${N}/Untitled.md`)?.text).toBe('hi')
})

test('createDraft: with Untitled.md taken, the draft is Untitled 2.md', async () => {
  const disk = notes(['Untitled.md', 'old', 5])
  const out = await createDraft(engine({ disk, list: [file('Untitled.md', 5)] }), '/repo', 'new')
  expect(out?.path).toBe(`${N}/Untitled 2.md`)
  expect(disk.get(`${N}/Untitled 2.md`)?.text).toBe('new')
  expect(disk.get(`${N}/Untitled.md`)?.text).toBe('old')
})

test('createNamed: a name taken in another case is refused', async () => {
  const disk = notes(['Ideas.md', 'old', 5])
  const writes: string[] = []
  expect(await createNamed(engine({ disk, writes, list: [file('Ideas.md', 5)] }), '/repo', 'ideas', 'x')).toBe('taken')
  expect(writes).toEqual([])
})

test('renameNote: moves the file and returns its new path', async () => {
  const disk = notes(['a.md', 'text', 5])
  expect(await renameNote(engine({ disk, list: [file('a.md', 5)] }), '/repo', `${N}/a.md`, 'b')).toBe(`${N}/b.md`)
  expect(disk.get(`${N}/b.md`)?.text).toBe('text')
  expect(disk.has(`${N}/a.md`)).toBe(false)
})

test('renameNote: a taken name is refused and the other note keeps its text', async () => {
  const disk = notes(['a.md', 'one', 5], ['b.md', 'two', 6])
  expect(await renameNote(engine({ disk, list: [file('a.md', 5), file('b.md', 6)] }), '/repo', `${N}/a.md`, 'b')).toBe('taken')
  expect(disk.get(`${N}/a.md`)?.text).toBe('one')
  expect(disk.get(`${N}/b.md`)?.text).toBe('two')
})

test('renameNote: a case-only change of the same note is allowed', async () => {
  const disk = notes(['Meeting.md', 'text', 5])
  expect(await renameNote(engine({ disk, list: [file('Meeting.md', 5)] }), '/repo', `${N}/Meeting.md`, 'meeting')).toBe(`${N}/meeting.md`)
  expect(disk.get(`${N}/meeting.md`)?.text).toBe('text')
})

test('renameNote: a name that differs only in case from another note is taken', async () => {
  const disk = notes(['Meeting.md', 'one', 5], ['MEETING.md', 'two', 6])
  expect(await renameNote(engine({ disk, list: [file('Meeting.md', 5), file('MEETING.md', 6)] }), '/repo', `${N}/Meeting.md`, 'meeting')).toBe('taken')
  expect(disk.get(`${N}/MEETING.md`)?.text).toBe('two')
})

test('renameNote: a failed listing rejects and leaves both files', async () => {
  const disk = notes(['a.md', 'one', 5], ['b.md', 'two', 6])
  await expect(renameNote(engine({ disk }), '/repo', `${N}/a.md`, 'b')).rejects.toThrow('ENOENT')
  expect(disk.get(`${N}/a.md`)?.text).toBe('one')
  expect(disk.get(`${N}/b.md`)?.text).toBe('two')
})

test('removeNote: a matching stamp deletes the file', async () => {
  const disk: Disk = new Map([[P, { text: 'hi', mtimeMs: 4, version: 3 }]])
  const $ = engine({ disk })
  expect(await removeNote($, P, (await statNote($, P))!)).toBe('removed')
  expect(disk.has(P)).toBe(false)
})

test('removeNote: a version that changed since the read is kept', async () => {
  const disk: Disk = new Map([[P, { text: 'hi', mtimeMs: 4, version: 4 }]])
  expect(await removeNote(engine({ disk }), P, { version: 3, mtimeMs: 4, size: 2 })).toBe('miss')
  expect(disk.get(P)?.text).toBe('hi')
})

test('removeNote: without a version, a changed mtime is kept', async () => {
  const disk = at('hi', 5)
  expect(await removeNote(engine({ disk }), P, { mtimeMs: 4, size: 2 })).toBe('miss')
  expect(disk.get(P)?.text).toBe('hi')
})

test('removeNote: a missing file gives miss', async () => {
  expect(await removeNote(engine({ disk: new Map() }), P, { mtimeMs: 4, size: 2 })).toBe('miss')
})

const NOW = new Date(2026, 11, 13, 23, 15, 0).getTime()
const T = `${N}/.trash`
const tp = (n: string) => `${T}/${n}`

test('timeId: local time as YYYYMMDD-HHMMSS', () => {
  expect(timeId(NOW)).toBe('20261213-231500')
})

test('trashNote: moves the note to .trash/<time> <name>.md', async () => {
  const disk = notes(['plan.md', 'hi', 5])
  const $ = engine({ disk, list: [] })
  expect(await trashNote($, '/repo', `${N}/plan.md`, 'plan', (await statNote($, `${N}/plan.md`))!, NOW)).toBe('moved')
  expect(disk.has(`${N}/plan.md`)).toBe(false)
  expect(disk.get(tp('20261213-231500 plan.md'))?.text).toBe('hi')
})

test('trashNote: a taken trash name gets 2, then 3', async () => {
  for (const [list, want] of [[['20261213-231500 plan.md'], '20261213-231500 plan 2.md'], [['20261213-231500 plan.md', '20261213-231500 PLAN 2.md'], '20261213-231500 plan 3.md']] as const) {
    const disk = notes(['plan.md', 'hi', 5])
    const renames: string[] = []
    const $ = engine({ disk, renames, list: list.map(n => file(n, 1)) })
    await trashNote($, '/repo', `${N}/plan.md`, 'plan', (await statNote($, `${N}/plan.md`))!, NOW)
    expect(renames).toEqual([tp(want)])
  }
})

test('trashNote: a name too long for its trash file is cut to fit 255 bytes', async () => {
  const name = '界'.repeat(80)
  const disk = notes([`${name}.md`, 'hi', 5])
  const renames: string[] = []
  const $ = engine({ disk, renames, list: [] })
  expect(await trashNote($, '/repo', `${N}/${name}.md`, name, (await statNote($, `${N}/${name}.md`))!, NOW)).toBe('moved')
  const file = renames[0]!.slice(renames[0]!.lastIndexOf('/') + 1)
  expect(new TextEncoder().encode(file).length).toBeLessThanOrEqual(255)
  expect(file.startsWith('20261213-231500 界')).toBe(true)
  expect(file.endsWith('.md')).toBe(true)
})

test('trashNote: a version that changed since the read is not moved', async () => {
  const disk = notes(['plan.md', 'hi', 5])
  const renames: string[] = []
  expect(await trashNote(engine({ disk, renames, list: [] }), '/repo', `${N}/plan.md`, 'plan', { mtimeMs: 4, size: 2 }, NOW)).toBe('miss')
  expect(renames).toEqual([])
  expect(disk.get(`${N}/plan.md`)?.text).toBe('hi')
})

test('trashNote: a missing file gives miss', async () => {
  const renames: string[] = []
  expect(await trashNote(engine({ disk: new Map(), renames, list: [] }), '/repo', `${N}/plan.md`, 'plan', { mtimeMs: 4, size: 2 }, NOW)).toBe('miss')
  expect(renames).toEqual([])
})

test('trashText: writes the text create-only under a free trash name', async () => {
  const disk: Disk = new Map([[tp('20261213-231500 plan.md'), { text: 'old', mtimeMs: 1 }]])
  const $ = engine({ disk, list: [file('20261213-231500 plan.md', 1)] })
  expect(await trashText($, '/repo', 'plan', 'new', NOW)).toBe(true)
  expect(disk.get(tp('20261213-231500 plan 2.md'))?.text).toBe('new')
  expect(disk.get(tp('20261213-231500 plan.md'))?.text).toBe('old')
  expect(await trashText(engine({ disk: new Map(), list: [], write: 'refused' }), '/repo', 'plan', 'x', NOW)).toBe(false)
})

test('sweepTrash: removes files more than 30 days old, keeps newer ones and ones with no time', async () => {
  const names = ['20261101-000000 old.md', '20261113-231459 edge.md', '20261113-231500 edge.md', '20261201-000000 new.md', 'kept.md', '20261212-000000 20261001-000000.md']
  const disk: Disk = new Map(names.map(n => [tp(n), { text: 'x', mtimeMs: 1 }]))
  await sweepTrash(engine({ disk, list: names.map(n => file(n, 1)) }), '/repo', NOW)
  expect([...disk.keys()].map(k => k.slice(T.length + 1)).sort()).toEqual(['20261113-231500 edge.md', '20261201-000000 new.md', 'kept.md'].concat('20261212-000000 20261001-000000.md').sort())
})

test('sweepTrash: no trash folder does nothing and does not throw', async () => {
  await sweepTrash(engine({ disk: new Map() }), '/repo', NOW)
})
