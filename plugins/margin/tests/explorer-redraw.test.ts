import { expect, test } from 'claude-code/testing'

import { ages, clock, disk, hold, mountPane, open, setup, statusOut, tree, treeRow, waitFor } from './explorer-helpers'

const hostOk = (on: any) => on('tool.call', () => ({ result: { stdout: '', stderr: '' } }) as any)
const piecesOf = async (ui: any, name: string) => ((await treeRow(ui, name)).props.props.right as { text: string }[])
const ageCell = async (ui: any, name: string) => (await piecesOf(ui, name)).at(-3)?.text
const markCell = async (ui: any, name: string) => (await piecesOf(ui, name)).at(-1)?.text
const settle = async () => { for (let i = 0; i < 3; i++) await clock.advance(0) }

// The redraw after a run lands must not be a state write through a draw that is still dispatching: the host refuses it.
test('a status that lands while its own draw still dispatches redraws the new mark', async ($, on) => {
  hostOk(on)
  await setup($, on)
  await clock.advance(1_000_000)
  tree.set('/repo', [{ name: 'src', kind: 'dir' }, { name: 'a.ts', kind: 'file' }])
  tree.set('/repo/src', [{ name: 'b.ts', kind: 'file' }])
  ages.out = '400 a.ts\n400 src/b.ts\n'
  statusOut.out = ''
  const ui = await mountPane($)
  await ui.redraw()
  hold.status = []
  hold.ages = []
  tree.set('/repo/src', [{ name: 'b.ts', kind: 'file' }, { name: 'new.ts', kind: 'file' }])
  statusOut.out = '?? src/new.ts\0'
  ages.out = '400 b.ts\n990 new.ts\n'
  await $.tool.call({ tool: 'Bash', command: 'touch src/new.ts' } as any)
  open({ path: '/repo/src', kind: 'folder' })
  const p = ui.redraw()
  await waitFor(() => hold.status!.length > 0 && hold.ages!.length > 0)
  hold.status.splice(0).forEach(r => r())
  // Not awaited before the release: the redraw's timer can wait on the draw that the hold keeps open.
  const timers = settle()
  hold.ages.splice(0).forEach(r => r())
  hold.status = undefined
  hold.ages = undefined
  await timers
  await p
  await settle()
  expect(await markCell(ui, 'new.ts')).toBe('?')
})

test('runs that land while the folder draw waits on an older draw redraw the new age and mark', async ($, on) => {
  hostOk(on)
  await setup($, on)
  await clock.advance(1_000_000)
  tree.set('/repo', [{ name: 'a.ts', kind: 'file' }])
  ages.out = '400 a.ts\n'
  statusOut.out = ''
  const ui = await mountPane($)
  await ui.redraw()
  expect(await ageCell(ui, 'a.ts')).toBe('10m')
  disk.set('/repo/a.ts', { text: 'x\n', mtimeMs: 1 })
  hold.reads = []
  open({ path: '/repo/a.ts' })
  const p1 = ui.redraw()
  await waitFor(() => hold.reads!.length > 0)
  hold.status = []
  hold.ages = []
  tree.set('/repo', [{ name: 'a.ts', kind: 'file' }, { name: 'new.ts', kind: 'file' }])
  ages.out = '400 a.ts\n990 new.ts\n'
  statusOut.out = '?? new.ts\0'
  await $.tool.call({ tool: 'Bash', command: 'touch new.ts' } as any)
  open({ path: '/repo', kind: 'folder' })
  const p2 = ui.redraw()
  await waitFor(() => hold.status!.length > 0 && hold.ages!.length > 0)
  hold.status.splice(0).forEach(r => r())
  hold.ages.splice(0).forEach(r => r())
  hold.status = undefined
  hold.ages = undefined
  const timers = settle()
  hold.reads.splice(0).forEach(r => r())
  hold.reads = undefined
  await timers
  await p1
  await p2
  await settle()
  expect([await ageCell(ui, 'new.ts'), await markCell(ui, 'new.ts')]).toEqual(['now', '?'])
})
