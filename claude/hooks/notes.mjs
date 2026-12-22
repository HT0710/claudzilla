import { closeSync, lstatSync, existsSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export const NOTE_DIR = ".claude/notes";

const text = (p) => { try { return readFileSync(p, "utf8"); } catch { return undefined; } };
const abs = (base, p) => (isAbsolute(p) ? p : resolve(base, p));

function head(p, n) {
  const fd = openSync(p, "r");
  try {
    const buf = Buffer.alloc(n);
    return buf.toString("utf8", 0, readSync(fd, buf, 0, n, 0));
  } finally { closeSync(fd); }
}

export function startDirOf(transcript, fallback) {
  try {
    for (const line of head(transcript, 65536).split("\n")) {
      try {
        const row = JSON.parse(line);
        if (typeof row?.cwd === "string") return row.cwd;
      } catch { /* partial or non-JSON row */ }
    }
  } catch { /* no transcript */ }
  return fallback;
}

export function noteRoot(startDir) {
  let top = startDir;
  for (;;) {
    let gitdir;
    try {
      const g = join(top, ".git");
      if (statSync(g).isDirectory()) gitdir = g;
      else { const m = /^gitdir:\s*(.+)$/m.exec(text(g) ?? ""); if (m) gitdir = abs(top, m[1].trim()); }
    } catch { /* no .git here */ }
    if (gitdir) {
      const cd = text(join(gitdir, "commondir"))?.trim();
      const common = cd ? abs(gitdir, cd) : gitdir;
      return common.endsWith("/.git") ? common.slice(0, -5) || "/" : top;
    }
    if (dirname(top) === top) return startDir;
    top = dirname(top);
  }
}

const memo = new Map();
export function folderFor(transcript, cwd) {
  const key = `${transcript}|${cwd}`;
  if (!memo.has(key)) memo.set(key, join(noteRoot(startDirOf(transcript, cwd)), NOTE_DIR));
  return memo.get(key);
}

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
function age(ms, now) {
  const d = Math.max(0, now - ms);
  if (d < MIN) return "now";
  if (d < HOUR) return `${Math.floor(d / MIN)}m`;
  if (d < DAY) return `${Math.floor(d / HOUR)}h`;
  if (d < 100 * DAY) return `${Math.floor(d / DAY)}d`;
  if (d < 365 * DAY) return `${Math.floor(d / (7 * DAY))}w`;
  return `${Math.floor(d / (365 * DAY))}y`;
}

export function indexText(folder, now, budget) {
  const files = [];
  try {
    for (const e of readdirSync(folder, { withFileTypes: true })) {
      if (!e.name.endsWith(".md") && !e.name.endsWith(".txt")) continue;
      try {
        const p = join(folder, e.name), st = lstatSync(p);
        if (st.isFile()) files.push({ p, name: e.name, mtime: st.mtimeMs });
      } catch { /* vanished */ }
    }
  } catch { /* no folder */ }
  if (!files.length) return `Notes: none yet in ${folder}.`;
  files.sort((a, b) => b.mtime - a.mtime);
  let out = `Notes (short-term, in ${folder}/; read a body when the ask needs it):`;
  let shown = 0;
  for (const f of files) {
    let first = "";
    try { first = head(f.p, 4096).split("\n").map((l) => l.trim()).find(Boolean) ?? ""; } catch { /* unreadable */ }
    const line = `\n- ${f.name} · ${age(f.mtime, now)} · ${[...first].slice(0, 80).join("")}`;
    const rest = files.length - shown - 1;
    const tail = rest ? `\n…and ${rest} more` : "";
    if (shown >= 20 || out.length + line.length + tail.length > budget) break;
    out += line;
    shown++;
  }
  if (shown < files.length) out += `\n…and ${files.length - shown} more`;
  return out.slice(0, Math.max(0, budget));
}

export function realOf(p) {
  const tail = [];
  let cur = resolve(p);
  while (!existsSync(cur) && dirname(cur) !== cur) { tail.unshift(cur.slice(dirname(cur).length + 1)); cur = dirname(cur); }
  try { cur = realpathSync(cur); } catch { /* keep */ }
  return tail.length ? join(cur, ...tail) : cur;
}
