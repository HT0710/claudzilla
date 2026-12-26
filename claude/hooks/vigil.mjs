// Vigil: warns Claude when a fact in its context may be stale. Loaded by rules-guard only when experimental.vigil is on.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { realOf } from "./notes.mjs";
import * as actions from "./actions.mjs";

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

const ABSENT = "absent", TAIL_BYTES = 65536, COMPACT_TAIL_BYTES = 1048576;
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

// The newest transcript-tail row that `pick` maps to a value, else ABSENT.
function tailFind(transcript, pick, bytes = TAIL_BYTES) {
  let fd;
  try {
    fd = openSync(transcript, "r");
    const size = statSync(transcript).size, n = Math.min(size, bytes), buf = Buffer.alloc(n);
    readSync(fd, buf, 0, n, size - n);
    const rows = buf.toString("utf8").split("\n");
    for (let i = rows.length - 1; i >= 0; i--) {
      const v = pick(rows[i]);
      if (v !== undefined) return v;
    }
  } catch { /* unreadable transcript */ } finally { if (fd !== undefined) try { closeSync(fd); } catch { /* ignore */ } }
  return ABSENT;
}

const engineOf = (transcript) => tailFind(transcript, (row) => /"version":"([^"]+)"/.exec(row)?.[1]);

// The newest compact_boundary row's time as epoch ms; ABSENT without one, NaN without a timestamp.
const compactAt = (transcript) => tailFind(transcript, (row) => {
  if (!row.includes("compact_boundary")) return undefined;
  try { const o = JSON.parse(row); return o.subtype === "compact_boundary" ? Date.parse(o.timestamp) : undefined; } catch { return undefined; }
}, COMPACT_TAIL_BYTES);

export function fingerprints(repos, { cfgDir, memDir, noteDir, transcript } = {}) {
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
    if (!noteDir) return;
    for (const e of readdirSync(noteDir, { withFileTypes: true })) if (e.isFile() && (e.name.endsWith(".md") || e.name.endsWith(".txt"))) fp[`note:${e.name}`] = stamp(join(noteDir, e.name), { size: true });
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
    // Token refreshes rewrite the file, so only the account identity counts; unparseable content hashes whole.
    try {
      const raw = readFileSync(join(cfgDir, ".credentials.json"));
      let id = raw;
      try { const o = JSON.parse(raw)?.claudeAiOauth; id = `${o?.accountUuid}|${o?.organizationUuid}`; } catch { /* hash the raw bytes */ }
      fp.creds = createHash("sha256").update(id).digest("hex");
    } catch { fp.creds = ABSENT; }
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
    // A linked worktree reached by our own call: its creation is not a foreign change to the clone.
    const r = repoOf(top);
    for (const other of Object.keys(s.snap).filter((k) => k.startsWith("head:") && k !== `head:${top}`).map((k) => k.slice(5))) {
      if (repoOf(other)?.common === r?.common && fp[`worktrees:${other}`] !== undefined) s.snap[`worktrees:${other}`] = { v: fp[`worktrees:${other}`], seen: now };
    }
    for (const k of Object.keys(fp)) {
      if ([`head:${top}`, `fetch:${top}`, `worktrees:${top}`].includes(k) || k.startsWith(`ref:${top}:`) || k.startsWith(`remote:${top}:`)) s.snap[k] ??= { v: fp[k], seen: now };
    }
  }
}

