// Vigil: warns Claude when a fact in its context may be stale. Loaded by rules-guard only when experimental.vigil is on.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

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

// Every repo the snapshot knows, so a call from another directory never reads a snap repo as gone.
const reposOf = (d, state) => [repoOf(d.cwd ?? process.cwd()), ...(state.repos ?? []),
  ...Object.keys(state.snap ?? {}).filter((k) => k.startsWith("head:")).map((k) => repoOf(k.slice(5)))].filter(Boolean);

// A repo first seen now enters the snapshot silently, like the engine key.
function fillNewRepos(s, fp, now) {
  for (const top of Object.keys(fp).filter((k) => k.startsWith("head:")).map((k) => k.slice(5))) {
    if (s.snap[`head:${top}`]) continue;
    for (const k of Object.keys(fp)) {
      if ([`head:${top}`, `fetch:${top}`, `worktrees:${top}`].includes(k) || k.startsWith(`ref:${top}:`) || k.startsWith(`remote:${top}:`)) s.snap[k] ??= { v: fp[k], seen: now };
    }
  }
}

const NOTE_CAP = 5;
const hhmm = (ms) => { const t = new Date(ms); return `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`; };

// Current value of a read-record key; a gone file, peer, path or process is absent.
function readNow(key) {
  const [kind, ...rest] = key.split(":"), id = rest.join(":");
  if (kind === "file") return stamp(id, { size: true });
  if (kind === "tmp") return existsSync(id) ? "exists" : ABSENT;
  if (kind === "pid") { try { process.kill(+id, 0); return "alive"; } catch { return ABSENT; } }
  if (kind === "peer") {
    const dir = join(deps.CONFIG_DIR, "sessions");
    try {
      for (const f of readdirSync(dir)) {
        try { const j = JSON.parse(readFileSync(join(dir, f), "utf8")); if (j.name === id) return `${j.sessionId}|${j.cwd}`; } catch { /* unreadable session file */ }
      }
    } catch { /* no sessions folder */ }
    return ABSENT;
  }
  return null;
}

const branchName = (v) => (v.startsWith("detached|") ? null : v.split("|")[0]);

// Which keys differ from what Claude last saw, as note lines. The caller stores `noted`.
export function changes(s, fp, now, scope) {
  void scope;
  const snap = s.snap ?? {}, noted = { ...s.noted }, differ = new Map();
  for (const k of new Set([...Object.keys(fp), ...Object.keys(snap)])) {
    const cur = fp[k] ?? ABSENT, was = snap[k]?.v ?? ABSENT;
    if (cur !== was) differ.set(k, { cur, was, seen: snap[k]?.seen });
  }
  for (const r of s.reads ?? []) {
    if (r.v === undefined) continue;
    const cur = readNow(r.key);
    if (cur !== null && cur !== r.v) differ.set(r.key, { cur, was: r.v, seen: r.at });
  }
  for (const k of Object.keys(noted)) if (!differ.has(k)) delete noted[k];
  const fresh = [...differ].filter(([k, d]) => noted[k] !== d.cur);
  const lines = [], mem = [];
  const add = (seen, fact) => lines.push(`Changed since you last saw it at ${hhmm(seen ?? now)}: ${fact}.`);
  const firstSeen = Math.min(now, ...Object.values(snap).map((e) => e.seen).filter(Number.isFinite));
  for (const [k, d] of fresh) {
    const [kind, ...rest] = k.split(":"), id = rest.join(":");
    let fact = null;
    if (kind === "head") {
      const folder = basename(id), a = branchName(d.was), b = branchName(d.cur);
      fact = d.cur === ABSENT ? `${folder}: repo is gone` : d.was === ABSENT ? `${folder}: repo is back`
        : b === null ? `${folder}: branch is now detached`
        : a === null || a !== b ? `${folder}: branch changed from ${a ?? "detached"} to ${b}` : `${folder}: ${b} has new commits`;
    } else if (kind === "memory") { mem.push([id, d.seen]); noted[k] = d.cur; continue; }
    else if (kind === "link") fact = `link ${id} changed`;
    else if (kind === "config") fact = `${id} changed`;
    else if (k === "creds") fact = "the sign-in changed";
    else if (k === "engine") { if (d.was !== ABSENT && d.cur !== ABSENT) fact = `the engine version changed from ${d.was} to ${d.cur}`; }
    else if (kind === "file") fact = `${id} changed`;
    else if (kind === "peer") fact = `peer ${id} changed its session`;
    else if (kind === "tmp") fact = `${id} no longer exists`;
    else if (kind === "pid") fact = `process ${id} is gone`;
    noted[k] = d.cur;
    if (fact) add(d.seen ?? firstSeen, fact);
  }
  if (mem.length) lines.push(`Changed since you last saw it at ${hhmm(Math.min(...mem.map(([, t]) => t ?? firstSeen)))}: ${mem.length} memory file${mem.length > 1 ? "s" : ""} changed (${mem.map(([f]) => f).join(", ")}).`);
  const notes = lines.length > NOTE_CAP ? [...lines.slice(0, NOTE_CAP), `…and ${lines.length - NOTE_CAP} more`] : lines;
  return { notes, noted };
}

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
  if (Object.keys(read(dir, d.session_id).pending ?? {}).length) update(dir, d.session_id, (s) => {
    if (s.snap) acceptPending(s, fingerprints(reposOf(d, s), { cfgDir, memDir: memoryDir(transcript), transcript }), now);
    return s;
  });
  // Esc skips the Stop hook, so the last reply's time counts too.
  const { stopMs } = read(dir, d.session_id), replyMs = Date.parse(reply?.timestamp);
  const last = Math.max(stopMs || 0, replyMs || 0), gap = Date.now() - last;
  const lines = last && gap >= AGE_LIMIT_MS ? [`Gap: ${Math.floor(gap / HOUR_MS)}h since your last reply.`] : [];
  if (snap) lines.push(...noteChanges(d, dir, "prompt"));
  return lines;
}

