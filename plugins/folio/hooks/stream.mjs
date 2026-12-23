// MessageDisplay hook: shows a streaming reply with the finished look's lines and spacing. Screen only; the saved reply stays raw.
// A command hook, because the Team and Enterprise guard cc-plugin-sec-default skips folio's own classic.MessageDisplay.
import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { format } from './stream-format.mjs'

const isId = v => typeof v === 'string' && /^[\w-]+$/.test(v)
const read = file => { try { return readFileSync(file, 'utf8') } catch { return '' } }
const load = file => { try { return JSON.parse(readFileSync(file, 'utf8')) ?? {} } catch { return {} } }
const WAIT_MS = 1000
// Claude Code runs up to 3 batches at once, so wait until the batch before `index` has saved. `off` keeps the rest of a reply raw.
const previous = async (file, index) => {
  for (const end = Date.now() + WAIT_MS; Date.now() < end; await setTimeout(5)) {
    const saved = load(file)
    if (saved.off || saved.next === index) return saved
  }
  return { off: true }
}

// Any failure prints nothing, so the raw batch shows.
try {
  const { session_id: sid, message_id: id, index, delta, final } = JSON.parse(readFileSync(0, 'utf8'))
  const uid = process.getuid?.() ?? ''
  const dir = join(process.env.TMPDIR || '/tmp', `claudzilla-rules-${uid}`)
  try { mkdirSync(dir, { mode: 0o700 }) } catch {}
  // Private dir, as in rules-guard.mjs: tmp is shared, so a planted symlink or open dir would get our writes.
  const st = lstatSync(dir)
  if (isId(id) && typeof delta === 'string' && st.isDirectory() && st.uid === uid && !(st.mode & 0o077)) {
    const [, cols, full] = (isId(sid) && read(join(dir, `cols-${sid}`)).match(/^(\d+)( full)?/)) || []
    const width = [cols, process.env.COLUMNS].map(Number).find(n => n > 20) ?? 80
    const file = join(dir, `stream-${id}`)
    const saved = index ? await previous(file, index) : {}
    const { text, state } = saved.off ? { text: delta, state: saved } : format(delta, saved, { width, full: !!full, final: final === true })
    if (final) rmSync(file, { force: true })
    else if (!load(file).off) writeFileSync(file, JSON.stringify({ ...state, next: index + 1 }), { mode: 0o600 })
    if (text !== delta) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'MessageDisplay', displayContent: text } }))
  }
} catch {}
