import type { Register } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { DESCRIBE, EXPERIMENTAL } from './fixtures'

const ok = (stdout = '', exitCode = 0) => ({ value: { exitCode, stdout, stderr: '' } }) as any

let liveSet: { calls: unknown[]; reply: unknown; failWrite?: string; reject?: boolean; mvs?: number; rms?: string[] } = { calls: [], reply: undefined }

function host(on: Parameters<TestBody>[1], env: Record<string, string> = { CLAUDE_CONFIG_DIR: '/cfg' }, links: Record<string, unknown> = {}) {
  const files: Record<string, string> = {}
  liveSet = { calls: [], reply: undefined, rms: [] }
  on('config.set', (_, e: any) => (liveSet.calls.push([e.key, e.value]), liveSet.reject ? (() => { throw new Error('no row') })() : liveSet.reply ?? { value: e.value }) as any)
  on('env.get', (_, e: any) => ({ value: env[e.name] }) as any)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('process.run', (_, e: any) => {
    const [a0, a1] = e.argv as string[]
    if (a0 === 'node') return ok(a1?.endsWith('rules-guard.mjs') ? JSON.stringify(DESCRIBE) : JSON.stringify(EXPERIMENTAL))
    if (a0 === 'rm') liveSet.rms?.push(e.argv[e.argv.length - 1])
    if (a0 === 'rm') delete files[e.argv[e.argv.length - 1]]
    if (a0 === 'mv' && liveSet.mvs !== undefined && liveSet.mvs-- <= 0) return ok('', 1)
    if (a0 === 'mv') { files[e.argv[3]] = files[e.argv[2]] as string; delete files[e.argv[2]] }
    return ok('', a0 === 'git' || a0 === 'realpath' || a0 === 'readlink' ? 1 : 0)
  })
  on('fs.read', (_, e: any) => { if (e.path in files) return { value: files[e.path] } as any; throw new Error('ENOENT') })
  on('fs.exists', (_, e: any) => ({ value: e.path in files }) as any)
  on('fs.write', (_, e: any) => { if (e.path === liveSet.failWrite) throw new Error('disk full'); files[e.path] = e.content ?? e.text; return { value: undefined } as any })
  on('fs.stat', (_, e: any) => { if (e.path in links) return { value: links[e.path] } as any; throw new Error('ENOENT') })
  mock.clock(on, { now: 0 })
  return files
}
const props = { placement: 'dock', bodyColumns: 100, scroll: { bodyRows: 40 } } as any
const mount = ($: Parameters<TestBody>[0]) => $.ui.mount({ plugin: 'chamberlain', surface: 'terminal', component: 'Pane', props, requestId: 'chamberlain' })

// Stands in for margin's rail: the press comes from another plugin's Button.
const rail = { name: 'margin', register: (on => {
  on('ui.render', { component: 'Pane', requestId: 'margin' }, ($, e) => {
    const { Button } = $.ui.resolve(e) as any
    return h(Button, { key: 'wide:Settings', label: 'Settings', onPress: () => {} }) as never
  })
}) as Register }
const mountRail = ($: Parameters<TestBody>[0]) => $.ui.mount({ plugin: 'margin', surface: 'terminal', component: 'Pane', props, requestId: 'margin' })