// Notes for what changed since Claude last saw it; each change notes once.
function noteChanges(d, dir, scope) {
  let notes = [];
  update(dir, d.session_id, (s) => {
    if (!s.snap) return s;
    const now = Date.now(), fp = fingerprints(reposOf(d, s), ctxOf(d));
    acceptPending(s, fp, now);
    fillNewRepos(s, fp, now);
    const r = changes(s, fp, now, scope);
    notes = r.notes;
    return { ...s, noted: r.noted };
  });
  return notes;
}
const GIT_HEAD = new Set(["commit", "merge", "rebase", "reset", "cherry-pick", "revert", "am"]);
const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELLS = new Set(["bash", "sh", "zsh"]);

// The real path of a .md file directly in the memory folder, else null; the file itself may not exist yet.
function memFile(memDir, p) {
  try {
    if (!p.endsWith(".md")) return null;
    const dir = realpathSync(dirname(p));
    return dir === realpathSync(memDir) ? join(dir, basename(p)) : null;
  } catch { return null; }
}

const branchOf = (r) => /^ref:\s*refs\/heads\/(.+)$/m.exec(text(join(r.gitdir, "HEAD")) ?? "")?.[1].trim();

function gitKeys(r, sub, a) {
  const top = r.top, cur = branchOf(r), head = `head:${top}`, curRef = cur ? [`ref:${top}:${cur}`] : [];
  const remotes = [`remote:${top}:*`, `fetch:${top}`];
  const flagArg = (...fl) => { const i = a.findIndex((x) => fl.includes(x)); return i >= 0 && a[i + 1] ? [`ref:${top}:${a[i + 1]}`] : []; };
  if (sub === "switch") return [head, ...flagArg("-c", "-C", "--create", "--force-create")];
  if (sub === "checkout") return [head, ...flagArg("-b", "-B")];
  if (sub === "worktree" && a[0] === "add") return [`worktrees:${top}`, head, ...flagArg("-b", "-B")];
  if (GIT_HEAD.has(sub)) return [head, ...curRef, ...a.filter((x) => x.includes("/")).map((x) => `remote:${top}:${x}`)];
  if (sub === "tag") return [head];
  if (sub === "branch") {
    const flag = a.find((x) => /^-[dDmM]$|^--(delete|move)$/.test(x));
    if (flag) return [...a.filter((x) => !x.startsWith("-")).map((x) => `ref:${top}:${x}`), ...(/m|M|move/.test(flag) ? [head, ...curRef] : [])];
    const made = a.find((x) => !x.startsWith("-"));
    if (made && !a.some((x) => ["-l", "--list", "--show-current"].includes(x))) return [`ref:${top}:${made}`];
    return a.includes("--show-current") ? [head, `ref:${top}:*`, `remote:${top}:*`, `worktrees:${top}`] : [];
  }
  if (sub === "pull") return [head, ...curRef, ...remotes];
  if (sub === "fetch" || sub === "push") return remotes;
  if (sub === "worktree") return a[0] === "list" ? [head, `ref:${top}:*`, `remote:${top}:*`, `worktrees:${top}`] : ["add", "remove", "prune"].includes(a[0]) ? [`worktrees:${top}`, head] : [];
  if (["status", "log", "diff", "show", "rev-parse", "for-each-ref", "symbolic-ref"].includes(sub)) return [head, `ref:${top}:*`, `remote:${top}:*`, `worktrees:${top}`];
  return [];
}