const NOTE_CAP = 5;
// The local time, with its date when that is not today.
const hhmm = (ms) => {
  const t = new Date(ms), day = t.toDateString() === new Date().toDateString() ? "" : `${t.toLocaleDateString("en", { month: "short", day: "numeric" })} `;
  return `${day}${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
};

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

export const branchName = (v) => (v.startsWith("detached|") ? null : v.includes("|") ? v.slice(0, v.lastIndexOf("|")) : v);

// Sessions in other worktrees must build the same key, so shared refs use the common dir.
export function logKeyOf(key, repo) {
  const kind = key.slice(0, key.indexOf(":"));
  if (kind === "head") return key;
  if (kind === "worktrees") return `worktrees:${realOf(repo.common)}`;
  return kind === "ref" || kind === "remote" ? `${kind}:${realOf(repo.common)}:${key.slice(`${kind}:${repo.top}:`.length)}` : null;
}

const byText = (rec, timed) => `by ${typeof rec.name === "string" && rec.name ? `${rec.name} (${rec.sid.slice(0, 8)})` : `session ${rec.sid.slice(0, 8)}`}${timed ? ` at ${hhmm(rec.t)}` : ""}`;

// The newest other session's line since sinceMs that names one of the keys, else null.
export function namedBy(recs, sid, keys, sinceMs) {
  let best = null;
  for (const r of recs) if (typeof r.sid === "string" && r.sid !== sid && r.t >= sinceMs && Array.isArray(r.keys) && r.keys.some((k) => keys.includes(k)) && !(r.t < best?.t)) best = r;
  return best;
}

// The log keys that can name a change of fingerprint key k; none once its repo is gone.
function namingKeys(k, fp, snap, repos, dirs) {
  const kind = k.slice(0, k.indexOf(":"));
  if (kind === "memory" || kind === "note") {
    const folder = kind === "memory" ? dirs.memDir : dirs.noteDir;
    return folder ? [`${kind}:${join(realOf(folder), k.slice(kind.length + 1))}`] : [];
  }
  const headKeys = (r, was, cur) => {
    const b = branchName(cur);
    return [`head:${r.top}`, ...(b && b === branchName(was) ? [logKeyOf(`ref:${r.top}:${b}`, r)] : [])];
  };
  if (kind === "link") {
    const [real, , ...head] = (fp[k] ?? "").split("|"), r = real ? repoOf(real) : null;
    return r ? headKeys(r, (snap[k]?.v ?? "").split("|").slice(2).join("|"), head.join("|")) : [];
  }
  const r = repos.find((x) => (kind === "ref" || kind === "remote" ? k.startsWith(`${kind}:${x.top}:`) : k === `${kind}:${x.top}`));
  if (!r) return [];
  if (kind === "head") return headKeys(r, snap[k]?.v ?? ABSENT, fp[k] ?? ABSENT);
  return ["ref", "remote", "worktrees"].includes(kind) ? [logKeyOf(k, r)] : [];
}

const namer = (d, recs, fp, snap, repos, dirs) => (k, sinceMs) => namedBy(recs, d.session_id, namingKeys(k, fp, snap, repos.filter(Boolean), dirs), sinceMs);

const firstSeenOf = (snap, now) => Math.min(now, ...Object.values(snap ?? {}).map((e) => e.seen).filter(Number.isFinite));

// Which keys differ from what Claude last saw, as note lines. Only a shown line marks its keys as told. The caller stores `noted`.
export function changes(s, fp, now, room = NOTE_CAP, who = () => null, extra = []) {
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
  const lines = [], mem = [], nts = [], links = {};
  const add = (seen, fact, rec, keys) => lines.push({ text: `Changed since you last saw it at ${hhmm(seen)}: ${fact}${rec ? `, ${byText(rec, false)}` : ""}.`, keys, told: () => { for (const k of keys) noted[k] = differ.get(k).cur; } });
  const firstSeen = firstSeenOf(snap, now);
  for (const [k, d] of fresh) {
    const [kind, ...rest] = k.split(":"), id = rest.join(":");
    let fact = null;
    if (kind === "head") {
      const folder = basename(id), a = branchName(d.was), b = branchName(d.cur);
      fact = d.cur === ABSENT ? `${folder}: repo is gone` : d.was === ABSENT ? `${folder}: repo is back`
        : b === null ? `${folder}: branch is now detached`
        : a === null || a !== b ? `${folder}: branch changed from ${a ?? "detached"} to ${b}` : `${folder}: ${b} has new commits`;
    } else if (kind === "memory") { mem.push([id, d.seen]); continue; }
    else if (kind === "note") { nts.push([id, d.seen]); continue; }
    else if (kind === "link") {
      const v = d.cur === ABSENT ? d.was : d.cur, top = repoOf(v.slice(0, v.indexOf("|")))?.top ?? id;
      (links[top] ??= []).push([id, d.seen]);
      continue;
    }
    else if (kind === "config") fact = `${id} changed`;
    else if (k === "creds") fact = "the sign-in changed";
    else if (k === "engine") { if (d.was !== ABSENT && d.cur !== ABSENT) fact = `the engine version changed from ${d.was} to ${d.cur}`; }
    else if (kind === "file") fact = differ.get(`tmp:${id}`)?.cur === ABSENT ? `${id} no longer exists` : `${id} changed`;
    else if (kind === "peer") fact = `peer ${id} changed its session`;
    else if (kind === "tmp") fact = differ.has(`file:${id}`) ? null : `${id} no longer exists`;
    else if (kind === "pid") fact = `process ${id} is gone`;
    if (fact) add(d.seen ?? firstSeen, fact, who(k, d.seen ?? firstSeen), [k]);
    else noted[k] = d.cur;
  }
  const addFiles = (kind, list, what) => {
    if (!list.length) return;
    const since = Math.min(...list.map(([, t]) => t ?? firstSeen));
    const [rec] = list.map(([f]) => who(`${kind}:${f}`, since)).filter(Boolean).sort((a, b) => b.t - a.t);
    add(since, what(list.length, list.map(([f]) => f).join(", ")), rec, list.map(([f]) => `${kind}:${f}`));
  };
  const count = (noun) => (n, names) => `${n} ${noun}${n > 1 ? "s" : ""} changed (${names})`;
  for (const [top, list] of Object.entries(links)) addFiles("link", list, (n, names) => (n > 1 ? `${n} links into ${basename(top)} changed (${names})` : `link ${names} changed`));
  addFiles("memory", mem, count("memory file"));
  addFiles("note", nts, count("note"));
  lines.push(...extra);
  const shown = lines.slice(0, room), notes = shown.map((l) => l.text), untold = lines.slice(room).flatMap((l) => l.keys ?? []);
  for (const l of shown) l.told();
  if (lines.length > room) notes.push(`…and ${lines.length - room} more`);
  return { notes, noted, untold };
}

export function vigilPrompt(d, { reply, machine, dir }) {
  if (machine) {
    // The finish notice of a background call: its last changes count, later ones are not its own.
    const id = /<tool-use-id>([^<]+)/.exec(d.prompt)?.[1];
    if (read(dir, d.session_id).bg?.[id]) update(dir, d.session_id, (s) => {
      settleBackground(s, fingerprints(reposOf(d, s), ctxOf(d)), d, dir, Date.now());
      delete s.bg[id];
      return s;
    });
    return [];
  }
  const now = Date.now(), cfgDir = deps.CONFIG_DIR, transcript = d.transcript_path, snap = read(dir, d.session_id).snap;
  // A first prompt can precede the transcript's versioned rows: engine's first sight is no change.
  const engine = snap && snap.engine?.v === ABSENT && transcript ? engineOf(transcript) : ABSENT;
  if (!snap || engine !== ABSENT) update(dir, d.session_id, (s) => {
    if (!s.snap) {
      const fp = fingerprints(reposOf(d, s), { cfgDir, memDir: memoryDir(transcript), noteDir: deps.noteDir?.(d) ?? "", transcript });
      return { ...s, log: actions.startCursor(dir, now), snap: Object.fromEntries(Object.entries(fp).map(([k, v]) => [k, { v, seen: now }])) };
    }
    return s.snap.engine?.v === ABSENT ? { ...s, snap: { ...s.snap, engine: { v: engine, seen: now } } } : s;
  });
  if (!snap) actions.prune(dir, now);
  const recs = actions.findLines(dir, firstSeenOf(snap, now), now);
  // Esc skips the Stop hook, so the last reply's time counts too.
  const { stopMs } = read(dir, d.session_id), replyMs = Date.parse(reply?.timestamp);
  const last = Math.max(stopMs || 0, replyMs || 0), gap = Date.now() - last;
  const lines = last && gap >= AGE_LIMIT_MS ? [`Gap: ${Math.floor(gap / HOUR_MS)}h since your last reply.`] : [];
  if (reply === "compact") {
    const head = snap?.[`head:${repoOf(d.cwd ?? process.cwd())?.top}`]?.v ?? "", cut = head.lastIndexOf("|");
    const at = head.slice(0, cut), sha = head.slice(cut + 1), t = transcript ? compactAt(transcript) : NaN;
    if (sha && sha !== ABSENT) lines.push(`After /compact: HEAD at your last reply was ${sha.slice(0, 7)}${at === "detached" ? ", detached" : ` on ${at}`}.${t > 0 ? ` The summary was written at ${hhmm(t)}.` : ""}`);
  }
  // No tool is in flight at a prompt: a pending own write that never landed must not hide a later edit.
  update(dir, d.session_id, (s) => { delete s.pending; return s; });
  if (snap) lines.push(...noteChanges(d, dir, Math.max(NOTE_CAP - lines.length, 0), recs));
  return lines;
}

const VERB = { "pr-merge": "was merged", "pr-edit": "was edited", "pr-close": "was closed", "pr-create": "was created", "run-edit": "was changed", ticket: "was written", cloud: "was changed" };
const FINAL = new Set(["pr-merge", "pr-close"]);
// A later edit must not hide that the pull request is merged or closed.
const outranks = (a, b) => (FINAL.has(a.kind) && b.kind === "pr-edit") || (!(a.kind === "pr-edit" && FINAL.has(b.kind)) && a.t >= b.t);

// Marks what Claude read that another session's line has changed since.
function readLog(s, dir, sid, now) {
  const { recs, cur } = actions.readNew(dir, s.log ?? actions.startCursor(dir, now), sid, now);
  s.log = cur;
  const at = new Map((s.reads ?? []).map((r) => [r.key, r.at])), best = {};
  for (const r of recs) {
    if (!VERB[r.kind] || typeof r.sid !== "string" || !Array.isArray(r.keys)) continue;
    for (const k of r.keys) if (r.t > at.get(k) && (!best[k] || outranks(r, best[k]))) best[k] = r;
  }
  for (const [k, { t, sid: by, name, kind }] of Object.entries(best)) s.foreign = { ...s.foreign, [k]: { t, sid: by, name, kind } };
}

// tool:<cmd> only feeds the reminder; it is no log or block key.
const realFacts = (facts) => (facts ?? []).filter((k) => !k.startsWith("tool:"));
const factLabel = (key) => (key.startsWith("ticket:") ? `ticket ${key.slice(7)}` : key.startsWith("cloud:") ? `cloud resource ${key.slice(6)}` : prLabel(key));

function logNotes(s) {
  const lines = [];
  for (const [k, f] of Object.entries(s.foreign ?? {})) {
    const read = s.reads?.find((r) => r.key === k);
    if (!read || s.logNoted?.[k] === f.t) continue;
    lines.push({ text: `Changed since you last saw it at ${hhmm(read.at)}: ${factLabel(k)} ${VERB[f.kind]}, ${byText(f, true)}.`, told: () => { s.logNoted = { ...s.logNoted, [k]: f.t }; } });
  }
  return lines;
}

// Notes for what changed since Claude last saw it; each change notes once.
function noteChanges(d, dir, room, recs) {
  let notes = [];
  update(dir, d.session_id, (s) => {
    if (!s.snap) return s;
    const now = Date.now(), ctx = ctxOf(d), repos = reposOf(d, s), fp = fingerprints(repos, ctx);
    if (!ctx.noteDir) for (const m of [s.snap, s.noted ?? {}]) for (const k of Object.keys(m)) if (k.startsWith("note:")) delete m[k];
    acceptPending(s, fp, now);
    fillNewRepos(s, fp, now);
    settleBackground(s, fp, d, dir, now);
    readLog(s, dir, d.session_id, now);
    const r = changes(s, fp, now, room, namer(d, recs, fp, s.snap, repos, ctx), logNotes(s));
    notes = r.notes;
    return { ...s, noted: r.noted, untold: r.untold };
  });
  return notes;
}
const GIT_HEAD = new Set(["commit", "merge", "rebase", "reset", "cherry-pick", "revert", "am"]);
const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELLS = new Set(["bash", "sh", "zsh"]);

// The real path of a file with extension ext directly in dir, else null; the file or dir may not exist yet.
function fileIn(dir, p, ext) {
  if (!dir || !p.endsWith(ext)) return null;
  const at = realOf(dirname(p));
  return at === realOf(dir) ? join(at, basename(p)) : null;
}

const branchOf = (r) => /^ref:\s*refs\/heads\/(.+)$/m.exec(text(join(r.gitdir, "HEAD")) ?? "")?.[1].trim();

function gitKeys(r, sub, a) {
  const top = r.top, cur = branchOf(r), head = `head:${top}`, curRef = cur ? [`ref:${top}:${cur}`] : [];
  const remotes = [`remote:${top}:*`, `fetch:${top}`];
  const flagArg = (re) => { const i = a.findIndex((x) => re.test(x)); return i >= 0 && a[i + 1] ? [`ref:${top}:${a[i + 1]}`] : []; };
  if (sub === "switch") return [head, ...curRef.map((k) => `?${k}`), ...flagArg(/^-[a-zA-Z]*[cC]$|^--(force-)?create$/)];
  if (sub === "checkout") return [head, ...curRef.map((k) => `?${k}`), ...flagArg(/^-[a-zA-Z]*[bB]$/)];
  if (sub === "worktree" && a[0] === "add") return [`worktrees:${top}`, head, ...flagArg(/^-[bB]$/)];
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

// A shell variable or substitution hides the real value.
const hidden = (w) => /[$`]/.test(w ?? "");

