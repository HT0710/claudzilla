#!/usr/bin/env node
// Blocks the third search of a turn with no Agent call; hook half of the Steward (agent routing) experimental feature.
import { appendFileSync, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

// A search command at the start of a part, after shell keywords, VAR= settings, xargs or a path.
const SEARCH_START = /^(\s*(do|then|else|!|\{|xargs(\s+-\S+)*|\w+=\S*)\s)*\s*(\S*\/)?(git\s+)?(grep|rg|find|fd|ag|ack)(\s|$)/;
const RECURSIVE = /\s-\w*[rR]|\s--(dereference-)?recursive/;
const PREFIX = /^(\s*(do|then|else|!|\{|xargs(\s+-\S+)*|\w+=\S*)\s)*\s*(\S*\/)?/;
const SCAN_START = new RegExp(PREFIX.source + /(sed|awk|tree|git\s+ls-files)(\s|$)/.source);
// Delegating a 1-2 search lookup cost the same and took twice as long (routing eval, 2026-11-10).
const FREE = 2;
const MSG = "steward: Third search this turn with no Agent call. Delegate the lookup: Agent(subagent_type: atlas, model: haiku, effort: low) with the question and file:line quotes asked. Rewriting it as cat | grep, sed, awk, ls or git ls-files counts too. Never skip the lookup instead: delegate it. Add one italic line at the end of the reply, right above **Next:** if it has one, such as `*steward: blocked my third search; atlas found the caller at register.tsx:2341.*`, or if you still skipped it, `*steward: blocked my third search; skipped the lookup, answered from GUIDE.md alone, callers unverified.*`. Read of a known path, and grep inside one known file, stay allowed. When it answers, check hits by reading the cited file:line; never re-run its search. Empty or weak result: retry the agent on sonnet. A lookup for every use, caller or mention across files starts with atlas from the first search. When atlas is not in the agent list, use Explore instead.";

// Same-length blanking keeps every index in `bare` pointing at the same character in `cmd`.
const blank = (m) => m.replace(/[^\n]/g, "_");
const blankAll = (m) => "_".repeat(m.length);

try {
  // Drain stdin first so a large event never meets a closed pipe on the early exits.
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  // The effort eval's routing-off runs disallow Agent, so this guard would block every search there.
  if (process.env.EVAL_ROUTING === "off") process.exit(0);
  const { isOn } = await import("./experimental.mjs");
  if (!isOn("steward")) process.exit(0);
  const d = JSON.parse(raw);
  if (!d.session_id) process.exit(0);
  // Per user and private, because tmpdir is shared on Linux: another user's planted dir or symlink would get our writes.
  const uid = process.getuid?.();
  const dir = join(tmpdir(), `delegate-nudge-${uid ?? "u"}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  if (!st.isDirectory() || (uid !== undefined && st.uid !== uid) || st.mode & 0o077) process.exit(0);
  const file = join(dir, String(d.session_id).replace(/[^\w-]/g, ""));
  // Relative paths resolve from the last plain `cd` in the command, not only the session cwd.
  let base = d.cwd ?? ".";
  const abs = (p) => resolve(base, p.replace(/^["']|["']$/g, "").replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, homedir()));
  const isFile = (p) => { try { return statSync(abs(p)).isFile(); } catch { return false; } };
  const isPath = (p) => { try { statSync(abs(p)); return true; } catch { return false; } };
  const cmd = d.tool_input?.command ?? "";
  // Heredoc bodies, escapes, quoted text and fd redirects are data, not commands.
  const bare = cmd
    .replace(/(<<-?\s*(['"]?)(\w+)\2[^\n]*\n)([\s\S]*?\n[ \t]*\3[ \t]*(?=\n|$))/g, (_, head, _q, _w, body) => head + blankAll(body))
    .replace(/\\./g, blankAll)
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, blank)
    .replace(/\d*>&\d+/g, blankAll)
    .replace(/&>/g, " >");
  const segs = [];
  let at = 0, sep = "";
  for (const m of bare.matchAll(/&&|\|\||[;|&\n()`]/g)) { segs.push([at, m.index, sep]); at = m.index + m[0].length; sep = m[0]; }
  segs.push([at, cmd.length, sep]);
  // Word spans come from bare, so quoted words (all "_") never split into fake paths.
  const argsOf = (a, b) => [...bare.slice(a, b).matchAll(/\S+/g)].slice(1).filter((m) => !/^_+$/.test(m[0]) && !m[0].startsWith("-") && !/^\d*[<>]/.test(m[0])).map((m) => cmd.slice(a + m.index, a + m.index + m[0].length));
  // Named files are known paths, so reading several stays free; a glob is an unknown set of files.
  const glob = (a, b) => argsOf(a, b).some((x) => /[*?]/.test(x));
  const many = (a, b) => glob(a, b) || argsOf(a, b).filter(isPath).length >= 2;
  // Every search part is a non-recursive grep whose last word is one existing file: lookups in known files.
  let anySearch = false, prev = null;
  const vars = new Map(), written = new Set(), plain = (w) => w.replace(/["']/g, "");
  const knownFiles = segs.every(([a, b, before]) => {
    const s = bare.slice(a, b);
    const set = /^\s*(\w+)=(\S+)\s*$/.exec(cmd.slice(a, b));
    if (set && !/\$\(|`|[*?]/.test(set[2])) vars.set(set[1], set[2]);
    const cd = /^\s*cd\s+(\S+)\s*$/.exec(cmd.slice(a, b));
    if (cd) base = abs(cd[1]);
    for (const m of s.matchAll(/(?:>>?|^\s*tee\s+(?:-a\s+)?)\s*(\S+)/g)) written.add(plain(cmd.slice(a + m.index + m[0].length - m[1].length, a + m.index + m[0].length)));
    const upstream = prev; prev = [a, b];
    const piped = before === "|";
    // Env words and a path prefix still run the command; xargs does not strip, it adds files.
    const run = s.replace(/^(\s*\w+=\S*\s)*\s*(\S*\/)?/, "");
    if (piped && upstream && /^(grep|rg|awk|sed)\s/.test(run)) {
      const us = bare.slice(...upstream).replace(PREFIX, "");
      // grep -v drops lines and looks for nothing; awk or sed after a listing picks fields, not files.
      const finder = /^(grep|rg)\s/.test(run) && !/\s-\w*v/.test(s);
      const lists = /^(git\s+ls-files|tree)\b/.test(us) || /^ls\b/.test(us) && (/\s-\w*R|\s--recursive/.test(us) || many(...upstream));
      if (finder && lists || /^(cat|head|tail)\b/.test(us) && glob(...upstream) && (finder || /^(awk|sed)\s/.test(run))) { anySearch = true; return false; }
    }
    if (!piped && SCAN_START.test(s)) {
      const us = s.replace(PREFIX, "");
      if (/^tree\b/.test(us)) { anySearch = true; return false; }
      // A plain listing is an overview like ls; a glob, quoted or not, makes it a file search.
      if (/^git\s+ls-files\b/.test(us)) {
        if (/[*?]/.test(cmd.slice(a, b))) { anySearch = true; return false; }
        return true;
      }
      if (/\s(-\w*i|--in-place)\b/.test(us)) return true;
      if (glob(a, b)) { anySearch = true; return false; }
      return true;
    }
    // find -delete is a clean-up, not a lookup.
    if (!SEARCH_START.test(s) || /^find\s(.*\s)?-delete(\s|$)/.test(run)) return true;
    const plainGrep = /^grep\s/.test(run) && !RECURSIVE.test(s);
    // A grep fed by a pipe filters that output; it searches no files.
    if (plainGrep && piped) return true;
    anySearch = true;
    const words = cmd.slice(a, b).replace(/\s\d*>>?\s*\S+/g, "").trim().split(/\s+/);
    const last = words.pop(), ref = /^["']?\$\{?(\w+)\}?["']?$/.exec(last)?.[1];
    // A file this command writes may not exist yet, and its path may hold a variable.
    return plainGrep && (written.has(plain(last)) && !glob(a, b) ||isFile(vars.get(ref) ?? last));
  });
  const search = (d.tool_name === "Grep" && !isFile(d.tool_input?.path ?? "")) || d.tool_name === "Glob" || (d.tool_name === "Bash" && anySearch && !knownFiles);
  if (d.hook_event_name === "UserPromptSubmit") writeFileSync(file, "");
  else if (!d.agent_id && d.tool_name === "Agent") appendFileSync(file, "A");
  else if (!d.agent_id && search) {
    // Append, not read-then-write: parallel calls would race on a counter.
    appendFileSync(file, ".");
    const seen = readFileSync(file, "utf8");
    if (!seen.includes("A") && seen.length > FREE) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: MSG } }));
    }
  }
} catch { /* a guard bug must never break a tool call */ }