// Each command segment with the directory it runs in, after cd tracking.
function* segments(cmd, cwd) {
  for (let t of deps.expand(cmd)) {
    // rtk hook rewrites commands: `rtk git ...` is git, `rtk read f` is cat f.
    const rtk = t[0] === "rtk";
    if (rtk) t = t.slice(1);
    if (rtk && t[0] === "proxy") t = t.slice(1);
    if (rtk && t[0] === "read") t = ["cat", ...t.slice(1).filter((w, i, a) => !/^--(max|tail)-lines$/.test(w) && !/^--(max|tail)-lines$/.test(a[i - 1]))];
    if (t[0] === "cd" && t[1]) { cwd = resolve(cwd, deps.home(t[1])); continue; }
    yield { t, cwd };
  }
}

// Keys ending in * match by prefix. repo is null for keys not tied to one repo.
export function refreshPlan(cmd, cwd, memDir) {
  const plan = [], { gitParse, home } = deps;
  for (const { t, cwd: cur } of segments(cmd, cwd)) {
    if (memDir) plan.push({ repo: null, keys: t.map((w) => memFile(memDir, resolve(cur, home(w)))).filter(Boolean).map((f) => `memory:${basename(f)}`) });
    if (t[0] === "git") {
      const { dir, sub, a } = gitParse(t, cur), repo = repoOf(dir);
      if (repo) plan.push({ repo, keys: gitKeys(repo, sub, a) });
    } else if (/(^|\/)install\.sh$/.test(SHELLS.has(t[0]) ? t[1] ?? "" : t[0])) plan.push({ repo: null, keys: ["link:*", "config:*"] });
  }
  return plan;
}

const FILE_READERS = new Set(["cat", "head", "tail", "less", "sed", "grep", "rg", "stat", "wc"]);
const GIT_READS = new Set(["status", "log", "diff", "show", "rev-parse", "rev-list", "for-each-ref", "symbolic-ref", "branch", "merge-base", "describe", "ls-tree", "cat-file", "blame", "shortlog", "name-rev", "worktree"]);
const TICKET = /\b[A-Z][A-Z0-9]+-[0-9]+\b/g;
const CLOUD_ID = /^(?:i|vol|sg|subnet|vpc|ami|snap|eni|rtb|igw|nat)-[0-9a-f]{8,}$|arn:aws[\w-]*:\S+/;

// True when a curl command line sends data or uses a method other than GET or HEAD.
export function curlWrites(words) {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^(-[dFT]|--(data|form|upload-file|json))/.test(w)) return true;
    const m = w === "-X" || w === "--request" ? words[i + 1] : /^-X(.+)$/.exec(w)?.[1] ?? /^--request=(.+)$/.exec(w)?.[1];
    if (m && !/^(GET|HEAD)$/i.test(m)) return true;
  }
  return false;
}

// shortcut: one entry per key, a new read replaces the old; reads are never pruned within a session.
function note(s, key, now, v) {
  s.reads = (s.reads ?? []).filter((r) => r.key !== key);
  s.reads.push(v === undefined ? { key, at: now } : { key, at: now, v });
}

