// Vigil: warns Claude when a fact in its context may be stale. Loaded by rules-guard only when experimental.vigil is on.
import { mkdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HOUR_MS = 3600000;
export const AGE_LIMIT_MS = HOUR_MS;
const LOCK_WAIT_MS = 500, LOCK_STALE_MS = 5000, STEP_MS = 10;
let deps = {};

export function init(d) { deps = d; }

const file = (dir, sid) => join(dir, `vigil-${String(sid).replace(/[^\w-]/g, "")}.json`);

export function read(dir, sid) {
  try { return JSON.parse(readFileSync(file(dir, sid), "utf8")); } catch { return {}; }
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// State is per session, shared by the main chat and its subagents, so writes lock.
export function update(dir, sid, fn) {
  const path = file(dir, sid), lock = `${path.slice(0, -5)}.lock`;
  const start = Date.now();
  for (;;) {
    try { mkdirSync(lock); break; } catch (e) {
      if (e.code !== "EEXIST") return false;
      try { if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmdirSync(lock); } catch { /* released meanwhile */ }
      const left = LOCK_WAIT_MS - (Date.now() - start);
      if (left <= 0) return false;
      sleep(Math.min(STEP_MS, left));
    }
  }
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(fn(read(dir, sid))), { mode: 0o600 });
    renameSync(tmp, path);
    return true;
  } catch { rmSync(tmp, { force: true }); return false; }
  finally { try { rmdirSync(lock); } catch { /* already gone */ } }
}

export function vigilPrompt(d, { reply, machine, dir }) {
  if (machine) return [];
  // Esc skips the Stop hook, so the last reply's time counts too.
  const { stopMs } = read(dir, d.session_id), replyMs = Date.parse(reply?.timestamp);
  const last = Math.max(stopMs || 0, replyMs || 0), gap = Date.now() - last;
  return last && gap >= AGE_LIMIT_MS ? [`Gap: ${Math.floor(gap / HOUR_MS)}h since your last reply.`] : [];
}
export function vigilPreTool(d, dir) { return { notes: [] }; }
export function vigilPostTool(d, dir) {}
export function vigilStop(d, dir) { update(dir, d.session_id, (s) => ({ ...s, stopMs: Date.now() })); }