// Each command segment with the directory it runs in, after cd tracking; lost: a cd went somewhere unreadable.
function* segments(cmd, cwd) {
  const dirs = { "": { cwd, lost: false } };
  // A subshell starts where its parent is and leaves the parent where it was.
  const dirOf = (scope) => (dirs[scope] ??= { ...dirOf(scope.slice(0, scope.lastIndexOf("/"))) });
  for (let t of deps.expand(cmd)) {
    const at = dirOf(t.scope ?? "");
    // rtk hook rewrites commands: `rtk git ...` is git, `rtk read f` is cat f.
    const rtk = t[0] === "rtk";
    if (rtk) t = t.slice(1);
    if (rtk && t[0] === "proxy") t = t.slice(1);
    if (rtk && t[0] === "read") t = ["cat", ...t.slice(1).filter((w, i, a) => !/^--(max|tail)-lines$/.test(w) && !/^--(max|tail)-lines$/.test(a[i - 1]))];
    if (t[0] === "cd" && t[1]) {
      const { cwd: from, lost, prev } = at;
      Object.assign(at, t[1] === "-" && prev ? prev : { cwd: resolve(from, deps.home(t[1])), lost: hidden(t[1]) || (lost && !isAbsolute(deps.home(t[1]))) }, { prev: { cwd: from, lost } });
      continue;
    }
    yield { t, cwd: at.cwd, lost: at.lost };
  }
}

// True when a variable hides which repository a git command runs in.
function hidesRepo(t, lost) {
  for (let i = 1; t[i]?.startsWith("-"); i += t[i] === "-C" || t[i] === "-c" ? 2 : 1) {
    if (t[i] === "-C") lost = hidden(t[i + 1]) || (lost && !isAbsolute(deps.home(t[i + 1] ?? "")));
  }
  return lost;
}

// Memory files a segment names; a redirect glued to its target (`>>f.md`) counts.
const wordFiles = (dir, ext, cur, t) => t.map((w) => fileIn(dir, resolve(cur, deps.home(w.replace(/^\d*>>?/, ""))), ext)).filter(Boolean);

// Memory files a segment writes: a redirect target, or a file argument of sed/perl -i or tee.
function memWrites(memDir, cur, t) {
  const at = (w) => fileIn(memDir, resolve(cur, deps.home(w)), ".md"), out = [];
  t.forEach((w, i) => {
    const m = /^\d*>>?(.*)$/.exec(w);
    if (m) { const f = at(m[1] || t[i + 1] || ""); if (f) out.push(f); }
  });
  const inplace = (t[0] === "sed" || t[0] === "perl") && t.some((w) => /^-[A-Za-z]*i|^--in-place/.test(w));
  if (inplace || t[0] === "tee") for (const w of t.slice(1)) if (!w.startsWith("-")) { const f = at(w); if (f) out.push(f); }
  return out;
}

// Keys ending in * match by prefix. repo is null for keys not tied to one repo.
export function refreshPlan(cmd, cwd, memDir, noteDir) {
  const plan = [], { gitParse, home } = deps;
  for (const { t, cwd: cur, lost } of segments(cmd, cwd)) {
    if (memDir) plan.push({ repo: null, keys: wordFiles(memDir, ".md", cur, t).map((f) => `memory:${basename(f)}`) });
    if (noteDir) plan.push({ repo: null, keys: [".md", ".txt"].flatMap((ext) => wordFiles(noteDir, ext, cur, t)).map((f) => `note:${basename(f)}`) });
    if (t[0] === "git") {
      const { dir, sub, a } = gitParse(t, cur), repo = repoOf(dir);
      const entry = gitEntry(t, cur);
      if (repo) plan.push({ repo, sub, keys: gitKeys(repo, sub, a), ...(entry && { write: true, remoteKeys: entry.remoteKeys }), unsure: hidesRepo(t, lost) });
    } else if (/(^|\/)install\.sh$/.test(SHELLS.has(t[0]) ? t[1] ?? "" : t[0])) plan.push({ repo: null, keys: ["link:*", "config:*"] });
  }
  return plan;
}

