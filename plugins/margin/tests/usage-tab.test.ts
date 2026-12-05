import { expect, test } from 'claude-code/testing'
import { read } from 'claude-code'
import { USAGE, applyPalette } from '../hooks/kit'
import { mergePalette } from '../hooks/palette'
import { pickUsage, usage } from '../hooks/tab-usage'

test('applyPalette fills the USAGE holder from the user palette', () => {
  applyPalette(mergePalette({ hud: { model: '#123456' }, margin: { usage: { skills: '#654321' } } }).palette)
  expect([USAGE.model, USAGE.skills]).toEqual(['#123456', '#654321'])
})
// The test body's `$` has no `state` (read/update would throw), and the harness exposes no store: a minimal `$.state`
// stands in. `read` and `update` run for real on it, so the atom default fills the unset value as in the engine.
test('pickUsage writes the change into the store', async () => {
  const held = new Map<string, unknown>()
  const $ = {
    state: {
      get: async (a: { key: string }) => ({ value: held.get(a.key), version: 1 }),
      set: async (a: { key: string }, value: unknown) => (held.set(a.key, value), { isSet: true, version: 2 }),
    },
  } as any
  await pickUsage($, { span: 'week', split: 'agent' })
  expect(await read($, usage)).toEqual({ at: 0, span: 'week', split: 'agent', failed: false })
})
