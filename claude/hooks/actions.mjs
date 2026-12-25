// State-changing calls, one JSON line each, in a per-day file shared by all of one user's sessions.
import { appendFileSync, closeSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { mask } from "./trace.mjs";

const WINDOW = 1048576, LINE_MAX = 4096, KEEP_MS = 7 * 864e5;
export const day = (now) => new Date(now).toISOString().slice(0, 10);
const fileOf = (dir, d) => join(dir, `actions-${d}.jsonl`);
export const summaryOf = (cmd) => mask(String(cmd)).replace(/\s+/g, " ").trim().slice(0, 200);

export function append(dir, rec, now) {
  try {
    const entry = { t: now, ...rec };
    let line = `${JSON.stringify(entry)}\n`;
    if (Buffer.byteLength(line) >= LINE_MAX) line = `${JSON.stringify({ ...entry, summary: undefined })}\n`;
    if (Buffer.byteLength(line) < LINE_MAX) appendFileSync(fileOf(dir, day(now)), line, { mode: 0o600 });
  } catch { /* the log never breaks a tool call */ }
}

export function sessionName(configDir, sid) {
  const dir = join(configDir, "sessions");
  try {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".json")) continue;
      try { const j = JSON.parse(readFileSync(join(dir, f), "utf8")); if (j.sessionId === sid && typeof j.name === "string" && j.name) return j.name; } catch { /* unreadable session file */ }
    }
  } catch { /* no sessions folder */ }
  return "";
}

export function startCursor(dir, now) {
  const d = day(now);
  try { return { day: d, pos: statSync(fileOf(dir, d)).size }; } catch { return { day: d, pos: 0 }; }
}

// Records on the complete lines after byte `from`, in the last WINDOW bytes; `end` is the byte after the last one.
function tail(path, from) {
  let fd;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size, start = Math.max(from, size - WINDOW);
    // A cut window starts one byte early, so a line that begins right at the cut survives.
    const base = start > from ? start - 1 : from, buf = Buffer.alloc(Math.max(size - base, 0));
    const got = buf.subarray(0, readSync(fd, buf, 0, buf.length, base));
    const last = got.lastIndexOf(10) + 1;
    if (!last) return { recs: [], end: from };
    const recs = got.subarray(start > from ? got.indexOf(10) + 1 : 0, last).toString("utf8").split("\n").flatMap((l) => {
      try { const r = JSON.parse(l); return r && typeof r === "object" ? [r] : []; } catch { return []; }
    });
    return { recs, end: base + last };
  } catch { return { recs: [], end: from }; }
  finally { if (fd !== undefined) closeSync(fd); }
}

export function readNew(dir, cur, sid, now) {
  const today = day(now), same = cur.day === today;
  const rest = days(dir).filter((d) => d >= cur.day && d < today).flatMap((d) => tail(fileOf(dir, d), d === cur.day ? cur.pos : 0).recs);
  const { recs, end } = tail(fileOf(dir, today), same ? cur.pos : 0);
  return { recs: [...rest, ...recs].filter((r) => r.sid !== sid), cur: { day: today, pos: end } };
}

const days = (dir) => { try { return readdirSync(dir).flatMap((n) => /^actions-(\d{4}-\d\d-\d\d)\.jsonl$/.exec(n)?.[1] ?? []).sort(); } catch { return []; } };

export function findLines(dir, sinceMs, now) {
  const first = day(sinceMs), last = day(now);
  return days(dir).filter((d) => d >= first && d <= last).flatMap((d) => tail(fileOf(dir, d), 0).recs).filter((r) => r.t >= sinceMs);
}

export function prune(dir, now) {
  const oldest = day(now - KEEP_MS);
  for (const d of days(dir)) if (d < oldest) try { unlinkSync(fileOf(dir, d)); } catch { /* another session pruned it */ }
}