const FILE_READERS = new Set(["cat", "head", "tail", "less", "sed", "grep", "rg", "stat", "wc"]);
const GIT_READS = new Set(["status", "log", "diff", "show", "rev-parse", "rev-list", "for-each-ref", "symbolic-ref", "branch", "merge-base", "describe", "ls-tree", "cat-file", "blame", "shortlog", "name-rev", "worktree"]);
// Standard names (UTF-8, SHA-256) look like ticket keys.
const TICKET = /\b(?!(?:UTF|ISO|SHA|MD|AES|RSA|RFC|CVE|TLS|SSL|HTTP)-)[A-Z][A-Z0-9]+-[0-9]+\b/g;
const CLOUD_ID = /^(?:i|vol|sg|subnet|vpc|ami|snap|eni|rtb|igw|nat)-[0-9a-f]{8,}$|arn:aws[\w-]*:\S+/;

const originUrl = (common) => /^\[remote "origin"\][^[]*?^\s*url\s*=\s*(.+)$/m.exec(text(join(common, "config")) ?? "")?.[1].trim();

function ownerRepoOf(url) {
  const parts = String(url ?? "").replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).filter(Boolean);
  return parts.length > 1 ? parts.slice(-2).join("/").toLowerCase() : null;
}

// The repo, number or branch a `gh pr|run <sub>` command names.
function repoKeyOf(words, cwd) {
  const word = deps.ghWord(words);
  const i = words.findIndex((w) => /^(-R|--repo(=|$))/.test(w));
  const flag = i < 0 ? undefined : /^(-R|--repo)$/.test(words[i]) ? words[i + 1] ?? "" : words[i].replace(/^(-R=?|--repo=)/, "");
  if (hidden(word) || hidden(flag)) return { repo: null };
  const url = /github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)/.exec(word ?? "");
  const num = url?.[2] ?? (/^\d+$/.test(word ?? "") ? word : null), name = num ? null : word;
  if (url) return { repo: url[1].toLowerCase(), num, name };
  // A repo flag that names no owner/repo never falls back to the origin.
  if (flag !== undefined) return { repo: ownerRepoOf(flag), num, name };
  const r = repoOf(cwd);
  return { repo: r ? ownerRepoOf(originUrl(r.common)) ?? realOf(r.common).toLowerCase() : null, num, name };
}

const prKey = (repo, n, isBranch) => `pr:${repo}${isBranch ? "@" : "#"}${n}`;
const runKey = (repo, n) => `run:${repo}#${n}`;

// The read key of a gh pr or run call, else null; checks, diff and status take a number only.
function ghKey(t, cwd, branch) {
  const { repo, num, name } = repoKeyOf(t, cwd);
  if (!repo) return null;
  if (t[1] === "run") return num ? runKey(repo, num) : null;
  if (num) return prKey(repo, num);
  const b = ["view", "merge", "edit", "close"].includes(t[2]) && (name ?? branch);
  return b ? prKey(repo, b, true) : null;
}

// A repo with no origin is keyed by its .git path; the folder above it is the name.
const keyParts = (key) => /^(pr|run):(\/.*?\.git(?=[#@])|[^#@]+)([#@])(.+)$/.exec(key);

function prLabel(key) {
  const [, kind, repo, mark, n] = keyParts(key) ?? [];
  if (!kind) return key;
  const where = repo.startsWith("/") ? basename(dirname(repo)) : repo;
  return `${kind === "run" ? "CI run" : mark === "@" ? "PR for branch" : "PR"} ${n} in ${where}`;
}

// The branch of the folder a call runs in, for a gh call that names no pull request.
const cwdBranch = (cwd) => { const r = repoOf(cwd); return r ? branchOf(r) : undefined; };
// The hook folder's branch says nothing about another worktree or repo the call cd'd into.
const branchIn = (cur, cwd, branch, lost) => (!lost && repoOf(cur)?.top === repoOf(cwd)?.top ? branch : undefined);
const bashSegments = (d, cwd) => (d.tool_name === "Bash" ? [...segments(String(d.tool_input?.command ?? ""), cwd)] : []);

// gh prints the new pull request's URL; the branch key lets a read by branch match.
function createKeys(d, cwd, branch) {
  // The last URL: gh prints the new one after any it warns about.
  const url = [...String(d.tool_response?.stdout ?? "").matchAll(/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)/g)].at(-1);
  if (!url) return null;
  for (const { t, cwd: cur, lost } of bashSegments(d, cwd)) {
    if (t[0] !== "gh" || t[1] !== "pr" || t[2] !== "create") continue;
    const i = t.findIndex((w) => w === "--head" || w === "-H");
    const head = (i >= 0 ? t[i + 1] : t.find((w) => w.startsWith("--head="))?.slice("--head=".length)) ?? branchIn(cur, cwd, branch, lost);
    const repo = url[1].toLowerCase();
    return [prKey(repo, url[2]), ...(head && !hidden(head) ? [prKey(repo, head, true)] : [])];
  }
  return null;
}

// True when a curl command line sends data or uses a method other than GET or HEAD.
export function curlWrites(words) {
  // -G sends the data in the query string of a GET.
  const get = words.some((w) => /^(--get$|-[sSkLfvigN]*G)/.test(w));
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^(-[FT]|--(form|upload-file))/.test(w) || (!get && /^(-d|--(data|json))/.test(w))) return true;
    const m = w === "-X" || w === "--request" ? words[i + 1] : /^-X(.+)$/.exec(w)?.[1] ?? /^--request=(.+)$/.exec(w)?.[1];
    if (m && !/^(GET|HEAD)$/i.test(m)) return true;
  }
  return false;
}

function writeLog(d, dir, kind, keys) {
  try {
    const name = actions.sessionName(deps.CONFIG_DIR, d.session_id);
    actions.append(dir, { sid: d.session_id, ...(name && { name }), kind, keys }, Date.now());
  } catch { /* the log never breaks a tool call */ }
}

// shortcut: one entry per key, a new read replaces the old; reads are never pruned within a session.
function note(s, key, now, v) {
  s.reads = (s.reads ?? []).filter((r) => r.key !== key);
  s.reads.push(v === undefined ? { key, at: now } : { key, at: now, v });
  delete s.foreign?.[key];
  delete s.logNoted?.[key];
}