test('a press on the margin rail Settings button opens the pane docked', { plugins: [rail] }, async ($, on) => {
  host(on)
  const opened: unknown[] = []
  on('ui.open', (_, e: any) => (opened.push([e.id, e.placement, e.rows]), { value: { isPlaced: true } }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  await (await mountRail($)).press({ key: 'wide:Settings' })
  expect(opened).toEqual([['chamberlain', undefined, 24]])
})
test('a rail press re-reads a file changed since the last open', { plugins: [rail] }, async ($, on) => {
  const files = host(on)
  on('ui.open', () => ({ value: { isPlaced: true } }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  const layout = async () => ((await ui.find({ key: 'body' }))?.props as any).props.views['hud.layout'].value
  expect(await layout()).not.toBe('compact')
  files['/cfg/claudzilla.json'] = JSON.stringify({ hud: { layout: 'compact' } })
  await (await mountRail($)).press({ key: 'wide:Settings' })
  await ui.redraw()
  expect(await layout()).toBe('compact')
})
test('edits posted in one frame are both saved, in order', async ($, on) => {
  const files = host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.post({ edits: [{ seq: 1, path: 'folio.hideEditDiff', value: false }, { seq: 2, path: 'herald.names', value: 'off' }] })
  expect(JSON.parse(files['/cfg/claudzilla.json'] as string)).toEqual({ folio: { hideEditDiff: false }, herald: { names: 'off' } })
  await ui.post({ edits: [{ seq: 2, path: 'herald.names', value: 'task' }] })
  expect(JSON.parse(files['/cfg/claudzilla.json'] as string).herald.names).toBe('off')
})
test('a symlinked claudzilla.json takes the edit, and the link stays', async ($, on) => {
  const files = host(on, { CLAUDE_CONFIG_DIR: '/cfg' }, { '/cfg/claudzilla.json': { isLink: true, realPath: '/dotfiles/claudzilla.json' } })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.post({ edits: [{ seq: 1, path: 'folio.hideEditDiff', value: false }] })
  expect(JSON.parse(files['/dotfiles/claudzilla.json'] as string)).toEqual({ folio: { hideEditDiff: false } })
  expect(files['/cfg/claudzilla.json']).toBeUndefined()
})
test('a key in the Client reaches the file', async ($, on) => {
  const files = host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.key({ key: 'right' })
  expect(JSON.parse(files['/cfg/claudzilla.json'] as string)).toEqual({ hud: { layout: 'compact' } })
})
test('a refused edit is acknowledged, and a later good edit clears its notice', async ($, on) => {
  const files = host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  await ui.post({ edits: [{ seq: 1, path: 'hud.layout', value: 'bogus' }] })
  expect(await ui.find({ in: 'body', type: 'Text', text: /hud.layout cannot be set to/ })).toBeDefined()
  expect(files['/cfg/claudzilla.json']).toBeUndefined()
  await ui.post({ edits: [{ seq: 1, path: 'hud.layout', value: 'bogus' }, { seq: 2, path: 'folio.hideEditDiff', value: false }] })
  expect(await ui.find({ in: 'body', type: 'Text', text: /cannot be set to/ })).toBeUndefined()
  expect(await ui.find({ in: 'body', type: 'Text', text: /saved to \/cfg\/claudzilla.json/ })).toBeDefined()
})
test('alt+s in the pane closes it after saving the unacked edits', async ($, on) => {
  const files = host(on)
  const closed: unknown[] = []
  on('ui.close', (_, e: any) => (closed.push(e.id), { value: undefined }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.key({ key: 'right' })
  await ui.key({ key: 's', meta: true })
  expect(closed).toEqual(['chamberlain'])
  expect(JSON.parse(files['/cfg/claudzilla.json'] as string)).toEqual({ hud: { layout: 'compact' } })
})
test('a title card shows only while the pointer is on the title name, as the last root child', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const root = async () => (await ui.find({ in: 'body', type: 'Box' })) as unknown as { props: Record<string, unknown>; children: { props?: Record<string, unknown> }[] }
  const card = async () => (await root()).children.at(-1)?.props?.position === 'absolute'
  const left = Number((await root()).props.marginLeft ?? 0)
  const y = (await root()).children.findIndex(c => c.props?.key === 't:HERALD')
  expect(await card()).toBe(false)
  await ui.pointer({ type: 'move', x: left + 1, y, in: 'body' })
  expect(await card()).toBe(true)
  await ui.pointer({ type: 'move', x: left + 1, y: y + 1, in: 'body' })
  expect(await card()).toBe(false)
  await ui.pointer({ type: 'move', x: left + 'HERALD'.length + 2, y, in: 'body' })
  expect(await card()).toBe(false)
})
test('a phrase list too long for its row draws its +N more', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 65, rows: 40 })
  for (let i = 0; i < 80 && !/^\s*debugedit file/.test((await ui.find({ in: 'body', type: 'Box', key: 'd:name' }))?.text ?? ''); i++) await ui.key({ key: 'down' })
  expect(await ui.find({ in: 'body', type: 'Text', text: /\+\d+ more$/ })).toBeDefined()
})

type Drawn = { key?: string; props: Record<string, any>; children?: unknown[] }
const textOf = (el: unknown): string => (typeof el === 'string' ? el : ((el as Drawn).children ?? []).map(textOf).join(''))
// Root children run header, rule, then one per list entry, so a child's index is its row.
async function listRows(ui: Awaited<ReturnType<typeof mount>>) {
  const root = (await ui.find({ in: 'body', type: 'Box' })) as unknown as Drawn
  const kids = (root.children ?? []) as Drawn[]
  const rows = kids.map((c, y) => ({ y, key: String(c.props?.key ?? ''), el: c })).filter(r => r.key.startsWith('r:'))
  return { left: Number(root.props.marginLeft ?? 0), rows, lit: rows.filter(r => r.el.props.backgroundColor !== undefined).map(r => r.key) }
}
test('only one row is lit: the pointer row on a move, the selected row after a key', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const before = await listRows(ui)
  const far = before.rows.at(-1)!
  expect(before.lit).toEqual(['r:hud.layout'])
  await ui.pointer({ type: 'move', x: before.left + 1, y: far.y, in: 'body' })
  expect((await listRows(ui)).lit).toEqual([far.key])
  await ui.key({ key: 'down' })
  const after = await listRows(ui)
  expect(after.lit).toHaveLength(1)
  expect(after.lit[0]).not.toBe(far.key)
  await ui.pointer({ type: 'leave', x: 0, y: 0, in: 'body' })
  expect((await listRows(ui)).lit).toEqual(after.lit)
})
test('a row name takes the terminal colour, not the theme text colour', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const names = (await listRows(ui)).rows.find(r => r.key === 'r:herald.names')!
  // A Text with no style is drawn as its bare string.
  const name = ((names.el.children ?? []) as Drawn[]).find(k => textOf(k) === 'names')!
  expect(name.props?.color).toBeUndefined()
})
test('the pointer on a choice lights it claude and bold', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const { left, rows } = await listRows(ui)
  const names = rows.find(r => r.key === 'r:herald.names')!
  const kids = (names.el.children ?? []) as Drawn[]
  const at = kids.findIndex(k => textOf(k) === 'off')
  const x = left + kids.slice(0, at).reduce((n, k) => n + textOf(k).length, 0)
  await ui.pointer({ type: 'move', x, y: names.y, in: 'body' })
  const off = (((await listRows(ui)).rows.find(r => r.key === 'r:herald.names')!.el.children ?? []) as Drawn[])[at]!
  expect([off.props.color, off.props.bold]).toEqual(['claude', true])
})
test('the lit row stays after the pointer leaves, and the next key starts from it', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const { left, rows } = await listRows(ui)
  const [mid, next] = [rows[3]!, rows[4]!]
  await ui.pointer({ type: 'move', x: left + 1, y: mid.y, in: 'body' })
  await ui.pointer({ type: 'leave', x: 0, y: 0, in: 'body' })
  expect((await listRows(ui)).lit).toEqual([mid.key])
  await ui.key({ key: 'down' })
  expect((await listRows(ui)).lit).toEqual([next.key])
})
test('a hovered row looks plain until the pointer is on its value, which then looks selected and steps on a click', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  await ui.key({ key: 'down' })
  const { left, rows, lit: [arrow] } = await listRows(ui)
  const usage = rows.find(r => r.key === 'r:herald.usage')!
  const kids = (key: string) => listRows(ui).then(l => (l.rows.find(r => r.key === key)!.el.children ?? []) as Drawn[])
  await ui.pointer({ type: 'move', x: left + 1, y: usage.y, in: 'body' })
  expect((await kids(usage.key)).map(k => textOf(k).trim())).toContain('10')
  expect((await kids(usage.key)).some(k => k.props?.color === 'claude')).toBe(false)
  expect((await kids(arrow!)).some(k => k.props?.color === 'claude')).toBe(false)
  const at = (await kids(usage.key)).findIndex(k => textOf(k).trim() === '10')
  const x = left + (await kids(usage.key)).slice(0, at).reduce((n, k) => n + textOf(k).length, 0)
  await ui.pointer({ type: 'move', x, y: usage.y, in: 'body' })
  expect((await kids(usage.key)).find(k => textOf(k) === '‹ 10 ›')?.props.color).toBe('claude')
  await ui.pointer({ type: 'down', x, y: usage.y, button: 'left', in: 'body' })
  expect((await kids(usage.key)).map(textOf)).toContain('‹ 11 ›')
})
test('the footer sits on the last row: the root fills the pane and a spacer takes what the detail leaves', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const root = (await ui.find({ in: 'body', type: 'Box' })) as unknown as Drawn
  const kids = (root.children ?? []) as Drawn[]
  expect(root.props.height).toBe(40)
  expect(kids.at(-2)?.props.flexGrow).toBe(1)
})
test('the wheel scrolls the list and leaves the selection where it is', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const name = async () => (await ui.find({ in: 'body', type: 'Box', key: 'd:name' }))?.text
  const before = await listRows(ui)
  const picked = await name()
  const probe = before.rows.find(r => r.y >= 6)!
  // Over the footer, not a list row, so nothing lights.
  await $.ui.scroll({ component: 'Pane', requestId: 'chamberlain', offset: 0, by: 3, bodyRows: 40, contentRows: 40, origin: { kind: 'person' }, pointer: { column: 0, row: 39 } } as any)
  await ui.redraw()
  expect((await listRows(ui)).rows.find(r => r.key === probe.key)?.y).toBe(probe.y - 3)
  expect(await name()).toBe(picked)
})
test('a click with no move before it lights and selects the clicked row', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const { left, rows } = await listRows(ui)
  const [a, b] = [rows[2]!, rows[5]!]
  await ui.pointer({ type: 'move', x: left + 1, y: a.y, in: 'body' })
  await ui.pointer({ type: 'down', x: left + 1, y: b.y, button: 'left', in: 'body' })
  expect((await listRows(ui)).lit).toEqual([b.key])
  expect((await ui.find({ in: 'body', type: 'Box', key: 'd:name' }))?.text).toContain(b.key.slice(b.key.lastIndexOf('.') + 1))
})
test('the rule above the detail is plain, with no drag handle', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  expect(await ui.find({ in: 'body', type: 'Text', text: /⇕/ })).toBeUndefined()
})
test('on a short pane the detail is cut to fit, ending in …', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'chamberlain', surface: 'terminal', component: 'Pane', props: { ...props, scroll: { bodyRows: 10 } }, requestId: 'chamberlain' })
  await ui.resize({ columns: 100, rows: 10 })
  const kids = ((await ui.find({ in: 'body', type: 'Box' })) as unknown as Drawn).children as Drawn[]
  const list = kids.filter(k => /^(r:|t:|u|p)/.test(String(k.props?.key ?? ''))).length
  const detail = kids.slice(2 + list + 1, kids.findIndex(k => k.props?.flexGrow === 1))
  expect(2 + list + 1 + detail.length + 1).toBeLessThanOrEqual(10)
  expect(textOf(detail.at(-1)).trim()).toBe('…')
})
// The detail rows: what the root draws between the rule under the list and the spacer.
async function detailOf(ui: Awaited<ReturnType<typeof mount>>) {
  const kids = ((await ui.find({ in: 'body', type: 'Box' })) as unknown as Drawn).children as Drawn[]
  const list = kids.filter(k => /^(r:|t:|u|p)/.test(String(k.props?.key ?? ''))).length
  return { list, rows: kids.slice(2 + list + 1, kids.findIndex(k => k.props?.flexGrow === 1)).map(textOf) }
}
test('the detail starts flush with the section titles, with a blank row after the name and after the description', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const { rows } = await detailOf(ui)
  expect(rows[0]!.startsWith('layout')).toBe(true)
  expect(rows[1]).toBe('')
  const info = rows.findIndex(t => t.startsWith('default'))
  expect(rows[info - 1]).toBe('')
  expect(rows[2]).not.toBe('')
})
test('on a full pane no row cuts its detail, even where descriptions wrap to 3 lines', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 40, rows: 40 })
  for (let i = 0; i < 60; i++) {
    const { list, rows } = await detailOf(ui)
    expect(rows.at(-1)?.trim()).not.toBe('…')
    expect(2 + list + 1 + rows.length + 1).toBeLessThanOrEqual(40)
    await ui.key({ key: 'down' })
  }
})
test('rows out of view show as ↑ N more in the header rule and ↓ N more in the detail rule', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const total = ((await ui.find({ key: 'body' }))?.props as any).props.rows.length as number
  const kids = async () => ((await ui.find({ in: 'body', type: 'Box' })) as unknown as Drawn).children as Drawn[]
  const count = (t: string) => Number(/(\d+) more/.exec(t)?.[1] ?? 0)
  // As margin's ruled cue: the rule runs the pane's width, the arrow bold in the border colour.
  const arrow = (row: Drawn) => ((row.children ?? []) as Drawn[]).find(c => /^[↑↓]$/.test(textOf(c)))?.props
  const { list } = await detailOf(ui)
  let k = await kids()
  const [head, foot] = [() => k[1]!, () => k[2 + list]!]
  expect(textOf(head())).toMatch(/^─+$/)
  expect(textOf(foot())).toMatch(/^─+ ↓ \d+ more ─+$/)
  expect(textOf(foot())).toHaveLength(98)
  expect([arrow(foot())?.bold, arrow(foot())?.color]).toEqual([true, 'promptBorder'])
  expect(count(textOf(foot())) + (await listRows(ui)).rows.length).toBe(total)
  expect(textOf(k.at(-1)!)).not.toMatch(/more/)
  await $.ui.scroll({ component: 'Pane', requestId: 'chamberlain', offset: 0, by: 6, bodyRows: 40, contentRows: 40, origin: { kind: 'person' }, pointer: { column: 0, row: 6 } } as any)
  await ui.redraw()
  k = await kids()
  expect(textOf(head())).toMatch(/^─+ ↑ \d+ more ─+$/)
  expect(textOf(head())).toHaveLength(98)
  expect([arrow(head())?.bold, arrow(head())?.color]).toEqual([true, 'promptBorder'])
  expect(count(textOf(head())) + (await listRows(ui)).rows.length + count(textOf(foot()))).toBe(total)
})
test('a key keeps the selected row in view', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  for (const key of [...Array(45).fill('down'), ...Array(45).fill('up')]) {
    await ui.key({ key })
    expect((await listRows(ui)).lit).toHaveLength(1)
  }
})
test('the detail follows the lit row: the pointer row on a move, the selected row after a key', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const name = async () => (await ui.find({ in: 'body', type: 'Box', key: 'd:name' }))?.text ?? ''
  const nameOf = (key: string) => key.slice(key.lastIndexOf('.') + 1)
  const { left, rows } = await listRows(ui)
  const far = rows.at(-1)!
  await ui.pointer({ type: 'move', x: left + 1, y: far.y, in: 'body' })
  expect(await name()).toContain(nameOf(far.key))
  await ui.pointer({ type: 'leave', x: 0, y: 0, in: 'body' })
  expect(await name()).toContain(nameOf(far.key))
  await ui.key({ key: 'down' })
  expect(await name()).toContain(nameOf((await listRows(ui)).lit[0]!))
})
test('a wheel tick lights the row it brings under a still pointer, and the detail follows', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const { left, rows } = await listRows(ui)
  const probe = rows.find(r => r.y >= 9)!
  await $.ui.scroll({ component: 'Pane', requestId: 'chamberlain', offset: 0, by: 3, bodyRows: 40, contentRows: 40, origin: { kind: 'person' }, pointer: { column: left + 1, row: probe.y - 3 } } as any)
  await ui.redraw()
  expect((await listRows(ui)).lit).toEqual([probe.key])
  expect((await ui.find({ in: 'body', type: 'Box', key: 'd:name' }))?.text).toContain(probe.key.slice(probe.key.lastIndexOf('.') + 1))
})
test('the footer spreads its key hints across the pane', async ($, on) => {
  host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const kids = ((await ui.find({ in: 'body', type: 'Box' })) as unknown as Drawn).children as Drawn[]
  const foot = kids[kids.findIndex(k => k.props?.flexGrow === 1) + 1]!
  expect(foot.props.justifyContent).toBe('space-between')
  expect(((foot.children ?? []) as Drawn[]).map(textOf)).toEqual(['↑↓ move', '←→ change', '⏎ toggle', 'esc close'])
})
test('a /clear clears the next-session notice for an experiment, not for a plugin setting', async ($, on) => {
  host(on)
  on('session.end', (_, e: any) => ({ sessionId: e.sessionId }))
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  const notice = () => ui.find({ in: 'body', type: 'Text', text: /applies next session/ })
  await ui.post({ edits: [{ seq: 1, path: 'experimental.steward', value: false }] })
  expect(await notice()).toBeDefined()
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  await ui.redraw()
  expect(await notice()).toBeUndefined()
  await ui.post({ edits: [{ seq: 2, path: 'folio.hideEditDiff', value: false }] })
  await $.session.end({ reason: 'clear', sessionId: 's2', resume: { id: 's2' } })
  await ui.redraw()
  expect(await notice()).toBeDefined()
})
// The writes line is the detail's only link; its text starts with the href.
const writes = async (ui: Awaited<ReturnType<typeof mount>>) => (await ui.find({ in: 'body', type: 'Link' }))?.text?.replace(/^file:\/\/\S*#L\d+/, '')
test('the writes line and the saved note name the real config folder, home as ~', async ($, on) => {
  host(on, { CLAUDE_CONFIG_DIR: '/home/u/.claude-openrouter', HOME: '/home/u' })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  expect(await writes(ui)).toBe('~/.claude-openrouter/claudzilla.json')
  expect(await ui.find({ in: 'body', type: 'Text', text: 'Read only from ~/.claude-openrouter/claudzilla.json.' })).toBeDefined()
  await ui.key({ key: 'right' })
  expect(await ui.find({ in: 'body', type: 'Text', text: /saved to ~\/\.claude-openrouter\/claudzilla\.json/ })).toBeDefined()
})
test('a folder outside home shows as an absolute path, and no folder var means ~/.claude', async ($, on) => {
  host(on, { CLAUDE_CONFIG_DIR: '/etc/cz', HOME: '/home/u' })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  expect(await writes(ui)).toBe('/etc/cz/claudzilla.json')
})
test('with no CLAUDE_CONFIG_DIR the writes line says ~/.claude', async ($, on) => {
  host(on, { HOME: '/home/u' })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  expect(await writes(ui)).toBe('~/.claude/claudzilla.json')
})

// Calls `$.chamberlain.open` the way primer does: from another plugin's hook. The pressed key is the path; `plain` is none.
const caller = { name: 'caller', register: (on => {
  on('ui.render', { component: 'Pane', requestId: 'caller' }, ($, e) => {
    const { Box, Button } = $.ui.resolve(e) as any
    return h(Box, {}, h(Button, { key: 'plain', label: 'plain', onPress: () => {} }), h(Button, { key: 'experimental.chancery', label: 'row', onPress: () => {} })) as never
  })
  on('ui.press', { requestId: 'caller' }, async ($, e: any) => {
    await ($ as any).chamberlain.open(e.element === 'plain' ? undefined : e.element)
    return { element: e.element }
  })
}) as Register }
const openPane = async ($: Parameters<TestBody>[0], path?: string) =>
  (await $.ui.mount({ plugin: 'caller', surface: 'terminal', component: 'Pane', props, requestId: 'caller' })).press({ key: path ?? 'plain' })
const placed = () => ({ value: { isPlaced: true } }) as any
test('a focus request selects its row once, and a later key still moves it', { plugins: [caller] }, async ($, on) => {
  host(on)
  on('ui.open', () => placed())
  on('ui.panes', () => ({ value: [{ id: 'chamberlain', isPlaced: true, isShown: true }] }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  await openPane($, 'experimental.chancery')
  await ui.redraw()
  expect((await listRows(ui)).lit).toEqual(['r:experimental.chancery'])
  await ui.key({ key: 'down' })
  await ui.redraw()
  await ui.redraw()
  expect((await listRows(ui)).lit).toEqual(['r:experimental.steward'])
})
test('an open on a placed pane calls ui.open again and re-reads the files', { plugins: [caller] }, async ($, on) => {
  const files = host(on)
  let opens = 0
  on('ui.open', () => (opens++, placed()))
  on('ui.panes', () => ({ value: [{ id: 'chamberlain', isPlaced: true, isShown: true }] }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  files['/cfg/claudzilla.json'] = JSON.stringify({ hud: { layout: 'compact' } })
  await openPane($)
  await ui.redraw()
  expect(opens).toBe(1)
  expect(((await ui.find({ key: 'body' }))?.props as any).props.views['hud.layout'].value).toBe('compact')
})
test('a placed pane behind another tab says so, and still selects the row', { plugins: [caller] }, async ($, on) => {
  host(on)
  const toasts: unknown[] = []
  on('ui.toast', (_, e: any) => (toasts.push(e.text ?? e.message), { value: undefined }) as any)
  on('ui.open', () => placed())
  on('ui.panes', () => ({ value: [{ id: 'chamberlain', isPlaced: true, isShown: false }] }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  await openPane($, 'experimental.chancery')
  await ui.redraw()
  expect(toasts).toEqual(['Settings is open: click its tab above.'])
  expect((await listRows(ui)).lit).toEqual(['r:experimental.chancery'])
})
test('a plain reopen after a focus request starts on the first row', { plugins: [caller, rail] }, async ($, on) => {
  host(on)
  on('ui.open', () => placed())
  on('ui.close', () => ({ value: undefined }) as any)
  on('ui.panes', () => ({ value: [{ id: 'chamberlain', isPlaced: true, isShown: true }] }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await ui.resize({ columns: 100, rows: 40 })
  await openPane($, 'experimental.chancery')
  await ui.redraw()
  await ui.post({ close: true })
  await ui.unmount()
  await (await mountRail($)).press({ key: 'wide:Settings' })
  const fresh = await mount($)
  await fresh.resize({ columns: 100, rows: 40 })
  expect((await listRows(fresh)).lit).toEqual(['r:hud.layout'])
})

const OVR = '/cfg/settings.overrides.json'
const bodyProps = async (ui: Awaited<ReturnType<typeof mount>>) => ((await ui.find({ key: 'body' }))?.props as any).props
const setSuggestion = async (ui: Awaited<ReturnType<typeof mount>>, value: string, seq = 1) => ui.post({ edits: [{ seq, path: 'ballot.suggestion', value }] })

test('both writes the override as true, saves the row, and sets the /config row', async ($, on) => {
  const files = host(on)
  files[OVR] = JSON.stringify({ theme: 'dark' })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'both')
  expect(JSON.parse(files[OVR] as string)).toEqual({ theme: 'dark', promptSuggestionEnabled: true })
  expect(JSON.parse(files['/cfg/claudzilla.json'] as string)).toEqual({ ballot: { suggestion: 'both' } })
  expect(liveSet.calls).toEqual([['promptSuggestionEnabled', true]])
  expect((await bodyProps(ui)).views['ballot.suggestion'].later).toBeFalsy()
})
test('ballot removes the override key', async ($, on) => {
  const files = host(on)
  files[OVR] = JSON.stringify({ theme: 'dark', promptSuggestionEnabled: true })
  files['/cfg/claudzilla.json'] = JSON.stringify({ ballot: { suggestion: 'both' } })
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'ballot')
  expect(JSON.parse(files[OVR] as string)).toEqual({ theme: 'dark' })
  expect(JSON.parse(files['/cfg/claudzilla.json'] as string).ballot?.suggestion).toBeUndefined()
  expect(liveSet.calls).toEqual([['promptSuggestionEnabled', false]])
})
test('an unset row shows both while Claude Code suggestions are on, and ballot then turns them off', async ($, on) => {
  const files = host(on)
  files[OVR] = JSON.stringify({ promptSuggestionEnabled: true })
  // Claude Code leaves the key out at its default, true.
  on('settings.read', () => ({ value: liveSet.calls.length ? { promptSuggestionEnabled: false } : {} }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  expect((await bodyProps(ui)).views['ballot.suggestion']).toMatchObject({ value: 'both', start: 'both' })
  await setSuggestion(ui, 'ballot')
  expect(JSON.parse(files[OVR] as string)).toEqual({})
  expect((await bodyProps(ui)).views['ballot.suggestion'].value).toBe('ballot')
})
test('an unset row shows ballot while Claude Code suggestions are off', async ($, on) => {
  host(on)
  on('settings.read', () => ({ value: { promptSuggestionEnabled: false } }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  expect((await bodyProps(await mount($))).views['ballot.suggestion'].value).toBe('ballot')
})
test('a pick of ballot stays shown when the live flip is refused', async ($, on) => {
  const files = host(on)
  files['/cfg/claudzilla.json'] = JSON.stringify({ ballot: { suggestion: 'both' } })
  on('settings.read', () => ({ value: { promptSuggestionEnabled: true } }) as any)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  liveSet.reply = { deny: 'locked' }
  await setSuggestion(ui, 'ballot')
  expect((await bodyProps(ui)).views['ballot.suggestion']).toMatchObject({ value: 'ballot', later: true })
})
test('ballot with no overrides file writes no overrides file', async ($, on) => {
  const files = host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'ballot')
  expect(files[OVR]).toBeUndefined()
})
test('broken overrides file', async ($, on) => {
  const files = host(on)
  files[OVR] = '{ nope'
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'both')
  expect(files[OVR]).toBe('{ nope')
  expect(files['/cfg/claudzilla.json']).toBeUndefined()
  expect(liveSet.calls).toEqual([])
  expect((await bodyProps(ui)).refused).toMatch(/settings.overrides.json is not valid JSON/)
})
test('failed row save restores overrides', async ($, on) => {
  const files = host(on)
  files['/cfg/claudzilla.json'] = '{'
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'both')
  expect(files[OVR]).toBeUndefined()
  expect(files['/cfg/claudzilla.json']).toBe('{')
  expect(liveSet.calls).toEqual([])
  files[OVR] = '{"theme": "dark"}'
  await setSuggestion(ui, 'both', 2)
  expect(files[OVR]).toBe('{"theme": "dark"}')
})
test('ballot with no overrides file and a refused row save runs no rm', async ($, on) => {
  const files = host(on)
  files['/cfg/claudzilla.json'] = '{'
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'ballot')
  expect((await bodyProps(ui)).refused).toBeTruthy()
  expect(liveSet.rms).toEqual([])
})
test('refused live flip', async ($, on) => {
  const files = host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  liveSet.reply = { deny: 'locked' }
  await setSuggestion(ui, 'both')
  expect(JSON.parse(files[OVR] as string)).toEqual({ promptSuggestionEnabled: true })
  expect((await bodyProps(ui)).views['ballot.suggestion'].later).toBe(true)
  expect((await bodyProps(ui)).views['hud.layout'].later).toBeFalsy()
})
test('overrides write throws', async ($, on) => {
  const files = host(on)
  liveSet.failWrite = '/cfg/.settings.overrides.json.claudzilla'
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'both')
  expect(files['/cfg/claudzilla.json']).toBeUndefined()
  expect((await bodyProps(ui)).refused).toMatch(/^Could not write \/cfg\/settings\.overrides\.json: /)
})
test('config.set rejects', async ($, on) => {
  const files = host(on)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  liveSet.reject = true
  await setSuggestion(ui, 'both')
  expect(JSON.parse(files[OVR] as string)).toEqual({ promptSuggestionEnabled: true })
  expect(JSON.parse(files['/cfg/claudzilla.json'] as string)).toEqual({ ballot: { suggestion: 'both' } })
  expect((await bodyProps(ui)).views['ballot.suggestion'].later).toBe(true)
})
test('row save fails and the restore fails', async ($, on) => {
  const files = host(on)
  files[OVR] = '{"theme": "dark"}'
  files['/cfg/claudzilla.json'] = '{'
  liveSet.mvs = 1
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  const ui = await mount($)
  await setSuggestion(ui, 'both')
  expect((await bodyProps(ui)).refused).toMatch(/settings\.overrides\.json could not be put back/)
})