function recordBash(s, cmd, cwd, memDir, now) {
  const { gitParse, home } = deps;
  for (const { t, cwd: cur } of segments(cmd, cwd)) {
    const a = t.slice(1), words = a.filter((w) => !w.startsWith("-"));
    if (FILE_READERS.has(t[0])) for (const w of words) {
      const p = resolve(cur, home(w));
      try {
        if (statSync(p).isFile() && !(memDir && memFile(memDir, p))) note(s, `file:${p}`, now, stamp(p, { size: true }));
      } catch { /* not a file */ }
    }
    for (const w of t) if (w.startsWith("/tmp/") && existsSync(w)) note(s, `tmp:${w}`, now, "exists");
    if (t[0] === "kill" || t[0] === "ps") for (const w of a) {
      if (!/^\d+$/.test(w) || +w < 2) continue;
      try { process.kill(+w, 0); note(s, `pid:${w}`, now, "alive"); } catch { /* gone or not ours */ }
    }
    if (["gh", "aws", "curl"].includes(t[0])) note(s, `tool:${t[0]}`, now);
    if (t[0] === "gh") {
      if (t[1] === "pr" && ["view", "checks", "diff", "status"].includes(t[2])) { const n = t.slice(3).find((w) => /^\d+$/.test(w)); if (n) note(s, `pr:${n}`, now); }
      if (t[1] === "run" && t[2] === "view") { const n = t.slice(3).find((w) => /^\d+$/.test(w)); if (n) note(s, `run:${n}`, now); }
    }
    const readish = t[0] === "curl" ? !curlWrites(a) : a.some((w) => ["get", "view", "show"].includes(w));
    if (readish) for (const w of t) for (const k of w.match(TICKET) ?? []) note(s, `ticket:${k}`, now);
    if (t[0] === "aws" && a.some((w) => /^(describe|get|list)-/.test(w))) for (const w of a) { const m = CLOUD_ID.exec(w); if (m) note(s, `cloud:${m[0]}`, now); }
    if (t[0] === "git") {
      const { dir, sub, a: ga } = gitParse(t, cur), repo = repoOf(dir);
      if (!repo) continue;
      s.repos = [...(s.repos ?? []).filter((r) => r.top !== repo.top), repo];
      if (GIT_READS.has(sub) && ga.some((w) => /(^|[^\w])origin\//.test(w))) note(s, `origin:${repo.top}`, now);
    }
  }
}

const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Peers come from the sessions folder: a result naming one by its session file's name counts.
function recordPeers(s, resp, sid, now) {
  const dir = join(deps.CONFIG_DIR, "sessions"), out = JSON.stringify(resp ?? "");
  let files = []; try { files = readdirSync(dir).filter((f) => f.endsWith(".json")); } catch { return; }
  for (const f of files) {
    try {
      const j = JSON.parse(readFileSync(join(dir, f), "utf8"));
      if (typeof j.name !== "string" || !j.name || j.sessionId === sid) continue;
      if (new RegExp(`(?<![\\w-])${escRe(j.name)}(?![\\w-])`).test(out)) note(s, `peer:${j.name}`, now, `${j.sessionId}|${j.cwd}`);
    } catch { /* unreadable session file */ }
  }
}

const mtimeMs = (p) => { try { return statSync(p).mtimeMs; } catch { return null; } };

// Age of the newer of the clone's and the worktree's FETCH_HEAD; they differ in a linked worktree.
export function fetchAgeMs(repo) {
  const t = [join(repo.common, "FETCH_HEAD"), join(repo.gitdir, "FETCH_HEAD")].map(mtimeMs).filter((x) => x !== null);
  return t.length ? Date.now() - Math.max(...t) : null;
}

const matches = (k, pat) => (pat.endsWith("*") ? k.startsWith(pat.slice(0, -1)) : k === pat);

// A missing current key counts as absent.
function refresh(s, fp, pats, now) {
  const keys = new Set([...Object.keys(fp), ...Object.keys(s.snap)]);
  for (const k of keys) {
    if (!pats.some((p) => matches(k, p))) continue;
    s.snap[k] = { v: fp[k] ?? ABSENT, seen: now };
    if (s.noted) delete s.noted[k];
  }
}

function acceptPending(s, fp, now) {
  for (const p of Object.keys(s.pending ?? {})) {
    const k = `memory:${p.slice(p.lastIndexOf("/") + 1)}`;
    if ((fp[k] ?? ABSENT) === s.snap[k]?.v) continue;
    refresh(s, fp, [k], now);
    delete s.pending[p];
  }
}

const ctxOf = (d) => ({ cfgDir: deps.CONFIG_DIR, memDir: memoryDir(d.transcript_path), transcript: d.transcript_path });

export function vigilPreTool(d, dir) {
  const memDir = memoryDir(d.transcript_path), p = d.tool_input?.file_path ?? d.tool_input?.notebook_path;
  const f = WRITE_TOOLS.has(d.tool_name) && memDir && typeof p === "string" ? memFile(memDir, resolve(p)) : null;
  if (f) update(dir, d.session_id, (s) => ({ ...s, pending: { ...s.pending, [f]: true } }));
  return { notes: noteChanges(d, dir, "tool") };
}

// failed: a PostToolUseFailure event; it refreshes what the command touched but records no reads.
export function vigilPostTool(d, dir, failed = false) {
  const ctx = ctxOf(d), now = Date.now(), cwd = d.cwd ?? process.cwd();
  update(dir, d.session_id, (s) => {
    if (!failed && d.tool_name === "Bash") recordBash(s, String(d.tool_input?.command ?? ""), cwd, ctx.memDir, now);
    else if (!failed && d.tool_name === "ListAgents") recordPeers(s, d.tool_response, d.session_id, now);
    if (!s.snap) return s;
    const plan = d.tool_name === "Bash" ? refreshPlan(String(d.tool_input?.command ?? ""), cwd, ctx.memDir) : [];
    const fp = fingerprints([...reposOf(d, s), ...plan.map((e) => e.repo)], ctx);
    fillNewRepos(s, fp, now);
    refresh(s, fp, plan.flatMap((e) => e.keys), now);
    acceptPending(s, fp, now);
    return s;
  });
}

export function vigilStop(d, dir) {
  const now = Date.now();
  update(dir, d.session_id, (s) => {
    s.stopMs = now;
    if (!s.snap) return s;
    const fp = fingerprints(reposOf(d, s), ctxOf(d));
    acceptPending(s, fp, now);
    // Changes made since the last tool call stay unaccepted.
    for (const [k, v] of Object.entries(fp)) if (s.snap[k]?.v === v) s.snap[k].seen = now;
    delete s.pending;
    return s;
  });
}