function recordBash(s, cmd, cwd, memDir, noteDir, now, branch, running, sid) {
  const { gitParse, home } = deps;
  for (const { t, cwd: cur, lost } of segments(cmd, cwd)) {
    const a = t.slice(1), words = a.filter((w) => !w.startsWith("-"));
    // Our own delete is not a change: drop the reads of the path and of anything under it.
    const g = t[0] === "git" ? gitParse(t, cur) : null;
    const gone = t[0] === "rm" ? words : g?.sub === "worktree" && g.a[0] === "remove" ? g.a.slice(1).filter((w) => !w.startsWith("-")) : [];
    for (const w of gone) {
      const p = resolve(g ? g.dir : cur, home(w));
      s.reads = (s.reads ?? []).filter((r) => {
        const at = r.key.slice(r.key.indexOf(":") + 1);
        return !/^(file|tmp):/.test(r.key) || (at !== p && !at.startsWith(`${p}/`));
      });
    }
    if (FILE_READERS.has(t[0])) for (const w of words) {
      const p = resolve(cur, home(w));
      // Logs and this session's own output files grow all the time.
      if (p.endsWith(".log") || p.includes(sid)) continue;
      try {
        if (statSync(p).isFile() && !(memDir && fileIn(memDir, p, ".md")) && !(noteDir && (fileIn(noteDir, p, ".md") || fileIn(noteDir, p, ".txt")))) note(s, `file:${p}`, now, stamp(p, { size: true }));
      } catch { /* not a file */ }
    }
    for (const w of t) if (w.startsWith("/tmp/") && existsSync(w)) note(s, `tmp:${w}`, now, "exists");
    if (t[0] === "kill" || t[0] === "ps") for (const w of a) {
      if (!/^\d+$/.test(w) || +w < 2) continue;
      try { process.kill(+w, 0); note(s, `pid:${w}`, now, "alive"); } catch { /* gone or not ours */ }
    }
    if (["gh", "aws", "curl"].includes(t[0])) note(s, `tool:${t[0]}`, now);
    if (!running && t[0] === "gh" && ((t[1] === "pr" && ["view", "checks", "diff", "status"].includes(t[2])) || (t[1] === "run" && t[2] === "view"))) {
      const key = ghKey(t, cur, branchIn(cur, cwd, branch, lost));
      if (key) note(s, key, now);
    }
    const readish = t[0] === "curl" ? !curlWrites(a) : a.some((w) => ["get", "view", "show"].includes(w));
    if (!running && readish) for (const w of t) for (const k of w.match(TICKET) ?? []) note(s, `ticket:${k}`, now);
    if (!running && t[0] === "aws" && a.some((w) => /^(describe|get|list)-/.test(w))) for (const w of a) { const m = CLOUD_ID.exec(w); if (m) note(s, `cloud:${m[0]}`, now); }
    if (t[0] === "git") {
      const { dir, sub, a: ga } = gitParse(t, cur), repo = repoOf(dir);
      if (!repo) continue;
      s.repos = [...(s.repos ?? []).filter((r) => r.top !== repo.top), repo];
      if (GIT_READS.has(sub) && ga.some((w) => /(^|[^\w])origin\//.test(w))) note(s, `origin:${repo.top}`, now);
    }
  }
}

// A read file that changed while our own command ran is our change, when the command names it or this chat edited it.
// shortcut: another session's write to that file during the same call is missed; compare the action log if that shows up.
function acceptOwnFiles(s, cmd, now) {
  for (const r of [...s.reads ?? []]) {
    const p = r.key.slice(5);
    if (!r.key.startsWith("file:") || s.untold?.includes(r.key) || !(cmd.includes(basename(p)) || s.wrote?.includes(p))) continue;
    const v = stamp(p, { size: true });
    if (v === ABSENT) s.reads = s.reads.filter((x) => x.key !== r.key && x.key !== `tmp:${p}`);
    else if (v !== r.v) Object.assign(r, { v, at: now });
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

const matches = (k, pat) => { const i = pat.lastIndexOf("*"); return i < 0 ? k === pat : k.startsWith(pat.slice(0, i)) && k.endsWith(pat.slice(i + 1)); };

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
    const k = `${p.startsWith("note:") ? "note" : "memory"}:${p.slice(p.lastIndexOf("/") + 1)}`;
    if ((fp[k] ?? ABSENT) === (s.snap[k]?.v ?? (k.startsWith("note:") ? ABSENT : undefined))) continue;
    refresh(s, fp, [k], now);
    delete s.pending[p];
  }
}

// Worktrees of one repo share its refs and worktree list, so our own write in one counts in all of them.
// A ref another actor moved before our call (`before`) stays foreign; a fetch has no before, since it re-reads every remote ref.
function inWorktrees(s, keys, repo, fp, before) {
  const common = realOf(repo.common), known = Object.keys({ ...s.snap, ...fp }), out = [...keys];
  for (const top of Object.keys(fp).filter((k) => k.startsWith("head:")).map((k) => k.slice(5))) {
    const r = top === repo.top ? null : repoOf(top);
    if (!r || realOf(r.common) !== common) continue;
    for (const kind of ["ref", "remote", "worktrees"]) {
      const own = `${kind}:${repo.top}`, there = `${kind}:${top}`;
      const pats = keys.filter((k) => k === own || k.startsWith(`${own}:`)).map((k) => there + k.slice(own.length));
      out.push(...known.filter((k) => pats.some((p) => matches(k, p))
        && (!before || (s.snap[k]?.v ?? ABSENT) === (before[k] ?? before[own + k.slice(there.length)] ?? ABSENT))));
    }
  }
  return out;
}

// A link's value holds its repo's HEAD, so our own HEAD-moving git command there moves every link into that repo.
const linksInto = (fp, r) => Object.keys(fp).filter((k) => k.startsWith("link:") && repoOf(fp[k].slice(0, fp[k].indexOf("|")))?.top === r.top);

// shortcut: a call with no finish notice, such as a subagent's, stops counting after 10 min; raise it if slower pulls show up.
const BG_MS = 10 * 60 * 1000;
const reflogOf = (r, k) => {
  const [kind] = k.split(":"), name = k.slice(kind.length + r.top.length + 2);
  if (kind === "head") return join(r.gitdir, "logs", "HEAD");
  return kind === "ref" || kind === "remote" ? join(r.common, "logs", "refs", kind === "ref" ? "heads" : "remotes", name) : null;
};
const reflogSize = (r, k) => { try { return statSync(reflogOf(r, k)).size; } catch { return undefined; } };

// How a reflog line names the subcommands whose own name it does not start with.
const REFLOG_VERB = { switch: "checkout|branch", checkout: "checkout|branch", worktree: "branch", push: "update by push" };

// True when only these subcommands moved the ref since its reflog had `from` bytes. The action log can't tell: a session logs a move only once its call ends.
// shortcut: another session running the same subcommand looks like our own; compare commit ids if that shows up.
function movedBy(r, k, from, subs) {
  const file = reflogOf(r, k);
  if (!file) return true;
  let log; try { log = readFileSync(file); } catch { return k.startsWith("remote:") || (k.startsWith("ref:") && subs.includes("branch")); }
  const rows = (b) => b.toString("utf8").split("\n").map((l) => /^(\S+) (\S+) [^\t]*\t(.*)$/.exec(l)).filter((m) => m && (m[1] !== m[2] || m[3].startsWith("checkout")));
  const added = from === undefined ? [] : rows(log.subarray(from)), moves = added.length ? added : rows(log).slice(-1);
  const verb = new RegExp(`^(${subs.map((x) => REFLOG_VERB[x] ?? x).join("|")})\\b`, "i");
  return moves.length > 0 && moves.every((m) => verb.test(m[3]));
}

// A background git call moves refs after its PostToolUse, so each later hook logs and accepts what it moved since.
// logged: log keys the current call already writes a line for.
function settleBackground(s, fp, d, dir, now, logged = []) {
  const claimed = new Set(logged);
  for (const [id, b] of Object.entries(s.bg ?? {})) {
    if (now - b.at > BG_MS) { delete s.bg[id]; continue; }
    const own = [], moved = [], logKeys = new Set();
    let recs;
    for (const { repo, keys, write } of b.plan) {
      // A removed repo is another actor's work: no git call in it can do that.
      if ((fp[`head:${repo.top}`] ?? ABSENT) === ABSENT) continue;
      const subs = b.plan.filter((e) => e.repo.top === repo.top).map((e) => e.sub);
      for (const k of Object.keys({ ...b.before, ...fp })) {
        if (!keys.some((p) => matches(k, p)) || (fp[k] ?? ABSENT) === (b.before[k] ?? ABSENT)) continue;
        moved.push([repo, k]);
        const key = logKeyOf(k, repo);
        recs ??= actions.findLines(dir, b.since, now);
        if (!movedBy(repo, k, b.logs[k], subs) || (key && namedBy(recs, d.session_id, [key], b.since))) continue;
        own.push(...inWorktrees(s, [k], repo, fp, b.before),...(k === `head:${repo.top}` ? linksInto(fp, repo) : []));
        if (write && key && !claimed.has(key)) logKeys.add(key);
      }
    }
    for (const [repo, k] of moved) { b.before[k] = fp[k] ?? ABSENT; b.logs[k] = reflogSize(repo, k); }
    b.since = now;
    refresh(s, fp, own, now);
    for (const k of logKeys) claimed.add(k);
    if (logKeys.size) writeLog(d, dir, "git", [...logKeys]);
  }
}

const ctxOf = (d) => ({ cfgDir: deps.CONFIG_DIR, memDir: memoryDir(d.transcript_path), noteDir: deps.noteDir?.(d) ?? "", transcript: d.transcript_path });

const GIT_STATE = new Set(["commit", "push", "merge", "rebase", "reset", "switch", "checkout", "branch", "tag", "worktree", "cherry-pick", "revert", "am", "pull"]);
const BRANCH_FLAG = /^-[dDmM]$|^--(delete|move)$/;
// aws operations that change nothing.
const CLOUD_READ = /^((describe|get|list|show|head|filter|batch-get)-|(wait|tail|query|scan)$|assume-role)/;
// aws global flags that take the next word, so that word is not read as the service or operation.
const AWS_VALUE = /^--(region|profile|output|endpoint-url|query|color|ca-bundle|cli-read-timeout|cli-connect-timeout|cli-binary-format|cli-error-format)$/;

// A word that is a URL: with a scheme, a host and path, or a variable base.
const URL_WORD = /^(--url=)?([a-z][\w+.-]*:\/\/|\$[^/\s]*\/|([\w-]+\.)+[a-z]{2,}(:\d+)?\/|localhost\b)/i;
const idsIn = (words) => words.flatMap((w) => { const m = CLOUD_ID.exec(w); return [...(w.match(TICKET) ?? []).map((k) => `ticket:${k}`), ...(m ? [`cloud:${m[0]}`] : [])]; });

function gitEntry(t, cur) {
  const { dir, sub, a } = deps.gitParse(t, cur), repo = repoOf(dir);
  if (!repo || !GIT_STATE.has(sub) || (sub === "checkout" && a.includes("--"))) return null;
  if (sub === "worktree" && !["add", "remove", "prune", "move", "lock", "unlock", "repair"].includes(a[0])) return null;
  if (sub === "tag" && !(a.some((x) => /^-[a-zA-Z]*d|^--delete$/.test(x)) || (a.some((x) => !x.startsWith("-")) && !a.some((x) => /^-[a-zA-Z]*l|^--list$/.test(x))))) return null;
  const flag = a.find((x) => BRANCH_FLAG.test(x));
  if (sub === "branch" && !flag) return null;
  const now = branchOf(repo), top = repo.top, names = a.filter((x) => !x.startsWith("-"));
  let branches = GIT_HEAD.has(sub) || sub === "pull" ? [now] : [];
  if (sub === "branch") branches = [...names, ...(/m|M|move/.test(flag) && names.length < 2 ? [now] : [])];
  const named = names.filter((x) => x.includes("/")).map((x) => `remote:${top}:${x}`);
  // push and pull check only the remote-tracking refs of the branches they write.
  const written = [now, ...names.slice(1).flatMap((x) => x.replace(/^\+/, "").split(":"))].filter(Boolean);
  const remote = sub === "push" || sub === "pull" ? [...written.map((b) => `remote:${top}:*/${b}`), ...named] : ["merge", "rebase", "reset"].includes(sub) ? named : [];
  const origin = ["merge", "rebase", "pull", "cherry-pick", "reset"].includes(sub) ? a.some((w) => /(^|[^\w])origin\//.test(w)) : sub === "push";
  // Another worktree can't affect a commit or push here, only worktree commands and branch deletes.
  const trees = sub === "worktree" || /^(-[dD]|--delete)$/.test(flag ?? "");
  return { kind: "git", repo, sub, trees, branches: branches.filter(Boolean), remoteKeys: remote, origin };
}

// One entry per state-changing segment of the call, else [].
export function stateChanges(tool, input, cwd, memDir, branch) {
  if (tool === "SendMessage") return [{ kind: "message" }];
  if (tool !== "Bash") return [];
  const out = [], cmd = String(input?.command ?? "");
  for (const { t, cwd: cur, lost } of segments(cmd, cwd)) {
    if (t[0] === "git") { const e = gitEntry(t, cur); if (e) out.push({ ...e, unsure: hidesRepo(t, lost) }); }
    if (memDir) for (const file of memWrites(memDir, cur, t)) out.push({ kind: "memory", file });
    const a = t.slice(1);
    const op = a.filter((w, i) => !w.startsWith("-") && !AWS_VALUE.test(a[i - 1]))[1];
    // Auto-merge only sets a flag: the pull request stays open.
    const sub = t[2] === "merge" && a.some((w) => /^--(disable-)?auto$/.test(w)) ? "edit" : t[2];
    const logKind = t[0] !== "gh" ? null : t[1] === "pr" && ["merge", "edit", "close"].includes(t[2]) ? `pr-${sub}` : t[1] === "run" && ["rerun", "cancel"].includes(t[2]) ? "run-edit" : null;
    if (logKind) {
      out.push({ kind: "gh", fact: ghKey(t, cur, branchIn(cur, cwd, branch, lost)), logKind });
    } else if ((t[0] === "aws" && op && !CLOUD_READ.test(op)) || (t[0] === "curl" && curlWrites(a))) {
      // A ticket in a curl URL is the one written; others in the command are only mentioned.
      const urls = t[0] === "curl" ? idsIn(t.filter((w) => URL_WORD.test(w))) : [];
      const ids = urls.some((k) => k.startsWith("ticket:")) ? urls : idsIn(t);
      // run-instances only references the ids in it.
      out.push({ kind: t[0] === "aws" ? "cloud" : "ticket", facts: ids.length ? ids : [`tool:${t[0]}`], ...(op === "run-instances" && { quiet: true }) });
    }
  }
  return out;
}

const ago = (ms) => { const h = Math.floor(ms / HOUR_MS); return h >= 1 ? `${h}h` : `${Math.floor(ms / 60000)} min`; };

// Asked in the block itself: a rule only in session-start text got the line in about half of blocks.
const CITE_ASK = " Add one italic line at the end of the reply, right above **Next:** if it has one, such as `*vigil: blocked the commit, main got new commits; re-read with git log, then committed.*`.";

// The first key that differs from what Claude last saw, as deny text, else null.
function blockOf(e, s, fp, d, who) {
  const snap = s.snap, was = (k) => snap[k], cur = (k) => fp[k] ?? ABSENT;
  const differs = (k) => was(k) && was(k).v !== cur(k);
  if (e.kind === "memory") {
    const k = `memory:${basename(e.file)}`;
    if (!(snap[k] === undefined ? cur(k) !== ABSENT : differs(k))) return null;
    const rec = who(k, snap[k]?.seen ?? firstSeenOf(snap, Date.now()));
    return `Blocked: ${e.file} changed since you last saw it at ${hhmm(snap[k]?.seen ?? Date.now())}${rec ? `, ${byText(rec, false)}` : ""}. Run cat ${e.file} with Bash, then retry.`;
  }
  if (e.kind === "gh") {
    const f = s.foreign?.[e.fact], read = s.reads?.find((r) => r.key === e.fact), parts = f && read && keyParts(e.fact);
    if (!parts) return null;
    const [, kind, repo, , n] = parts;
    const other = /^[^/]+\/[^/]+$/.test(repo) && repo !== repoKeyOf([], d.cwd ?? process.cwd()).repo ? ` -R ${repo}` : "";
    return `Blocked: ${prLabel(e.fact)} ${VERB[f.kind]} ${byText(f, true)}, after you last read it at ${hhmm(read.at)}. Run gh ${kind} view ${n}${other}, then retry.`;
  }
  if (e.kind === "ticket" || e.kind === "cloud") {
    const k = realFacts(e.facts).find((x) => s.foreign?.[x] && s.reads?.some((r) => r.key === x));
    if (!k) return null;
    const f = s.foreign[k], label = factLabel(k);
    return `Blocked: ${label} ${VERB[f.kind]} ${byText(f, true)}, after you last read it at ${hhmm(s.reads.find((r) => r.key === k).at)}. Run a read of ${label}, then retry.`;
  }
  if (e.kind !== "git" || e.unsure) return null;
  const top = e.repo.top, folder = basename(top), head = `head:${top}`;
  if (!snap[head]) return null;
  const keys = [head, ...(e.trees ? [`worktrees:${top}`] : []), ...e.branches.map((b) => `ref:${top}:${b}`), ...e.remoteKeys.flatMap((k) => (k.includes("*") ? [...new Set([...Object.keys(fp), ...Object.keys(snap)])].filter((x) => { const [a, b] = k.split("*"); return x.startsWith(a) && x.endsWith(b); }) : [k]))];
  const k = keys.find((x) => (snap[x] ? differs(x) : cur(x) !== ABSENT));
  if (!k) return null;
  const read = repoOf(d.cwd ?? process.cwd())?.top === top ? "" : ` -C ${top}`;
  const rec = who(k, snap[k]?.seen ?? firstSeenOf(snap, Date.now()));
  const tail = (detail, cmd) => `Blocked: ${detail.fact} changed since you last saw it at ${hhmm(snap[k]?.seen ?? Date.now())}, ${detail.why}${rec ? `, ${byText(rec, false)}` : ""}. Run git${read} ${cmd}, then retry.`;
  if (k === head) {
    const a = branchName(snap[k].v), b = branchName(cur(k));
    const why = cur(k) === ABSENT ? "the repo is gone" : a === null || b === null || a !== b ? `from ${a ?? "detached"} to ${b ?? "detached"}` : `${b} has new commits`;
    return tail({ fact: `the branch in ${folder}`, why }, "branch --show-current");
  }
  const name = k.split(":").slice(2).join(":");
  if (k.startsWith("worktrees:")) return tail({ fact: `the worktree list of ${folder}`, why: "a worktree was added or removed" }, "worktree list");
  return tail({ fact: `${k.startsWith("ref:") ? "branch" : "remote ref"} ${name} in ${folder}`, why: "it moved" }, "status");
}

// Reminders for what Claude read long ago; only when nothing blocked.
function remindersOf(entries, s, now) {
  const parts = [], reads = Object.fromEntries((s.reads ?? []).map((r) => [r.key, r.at]));
  const old = (k) => (reads[k] !== undefined && now - reads[k] > AGE_LIMIT_MS ? ago(now - reads[k]) : null);
  for (const e of entries) {
    for (const k of e.kind === "gh" ? [e.fact] : e.facts ?? []) { const t = old(k); if (t) parts.push(`${k?.startsWith("pr:") ? prLabel(k) : k} was last read ${t} ago`); }
    if (e.kind === "git" && e.origin && !e.unsure) {
      const age = fetchAgeMs(e.repo);
      if (age !== null && age > AGE_LIMIT_MS) parts.push(`${basename(e.repo.top)} was last fetched ${ago(age)} ago`);
    }
  }
  return parts.length ? [`Reminder: ${parts.join("; ")}.`] : [];
}

export function vigilPreTool(d, dir) {
  const memDir = memoryDir(d.transcript_path), noteDir = deps.noteDir?.(d) ?? "", p = d.tool_input?.file_path ?? d.tool_input?.notebook_path;
  const now = Date.now(), recs = actions.findLines(dir, firstSeenOf(read(dir, d.session_id).snap, now), now);
  const writing = WRITE_TOOLS.has(d.tool_name) && typeof p === "string";
  const f = writing && memDir ? fileIn(memDir, resolve(p), ".md") : null;
  const nf = writing && noteDir ? fileIn(noteDir, resolve(p), ".md") ?? fileIn(noteDir, resolve(p), ".txt") : null;
  if (WRITE_TOOLS.has(d.tool_name) && typeof p === "string") {
    // Our own write is not a change: drop the Bash read of the same file.
    const key = `file:${resolve(p)}`;
    // Logged before the file changes, so a failed call still leaves a line.
    if (f) writeLog(d, dir, "memory", [`memory:${f}`]);
    if (nf) writeLog(d, dir, "note", [`note:${nf}`]);
    update(dir, d.session_id, (s) => ({ ...s, ...((f || nf) && { pending: { ...s.pending, ...(f && { [f]: true }), ...(nf && { [`note:${nf}`]: true }) } }), wrote: [...(s.wrote ?? []).filter((x) => x !== resolve(p)), resolve(p)].slice(-100), reads: (s.reads ?? []).filter((r) => r.key !== key) }));
  }
  const noteList = noteChanges(d, dir, undefined, recs), notes = [...noteList], res = { notes };
  const cwd = d.cwd ?? process.cwd(), branch = cwdBranch(cwd);
  const entries = stateChanges(d.tool_name, d.tool_input, cwd, memDir, branch);
  // A gh read changes nothing but still needs the branch as it is now.
  const gh = bashSegments(d, cwd).some(({ t }) => t[0] === "gh");
  if (!entries.length && !gh) return res;
  const id = d.tool_use_id ?? "";
  const ok = update(dir, d.session_id, (s) => {
    if (!s.snap) return s;
    const repos = [...reposOf(d, s), ...entries.map((e) => e.repo)], ctx = ctxOf(d), fp = fingerprints(repos, ctx);
    fillNewRepos(s, fp, Date.now());
    // A denied or cancelled call gets no PostToolUse, so a denied one is dropped here and the rest are capped.
    for (const e of entries) { const b = blockOf(e, s, fp, d, namer(d, recs, fp, s.snap, repos, ctx)); if (b) { res.deny = b + CITE_ASK; delete s.calls?.[id]; return s; } }
    const git = entries.some((e) => e.kind === "git");
    if (git || gh) {
      const { [id]: mine, ...rest } = s.calls ?? {};
      s.calls = Object.fromEntries(Object.entries({ ...rest, [id]: { ...mine, cwd, ...(git && { before: fp }), ...(gh && { branch }) } }).slice(-20));
    }
    notes.push(...remindersOf(entries, s, Date.now()));
    return s;
  });
  // A lock timeout never blocks.
  if (!ok) { delete res.deny; res.notes = noteList; }
  return res;
}

// A guard rule denied the call after vigilPreTool stored it, and no PostToolUse will drop it.
export function vigilDenied(d, dir) {
  update(dir, d.session_id, (s) => { delete s.calls?.[d.tool_use_id ?? ""]; return s; });
}

// failed: a PostToolUseFailure event; it refreshes what the command touched but records no reads.
export function vigilPostTool(d, dir, failed = false) {
  const ctx = ctxOf(d), now = Date.now();
  // A background call has not finished, so it has read and written nothing yet.
  const running = String(d.tool_input?.run_in_background) === "true" || !!d.tool_response?.backgroundTaskId;
  update(dir, d.session_id, (s) => {
    // The command resolves from where it started: cwd here can be where its own cd left it.
    const id = d.tool_use_id ?? "", { before, branch, cwd = d.cwd ?? process.cwd() } = s.calls?.[id] ?? {};
    delete s.calls?.[id];
    if (!failed && d.tool_name === "Bash") recordBash(s, String(d.tool_input?.command ?? ""), cwd, ctx.memDir, ctx.noteDir, now, branch, running, d.session_id);
    else if (!failed && d.tool_name === "ListAgents") recordPeers(s, d.tool_response, d.session_id, now);
    if (d.tool_name === "Bash" && !running) acceptOwnFiles(s, String(d.tool_input?.command ?? ""), now);
    if (d.tool_name === "SendMessage") writeLog(d, dir, "message", []);
    const entries = stateChanges(d.tool_name, d.tool_input, cwd, ctx.memDir, branch);
    const memKeys = entries.filter((e) => e.kind === "memory").map((e) => `memory:${e.file}`);
    if (memKeys.length) writeLog(d, dir, "memory", [...new Set(memKeys)]);
    if (!failed && !running) {
      for (const e of entries) {
        if (e.kind === "gh" && e.fact) writeLog(d, dir, e.logKind, [e.fact]);
        const ids = (e.kind === "ticket" || e.kind === "cloud") && !e.quiet ? realFacts(e.facts) : [];
        if (ids.length) writeLog(d, dir, e.kind, ids);
      }
      const made = createKeys(d, cwd, branch);
      if (made) writeLog(d, dir, "pr-create", made);
    }
    if (!s.snap) return s;
    const plan = d.tool_name === "Bash" ? refreshPlan(String(d.tool_input?.command ?? ""), cwd, ctx.memDir, ctx.noteDir) : [];
    const fp = fingerprints([...reposOf(d, s), ...plan.map((e) => e.repo)], ctx);
    // A "?" key is refreshed only when new to the snapshot: switching to a branch must not accept a foreign move of it.
    const keep = (k) => !k.startsWith("?") || !s.snap[k.slice(1)] || s.snap[k.slice(1)].v === ABSENT;
    // Own changes are judged against what PreToolUse saw: the snapshot can also hold another actor's change.
    const logKeys = new Set();
    for (const e of before ? plan.filter((x) => x.write) : []) {
      for (const p of e.keys.filter(keep).map((k) => k.replace(/^\?/, ""))) {
        for (const k of Object.keys({ ...before, ...fp })) if (matches(k, p) && (fp[k] ?? ABSENT) !== (before[k] ?? ABSENT)) logKeys.add(logKeyOf(k, e.repo));
      }
    }
    logKeys.delete(null);
    fillNewRepos(s, fp, now);
    settleBackground(s, fp, d, dir, now, logKeys);
    if (running) {
      // Worktrees share remote refs, so a push counts only the ones it writes.
      const moving = plan.filter((e) => e.write || e.sub === "fetch").map((e) => ({ ...e, keys: e.sub === "push" ? e.remoteKeys : e.keys.filter(keep).map((k) => k.replace(/^\?/, "")) }));
      const before = {}, logs = {};
      for (const { repo, keys } of moving) for (const k of Object.keys(fp)) if (keys.some((p) => matches(k, p))) { before[k] = fp[k]; logs[k] = reflogSize(repo, k); }
      if (moving.length) s.bg = { ...s.bg, [id]: { at: now, since: now, plan: moving, before, logs } };
    }
    // The path was hidden, so only what moved during this call, in any watched repo, is its own; an older change stays foreign.
    const at = (o, k) => o?.[k] ?? ABSENT;
    for (const e of plan) if (e.unsure) e.keys = Object.keys({ ...before, ...fp }).filter((k) => /^(head|ref|remote|fetch|worktrees):/.test(k) && at(fp, k) !== at(before, k) && (s.snap[k]?.v ?? ABSENT) === at(before, k));
    const links = plan.flatMap((e) => (e.repo && e.keys.includes(`head:${e.repo.top}`) ? linksInto(fp, e.repo) : []));
    refresh(s, fp, [...plan.flatMap((e) => (e.write || e.sub === "fetch" ? inWorktrees(s, e.keys, e.repo, fp, e.write ? before ?? {} : null) : e.keys)).filter(keep).map((k) => k.replace(/^\?/, "")), ...links], now);
    acceptPending(s, fp, now);
    if (logKeys.size) writeLog(d, dir, "git", [...logKeys]);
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
    settleBackground(s, fp, d, dir, now);
    // Changes made since the last tool call stay unaccepted.
    for (const [k, v] of Object.entries(fp)) if (s.snap[k]?.v === v) s.snap[k].seen = now;
    delete s.pending;
    return s;
  });
}
