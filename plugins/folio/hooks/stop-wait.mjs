// Stop hook: holds the turn line up to 1 s while folio still places the last reply's rows.
// A command hook, because the Team and Enterprise guard cc-plugin-sec-default skips folio's own classic.Stop.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { drawnHash } from './drawn-hash.mjs'

let input = {}
try { input = JSON.parse(readFileSync(0, 'utf8')) } catch {}
const sid = String(input.session_id ?? '').replace(/[^\w-]/g, '')
const want = drawnHash(String(input.last_assistant_message ?? '').trim())
// The private dir folio and rules-guard.mjs write to; folio checks its owner and mode.
const file = join(process.env.TMPDIR || '/tmp', `claudzilla-rules-${process.getuid?.() ?? ''}`, `placing-${sid}`)
const end = Date.now() + 1000
while (sid && Date.now() < end) {
  let line
  try { line = readFileSync(file, 'utf8') } catch { break } // folio drew no live chat in this session
  const [busy, ...shown] = line.split(' ')
  if (busy === '0' && shown.includes(want)) break
  await new Promise(done => setTimeout(done, 20))
}
