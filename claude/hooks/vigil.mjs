// Vigil: warns Claude when a fact in its context may be stale. Loaded by rules-guard only when experimental.vigil is on.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, resolve } from "node:path";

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

const ABSENT = "absent", TAIL_BYTES = 65536;
const text = (p) => { try { return readFileSync(p, "utf8").trim(); } catch { return null; } };
const stamp = (p, opts = {}) => { try { const s = statSync(p, { bigint: true }); return `${s.mtimeNs}${opts.size ? `:${s.size}` : ""}`; } catch { return ABSENT; } };
const abs = (base, p) => (isAbsolute(p) ? p : resolve(base, p));

export function repoOf(dir) {
  try {
    for (let top = resolve(dir); ; top = dirname(top)) {
      const g = join(top, ".git");
      let gitdir = null;
      try {
        const st = statSync(g);
        if (st.isDirectory()) gitdir = g;
        else { const m = /^gitdir:\s*(.+)$/m.exec(text(g) ?? ""); if (m) gitdir = abs(top, m[1].trim()); }
      } catch { /* no .git here */ }
      if (gitdir) {
        const cd = text(join(gitdir, "commondir")), common = cd ? abs(gitdir, cd) : gitdir;
        return { top, gitdir, common, reftable: existsSync(join(common, "reftable")) };
      }
      if (dirname(top) === top) return null;
    }
  } catch { return null; }
}

export const memoryDir = (transcript) => (transcript ? join(dirname(transcript), "memory") : "");

// Loose refs under <common>/<prefix> plus packed-refs lines; loose wins.
function refs(common, prefix, packed) {
  const out = {};
  for (const [name, sha] of packed) if (name.startsWith(prefix)) out[name.slice(prefix.length)] = sha;
  const walk = (rel) => {
    let ents; try { ents = readdirSync(join(common, prefix, rel), { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else { const v = text(join(common, prefix, r)); if (v && !v.startsWith("ref:")) out[r] = v; }
    }
  };
  walk("");
  return out;
}

const packedRefs = (common) => (text(join(common, "packed-refs")) ?? "").split("\n")
  .filter((l) => l && !/^[#^]/.test(l)).map((l) => l.split(" ").reverse());

function headOf(r, packed) {
  const h = text(join(r.gitdir, "HEAD"));
  if (h === null) return ABSENT;
  const m = /^ref:\s*(.+)$/.exec(h);
  if (!m) return `detached|${h}`;
  const ref = m[1].trim(), loose = text(join(r.common, ref));
  const sha = loose ?? packed.find(([n]) => n === ref)?.[1] ?? ABSENT;
  return `${ref.replace(/^refs\/heads\//, "")}|${sha}`;
}

function engineOf(transcript) {
  let fd;
  try {
    fd = openSync(transcript, "r");
    const size = statSync(transcript).size, n = Math.min(size, TAIL_BYTES), buf = Buffer.alloc(n);
    readSync(fd, buf, 0, n, size - n);
    const rows = buf.toString("utf8").split("\n");
    for (let i = rows.length - 1; i >= 0; i--) {
      const m = /"version":"([^"]+)"/.exec(rows[i]);
      if (m) return m[1];
    }
  } catch { /* unreadable transcript */ } finally { if (fd !== undefined) try { closeSync(fd); } catch { /* ignore */ } }
  return ABSENT;
}

export function fingerprints(repos, { cfgDir, memDir, transcript } = {}) {
  const fp = {};
  const safe = (fn) => { try { fn(); } catch { /* one key family failing keeps the rest */ } };
  const seen = new Set();
  for (const r of repos ?? []) {
    if (!r || seen.has(r.top)) continue;
    seen.add(r.top);
    if (r.reftable) continue;
    safe(() => {
      const packed = packedRefs(r.common);
      fp[`head:${r.top}`] = headOf(r, packed);
      for (const [b, sha] of Object.entries(refs(r.common, "refs/heads/", packed))) fp[`ref:${r.top}:${b}`] = sha;
      for (const [b, sha] of Object.entries(refs(r.common, "refs/remotes/", packed))) fp[`remote:${r.top}:${b}`] = sha;
      fp[`fetch:${r.top}`] = `${stamp(join(r.common, "FETCH_HEAD"), { size: true })}|${stamp(join(r.gitdir, "FETCH_HEAD"), { size: true })}`;
      fp[`worktrees:${r.top}`] = stamp(join(r.common, "worktrees"));
    });
  }
  safe(() => {
    if (!memDir) return;
    for (const f of readdirSync(memDir)) if (f.endsWith(".md")) fp[`memory:${f}`] = stamp(join(memDir, f), { size: true });
  });
  safe(() => {
    if (!cfgDir) return;
    for (const e of readdirSync(cfgDir, { withFileTypes: true })) {
      if (!e.isSymbolicLink()) continue;
      safe(() => {
        const real = realpathSync(join(cfgDir, e.name)), r = repoOf(real);
        if (r && !r.reftable) fp[`link:${e.name}`] = `${real}|${stamp(real)}|${headOf(r, packedRefs(r.common))}`;
      });
    }
    for (const f of ["claudzilla.json", "settings.json", "settings.overrides.json"]) fp[`config:${f}`] = stamp(join(cfgDir, f));
    fp["config:plugins"] = stamp(join(cfgDir, "plugins", "cache"));
    try { fp.creds = createHash("sha256").update(readFileSync(join(cfgDir, ".credentials.json"))).digest("hex"); } catch { fp.creds = ABSENT; }
  });
  fp.engine = transcript ? engineOf(transcript) : ABSENT;
  return fp;
}

const reposOf = (d, state) => [repoOf(d.cwd ?? process.cwd()), ...(state.repos ?? [])].filter(Boolean);

export function vigilPrompt(d, { reply, machine, dir }) {
  if (machine) return [];
  const now = Date.now(), cfgDir = deps.CONFIG_DIR, transcript = d.transcript_path, snap = read(dir, d.session_id).snap;
  // A first prompt can precede the transcript's versioned rows: engine's first sight is no change.
  const engine = snap && snap.engine?.v === ABSENT && transcript ? engineOf(transcript) : ABSENT;
  if (!snap || engine !== ABSENT) update(dir, d.session_id, (s) => {
    if (!s.snap) {
      const fp = fingerprints(reposOf(d, s), { cfgDir, memDir: memoryDir(transcript), transcript });
      return { ...s, snap: Object.fromEntries(Object.entries(fp).map(([k, v]) => [k, { v, seen: now }])) };
    }
    return s.snap.engine?.v === ABSENT ? { ...s, snap: { ...s.snap, engine: { v: engine, seen: now } } } : s;
  });
  // Esc skips the Stop hook, so the last reply's time counts too.
  const { stopMs } = read(dir, d.session_id), replyMs = Date.parse(reply?.timestamp);
  const last = Math.max(stopMs || 0, replyMs || 0), gap = Date.now() - last;
  return last && gap >= AGE_LIMIT_MS ? [`Gap: ${Math.floor(gap / HOUR_MS)}h since your last reply.`] : [];
}
export function vigilPreTool(d, dir) { return { notes: [] }; }
export function vigilPostTool(d, dir) {}
export function vigilStop(d, dir) { update(dir, d.session_id, (s) => ({ ...s, stopMs: Date.now() })); }
