#!/usr/bin/env node
// Enforces claudzilla rules (claude/rules/*.md) at the moment they apply.
// Fails open: a guardrail, not security.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const BURSAR_RULE = 1;
const VERIFY = "verification-before-completion";
const MSG = {
  debugTrigger: "Auto: invoke superpowers:systematic-debugging; stop after Phase 3, fix on go.",
  reviewTrigger: "Auto: invoke superpowers:receiving-code-review.",
  debugGate: "Debug turn: systematic-debugging stops at Phase 3 — propose the fix and wait for go unless the user asked for a direct edit.",
  writing: "Writing rule (writing.md): this text breaks it.",
  doneClaim: "Claimed done without verification-before-completion. No command ran after your last edit: run a check (tests, build) and report its output, or invoke superpowers:verification-before-completion if unsure what to check.",
};
// Keyword and claim matches can't read intent; the model judges. MSG stays whole inside so firedRules counts old and new fires.
const COND = {
  debugTrigger: ["If the prompt reports a bug, test fail or unexpected behaviour:", "Otherwise ignore this reminder."],
  debugGate: ["If this turn debugs a reported bug:", "Otherwise ignore this reminder."],
  doneClaim: ["If this reply claims this turn's work done, fixed or passing:", "Otherwise reply only: no claim."],
};
const nudge = (k, post = COND[k][1]) => `${COND[k][0]} ${MSG[k]} ${post}`;
const FLAG = {
  doneClaim: "claimed done without verification-before-completion: no check ran after the last edit",
  tldr: "missing TL;DR",
  tldrExtra: "TL;DR label on a reply that needs none",
  nextLabel: "plain Next: or Picks: label, not bold",
  emoji: "decorative emoji",
  brInTable: "<br> in table cell",
  boxAlign: "diagram box edge misaligned",
  tableWidth: "table wider than the chat",
  intentReport: `skipped the side panel report (\`mcp__margin__intent\`)`,
};
const INTENT_TOOL = "mcp__margin__intent";
// Task notifications, subagent hand-backs and peer-session messages arrive as prompts; their words are not the user's.
const MACHINE_PROMPT = /^(?:<task-notification>|<agent-message[ >]|<cross-session-message[ >]|Another Claude session sent a message:|\[Cross-session)/;

// Config: built-in defaults ← ~/.claude/claudzilla.json ← <repo>/.claude/claudzilla.json ← <repo>/.claude/claudzilla.local.json
const GATE = ["deny", "remind", "off"];
// ask: the person approves or cancels in the permission prompt, which lists what the command loses.
const HOLD = ["ask", ...GATE];
const LEVELS = {
  pushVerify: GATE, prSkill: GATE, forcePush: HOLD, discard: HOLD, hookBypass: HOLD, mainCommit: GATE,
  commitSubject: GATE, writing: GATE, sessionLink: GATE, envStaged: GATE, worktreePath: GATE, quoteGlob: GATE, mergeChecks: GATE,
  debugTrigger: ["remind", "off"], reviewTrigger: ["remind", "off"], debugGate: ["remind", "off"], commitBody: ["remind", "off"], releaseSync: ["remind", "off"],
  specExclude: ["on", "off"], nearLimit: ["ask", "continue"],
  doneClaim: ["now", "flag", "off"], tldr: ["flag", "off"], nextLabel: ["flag", "off"], emoji: ["flag", "off"], brInTable: ["flag", "off"], boxAlign: ["flag", "off"], tableWidth: ["flag", "off"],
};
const DEFAULTS = {
  rules: { ...Object.fromEntries(Object.entries(LEVELS).map(([id, l]) => [id, l[0]])), writing: "remind", releaseSync: "off" },
  keywords: {
    debug: ["bug", "error", "fail", "broken", "crash", "exception", "traceback", "not working", "doesn't work", "doesnt work"],
    review: ["code review", "review comment", "review feedback", "reviewer said", "reviewer says", "PR comment"],
  },
  commitTypes: ["feat", "fix", "refactor", "chore", "docs", "test"],
  subjectMax: 50,
  tldrMinLines: 10,
  allowMain: false,
  reviewNudge: true,
  autoUpdate: true,
  compactNudge: 150000,
  coldCompact: 2,
  trace: true,
};
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const posInt = (v) => Number.isInteger(v) && v >= 1;
const PARAMS = {
  commitTypes: [(v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && /^[a-z]+$/.test(x)), "expected non-empty array of lowercase words"],
  subjectMax: [posInt, "expected integer >= 1"],
  tldrMinLines: [posInt, "expected integer >= 1"],
  allowMain: [(v) => typeof v === "boolean", "expected true or false"],
  reviewNudge: [(v) => typeof v === "boolean", "expected true or false"],
  autoUpdate: [(v) => typeof v === "boolean" || v === "preview", 'expected true, false or "preview"'],
  compactNudge: [(v) => Number.isInteger(v) && v >= 0, "expected integer >= 0 (0 = off)"],
  coldCompact: [(v) => typeof v === "number" && v >= 0, "expected number >= 0 (0 = never auto compact)"],
  trace: [(v) => typeof v === "boolean", "expected true or false"],
};
// Pane text per setting, in the order the settings pane lists them.
const flagDesc = (t) => `A reply with ${t} gets flagged on your next prompt.`;
const DESCRIBE = {
  "rules.forcePush": "A force push waits for your Yes in a permission prompt that lists the remote commits it would drop.",
  "rules.discard": "reset --hard, clean and stash drop wait for your Yes, listing the changed files, removed files or stash entry they would lose.",
  "rules.hookBypass": "git commit --no-verify or -n, and git push --no-verify, wait for your Yes, because they skip the repo's git hooks.",
  "rules.pushVerify": "A push or new PR waits until verification ran this turn, followed by a check such as tests or a build.",
  "rules.prSkill": "Opening or editing a PR waits until the pr skill ran.",
  "rules.mainCommit": "A commit on main or master is held: branch first. allowMain turns it off for a solo repo.",
  "rules.commitSubject": "A commit subject longer than subjectMax, or without one of commitTypes, is held.",
  "rules.writing": "A commit message, gh pr or gh issue body, or .md edit that breaks writing.md gets a reminder. Set deny to hold the commit or body.",
  "rules.sessionLink": "A commit or PR text that holds a Claude session link is held.",
  "rules.envStaged": "A commit with a .env file staged is held.",
  "rules.worktreePath": "git worktree add inside the repo is held; worktrees go at ../<repo>-<slug>.",
  "rules.quoteGlob": "In zsh, an unquoted * or ? in --include= and similar is refused, because zsh stops before grep runs.",
  "rules.mergeChecks": "gh pr merge is held unless every check on the PR passed or was skipped, so a cancelled or pending check does not pass as green.",
  "rules.debugTrigger": "A prompt that reports a bug reminds Claude to start systematic debugging.",
  "rules.reviewTrigger": "A prompt that quotes review feedback reminds Claude to use receiving-code-review.",
  "rules.debugGate": "On a debug turn, Claude proposes the fix and waits for your go.",
  "rules.commitBody": "On git commit, Claude is reminded about long body lines, a Verify line with no result, or a missing Why.",
  "rules.releaseSync": "Each gh pr merge in a repo with a release/* branch reminds Claude to rebase the newest release branch onto main.",
  "rules.doneClaim": 'A "done" with no check after the last edit: now sends the reply back for a check, flag adds a note on the next prompt.',
  "rules.specExclude": "Specs and plans under docs/chancery/ or docs/superpowers/ are added to .git/info/exclude when the repo tracks none.",
  "rules.nearLimit": "Bursar: continue gives a notice, not a Decision, for a job that will not fit the limit, and Claude wraps up near the limit. ask keeps the Decision.",
  "rules.tldr": flagDesc("a table or heading over tldrMinLines lines and no TL;DR label"),
  "rules.nextLabel": flagDesc("a plain Next: or Picks: label, not bold"),
  "rules.emoji": flagDesc("decorative emoji"),
  "rules.brInTable": flagDesc("<br> in a table cell"),
  "rules.boxAlign": flagDesc("a misaligned diagram box edge"),
  "rules.tableWidth": flagDesc("a table wider than the chat"),
  subjectMax: "Longest commit subject, in characters.",
  tldrMinLines: "Lines outside code blocks before a reply with a table or heading needs a TL;DR label.",
  allowMain: "Lets Claude commit to main or master, for a solo repo.",
  reviewNudge: "Shows the weekly /rule-review summary at startup.",
  autoUpdate: "At startup, fast-forwards the clone to the newest release tag and re-runs install.sh. preview follows the newest release branch.",
  trace: "Keeps the local trace in ~/.claude/claudzilla-trace/, used by /claudzilla report.",
  compactNudge: "Context size, in tokens, past which a finished step ends with a Compact line. 0 turns it off.",
  coldCompact: "Times compactNudge past which herald compacts on its own before the cache goes cold. 0 never does.",
  commitTypes: "Conventional Commits types a subject may start with.",
  "keywords.debug": "Phrases that make a prompt count as a bug report for debugTrigger.",
  "keywords.review": "Phrases that make a prompt count as review feedback for reviewTrigger.",
};
const RANGE = {
  subjectMax: { min: 1, max: 200, step: 1 },
  tldrMinLines: { min: 1, max: 100, step: 1 },
  compactNudge: { min: 0, max: 1000000, step: 10000 },
  coldCompact: { min: 0, max: 10, step: 0.5 },
};
const NEXT_SESSION = ["reviewNudge", "autoUpdate", "compactNudge", "coldCompact", "trace"];
const MACHINE_ONLY = ["autoUpdate", "trace"];

// One row per setting for the settings pane; `rulesGuard.` prefixes each path.
function describeSettings() {
  return Object.entries(DESCRIBE).map(([key, description]) => {
    const [group, id] = key.split(".");
    const row = { path: `rulesGuard.${key}` };
    if (id && group === "rules") Object.assign(row, { kind: "choice", choices: LEVELS[id], default: DEFAULTS.rules[id] });
    else if (id) Object.assign(row, { kind: "list", noun: "phrase", default: DEFAULTS.keywords[id] });
    else if (key === "autoUpdate") Object.assign(row, { kind: "choice", choices: [true, "preview", false], default: DEFAULTS[key] });
    else if (key === "commitTypes") Object.assign(row, { kind: "list", noun: "word", default: DEFAULTS[key] });
    else if (RANGE[key]) Object.assign(row, { kind: "number", range: RANGE[key], default: DEFAULTS[key] });
    else Object.assign(row, { kind: "bool", default: DEFAULTS[key] });
    return { ...row, description, applies: NEXT_SESSION.includes(key) ? "next session" : "now", machineOnly: MACHINE_ONLY.includes(key) };
  });
}
const words = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x.trim() !== "");

function applyLayer(cfg, rg, file, warnings) {
  const bad = (key, why) => warnings.push(`${file}: rulesGuard.${key} ignored: ${why}`);
  for (const [k, v] of Object.entries(rg)) {
    if (k === "rules" || k === "keywords") {
      if (!isObj(v)) { bad(k, "expected an object"); continue; }
      for (const [id, x] of Object.entries(v)) {
        if (!Object.hasOwn(cfg[k], id)) continue;
        if (k === "rules" ? LEVELS[id].includes(x) : words(x)) cfg[k][id] = x;
        else bad(`${k}.${id}`, k === "rules" ? `expected ${LEVELS[id].join(" or ")}` : "expected non-empty array of strings");
      }
    } else if (Object.hasOwn(PARAMS, k)) {
      if (PARAMS[k][0](v)) cfg[k] = v; else bad(k, PARAMS[k][1]);
    }
  }
}

function loadConfig(dir) {
  const cfg = structuredClone(DEFAULTS), warnings = [];
  const files = [join(CONFIG_DIR, "claudzilla.json")];
  const top = dir ? repoOf(dir).top : "";
  if (top) files.push(join(top, ".claude", "claudzilla.json"), join(top, ".claude", "claudzilla.local.json"));
  for (const f of files) {
    let text;
    try { text = readFileSync(f, "utf8"); } catch { continue; }
    let j;
    try { j = JSON.parse(text); } catch { warnings.push(`${f} ignored: invalid JSON`); continue; }
    if (!isObj(j)) { warnings.push(`${f} ignored: not a JSON object`); continue; }
    if (j.rulesGuard === undefined) continue;
    if (!isObj(j.rulesGuard)) { warnings.push(`${f} ignored: rulesGuard is not an object`); continue; }
    applyLayer(cfg, j.rulesGuard, f, warnings);
  }
  return { cfg, warnings };
}

// Plurals and tenses only, so "fail" doesn't catch "failover".
// A keyword starting with a symbol (".env") has no \\b before it; require no word char instead.
// "without broken", "never crashes", "not a bug": negated mentions aren't reports. Same line only;
// "no" left out: "no it crashes", "no error shown" are reports.
const NEGATED = String.raw`(?<!\b(?:without|not|never)[ \t]+(?:(?:a|an|any|the|more)[ \t]+)?)`;
// Not RegExp.escape: it needs Node 24, and install.sh keeps an older node already on PATH.
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const keywordRe = (list) =>
  new RegExp(`${NEGATED}(?:${list.map((k) => (/^\w/.test(k) ? "\\b" : "(?<!\\w)") + escapeRe(k)).join("|")})(?:s|es|ed|ing|ure)?(?!\\w)`, "i");
// Records {why, level} for each rule that fires and isn't "off".
// Gates cleared by skills saved in state: with no usable state dir they could never clear, so they only remind.
const STATEFUL = ["pushVerify", "prSkill"];
const stateOk = () => { try { return !!stateDir(); } catch { return false; } };
const hitter = (cfg, hits) => (id, why, ask) => {
  if (why && cfg.rules[id] !== "off") hits.push({ why, level: ask ? "ask" : cfg.rules[id] === "deny" && STATEFUL.includes(id) && !stateOk() ? "remind" : cfg.rules[id] });
};

// Mentions inside `code` or quotes are not claims or triggers.
const unquote = (text) => text.replace(/`[^`\n]*`|"[^"\n]*"|“[^”\n]*”/g, "");
// "write the failing tests" is a TDD step, not a bug report.
const TDD_ASK = /\b(?:write|add|writing|adding)[ \t]+(?:(?:the|a|some|new)[ \t]+)?failing[ \t]+(?:[\w-]+[ \t]+)?tests?\b/gi;
const triggerText = (text) => unquote(text).replace(TDD_ASK, "");
const fresh = () => ({ skills: [], checked: false, debug: false, debugNudged: false, writingNudged: [], edited: false, ended: false, flags: [], judged: "", panel: false, reportFrom: -1 });
// Per user and private, because tmpdir is shared on Linux: another user's planted dir or symlink would get our writes or plant state.
// hud.pl and folio use the same dir and check.
function stateDir() {
  const uid = process.getuid?.();
  const dir = join(tmpdir(), `claudzilla-rules-${uid ?? "u"}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  if (!st.isDirectory() || (uid !== undefined && st.uid !== uid) || st.mode & 0o077) throw new Error("state dir not private");
  return dir;
}
const statePath = (sid) => join(stateDir(), `${String(sid).replace(/[^\w-]/g, "")}.json`);
// A subagent keeps its own skills and checks: its calls run beside the main chat's under the same session id.
const stateId = (d) => (d.agent_id ? `${d.session_id}-${d.agent_id}` : d.session_id);
function load(sid) {
  try { return { ...fresh(), ...JSON.parse(readFileSync(statePath(sid), "utf8")) }; } catch { return fresh(); }
}
function save(sid, s) {
  writeFileSync(statePath(sid), JSON.stringify(s));
}
const hasSkill = (s, name) => s.skills.some((k) => k === name || k.endsWith(`:${name}`));
const isVerify = (k) => k === VERIFY || k.endsWith(`:${VERIFY}`);
// Invoking the skill is not verifying: a check command must run after it.
const verified = (s) => hasSkill(s, VERIFY) && (s.checked || ranCheck());
// The transcript of the tool call under PreToolUse, for ranCheck.
let transcript = "";
// Results of calls that never ran: denied by a hook, or rejected by the user.
const NOT_RUN = /^(PreToolUse:|The user doesn't want to proceed)/;
// The Bash hook only sees git/gh commands (settings `if`), so a check run between them is
// found in the transcript: a finished Bash call after this turn's verify skill (or its prompt).
function ranCheck() {
  const ran = new Set(), lines = tailLines(transcript);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"tool_') && !lines[i].includes('"user"')) continue;
    let o;
    try { o = JSON.parse(lines[i]); } catch { continue; }
    if (o?.isSidechain) continue;
    const content = o?.message?.content;
    // The turn's prompt: a typed skill leaves no Skill call, and older turns never count.
    if (o?.type === "user" && !o.isMeta && !(Array.isArray(content) && content.some((c) => c.type === "tool_result"))) return false;
    if (!Array.isArray(content)) continue;
    for (const c of [...content].reverse()) {
      const text = typeof c.content === "string" ? c.content : c.content?.[0]?.text ?? "";
      if (c.type === "tool_result" && !NOT_RUN.test(text)) ran.add(c.tool_use_id);
      if (c.type !== "tool_use") continue;
      if (c.name === "Skill" && isVerify(String(c.input?.skill ?? ""))) return false;
      if (c.name === "Bash" && ran.has(c.id) && expand(String(c.input?.command ?? "")).some(isCheck)) return true;
    }
  }
  return false;
}
// What the handler emitted, for the trace. traceWrite is set in the hook main only: trace.mjs --session-start imports this file.
let emitted = null, traceWrite = () => {};
let overWarn = null, nearWarn = null;
// Vigil notes wait here until the next output: after the deny text on a deny, else before the rule's own lines.
const pendingNotes = [];
const out = (event, fields) => {
  if (pendingNotes.length) {
    const text = pendingNotes.splice(0).join("\n");
    fields = event === "PreToolUse" && fields.permissionDecision === "deny"
      ? { ...fields, permissionDecisionReason: `${fields.permissionDecisionReason}\n${text}` }
      : { ...fields, additionalContext: fields.additionalContext ? `${text}\n${fields.additionalContext}` : text };
  }
  for (const warn of [overWarn, nearWarn]) {
    if (warn?.line && !warn.sent && event === "PreToolUse" && fields.permissionDecision !== "deny" && fields.permissionDecision !== "ask") {
      fields = { ...fields, additionalContext: fields.additionalContext ? `${fields.additionalContext}\n${warn.line}` : warn.line };
      warn.sent = true;
    }
  }
  emitted = fields;
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: event, ...fields } })}\n`);
};
const deny = (reason) => out("PreToolUse", { permissionDecision: "deny", permissionDecisionReason: reason });
// null when git fails or times out, so a failed look never reads as nothing lost. `gitTimedOut`: the last run was killed at the timeout.
let gitTimedOut = false;
function gitOut(cwd, ...args) {
  gitTimedOut = false;
  try {
    return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) { gitTimedOut = !!e.signal; return null; }
}
const git = (cwd, ...args) => gitOut(cwd, ...args)?.trim() ?? "";
// One git run per folder per hook process (a run costs 25-110 ms on WSL /mnt/c); the branch is read from HEAD, so an unborn branch still has a top.
const repos = new Map();
function repoOf(dir) {
  if (!repos.has(dir)) {
    const [top = "", gd = ""] = (gitOut(dir, "rev-parse", "--show-toplevel", "--absolute-git-dir") ?? "").split("\n");
    let branch = "";
    // No git dir: a relative HEAD would read the hook's own folder. shortcut: a rev-parse timeout leaves no branch, so mainCommit stays quiet; hold it as envStaged does if that bites.
    if (gd) try { branch = readFileSync(join(gd, "HEAD"), "utf8").match(/^ref: refs\/heads\/(.+)/)?.[1].trim() ?? ""; } catch {}
    // A reftable repo's HEAD file is a stub naming `.invalid`; only git knows the branch there.
    if (branch === ".invalid") branch = git(dir, "symbolic-ref", "--short", "HEAD");
    repos.set(dir, { top: top.trim(), branch });
  }
  return repos.get(dir);
}
function gitOk(cwd, ...args) {
  try { execFileSync("git", ["-C", cwd, ...args], { timeout: 2000, stdio: "ignore" }); return true; } catch { return false; }
}

const TAIL = 1024 * 1024;
// Up to TAIL bytes of the transcript from byte `from` on: this turn's first lines. Undefined when there is no transcript.
function readFrom(path, from) {
  if (!path) return;
  let fd;
  try {
    fd = openSync(String(path), "r");
    const size = fstatSync(fd).size;
    if (size < from) return;
    const buf = Buffer.alloc(Math.min(size - from, TAIL));
    return buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, from));
  } catch { return; } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
// Margin enabled, installed and with intent reports on: the tool exists from the first prompt, before any call shows
// it. An install that failed leaves it enabled, with no tool to call.
// A project's settings can turn the plugin off, so they win over the user's.
function intentOn(cwd) {
  const read = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } };
  const user = read(join(CONFIG_DIR, "settings.json"));
  const enabled = Object.assign({}, user.enabledPlugins, ...["settings.json", "settings.local.json"].map((f) => read(join(cwd, ".claude", f)).enabledPlugins));
  const key = Object.keys(enabled).find((k) => k.startsWith("margin@") && enabled[k]);
  return !!read(join(CONFIG_DIR, "plugins", "installed_plugins.json")).plugins?.[key] && user.pluginConfigs?.[key]?.options?.intent !== false;
}
// The transcript's last TAIL bytes as lines; [] if unreadable.
function tailLines(path) {
  if (!path) return [];
  let fd;
  try {
    fd = openSync(String(path), "r");
    const { size } = fstatSync(fd), start = Math.max(0, size - TAIL), buf = Buffer.alloc(size - start);
    return buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, start)).split("\n");
  } catch { return []; /* no transcript */ } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
// Tokens in the prompt (what the statusline's ctx shows).
const promptTokens = (u) => [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].reduce((s, v) => s + (Number.isFinite(v) && v > 0 ? v : 0), 0);
// The newest main-thread reply row; "compact" if a compact came after it; null if the session has none.
function lastReply(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"usage"') && !lines[i].includes("compact_boundary")) continue;
    let o;
    try { o = JSON.parse(lines[i]); } catch { continue; }
    if (o?.subtype === "compact_boundary") return "compact";
    const u = o?.message?.usage;
    if (o?.type !== "assistant" || o.isSidechain || !u) continue;
    // synthetic replies (API errors, limits) carry all-zero usage
    if (promptTokens(u)) return o;
  }
  return null;
}
const HOUR = 3_600_000;
// TTL of the newest main-chat cache write; a pure cache read keeps it, as herald's ttlOf reads it.
function cacheTtl(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes("ephemeral_")) continue;
    let o;
    try { o = JSON.parse(lines[i]); } catch { continue; }
    const c = o?.message?.usage?.cache_creation;
    if (o?.type !== "assistant" || o.isSidechain || !c) continue;
    if (c.ephemeral_1h_input_tokens > 0) return HOUR;
    if (c.ephemeral_5m_input_tokens > 0) return 300_000;
  }
  return 0;
}
// A cold cache makes the turn's first call re-write the whole context, so Bursar's estimate needs it.
function cachePart(reply, lines, now, path) {
  if (reply === null) {
    // No reply in the tail means a new session only when the tail holds the whole file.
    try { if (statSync(String(path)).size > TAIL) return null; } catch { /* not written yet */ }
    return "cache cold, new session";
  }
  // The summary is new text, so the next call writes it whatever the TTL.
  if (reply === "compact") return "cache cold, after compact";
  const at = Date.parse(reply?.timestamp), ttl = cacheTtl(lines);
  if (!Number.isFinite(at) || !ttl) return null;
  const idle = `${Math.floor((now - at) / 60000)}m idle of ${ttl === HOUR ? "1h" : "5m"}`;
  if (now - at < ttl) return `cache warm, ${idle}`;
  const tokens = promptTokens(reply.message.usage);
  const usd = priceOf(reply.message.model, { cache_creation_input_tokens: tokens, cache_creation: ttl === HOUR ? { ephemeral_1h_input_tokens: tokens } : { ephemeral_5m_input_tokens: tokens } });
  return `cache cold, ${idle}${usd ? `, first call ~$${usd.toFixed(2)}` : ""}`;
}

// $ per 1% of each window by plan tier; the account's own fit wins.
const PLAN = { default_claude_ai: { "5h": 0.35, wk: 2.2 }, default_claude_max_5x: { "5h": 1.75, wk: 11 }, default_claude_max_20x: { "5h": 7, wk: 44 } };
// hud.pl writes these as key<TAB>value lines.
function readKv(path) {
  const o = {};
  for (const l of readFileSync(path, "utf8").split("\n")) { const i = l.indexOf("\t"); if (i > 0) o[l.slice(0, i)] = l.slice(i + 1); }
  return o;
}
function sessionHud(sid, k) {
  try { return readKv(join(stateDir(), `hud-${String(sid ?? "").replace(/[^\w-]/g, "") || "nosession"}`))[k]; } catch { return undefined; }
}
function sessionAcct(sid) {
  const a = sessionHud(sid, "acct");
  return /^[0-9a-f]{8}$/.test(a) ? a : null;
}
function sessionKeyLeft(sid) {
  const v = sessionHud(sid, "key_left");
  return v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
}
// "t:v,t:v" from hud.pl; a pair that is not two finite numbers is dropped.
function parseSamples(text) {
  const out = [];
  for (const pair of String(text ?? "").split(",")) {
    const [t, v] = pair.split(":").map((x) => (x.trim() === "" ? NaN : Number(x)));
    if (Number.isFinite(t) && Number.isFinite(v)) out.push({ t, v });
  }
  return out;
}
function accountRecord(acct) {
  try {
    const kv = readKv(join(stateDir(), `hud-acct-${acct}`)), rec = {};
    for (const k of ["5h", "5h_reset", "wk", "wk_reset"]) { const v = kv[k] === undefined || kv[k] === "" ? NaN : Number(kv[k]); if (Number.isFinite(v)) rec[k] = v; }
    if (typeof kv.tier === "string" && kv.tier) rec.tier = kv.tier;
    for (const w of ["5h", "wk"]) rec[w + "_samples"] = parseSamples(kv[w + "_samples"]);
    return rec;
  } catch { return {}; }
}
// A window past its reset has dropped; a value with no reset stays.
function windowValue(rec, w, nowSec) {
  const v = rec[w];
  if (v === undefined) return null;
  const r = rec[w + "_reset"];
  return r !== undefined && nowSec >= r ? null : v;
}
function readFit() {
  try { const f = JSON.parse(readFileSync(join(CONFIG_DIR, "claudzilla-fit.json"), "utf8")); return f && typeof f === "object" ? f : {}; } catch { return {}; }
}
// A fit of 0 or less is no fit: it would give a $0 level.
const windowRatio = (acct, rec, fit, w) => fit[acct]?.[w] > 0 ? fit[acct][w] : PLAN[rec.tier]?.[w];
// $/min other sessions spent in window w: the account's rise over the 20+ minute span minus this session's own spend; null when unknown or not clearly above noise.
function othersPerMin(d, s, acct, rec, fit, w) {
  const r = windowRatio(acct, rec, fit, w), nowSec = Date.now() / 1000;
  if (typeof r !== "number" || !Number.isFinite(r)) return null;
  const list = rec[w + "_samples"] ?? [], newest = list[list.length - 1];
  if (!newest || newest.t > nowSec) return null;
  const base = list.findLast((x) => x.t <= nowSec - 1200);
  if (!base || newest.t <= base.t) return null;
  // shortcut: a session younger than its base sample shows no rate, when to upgrade: read from byte 0 when the transcript is small
  const mark = (Array.isArray(s.marks) ? s.marks : []).findLast((m) => m.ms <= base.t * 1000);
  if (!mark) return null;
  let own;
  try { own = turnUsd(d.transcript_path, base.t * 1000, newest.t * 1000, mark.bytes); } catch { return null; }
  if (own === null || own === undefined) return null;
  const others = (newest.v - base.v) * r - own;
  return others > Math.max(1, r, 0.2 * own) ? others / ((nowSec - base.t) / 60) : null;
}
function ratiosOf(acct, rec, fit) {
  const rs = [];
  if (acct) for (const w of ["5h", "wk"]) {
    const r = windowRatio(acct, rec, fit, w);
    if (typeof r === "number" && Number.isFinite(r)) rs.push(r);
  }
  return rs;
}
const levelsOf = (rs) => rs.length ? { notice: 5 * Math.min(...rs), ask: 15 * Math.min(...rs) } : null;
// Rounded up, so a reset never reads sooner than it is.
function untilText(sec) {
  const m = Math.max(1, Math.ceil(sec / 60)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
}
const quotaText = (name, v) => `${name} ${v}% used, ${Math.max(0, 100 - v)}% of plan quota left`;
function usageLine(ctx, cache, acct, rec, fit, nearLimit, keyLeft, others = {}) {
  const parts = [`ctx ~${Math.round(ctx / 1000)}k`], num = (n) => String(Number(n.toFixed(2)));
  if (cache) parts.push(cache);
  const nowSec = Date.now() / 1000;
  const rs = ratiosOf(acct, rec, fit), lv = levelsOf(rs);
  if (acct) for (const [w, name] of [["5h", "5h"], ["wk", "week"]]) {
    const v = windowValue(rec, w, nowSec);
    const r = windowRatio(acct, rec, fit, w), fitted = fit[acct]?.[w] > 0, has = typeof r === "number" && Number.isFinite(r);
    if (v === null) continue;
    const reset = v >= 80 && rec[w + "_reset"] !== undefined ? `resets in ${untilText(rec[w + "_reset"] - nowSec)}` : "";
    const note = [has && `not money; 1% ≈ $${num(r)} at list price${fitted ? "" : ", plan est"}`, others[w] > 0 && num(others[w]) !== "0" && `others ~$${num(others[w])}/min`, reset].filter(Boolean).join(", ");
    parts.push(quotaText(name, v) + (note ? ` (${note})` : ""));
  }
  if (keyLeft !== null) parts.push(`API key: ~$${Math.round(Math.max(0, keyLeft))} real money left`);
  const line = parts.join(" · ");
  return `Usage: ${line}${lv ? ` · notice ~$${num(lv.notice)}, ask ~$${num(lv.ask)}` : ""}${nearLimit === "continue" ? " · near limit: continue" : ""}`;
}

// Windows close to spent: under $2 left by the ratio (or 99% used), else 95% used with no ratio.
function nearWindows(acct, rec, fit, nowSec) {
  const near = [];
  for (const [w, name] of [["5h", "5h"], ["wk", "week"]]) {
    const v = windowValue(rec, w, nowSec);
    if (v === null) continue;
    const r = windowRatio(acct, rec, fit, w), has = typeof r === "number" && Number.isFinite(r);
    const left = has ? (100 - v) * r : null;
    if (has ? Math.round(left * 100) / 100 <= 2 || v >= 99 : v >= 95) near.push({ w, name, v, reset: rec[w + "_reset"] });
  }
  return near;
}
function nearLimitWarning(d, warned) {
  if (!warned || typeof warned !== "object") warned = {};
  const acct = sessionAcct(d.session_id);
  if (!acct) return null;
  const nowSec = Date.now() / 1000, near = nearWindows(acct, accountRecord(acct), readFit(), nowSec);
  // hud.pl rewrites the reset from the engine's value, which drifts a few seconds between renders: within 60 s is the same reset.
  const same = ({ w, reset }) => w in warned && (reset === undefined ? warned[w] === null : warned[w] !== null && Math.abs(warned[w] - reset) <= 60);
  if (!near.length || near.every(same)) return null;
  const text = ({ name, v, reset }) => `${quotaText(name, v)}${reset === undefined ? "" : `, resets in ${untilText(reset - nowSec)}`}`;
  return { line: `bursar: Near limit: ${near.map(text).join("; ")}. Finish the current step, leave the work resumable (edits saved, what is left stated in the reply), then end the turn.`, near: near.map(({ w, reset }) => ({ w, reset: reset ?? null })), sent: false };
}

// The largest $ amount outside code, so a shell `$1` in a code span is none; 0 without one.
const priceIn = (text) => Math.max(0, ...[...proseOf(text).matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, ""))));
// A reply that asks with a price: the amount sits in the Decision's own part, not in a cost report or a `*bursar: …*` line.
const asksPrice = (msg) => msg.replace(/```[\s\S]*?```/g, "").split(/^(?=#+ |---\s*$)/m).some((part) => /^#+ *Decision\b/.test(part) && priceIn(part.replace(/^\*\w+: .*$/gm, "")) > 0);
// Same rule as margin's readEstimate: usd and min finite and above 0.
function validEstimate(raw) {
  const ok = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;
  return raw && ok(raw.usd) && ok(raw.min) ? { usd: raw.usd, min: raw.min } : null;
}
// A full report is an intent call that is not a ping; toolAfter: another tool ran after the first estimated report.
function turnTrace(text) {
  const t = { reports: 0, first: null, last: null, lastId: null, toolAfter: false, toolAfterLast: false };
  for (const l of text.split("\n")) {
    if (!l.includes('"tool_use"')) continue;
    let row;
    try { row = JSON.parse(l); } catch { continue; }
    const blocks = Array.isArray(row.message?.content) ? row.message.content : [];
    for (const b of blocks) {
      if (b?.type !== "tool_use") continue;
      if (b.name !== INTENT_TOOL) { if (t.first) t.toolAfter = true; if (t.last) t.toolAfterLast = true; continue; }
      const i = b.input;
      if (!i || (i.wants === undefined && typeof i.now === "number")) continue;
      t.reports++;
      const e = validEstimate(i.estimate);
      if (e) { t.first ??= e; t.last = e; t.lastId = b.id; t.toolAfterLast = false; }
    }
  }
  return t;
}

// The turn's newest TAIL bytes; a window that starts mid-line leaves a partial first line that turnTrace skips.
// shortcut: a new estimate followed by over 1 MiB of transcript before the next watched call is missed, so its warning does not fire, and at Stop a turn over 2 MiB can get a false "passed the estimate" flag; scan the turn in chunks when the log shows it.
function turnTail(d, s) {
  try { return readFrom(d.transcript_path, Math.max(s.reportFrom, statSync(d.transcript_path).size - TAIL)) ?? ""; } catch { return ""; }
}

const delivered = (text) => text.split("\n").some((l) => l.includes('"hook_additional_context"') && l.includes("Over estimate: spent"));

// The time notice level of the Bursar rule text.
const NOTICE_MIN = 3.5;
function estimateWarning(d, s) {
  if (!s.turn || s.reportFrom < 0) return null;
  const text = turnTail(d, s);
  const tail = turnTrace(text);
  const newest = tail.last ? { id: tail.lastId, est: tail.last } : s.turn.seen ?? null;
  if (!newest) return null;
  if (newest.id === s.turn.warnedId && delivered(text)) return { newest, line: null, sent: false };
  const mins = (Date.now() - s.turn.ms) / 60000;
  let usd = null;
  try { usd = turnUsd(d.transcript_path, s.turn.ms, Date.now(), s.turn.bytes); } catch { /* spend unknown */ }
  // A small overrun can't change the plan, and under both notice levels nothing is at stake.
  const noticed = (usd ?? 0) >= (s.levels?.notice ?? 1.65) || mins >= NOTICE_MIN;
  const over = noticed && ((usd !== null && usd > 1.5 * newest.est.usd) || mins > 1.5 * newest.est.min);
  const line = over
    ? `bursar: Over estimate: spent ${usd === null ? "cost —" : `$${usd.toFixed(2)}`}, ${Math.floor(mins * 10) / 10} min of ~$${newest.est.usd.toFixed(2)}, ${Math.round(newest.est.min * 10) / 10} min. Send a full side-panel report with a new estimate for the whole turn. If that estimate passes the notice or ask level, give the \`*bursar: …*\` notice, or the Decision when no priced go-ahead covers it, before the next step.`
    : null;
  return { newest, line, sent: false };
}

// Baton offers count only in the reply's own text blocks, not in a tool input that quotes them.
function batonMarked(l) {
  if (!l.includes("/claudzilla handoff") && !/→ ~\d+k/.test(l) && !l.includes("**Run in:**")) return false;
  let row;
  try { row = JSON.parse(l); } catch { return false; }
  const blocks = Array.isArray(row.message?.content) ? row.message.content : [];
  return blocks.some((b) => b?.type === "text" && typeof b.text === "string"
    && (/(^|\n)\*\*Next:\*\*(?![^`\n]*\bsay\b)[^\n]*`\/claudzilla handoff [^`\s]/.test(b.text) || /(^|\n)\*\*Run in:\*\*/.test(b.text) || /context ~\d+k → ~\d+k/.test(b.text)));
}

// True when the last reply carried a Compact line. The current prompt may already be written, so prompts before any reply are skipped.
function lastReplyNudged(path) {
  const lines = tailLines(path);
  let reply = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.includes("compact_boundary")) return false;
    if (l.includes('"type":"user"') && !l.includes('"tool_result"') && !l.includes('"isMeta":true')) {
      if (reply) return false;
      continue;
    }
    if (!l.includes('"type":"assistant"') || l.includes('"isSidechain":true')) continue;
    reply = true;
    // Only a line that starts with it: not a quote, an edit's input or a fenced example.
    if (l.includes('"text":"**Compact — ') || l.includes("\\n**Compact — ")) return true;
    if (batonMarked(l)) return true;
  }
  return false;
}

// Past the threshold, the main model judges whether to remind about compacting; /claudzilla compact drafts the line. Label strengthens at 2x and 4x.
function compactMsg(tokens, t, path, baton, notes) {
  // Never two replies in a row: the line would repeat while the user decides.
  if (!t || tokens < t || lastReplyNudged(path)) return;
  const k = `~${Math.round(tokens / 1e3)}k`;
  const [label, when] = tokens >= 4 * t
    ? ["recommend", "any reply that is not mid-task, Q&A included"]
    : [tokens >= 2 * t ? "suggest" : "optional", "a reply that finishes a plan task (execute phase), a subtask (todo step, agreed item) or a big piece of work; never mid-task, not on a Q&A or small-tweak reply"];
  const basis = notes ? "a plan, a ledger, commits or a short-term note" : "a plan, a ledger or commits";
  const noteText = notes ? " When the next step needs facts only this chat holds and they fit a short-term note, write them to the task's note in this reply, before the Run in line or the handoff Next, then use the fresh form; its `loses:` part names only what the note does not hold. When they are too long for a note, put them in the job's spec or ledger if it has one, name that file in the note, and use the fresh form." : "";
  const stay = notes ? "an uncommitted diff, a live screen or facts that fit no file" : "an uncommitted diff, a long draft, many findings or an earlier decision word for word";
  const price = isOn("bursar") ? " When that job passes the ask level, the reply shows its price and the ask ends with the agreed amount, such as Agreed: about $7." : "";
  const batonText = baton ? `
Baton: in a Decision about the next multi-step job, say where to run the pick on its own line under the Recommend's Why and Gives up bullets, after a blank line, in one of two forms: \`**Run in:** fresh session after /claudzilla handoff, context ${k} → ~55k; loses: <what the fresh session will not have>.\` or \`**Run in:** this session, because <reason>.\` Its reason names what the next step needs from this chat, never why the pick is the better option. The work options get no handoff row, and no option combines a work choice with a fresh session. In a session that started from a handoff note, the \`loses:\` part also says the note was built from an earlier note. Use the fresh form when ${basis} hold what the next step needs, or when the facts only this chat holds, such as picks, rulings or a few review findings, fit in the handoff ask.${noteText} Otherwise use the this-session form, such as when the next step needs ${stay}.
With no Decision in the reply, a finished step with a clear next step resting on ${basis} gets the handoff Next instead. An uncommitted diff, a memory file or a draft only in this chat is no basis for it.
A reply with the fresh form ends with the handoff Next, never a say offer, as the inline case does. The handoff Next is **Next:** run \`/claudzilla handoff <ask>\` in one code span, with nothing between **Next:** and run: the handoff happens now, and any wait (CI, the user's word) goes inside the ask. The ask is at most 500 characters, opens with a one-line order, has no backticks, and holds only facts written nowhere else; never branch, HEAD, worktree, paths, or the reply's own text. Its ask orders the recommended option.${price} When the user picks another work option, the next reply gives the handoff Next with an ask that orders that option, if the Run in line named a fresh session. When the user answers a this-session line with a fresh session, the next reply gives the handoff Next too. Such a reply answers a pick and is no new offer.
Give either the Baton offer (a Run in line, or the inline handoff Next) or the Compact line, never both, and never on the reply right after a Baton offer or a Compact line. A handoff comes only as the handoff Next, never as the Compact line's command.` : "";
  // With Baton on, the Compact line drops handoff: a bare handoff would start the fresh session with no ask.
  const handoff = baton ? "" : `
- \`/claudzilla handoff\`: the same work continues and the next step needs only the last few turns, a plan file or committed work. It writes a note with no model call; compact re-reads all \`${k}\`.`;
  return `Context ${k} tokens, re-sent every turn. Remind about compacting only on ${when}, and only if the next step (from your **Next:**, or nothing pending) won't need the older turns word for word. Add one line, right before **Next:**, or at the end when there is no **Next:**; even on a short reply. Put it on its own line, not in a bullet, quote or code span. It starts with **Compact — ${label}:** and ends with Run and the command in backticks, such as Run \`/clear\`. Between them, write one short sentence in your own words: the \`${k}\` tokens re-sent every turn, what finished, and why the command fits. Use facts from this session, not guesses. Pick the command:
- \`/claudzilla compact\`: the next step needs decisions settled earlier.${handoff}
- \`/clear\`: a big piece of work finished and the next step is unrelated. It is free.
Condition not met → don't mention compacting.${batonText}`;
}

// shortcut: the session's last turn is never closed, so it has no row, when to upgrade: when the scan needs every turn.
function closeTurn(prev, d) {
  const t = prev.turn;
  if (!t?.first) return null;
  // An asking turn costs the question, not the job it asks about: no feedback.
  if (t.first.usd > (prev.levels?.ask ?? 5) && !t.toolAfter) return null;
  try {
    const to = Date.now(), usd = turnUsd(d.transcript_path, t.ms, to, t.bytes);
    const actual = { usd, min: ((t.stopMs ?? to) - t.ms) / 60000 }, first = t.first;
    let entry = null;
    // Read before the append: the rebuild below moves the map this turn was judged on.
    try { entry = JSON.parse(readFileSync(estimateMapPath(CONFIG_DIR), "utf8")).map?.[String(first.min)] ?? null; } catch { /* no map */ }
    const mapped = Number.isFinite(entry?.min) && entry.min > 0 && typeof entry.notice === "boolean" ? entry.min : null;
    try { appendFileSync(estimateLogPath(CONFIG_DIR), JSON.stringify({ session: d.session_id, at: new Date(t.ms).toISOString(), first, last: t.last ?? first, actual, rule: BURSAR_RULE }) + "\n"); } catch { /* log unwritable */ }
    // shortcut: rebuilds from the whole log on every closed turn; upgrade by building from the last N rows or rotating the log once it slows prompts.
    try {
      const rows = [];
      for (const l of readFileSync(estimateLogPath(CONFIG_DIR), "utf8").split("\n")) try { rows.push(JSON.parse(l)); } catch { /* skip bad line */ }
      const file = estimateMapPath(CONFIG_DIR), tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(buildEstimateMap(rows, BURSAR_RULE)));
      renameSync(tmp, file);
    } catch { /* map unwritable */ }
    const ur = usd === null ? null : usd / first.usd, mr = actual.min / (mapped ?? first.min), notice = prev.levels?.notice ?? 1.65;
    const off = (r) => r !== null && (r < 0.5 || r > 2);
    if (!(off(ur) || off(mr)) || !(first.usd >= notice || (usd !== null && usd >= notice))) return null;
    return `Previous estimate off: said ~$${first.usd.toFixed(2)}, ~${mapped === null ? Math.round(first.min) + " min" : mapped + " min mapped"}; spent ${usd === null ? "cost —" : "$" + usd.toFixed(2)}, ${Math.round(actual.min)} min (${ur === null ? "—" : ur.toFixed(1) + "x"}, ${mr.toFixed(1)}x).`;
  } catch { return null; }
}

function onPrompt(d) {
  const prev = load(d.session_id);
  const p = String(d.prompt ?? "").trimStart();
  // A notification can arrive mid-turn as a prompt: the turn's state still stands. After Stop it starts a new turn.
  const machine = MACHINE_PROMPT.test(p);
  const carry = machine && prev.ended && isOn("bursar") && prev.turn;
  const s = machine && !prev.ended ? { ...prev, flags: [] }
    : carry ? { ...fresh(), reportFrom: prev.reportFrom, turn: prev.turn, levels: prev.levels, prevLast: prev.prevLast, nearWarned: prev.nearWarned, marks: prev.marks }
    : { ...fresh(), nearWarned: prev.nearWarned, marks: prev.marks };
  // Agents can carry a session past the level with no typed prompt, so the first turn they start gets the Baton text.
  const late = machine && prev.ended && isOn("baton");
  const { cfg, warnings } = loadConfig(d.cwd ?? process.cwd());
  const lines = warnings.map((w) => `claudzilla config: ${w}`);
  if (prev.flags.length) lines.push(`Previous reply broke: ${prev.flags.join("; ")}. Apply from this reply on.`);
  const tail = machine && !late ? [] : tailLines(d.transcript_path), reply = lastReply(tail);
  const ctx = reply?.message ? promptTokens(reply.message.usage) : 0;
  // Under the level again, such as after a compact, the next pass sends it anew.
  const sent = !!prev.batonSent && reply !== "compact" && !(ctx && ctx < cfg.compactNudge);
  const compact = (!machine || (late && !sent)) && compactMsg(ctx, cfg.compactNudge, d.transcript_path, isOn("baton"), isOn("stylus"));
  if (compact) lines.push(compact);
  s.batonSent = !!compact || sent;
  if (vig) lines.push(...vig.vigilPrompt(d, { reply, machine, dir: stateDir() }).map((l) => `vigil: ${l}`));
  if (!machine && isOn("bursar")) {
    const acct = sessionAcct(d.session_id);
    const rec = acct ? accountRecord(acct) : {}, fit = readFit();
    const others = acct ? { "5h": othersPerMin(d, s, acct, rec, fit, "5h"), wk: othersPerMin(d, s, acct, rec, fit, "wk") } : {};
    lines.push(usageLine(ctx, cachePart(reply, tail, Date.now(), d.transcript_path), acct, rec, fit, cfg.rules.nearLimit, sessionKeyLeft(d.session_id), others));
  }
  if (!machine && isOn("bursar")) {
    const closed = closeTurn(prev, d);
    if (closed) lines.push(closed);
    let bytes = 0;
    try { bytes = statSync(d.transcript_path).size; } catch { /* not written yet */ }
    const acct = sessionAcct(d.session_id);
    s.turn = { ms: Date.now(), bytes, stopMs: null, first: null, last: null, toolAfter: false, price: priceIn(p.split(/^## User's ask$/m).pop()) };
    // An offset per 5+ minutes lets othersPerMin find where the transcript stood at a sample's time.
    const marks = Array.isArray(s.marks) ? s.marks : [];
    if (!marks.length || Date.now() - marks[marks.length - 1].ms >= 300000) s.marks = [...marks, { ms: Date.now(), bytes }].slice(-10);
    s.levels = levelsOf(ratiosOf(acct, acct ? accountRecord(acct) : {}, readFit())) ?? { notice: 1.65, ask: 5 };
    s.prevLast = prev.turn?.seen?.est ?? prev.turn?.last ?? null;
  }
  // Every prompt: a one-time line would not survive /compact, and resizes need no tracking.
  const cols = termCols(d.session_id);
  if (cfg.rules.tableWidth !== "off" && cols) {
    const w = cols - TABLE_MARGIN;
    lines.push(`Chat ${cols} cols: keep each table within ${w} cols (widest cell per column + 3 per column + 1), so at most ${Math.floor(w / 14)} columns; wider → fewer columns, shorter cells, or bullets.`);
  }
  // The panel mod's own prompt hooks are skipped by the sec-default guard, and its rule in the tool's text fades over a
  // long chat. A call seen once means the tool exists and intent reports are on.
  // A first reply that skips the report left no call to see, and the reminder never came: the settings say it first.
  s.panel = prev.panel || intentOn(d.cwd ?? process.cwd()) || tailLines(d.transcript_path).some((l) => l.includes(`"name":"${INTENT_TOOL}"`));
  if (s.panel && !MACHINE_PROMPT.test(p)) {
    // Stop checks the transcript from here for this turn's report.
    try { s.reportFrom = statSync(d.transcript_path).size; } catch { s.reportFrom = 0; /* not written yet */ }
    lines.push(`Side panel: call \`${INTENT_TOOL}\` with ${isOn("bursar") ? "wants, take, estimate {usd, min} for the whole turn and steps" : "wants, take and steps"} as this reply's first block, even if you call no other tool. A skill your rules require for this prompt still comes right after it, in the same message.`);
  }
  // A background agent's result carries the last request on: the panel keeps its report and follows pings.
  else if (s.panel && (p.startsWith("<task-notification>") || /^<agent-message[ >]/.test(p)))
    lines.push(`Side panel: before this reply's next tool call, ping \`${INTENT_TOOL}\` {"now": n}, n the 1-based step you are working on; full report only if the reading or steps changed.`);
  // The session-start rule alone gave 0 notes in 29 sessions; this line at reply time gave 6/6 in a replay.
  if (!machine && isOn("stylus"))
    lines.push("Stylus: this reply leaves a waiting ask, a pick, a caveat or a measurement the user must not miss → write or update the task's note in the notes folder the index names (Write tool) before the final reply. Main job done, any PR merged → move each leftover in its note (optional, on hold, a later re-check) to the backlog, the job's ticket or memory, then move the note to .trash/ in this turn, without asking, and say so. Main job done but a leftover waits on a person and is not optional or on hold → keep the note, cut to that item.");
  // A file path is no command, but a nested skill, `/apps/web:deploy`, is.
  const typed = p.match(/^\/([^\s\/]+|[^\s:]+:[A-Za-z][\w:-]*)(?:\s|$)/);
  if (typed) s.skills.push(typed[1]);
  else if (!MACHINE_PROMPT.test(p)) {
    const bare = triggerText(p);
    if (cfg.rules.debugTrigger === "remind" && keywordRe(cfg.keywords.debug).test(bare)) { s.debug = true; lines.push(nudge("debugTrigger")); }
    if (cfg.rules.reviewTrigger === "remind" && keywordRe(cfg.keywords.review).test(bare)) lines.push(MSG.reviewTrigger);
  }
  // herald leaves the session name here: a title through this hook shows no chat row, where /rename shows its echo.
  let sessionTitle = "";
  try {
    const file = join(stateDir(), `title-${String(d.session_id).replace(/[^\w-]/g, "")}`);
    sessionTitle = readFileSync(file, "utf8").trim();
    unlinkSync(file);
  } catch { /* no title waiting */ }
  if (lines.length || sessionTitle)
    out("UserPromptSubmit", { ...(lines.length && { additionalContext: lines.join("\n") }), ...(sessionTitle && { sessionTitle }) });
  save(d.session_id, s);
}

function onPostTool(d) {
  if (vig) vig.vigilPostTool(d, stateDir());
  if (d.tool_name !== "Skill") return;
  const s = load(stateId(d));
  const name = String(d.tool_input?.skill ?? "");
  s.skills.push(name);
  if (isVerify(name)) s.checked = false;
  save(stateId(d), s);
}

const SESSION_RE = /claude\.ai\/code\/session|Claude-Session:/;
const HEREDOC_RE = /<<-?\s*['"]?(\w+)['"]?([^\n]*)\n([\s\S]*?)\n\s*\1\b/;
const WHY = {
  pushVerify: "Run superpowers:verification-before-completion this turn before push/PR (superpowers.md Order). Then run its check (tests, build); only a command run after the skill counts.",
  prSkill: "Opening or editing a PR: invoke the pr skill first (git.md:68).",
  forcePush: "Force push not allowed; use --force-with-lease only if the user asked (git.md:7).",
  discard: "Discards work. Ask the user; if approved they run `! <cmd>` (git.md:8).",
  hookBypass: "Don't skip git hooks to clear a failing check; fix the cause or ask the user (git.md:9).",
  mainCommit: "Branch first: git switch -c <type>/<slug>. Solo repo that commits to main: set \"allowMain\": true in .claude/claudzilla.local.json (git.md:6).",
  sessionLink: "No Claude session link (git.md:64).",
  envStaged: "`.env` staged; unstage it (git.md:22).",
  worktreePath: "Worktree goes at ../<repo>-<slug> (git.md:30).",
  quoteGlob: "zsh expands * before grep runs and stops with \"no matches found\". Escape it: --include=\\*.ts",
  mergeChecks: "Not every check on this PR passed. Wait for or re-run each one in its own command, then merge. To merge anyway, the user runs `! gh pr merge`.",
  releaseSync: "If this merge lands on main, rebase the open release branch onto main and push it with --force-with-lease, after the user's ok.",
};
// The permission prompt's first line at level ask; what the command loses follows.
const ASK = {
  forcePush: "Force push rewrites the remote branch (git.md:7).",
  discard: "Discards work (git.md:8).",
  hookBypass: "Skips the git hooks that check this commit or push (git.md:9).",
};
function firedRules(text) {
  const ids = new Set();
  // First sentence, no "(file:line)" citation: fires survive later wording and citation edits.
  const head = (t) => t.split(/(?<=\.) /)[0].replace(/ \([^()]*\)\.$/, "");
  // WHY and MSG are keyed by rule id, so rule-review can count fires from transcripts.
  for (const [id, t] of [...Object.entries({ ...WHY, ...MSG }), ...Object.entries(ASK)]) if (text.includes(head(t))) ids.add(id);
  if (/Commit subject (?:must be|is \d+ chars)/.test(text)) ids.add("commitSubject");
  if (text.includes("Commit body: ")) ids.add("commitBody");
  if (text.includes(MERGE_UNCLEAR) || text.includes(MERGE_NO_LIST)) ids.add("mergeChecks");
  const prev = text.match(/Previous reply broke: (.*)\. Apply from this reply on\./);
  for (const f of prev ? prev[1].split("; ") : []) {
    const id = Object.keys(FLAG).find((k) => f.startsWith(FLAG[k]));
    // tldrExtra is the tldr rule's second message, not a rule of its own.
    if (id) ids.add(id === "tldrExtra" ? "tldr" : id);
  }
  return [...ids];
}

// Word lists per simple command. Heredoc bodies are message text; quotes group
// words; ; & | ( ) and newlines split only outside quotes.
// Index of the `)` closing the `$(` whose body starts at i, else the string's end.
function closeParen(s, i) {
  for (let depth = 1; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i;
  }
  return s.length;
}

// Each segment carries `scope`, the path of subshells it runs in: a cd in one ends with it.
const scoped = (list, scope) => list.map((t) => Object.assign(t, { scope: scope + (t.scope ?? "") }));
function segments(cmd) {
  const flat = cmd.replace(new RegExp(HEREDOC_RE.source, "g"), "<<$1$2");
  let scope = "", n = 0;
  const seg = () => scoped([[]], scope)[0], segs = [seg()];
  let word = null, q = null;
  const end = () => { if (word !== null) segs.at(-1).push(word); word = null; };
  // `…` and $(…) run even inside double quotes; their commands go before the one they sit in.
  const sub = (i) => {
    const close = flat[i] === "`" ? flat.indexOf("`", i + 1) : closeParen(flat, i + 2);
    const stop = close === -1 ? flat.length : close;
    segs.splice(segs.length - 1, 0, ...scoped(segments(flat.slice(i + (flat[i] === "`" ? 1 : 2), stop)), `${scope}/${++n}`));
    // Output unknown: a path built from it must not resolve to the current dir.
    word = `${word ?? ""}$(…)`;
    return stop;
  };
  for (let i = 0; i < flat.length; i++) {
    const c = flat[i];
    const opens = c === "`" || (c === "$" && flat[i + 1] === "(");
    if (c === "\\" && flat[i + 1] === "\n" && q !== "'") i++;
    else if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"' && i + 1 < flat.length) word += flat[++i];
      else if (q === '"' && opens) i = sub(i);
      else word += c;
    } else if (c === "#" && word === null) {
      const nl = flat.indexOf("\n", i);
      i = (nl === -1 ? flat.length : nl) - 1;
    } else if (opens) i = sub(i);
    else if (c === "'" || c === '"') { q = c; word ??= ""; }
    else if (c === "\\" && i + 1 < flat.length) word = (word ?? "") + flat[++i];
    else if ("\n;&|()".includes(c)) {
      end();
      if (c === "(") scope += `/${++n}`;
      else if (c === ")") scope = scope.slice(0, Math.max(scope.lastIndexOf("/"), 0));
      segs.push(seg());
    }
    else if (/\s/.test(c)) end();
    else word = (word ?? "") + c;
  }
  end();
  return segs.filter((t) => t[0]);
}

// The commit's own args, so heredoc bodies, quotes and other commands don't count as its flags.
function commitArgs(full) {
  const t = expand(full).find((t) => t[0] === "git" && gitParse(t, ".").sub === "commit");
  return t ? gitParse(t, ".").a : null;
}

// Full message, -m values joined by a blank line as git does; null when the command doesn't show it.
// With dir, a `-F <file>` that already exists is read.
function commitMessage(full, dir) {
  // Only flags after `git … commit`, so `python -m x && git commit` isn't read as a message.
  const at = full.search(/\bgit\b[^\n;&|]*?\bcommit\b/);
  const cmd = at === -1 ? full : full.slice(at);
  const found = cmd.match(HEREDOC_RE);
  // A heredoc opened on a later line belongs to a later command.
  const doc = found && !cmd.slice(0, found.index).replace(/\\\n/g, "").includes("\n") ? found : null;
  const a = commitArgs(full) ?? [], w = a.includes("--") ? a.slice(0, a.indexOf("--")) : a;
  const vals = w.flatMap((x, i) => /^-[a-zA-Z]*m$/.test(x) || x === "--message" ? w.slice(i + 1, i + 2) : x.startsWith("--message=") ? [x.slice(10)] : [])
    .map((v) => (!v.startsWith("$") ? v : v.startsWith("$(") && doc ? doc[3] : null));
  if (vals.length) return vals[0] == null ? null : vals.filter((v) => v != null).join("\n\n");
  const f = cmd.split(/[\n;&|]/)[0].match(/(?:^|\s)(?:-F|--file)(?:\s+|=)(\S+)/);
  if (f?.[1] === "-") return doc ? doc[3] : null;
  // Written earlier in the same command: the hook would read the old file.
  if (!f || !dir || writtenBefore(f[1], full.slice(0, at))) return null;
  return readBody(dir, f[1]);
}
// The hook would read the old file when the command writes it first.
const writtenBefore = (f, before) => new RegExp(`>\\s*['"]?${escapeRe(f)}['"]?(?:\\s|$)`).test(before);
function readBody(dir, f) {
  try {
    const p = resolve(dir, home(f)), st = statSync(p);
    // A fifo or device would block or never end.
    return st.isFile() && st.size < 1e6 ? readFileSync(p, "utf8") : null;
  } catch { return null; }
}

// --fixup/--squash: git writes the subject from an existing commit.
const commitSubject = (full) => commitArgs(full)?.some((x) => /^--(?:fixup|squash)(?:=|$)/.test(x)) ? null : commitMessage(full)?.split("\n")[0].trim() ?? null;

function subjectProblem(cmd, cfg) {
  const subj = commitSubject(cmd);
  if (subj == null) return null;
  const types = cfg.commitTypes.join("|");
  if (!new RegExp(`^(${types})(\\([^)]+\\))?: \\S`).test(subj)) return `Commit subject must be Conventional Commits: ${types}[(scope)]: … (git.md:19). Got: ${subj}`;
  const len = [...subj].length;
  return len > cfg.subjectMax ? `Commit subject is ${len} chars; max ${cfg.subjectMax} (git.md:20).` : null;
}

// Long trailers are exempt from the 72-column wrap (git.md).
const TRAILER = /^(?:Co-Authored-By|Signed-off-by|Fixes|Closes):/i;
// shortcut: staged count is read before the command runs, so `git add … && git commit` or `commit -a` undercounts; parse those adds if missed warnings matter.
function bodyProblem(msg, staged) {
  if (msg == null) return null;
  const body = msg.split("\n").slice(1);
  const found = [];
  const long = body.filter((l) => [...l].length > 72 && !TRAILER.test(l)).length;
  if (long) found.push(`${long} body line${long > 1 ? "s" : ""} over 72 columns`);
  if (body.some((l) => /^Verify:/.test(l) && !/\d|\bpass|\brc\b|not run/i.test(l))) found.push("a `Verify:` line with no result (a number, `pass`, `rc` or `not run`)");
  if (staged > 2 && !body.some((l) => /^(?:Why|Impact):/.test(l))) found.push(`${staged} staged files but no \`Why:\` or \`Impact:\` line`);
  return found.length ? `Commit body: ${found.join("; ")} (git.md).` : null;
}

const stagedEnv = (staged) => staged.map((f) => f.split("/").pop())
  .some((f) => /^\.env(\..+)?$/.test(f) && !/^\.env\.(example|sample|template)$/.test(f));

function checkCommit(dir, cmd, hit, cfg, branch, skills) {
  hit("sessionLink", SESSION_RE.test(cmd) && WHY.sessionLink);
  hit("mainCommit", !cfg.allowMain && ["main", "master"].includes(branch ?? repoOf(dir).branch) && WHY.mainCommit);
  const list = gitOut(dir, "--no-optional-locks", "diff", "--cached", "--name-only");
  // Timed out, not "not a repo" (that fails at once): the top-level run may have timed out too on a slow drive.
  const unknown = list === null && gitTimedOut;
  const staged = (list ?? "").split("\n").filter(Boolean);
  // Unknown staged set: hold the commit, a failed look must not read as no .env.
  hit("envStaged", unknown ? "Could not list staged files (git timed out): check no .env file is staged before committing (git.md:22)." : stagedEnv(staged) && WHY.envStaged, unknown);
  const msg = commitMessage(cmd, dir);
  const subj = subjectProblem(cmd, cfg), body = bodyProblem(msg, staged.length);
  const tmp = (subj || body) && scratch(dir);
  hit("commitSubject", !tmp && subj);
  hit("commitBody", !tmp && body);
  hit("writing", msg != null && !writingExempt("", skills) && writingMsg(writingSlip(msg)));
}

function worktreePath(a) {
  for (let i = 0; i < a.length; i++) {
    if (["-b", "-B", "--orphan", "--reason"].includes(a[i])) i++;
    else if (!a[i].startsWith("-")) return a[i];
  }
  return null;
}

function insideRepo(dir, p) {
  const top = git(dir, "rev-parse", "--show-toplevel");
  if (!p || !top) return false;
  const abs = resolve(realpathSync(dir), home(p));
  return abs === top || abs.startsWith(top + sep);
}

const CHECKED = new Set(["push", "reset", "clean", "checkout", "switch", "restore", "stash", "worktree", "commit"]);
const operand = (a) => a.find((x) => !x.startsWith("-"));
const after = (a, flags) => { const i = a.findIndex((x) => flags.includes(x)); return i === -1 ? undefined : a[i + 1]; };
// New-branch name from `-c x`, `-cx`, `--create x` or `--create=x`.
function newBranch(a, short, long) {
  const v = after(a, [short, long]);
  if (v !== undefined) return v;
  for (const x of a) {
    if (short && x.startsWith(short) && x.length > short.length && !x.startsWith("--")) return x.slice(short.length);
    if (long && x.startsWith(`${long}=`)) return x.slice(long.length + 1);
  }
}

// The shell expands ~ before git or cd sees it; the hook reads the raw words.
// Real path, so it compares with the git top-level path when HOME runs through a symlink (macOS /var).
const home = (p) => p.replace(/^~(?=\/|$)/, () => { try { return realpathSync(homedir()); } catch { return homedir(); } });
function gitParse(t, cwd) {
  let i = 1, dir = cwd;
  while (t[i]?.startsWith("-")) {
    if (t[i] === "-C") { dir = resolve(cwd, home(t[i + 1] ?? ".")); i += 2; } else i += t[i] === "-c" ? 2 : 1;
  }
  const [sub, ...a] = t.slice(i);
  return { dir, sub, a };
}
const forceFlag = (a) => a.some((x) => x === "--force" || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(x) || /^\+./.test(x));
const LONG_VALUE = new Set(["--message", "--author", "--trailer", "--file", "--template", "--date", "--fixup", "--squash", "--reuse-message", "--reedit-message"]);
// Commit's -n is --no-verify; in a short-flag cluster a value flag takes the rest of the word, or the next word.
function skipsHooks(a) {
  for (let i = 0; i < a.length && a[i] !== "--"; i++) {
    if (a[i] === "--no-verify") return true;
    if (LONG_VALUE.has(a[i])) { i++; continue; }
    if (!/^-[a-zA-Z]/.test(a[i])) continue;
    for (const [k, c] of [...a[i].slice(1)].entries()) {
      if (c === "n") return true;
      if ("mFcCt".includes(c)) { if (k === a[i].length - 2) i++; break; }
      if ("Su".includes(c)) break;
    }
  }
  return false;
}
const MAX_LOST = 5;
const listed = (out, none) => {
  if (out === null) return "\n  could not check";
  const l = out.split("\n").map((x) => x.trim().replace(/^Would remove /, "")).filter(Boolean);
  if (!l.length) return none === undefined ? null : `\n  ${none}`;
  return l.slice(0, MAX_LOST).map((x) => `\n  ${x}`).join("") + (l.length > MAX_LOST ? `\n  … ${l.length - MAX_LOST} more` : "");
};
// The common dir, so a linked worktree under TMPDIR still counts as its main repo; a TMPDIR at or above HOME marks nothing.
const scratch = (dir) => {
  const common = git(dir, "rev-parse", "--git-common-dir");
  try {
    const t = realpathSync(tmpdir()) + sep;
    return !!common && !(realpathSync(homedir()) + sep).startsWith(t) && (realpathSync(resolve(dir, common)) + sep).startsWith(t);
  } catch { return false; }
};
// Forms whose loss the tracked-change list covers in full; the rest also overwrite untracked files, nested repos or other refs.
const OVERWRITES = ["reset", "checkout", "restore", "switch"];
const STASH_REF = /^(?:0|[1-9]\d*|stash@\{(?:0|[1-9]\d*)\})$/;
// `checkout <ref> -- files` where each path is a tracked file with no change. Status skips ignored files, nested repos and assume-unchanged or skip-worktree edits, so ls-files must tag every path `H`.
function cleanPaths(dir, a, dd, ops) {
  const paths = dd === -1 ? [] : a.slice(dd + 1);
  if (ops.length !== 1 || !paths.length || a.slice(0, dd).some((x) => x.startsWith("-") && x !== "-q" && x !== "--quiet")) return false;
  try { if (!paths.every((x) => lstatSync(resolve(dir, x)).isFile())) return false; } catch { return false; }
  const tags = gitOut(dir, "ls-files", "-v", "--error-unmatch", "--", ...paths);
  if (!tags || tags.split("\n").some((l) => l && !l.startsWith("H "))) return false;
  if (!gitOk(dir, "rev-parse", "--verify", "-q", "--end-of-options", ops[0])) return false;
  return gitOut(dir, "--no-optional-locks", "status", "--porcelain", "--untracked-files=all", "--", ...paths)?.trim() === "";
}
function quietable(dir, sub, a) {
  const dd = a.indexOf("--");
  const ops = (dd === -1 ? a : a.slice(0, dd)).filter((x) => !x.startsWith("-"));
  switch (sub) {
    case "reset": return !operand(a);
    // Allowlist: git takes -sREF, bundled -Ws and shortened --sou as a source too.
    case "restore": return a.every((x) => !x.startsWith("-") || ["-S", "-W", "--staged", "--worktree", "-q", "--quiet", "--"].includes(x));
    case "checkout": return !a.some((x) => ["-f", "--force"].includes(x))
      && (cleanPaths(dir, a, dd, ops) || ops.every((x) => x === "." || (!gitOk(dir, "rev-parse", "--verify", "-q", x) && existsSync(resolve(dir, x)))));
    case "stash": return a[0] === "clear" || STASH_REF.test(operand(a.slice(1)) ?? "0");
    case "clean": return a.reduce((n, x) => n + (x === "--force" ? 1 : /^-[a-zA-Z]+$/.test(x) ? x.split("f").length - 1 : 0), 0) < 2;
    default: return false;
  }
}
// What a held discard throws away, for the person answering the ask; null when nothing.
function lostWork(dir, sub, a) {
  if (sub === "stash") {
    const all = gitOut(dir, "stash", "list");
    const r = operand(a.slice(1)) ?? "0";
    const ref = /^\d+$/.test(r) ? `stash@{${r}}` : r;
    return listed(all && (a[0] === "clear" ? all : all.split("\n").filter((l) => l.startsWith(`${ref}:`)).join("\n")));
  }
  if (sub === "clean") {
    // -n lists; -f, -i and -q would act, prompt or print nothing.
    const flags = a.map((x) => /^-[a-zA-Z]+$/.test(x) ? x.replace(/[fiq]/g, "") : x).filter((x) => !["-", "--force", "--interactive", "--quiet"].includes(x));
    return listed(gitOut(dir, "clean", "-n", ...flags));
  }
  const dd = a.indexOf("--");
  // restore takes only paths (and a --source ref); checkout's first operand may be a ref, so only paths on disk count.
  const paths = dd !== -1 ? a.slice(dd + 1)
    : sub === "restore" ? a.filter((x, k) => !x.startsWith("-") && !["-s", "--source"].includes(a[k - 1]))
    : a.filter((x) => !x.startsWith("-") && existsSync(resolve(dir, x)));
  const files = listed(gitOut(dir, "--no-optional-locks", "status", "--porcelain", "--untracked-files=no", "--", ...paths));
  const ref = sub === "reset" && operand(a);
  const n = ref ? Number(git(dir, "rev-list", "--count", "--end-of-options", `${ref}..HEAD`)) : 0;
  return files === null && !n ? null : (files ?? "") + (n ? `\n  ${n} commit${n > 1 ? "s leave" : " leaves"} the branch` : "");
}
// What a force push drops from the remote branch, as the last fetch saw it.
const PUSH_VALUE = ["-o", "--push-option", "--repo", "--receive-pack", "--exec"];
function lostRemote(dir, a) {
  const [remote, spec, ...rest] = a.filter((x, k) => !x.startsWith("-") && !PUSH_VALUE.includes(a[k - 1]));
  const [src, dst] = (spec ?? "").replace(/^\+/, "").split(":");
  const b = (dst || src || "HEAD").replace(/^refs\/heads\//, "");
  const target = remote ? `refs/remotes/${remote}/${b === "HEAD" ? git(dir, "symbolic-ref", "--short", "HEAD") : b}` : "@{push}";
  const name = remote ? target.slice("refs/remotes/".length) : git(dir, "rev-parse", "--abbrev-ref", target) || "the push branch";
  const more = rest.length ? `\n${rest.length} more refspec${rest.length > 1 ? "s" : ""} not checked` : "";
  if (!gitOk(dir, "rev-parse", "--verify", "-q", target)) return `\nno fetched copy of ${name} to compare${more}`;
  return `\n${name} loses, as of the last fetch:${listed(gitOut(dir, "log", "--format=%h %s", "--end-of-options", `${src || "HEAD"}..${target}`), "nothing you lack")}${more}`;
}
// Label/reviewer/base edits don't touch the description, so the template doesn't apply.
const prDescribes = (t) => t[2] === "create" || t.slice(3).some((x) => /^(?:--(?:title|body|body-file)(?:=|$)|-[tbF])/.test(x));

// branches: repo root → { cur, prev } after `switch`/`checkout` earlier in the same command.
// stale: an earlier command in the line may change what this one loses, and the hook runs before all of them.
function checkGit(t, cwd, cmd, s, hits, branches, stale) {
  const { dir, sub, a } = gitParse(t, cwd);
  if (!CHECKED.has(sub)) return;
  const { cfg } = loadConfig(dir);
  const hit = hitter(cfg, hits);
  const held = (id, lost) => cfg.rules[id] === "ask" ? ASK[id] + (stale ? "\n  could not check: an earlier command in this line changes it" : lost()) : WHY[id];
  // A safe form with nothing to lose, or a scratch repo under TMPDIR: no ask.
  const discard = (cond) => {
    const quiet = cond && cfg.rules.discard === "ask" && !stale && quietable(dir, sub, a);
    const lost = quiet && (scratch(dir) ? null : lostWork(dir, sub, a));
    if (lost !== null) hit("discard", cond && held("discard", () => lost === false ? lostWork(dir, sub, a) ?? (OVERWRITES.includes(sub) ? "\n  not listed: it may overwrite untracked files" : "") : lost));
  };
  const bypass = (cond) => hit("hookBypass", cond && (cfg.rules.hookBypass === "ask" ? ASK.hookBypass : WHY.hookBypass));
  const isBranch = (x) => gitOk(dir, "rev-parse", "--verify", "-q", `refs/heads/${x}`);
  const root = () => repoOf(dir).top || dir;
  const moveTo = (b) => {
    const r = root();
    branches.set(r, { cur: b, prev: branches.get(r)?.cur ?? repoOf(dir).branch });
  };
  // `-` = the branch checked out before this one.
  const prev = () => a.includes("-") && (branches.get(root())?.prev ?? git(dir, "rev-parse", "--abbrev-ref", "@{-1}"));
  if (sub === "switch") {
    const to = newBranch(a, "-c", "--create") ?? newBranch(a, "-C", "--force-create");
    const x = operand(a) ?? prev();
    // Detached HEAD is no branch, so not main.
    if (a.includes("--detach") || a.includes("-d")) moveTo("");
    else if (to) moveTo(to);
    else if (x && isBranch(x)) moveTo(x);
  }
  if (sub === "checkout" && !a.includes("--")) {
    const NEW = ["-b", "-B", "--orphan"];
    const to = newBranch(a, "-b") ?? newBranch(a, "-B") ?? newBranch(a, null, "--orphan");
    const ops = a.filter((x, k) => !x.startsWith("-") && !NEW.includes(a[k - 1]));
    const back = !ops.length && prev();
    if (to) moveTo(to);
    else if (back && isBranch(back)) moveTo(back);
    // `checkout <ref> <path>…` restores files from <ref>.
    else if (ops.length > 1) discard(true);
    else if (ops[0] && isBranch(ops[0])) moveTo(ops[0]);
    // Not a ref but an existing path: `git checkout <file>` throws away its edits.
    else if (ops[0] && ops[0] !== "." && !gitOk(dir, "rev-parse", "--verify", "-q", ops[0]) && existsSync(resolve(dir, ops[0]))) discard(true);
  }
  switch (sub) {
    case "push":
      hit("forcePush", forceFlag(a) && held("forcePush", () => lostRemote(dir, a)));
      // Push's -n is a dry run, not a bypass.
      bypass(a.includes("--no-verify"));
      return hit("pushVerify", !verified(s) && WHY.pushVerify);
    case "reset": return discard(a.includes("--hard"));
    case "clean": return discard(a.some((x) => x === "--force" || /^-[a-zA-Z]*f/.test(x)));
    case "checkout": return discard(a.some((x) => ["--", ".", "-f", "--force"].includes(x)));
    case "switch": return discard(a.some((x) => ["--discard-changes", "-f", "--force"].includes(x)));
    case "restore":
      return discard(!(a.some((x) => x === "--staged" || x === "-S") && !a.some((x) => x === "--worktree" || x === "-W")));
    case "stash": return discard(["drop", "clear"].includes(a[0]));
    case "worktree": return hit("worktreePath", a[0] === "add" && insideRepo(dir, worktreePath(a.slice(1))) && WHY.worktreePath);
    case "commit":
      bypass(skipsHooks(a));
      return checkCommit(dir, cmd, hit, cfg, branches.get(root())?.cur, s.skills);
  }
}

const REPO_FLAG = /^(?:-R|--repo(?=$|=))/;
const PULLS = /^(?:https?:\/\/[^?]*?)?\/?repos\/[^/]+\/[^/]+\/pulls(\/\d+)?\/?(?:\?.*)?$/;
const MERGE_PATH = /^(?:https?:\/\/[^?]*?)?\/?repos\/(.+)\/pulls\/([^/?]+)\/merge\/?(?:\?.*)?$/;
// gh -R/--repo may sit anywhere, even before the subcommand; `gh api` writes to pulls create or edit a PR too.
// gh reads `-F query=@file` from disk (`@-`: stdin, here the raw command's heredoc); the mutation lives there.
// No cwd (the scanner, later): skip, the file may have changed.
function queryFile(a, cwd, text) {
  const f = a.map((x, i) => (/^(?:-F|--field)$/.test(a[i - 1] ?? "") || /^(?:-F|--field=)query=@/.test(x)) && x.match(/query=@(.+)$/)?.[1]).find(Boolean);
  if (!f || !cwd) return "";
  if (f === "-") return text ?? "";
  try {
    const p = resolve(cwd, f), st = statSync(p);
    // A fifo or device would block or never end.
    return st.isFile() && st.size < 1e6 ? readFileSync(p, "utf8") : "";
  } catch { return ""; }
}
// gh's words after `gh`, less -R/--repo and its value.
function ghWords(t) {
  const a = [];
  for (let i = 1; i < t.length; i++) {
    if (!REPO_FLAG.test(t[i])) a.push(t[i]);
    else if (t[i] === "-R" || t[i] === "--repo") i++;
  }
  return a;
}
// Matched as "<sub> <word>": the gh pr and run flags that take the next word; -c and -m only do for one sub each.
const GH_VALUE = /^(close -c|edit -m|\S+ (-[cdmrsvw]*[RqtbFieaAjB]|--(repo|jq|template|json|body|body-file|interval|exclude|color|author-email|subject|match-head-commit|(add|remove)-(assignee|label|project|reviewer)|attach|base|milestone|title|attempt|job|comment)))$/;

// The first word after <sub> that is no flag, flag value or redirect.
function ghWord(words) {
  for (let i = 3; i < words.length; i++) {
    const w = words[i];
    if (/^\d*[<>]/.test(w)) { if (/[<>]&?$/.test(w)) i++; }
    else if (!w.startsWith("-")) return w;
    else if (GH_VALUE.test(`${words[2]} ${w}`)) i++;
  }
  return null;
}
function apiMethod(a) {
  let method;
  for (let i = 1; i < a.length; i++) {
    const m = a[i].match(/^(?:-X|--method)(?:=?(.+))?$/);
    if (m) method = (m[1] ?? a[++i] ?? "").toUpperCase();
  }
  return method ?? (a.some((x) => /^(?:-[fF]|--field|--raw-field|--input)/.test(x)) ? "POST" : "GET");
}

// The `gh pr merge` words a call stands for; a "$" number reads as unclear.
const mergeWords = (pr = "$", repo) => ["gh", "pr", "merge", String(pr), ...(repo ? ["-R", repo] : [])];
function ghMerge(t, cwd, text) {
  const a = ghWords(t);
  if (a[0] === "pr") return a[1] === "merge" ? t : null;
  if (a[0] !== "api") return null;
  // No leading \b: in a $'…' query a word can follow a literal `\n`.
  if (a.includes("graphql")) return /mutation\b[\s\S]*mergePullRequest\b/.test(`${a.join(" ")} ${queryFile(a, cwd, text)}`) ? mergeWords() : null;
  const m = a.map((x) => MERGE_PATH.exec(x)).find(Boolean);
  if (!m || apiMethod(a) !== "PUT") return null;
  return mergeWords(m[2], /^\{owner\}\/\{repo\}$/.test(m[1]) ? undefined : m[1]);
}

// `gh repo create|new --push` pushes local commits, so pushVerify gates it.
const REPO_CREATE_VALUE = /^(?:-(?:c*[dghlrpst])|--(?:description|gitignore|hash-algorithm|homepage|license|remote|source|team|template))$/;
function ghRepoPush(t, cwd = ".") {
  const a = ghWords(t);
  if (a[0] !== "repo" || !["create", "new"].includes(a[1])) return null;
  let push = false, dir = cwd;
  for (let i = 2; i < a.length && a[i] !== "--"; i++) {
    const w = a[i];
    if (/^--help(?:=(?:true|1|t))?$/i.test(w)) return null;
    if (/^--push(?:=(?:true|1|t))?$/i.test(w)) { push = true; continue; }
    if (/^--push=/i.test(w)) { push = false; continue; }
    if ((w === "-s" || w === "--source" || /^-c*s$/.test(w)) && a[i + 1] !== undefined) { dir = resolve(cwd, home(a[++i])); continue; }
    if (w.startsWith("--source=")) { dir = resolve(cwd, home(w.slice(9))); continue; }
    if (/^-c*s.+/.test(w)) { dir = resolve(cwd, home(w.slice(w.indexOf("s") + 1))); continue; }
    if (REPO_CREATE_VALUE.test(w)) i++;
  }
  return push ? { dir } : null;
}

function ghPr(t, cwd, text) {
  const a = ghWords(t);
  if (a[0] === "pr") return ["create", "edit"].includes(a[1]) && { op: a[1], describes: prDescribes(["gh", ...a]) };
  if (a[0] !== "api") return;
  if (a.includes("graphql")) {
    const q = `${a.join(" ")} ${queryFile(a, cwd, text)}`;
    if (/\bcreatePullRequest\b/.test(q)) return { op: "create", describes: true };
    return /\bupdatePullRequest\b/.test(q) && { op: "edit", describes: true };
  }
  const pulls = a.map((x) => PULLS.exec(x)).find(Boolean);
  if (!pulls) return;
  const method = apiMethod(a);
  if (!pulls[1]) return method === "POST" && { op: "create", describes: true };
  const describes = a.some((x) => x === "--input" || /(?:^|=|^-[fF])(?:title|body)=/.test(x));
  return method === "PATCH" && { op: "edit", describes };
}

// GitHub MCP create/update_pull_request tool call -> { op, describes }, else undefined.
function mcpPr(tool, input) {
  const m = /^mcp__.+__(create|update)_pull_request$/.exec(tool ?? "");
  if (!m) return;
  const i = input ?? {};
  return m[1] === "create" ? { op: "create", describes: true } : { op: "edit", describes: i.title !== undefined || i.body !== undefined };
}

function prGates({ op, describes }, cwd, text, s, hits) {
  const hit = hitter(loadConfig(cwd).cfg, hits);
  hit("sessionLink", SESSION_RE.test(text) && WHY.sessionLink);
  hit("pushVerify", op === "create" && !verified(s) && WHY.pushVerify);
  // exact: a plugin's own `x:pr` skill is not ours
  hit("prSkill", describes && !s.skills.includes("pr") && WHY.prSkill);
}

const MERGE_UNCLEAR = "The hook can't tell which PR or commit this merges.";
const MERGE_NO_LIST = "No check results came back for this PR";
// Holds a merge while a check is not green; `gh pr checks --watch` exits 0 on a cancelled one.
// moved: a push or branch switch earlier in the command, so today's checks may belong to another commit or PR.
function mergeChecks(t, cwd, hits, cmd, moved) {
  const { cfg } = loadConfig(cwd);
  if (cfg.rules.mergeChecks === "off" || t.some((x) => ["--disable-auto", "--help", "-h"].includes(x))) return;
  const pr = ghWord(["gh", ...ghWords(t)]), i = t.findIndex((x) => REPO_FLAG.test(x));
  const repo = i < 0 ? [] : t.slice(i, i + (/^(?:-R|--repo)$/.test(t[i]) ? 2 : 1));
  if (moved.lost || !existsSync(cwd) || moved.push || (moved.branch && !pr) || /[$`]/.test([pr, ...repo].join(" ")) || t.some((x) => /^-[dmrs]+R/.test(x)) || /\bGH_(?:REPO|HOST)=|\bxargs\b[^;&|\n]*\bgh\b/.test(cmd))
    return hitter(cfg, hits)("mergeChecks", `${MERGE_UNCLEAR} Run \`gh pr merge <number>\` as its own command, with the number and any -R <owner/repo> written out.`);
  // A failing exit code can still carry the list.
  const { stdout } = spawnSync("gh", ["pr", "checks", ...(pr ? [pr] : []), ...repo, "--json", "name,bucket"], { cwd, encoding: "utf8", timeout: 10000 });
  let checks = [];
  try { checks = JSON.parse(stdout) ?? []; } catch { /* no checks, or gh could not say */ }
  if (!checks.length) return hits.push({ why: `${MERGE_NO_LIST}: it has none, or gh could not read them. If it should have CI, look with gh pr checks before merging.`, level: "remind" });
  // --auto waits for a pending check by itself.
  const ok = ["pass", "skipping", ...(t.some((x) => /^--auto(?:=true)?$/.test(x)) ? ["pending"] : [])];
  const bad = checks.filter((c) => !ok.includes(c.bucket)).map((c) => `${c.name} (${c.bucket})`);
  hitter(cfg, hits)("mergeChecks", bad.length && `${WHY.mergeChecks} Not green: ${bad.join(", ")}.`);
}

// The base isn't known before the merge, so the reminder is conditional; quiet in repos with no release/* branch.
function releaseSync(cwd, hits) {
  const names = git(cwd, "for-each-ref", "--format=%(refname:short)", "refs/heads/release/", "refs/remotes/origin/release/")
    .split("\n").filter(Boolean).map((n) => n.replace(/^origin\//, ""));
  const newest = names.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
  hitter(loadConfig(cwd).cfg, hits)("releaseSync", newest && `${WHY.releaseSync} Release branch: ${newest}.`);
}

const SHELLS = new Set(["bash", "sh", "zsh"]);
const KEYWORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "time"]);
// ponytail: wrapper args aren't parsed; the segment is cut at the first command we check, so `sudo echo git push` over-matches.
const WRAPPERS = new Set(["env", "timeout", "nohup", "command", "exec", "sudo", "doas", "xargs", "nice", "stdbuf"]);
const RUNS = (x) => x === "git" || x === "gh" || x === "eval" || SHELLS.has(x);
// `/usr/bin/git` is git; only under a bin folder and not in `SHELL=/bin/sh`, so other arguments stay as they are.
const bare = (x = "") => x.replace(/^(?:[^=]*\/)?s?bin\/(?=[^/]+$)/, "");
// Commands a shell -c string or eval will run are checked like the outer command.
function expand(cmd, depth = 0) {
  const all = [];
  for (const t of segments(cmd)) {
    while (t.length && (KEYWORDS.has(bare(t[0])) || /^\w+=/.test(t[0]))) t.shift();
    // The rtk hook rewrites commands; `rtk read f` and `rtk gain` are its own, so they stay.
    let past = 1;
    while (t[past]?.startsWith("-") || t[past] === "proxy") past++;
    if (bare(t[0]) === "rtk" && RUNS(bare(t[past]))) t.splice(0, past);
    if (WRAPPERS.has(bare(t[0]))) { const i = t.findIndex((x) => RUNS(bare(x))); if (i > 0) t.splice(0, i); }
    if (t.length) t[0] = bare(t[0]);
    const c = t.indexOf("-c");
    if (depth < 3 && SHELLS.has(t[0]) && c > 0 && t[c + 1] !== undefined) all.push(...scoped(expand(t[c + 1], depth + 1), `${t.scope}/c${all.length}`));
    else if (depth < 3 && t[0] === "eval") all.push(...scoped(expand(t.slice(1).join(" "), depth + 1), t.scope));
    else if (t.length) all.push(t);
  }
  return all;
}

// Text plumbing (a heredoc body, a piped message) and cd run no check.
const NOT_CHECK = new Set(["cat", "echo", "printf", "cd"]);
const isCheck = (t) => t[0] !== "git" && t[0] !== "gh" && !NOT_CHECK.has(t[0]);
const READ_GIT = new Set(["status", "log", "diff", "show", "rev-parse", "ls-files", "describe", "blame", "grep", "shortlog"]);
// A redirect into a file, not /dev/null or another fd (`2>&1` splits into `2>` and a lone `1`).
const redirects = (t) => t.some((x, k) => x.includes(">") && !/^(\/dev\/null|\d*)$/.test(x.slice(x.indexOf(">")).replace(/^>+&?/, "") || t[k + 1] || ""));
// Leaves the repo as it was, so the loss list still holds after it.
function readOnly(t, cwd) {
  if (redirects(t)) return false;
  if (t[0] !== "git") return NOT_CHECK.has(t[0]) || /^\d+$/.test(t[0]) || t[0].startsWith(">");
  const { sub, a } = gitParse(t, cwd);
  return READ_GIT.has(sub) || (sub === "stash" && ["list", "show"].includes(a[0]));
}
// zsh stops on an unmatched glob in `--include=*.ts`; bash passes it through. Returns the first such unquoted word.
function zshGlobFlag(cmd) {
  if (!/zsh$/.test(process.env.CLAUDE_CODE_SHELL || process.env.SHELL || "")) return;
  const text = cmd.replace(new RegExp(HEREDOC_RE.source, "g"), "<<$1$2");
  let q = null, word = "", glob = false;
  const end = () => { const w = word, g = glob; word = ""; glob = false; return g && /^--(?:include|exclude|exclude-dir)=/.test(w) ? w : undefined; };
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === undefined || (!q && /[\s;&|()<>]/.test(c))) { const w = end(); if (w) return w; continue; }
    word += c;
    if (q) { if (c === q) q = null; else if (c === "\\" && q === '"') word += text[++i] ?? ""; }
    else if (c === "'" || c === '"') q = c;
    else if (c === "\\") word += text[++i] ?? "";
    else if (c === "*" || c === "?") glob = true;
  }
}
function checkBash(cmd, cwd, s) {
  const hits = [], branches = new Map(), was = s.checked;
  const globFlag = zshGlobFlag(cmd);
  if (globFlag) hitter(loadConfig(cwd).cfg, hits)("quoteGlob", WHY.quoteGlob.replace(/Escape it:.*/, `Escape it: ${globFlag.replace(/[*?]/g, "\\$&")}`));
  let stale = false, ghN = 0;
  const moved = {}, dirs = { "": { cwd, lost: false } };
  // A subshell starts where its parent is and leaves the parent where it was.
  const dirOf = (scope) => (dirs[scope] ??= { ...dirOf(scope.slice(0, scope.lastIndexOf("/"))) });
  for (const t of expand(cmd)) {
    const at = dirOf(t.scope);
    // popd and a bare or rotating pushd land in a folder the command doesn't name.
    if (t[0] === "popd" || (t[0] === "pushd" && !/^[^+-]/.test(t[1] ?? ""))) { at.lost = true; continue; }
    if ((t[0] === "cd" || t[0] === "pushd") && t[1]) {
      at.lost = t[1] === "-" || /[$`]/.test(t[1]) || (at.lost && !isAbsolute(home(t[1])));
      at.cwd = resolve(at.cwd, home(t[1]));
      continue;
    }
    cwd = at.cwd;
    if (t[0] === "git") {
      checkGit(t, cwd, cmd, s, hits, branches, stale);
      const { sub } = gitParse(t, cwd);
      if (sub === "push") moved.push = true;
      else if (sub === "switch" || sub === "checkout") moved.branch = true;
    }
    else if (t[0] === "gh") {
      const pr = ghPr(t, cwd, cmd), rp = !pr && ghRepoPush(t, cwd);
      if (pr) prGates(pr, cwd, cmd, s, hits);
      else if (rp) { hitter(loadConfig(rp.dir).cfg, hits)("pushVerify", !verified(s) && WHY.pushVerify); moved.push = true; }
      else if (ghWords(t).slice(0, 2).join(" ") === "pr checkout") moved.branch = true;
      const merge = !pr && ghMerge(t, cwd, cmd);
      if (merge) { mergeChecks(merge, cwd, hits, cmd, { ...moved, lost: at.lost }); releaseSync(cwd, hits); }
      writingHit(cwd, hits, ghBody(t, cmd, cwd, ghN), s);
      if (isGhWrite(t)) ghN++;
    }
    // Any other command counts as the check, even earlier in this same command line.
    else if (hasSkill(s, VERIFY) && !NOT_CHECK.has(t[0])) s.checked = true;
    stale ||= !readOnly(t, cwd);
  }
  // A denied command never ran, and a held one may not, so neither did its check.
  const denied = hits.some((h) => h.level === "deny");
  if (denied || hits.some((h) => h.level === "ask")) s.checked = was;
  report(hits);
  return denied;
}

function report(hits) {
  // Any deny wins; a rule set to "remind" never weakens another rule.
  const blocked = hits.filter((h) => h.level === "deny");
  if (blocked.length) return deny([...new Set(blocked.map((h) => h.why))].join(" "));
  const held = [...new Set(hits.filter((h) => h.level === "ask").map((h) => h.why))];
  const reminders = hits.filter((h) => h.level === "remind").map((h) => `Reminder: ${h.why}`).join("\n");
  if (held.length) return out("PreToolUse", { permissionDecision: "ask", permissionDecisionReason: held.join("\n\n"), ...(reminders && { additionalContext: reminders }) });
  if (reminders) out("PreToolUse", { additionalContext: reminders });
}

const SPEC_DIRS = ["docs/superpowers", "docs/chancery"];
const NOTE_DIR = ".claude/notes";

// A symlink could point the exclude line at another repo's folder.
function inNotesFolder(file) {
  const p = resolve(file), dir = dirname(p), claude = dirname(dir);
  if (file !== p || basename(dir) !== "notes" || basename(claude) !== ".claude") return false;
  return ![claude, dir, p].some((x) => lstatSync(x, { throwIfNoEntry: false })?.isSymbolicLink());
}

function excludeSpecs(file, specDir) {
  let dir = dirname(file);
  while (!existsSync(dir) && dir !== dirname(dir)) dir = dirname(dir);
  const top = git(dir, "rev-parse", "--show-toplevel");
  if (!top || git(top, "ls-files", specDir) || gitOk(top, "check-ignore", "-q", "--no-index", file)) return;
  const ex = resolve(top, git(top, "rev-parse", "--git-path", "info/exclude"));
  mkdirSync(dirname(ex), { recursive: true });
  const cur = existsSync(ex) ? readFileSync(ex, "utf8") : "";
  if (cur.split("\n").includes(`${specDir}/`)) return;
  appendFileSync(ex, `${cur && !cur.endsWith("\n") ? "\n" : ""}${specDir}/\n`);
}

// Matches only at the end of a note, so text the user typed below the line is never cut.
const SESSION_LINE = /[\r\n]+---[\r\n]+\*Session: [^\n]*\*\\?\r?\n\*Updated: [^\n]*\*\s*$/;

// The Write or Edit input with this session's line at the end of the note; null leaves the call as sent.
function signNote(d, file) {
  if (!file.endsWith(".md") || !inNotesFolder(file)) return null;
  const { content, old_string: from, new_string: to, replace_all } = d.tool_input;
  const sign = (text) => {
    const name = sessionName(CONFIG_DIR, d.session_id).replace(/[\x00-\x1f*\\]/g, ""), t = new Date(), two = (n) => String(n).padStart(2, "0");
    const when = `${two(t.getHours())}:${two(t.getMinutes())} ${two(t.getDate())}-${two(t.getMonth() + 1)}-${t.getFullYear()}`;
    return `${text.replace(SESSION_LINE, "").trimEnd()}\n\n---\n\n*Session: ${[name, d.session_id.slice(0, 8)].filter(Boolean).join(" · ")}*\\\n*Updated: ${when}*\n`;
  };
  if (d.tool_name === "Write") return typeof content === "string" && content.trim() ? { ...d.tool_input, content: sign(content) } : null;
  if (!from || typeof to !== "string" || !existsSync(file)) return null;
  // An Edit can't reach the end of the note, so it becomes one of the whole text. A call that would fail, or that
  // touches the line, stays as sent.
  // shortcut: text the tool matches only by swapping curly quotes keeps the older line; the next Write renews it.
  const cur = readFileSync(file, "utf8"), body = `${cur.replace(SESSION_LINE, "")}\n`;
  if (/\r|^\uFEFF/.test(cur) || !SESSION_LINE.test(cur) || !body.includes(from) || (!replace_all && cur.split(from).length > 2)) return null;
  // As the Edit tool does: a deleted text takes its line break along.
  const text = body.split(!to && !from.endsWith("\n") && body.includes(`${from}\n`) ? `${from}\n` : from).join(to);
  return text.trim() ? { ...d.tool_input, old_string: cur, new_string: sign(text), replace_all: false } : null;
}

function onPreTool(d) {
  transcript = d.transcript_path;
  const v = d.tool_name === "Agent" ? null : vig?.vigilPreTool(d, stateDir());
  if (v?.notes.length) pendingNotes.push(...v.notes.map((l) => `vigil: ${l}`));
  if (v?.deny) return deny(`vigil: ${v.deny}`);
  overWarn = isOn("bursar") && !d.agent_id ? estimateWarning(d, load(stateId(d))) : null;
  nearWarn = isOn("bursar") && !d.agent_id ? nearLimitWarning(d, load(stateId(d)).nearWarned) : null;
  const s = load(stateId(d));
  if (d.tool_name === "Bash") {
    const cmd = String(d.tool_input?.command ?? "");
    const was = s.checked, edited = s.edited;
    if (checkBash(cmd, d.cwd ?? process.cwd(), s)) vig?.vigilDenied(d, stateDir());
    else s.edited = unchecked(s.edited, cmd);
    if (s.checked !== was || s.edited !== edited) save(stateId(d), s);
    return;
  }
  if (/^mcp__.+__merge_pull_request$/.test(d.tool_name ?? "")) {
    const { owner, repo, pullNumber, pull_number } = d.tool_input ?? {}, n = pullNumber ?? pull_number;
    const cwd = d.cwd ?? process.cwd(), hits = [];
    mergeChecks(owner && repo ? mergeWords(n, `${owner}/${repo}`) : mergeWords(), cwd, hits, "", {});
    releaseSync(cwd, hits);
    return report(hits);
  }
  const pr = mcpPr(d.tool_name, d.tool_input);
  if (pr) {
    const hits = [];
    prGates(pr, d.cwd ?? process.cwd(), JSON.stringify(d.tool_input ?? {}), s, hits);
    if (typeof d.tool_input?.body === "string") writingHit(d.cwd ?? process.cwd(), hits, d.tool_input.body, s);
    return report(hits);
  }
  if (d.tool_name === "Skill") {
    // A permissions.deny entry can't name the skill to use instead.
    if (d.tool_input?.skill === "superpowers:brainstorming") deny("Use the blueprint skill instead of superpowers:brainstorming.");
    return;
  }
  if (!["Edit", "Write", "NotebookEdit"].includes(d.tool_name)) return;
  const { cfg } = loadConfig(d.cwd ?? process.cwd());
  const file = String(d.tool_input?.file_path ?? d.tool_input?.notebook_path ?? "");
  const specDir = SPEC_DIRS.find((s) => file.includes(`/${s}/`));
  if (cfg.rules.specExclude === "on" && d.tool_name === "Write" && specDir) excludeSpecs(file, specDir);
  if (d.tool_name === "Write" && file.includes(`/${NOTE_DIR}/`) && inNotesFolder(file)) excludeSpecs(file, NOTE_DIR);
  const signed = signNote(d, file), rewrite = signed && { updatedInput: signed };
  const wmsg = mdWritingMsg(d, cfg, file, s);
  // The debug gate waits for the user's go, which a dispatched subagent already has.
  if (d.agent_id) return (wmsg || signed) && out("PreToolUse", { ...rewrite, ...(wmsg && { additionalContext: wmsg }) });
  let ctx;
  if (wmsg && !s.writingNudged.includes(file)) { s.writingNudged.push(file); ctx = wmsg; }
  if (cfg.rules.debugGate === "remind" && s.debug && !s.debugNudged) { s.debugNudged = true; ctx = [ctx, nudge("debugGate")].filter(Boolean).join("\n\n"); }
  if (!notWork(file)) s.edited = true;
  if (ctx || signed) out("PreToolUse", { ...rewrite, ...(ctx && { additionalContext: ctx }) });
  save(d.session_id, s);
}
// Reminder for new writing slips in a .md Write or Edit; null when quiet.
function mdWritingMsg(d, cfg, file, s) {
  if (!file.endsWith(".md") || file.startsWith("/tmp/") || cfg.rules.writing === "off" || writingExempt(file, s.skills) || file.includes(`/${NOTE_DIR}/`)) return null;
  const i = d.tool_input ?? {}, edit = d.tool_name === "Edit";
  const text = edit ? i.new_string : d.tool_name === "Write" ? i.content : null;
  if (typeof text !== "string") return null;
  const old = edit ? i.old_string : readBody(d.cwd ?? process.cwd(), file);
  return writingMsg(newWritingSlips(text, old ?? undefined, file));
}

const EDGE_L = "│├┤┼└", EDGE_R = "│├┤┼┘";
// "want it fixed", "once fixed", "not done" talk about a fix; they don't claim one.
const CLAIM_RE = /\b(?<!\b(?:want|get|once|if|until|when|not)\s+(?:it\s+|them\s+)?)(?:done|fixed|passing|all tests pass|works now|verified|merged|implemented|finished|(?:\d+(?:\/\d+)?|tests?) (?:\w+ )?pass(?:ed|es)?|is in(?=[.,;]|$))\b/im;
// Bash file writes count as edits; /tmp, /dev, docs (.md .log), notes and `=>` arrows don't. Shell never redirects inside quotes.
const NOT_SCRATCH = String.raw`(?!\/dev\/|\/tmp\/)(?![^\s;&|<>]*(?:\.(?:md|log)(?![\w.])|\.claude\/notes\/))[\w~.\/$"'-]`;
const REDIRECT_RE = new RegExp(String.raw`\b(?:sed|perl)\s+(?:-\w+\s+)*(?:-[A-Za-z]*i\b|--in-place)|\btee\s+(?:-\w+\s+)*${NOT_SCRATCH}|(?<![=-])>>?\s*${NOT_SCRATCH}`);
const CODE_WRITE_RE = /\.write(?:_text|FileSync)?\(|open\([^)]*["'][wa][b+]?["']/;
// A heredoc fed to git is a commit or tag message, not a file.
const GIT_HEREDOC_RE = /\bgit\b[^\n>]*<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\b/g;
const writes = (cmd) => {
  const c = cmd.replace(GIT_HEREDOC_RE, "");
  return REDIRECT_RE.test(c.replace(/'[^']*'|"[^"]*"/g, '""')) || CODE_WRITE_RE.test(c);
};
// Docs, notes and scratch under /tmp (as for Bash writes) and Claude's own session files and memory aren't work to check.
const notWork = (file) => /\.(?:md|log)$/.test(file) || file.includes(`/${NOTE_DIR}/`) || file.startsWith("/tmp/") || file.startsWith(join(CONFIG_DIR, "projects") + sep);
// A real command: `2>&1` leaves a bare "1", `&>/dev/null` a ">/dev/null", loops "for" and "done".
const SHELL_WORDS = new Set(["for", "done", "fi", "case", "esac", "select"]);
const ran = (t) => isCheck(t) && /^[A-Za-z_.\/~$]/.test(t[0]) && !SHELL_WORDS.has(t[0]);
// An edit stays unchecked until a command runs after it, even inside the same command line.
function unchecked(was, cmd) {
  const segs = expand(cmd);
  if (!writes(cmd)) return was && !segs.some(ran);
  // A heredoc body that writes is its own segment's edit.
  const writer = (t) => t[0] !== "git" && (writes(t.join(" ")) || t.some((w) => w.startsWith("<<")));
  const lastWrite = segs.findLastIndex(writer);
  return lastWrite < 0 || lastWrite > segs.findLastIndex((t) => ran(t) && !writer(t));
}

// Returns the 1-based message line of the first misaligned box edge in ```text blocks, else 0.
function boxError(msg) {
  const rows = [];
  let inText = false;
  const lines = msg.split("\n");
  for (let n = 0; n <= lines.length; n++) {
    const l = lines[n] ?? "```";
    if (/^\s*```/.test(l)) {
      if (inText) {
        for (let r = 0; r < rows.length; r++) {
          const ch = rows[r][1];
          for (let c = ch.indexOf("┌"); c !== -1; c = ch.indexOf("┌", c + 1)) {
            const c2 = ch.indexOf("┐", c + 1);
            // An arrowhead below it: a connector (loop-back arrow), not a box.
            if (c2 === -1 || "▼▲".includes(rows[r + 1]?.[1][c] ?? " ")) continue;
            for (let k = r + 1; k < rows.length; k++) {
              const [line, row] = rows[k];
              if (row[c] === "└") { if (row[c2] !== "┘") return line; break; }
              if (!row[c] || !EDGE_L.includes(row[c]) || !row[c2] || !EDGE_R.includes(row[c2])) return line;
            }
          }
        }
        rows.length = 0;
      }
      inText = !inText && /^\s*```text\s*$/.test(l);
      continue;
    }
    if (inText) rows.push([n + 1, Array.from(l)]);
  }
  return 0;
}

// Claude Code passes the terminal width to hooks as COLUMNS; there is no tty to ask.
// COLUMNS is the whole terminal; folio writes the chat's width, narrower while the margin docks (as folio's stream.mjs reads it).
const termCols = (sid) => {
  let c = Number(process.env.COLUMNS);
  // The chat is never wider than the terminal: a file left from a wider window loses to COLUMNS.
  try { c = Math.min(Number.parseInt(readFileSync(join(stateDir(), `cols-${String(sid).replace(/[^\w-]/g, "")}`), "utf8"), 10) || c, c || Infinity); } catch { /* no chat width yet */ }
  return Number.isInteger(c) && c > 20 ? c : 0;
};
const TABLE_MARGIN = 4;
// Display width per grapheme: CJK, kana and emoji take 2 cells, others 1 per character that is not zero-width; link URLs and *, _, **, `, ~~ markup don't render.
const WIDE = /\p{Emoji_Presentation}|\uFE0F|\p{Ideographic}|\p{Script=Hiragana}|\p{Script=Katakana}|[\u1100-\u115F\u3000-\u303F\uAC00-\uD7A3\uFF00-\uFF60]/u;
const ZERO_WIDTH = /[\p{Mn}\p{Me}\p{Cf}]/gu;
const GRAPHEMES = new Intl.Segmenter();
const cellWidth = (c) => [...GRAPHEMES.segment(c.trim().replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|`|~~/g, "")
  .replace(/(^|[^\w*])([*_])(?=\S)(.+?)(?<=\S)\2(?![\w*])/g, "$1$3").replace(/\\\|/g, "|"))]
  .reduce((a, { segment }) => a + (WIDE.test(segment) ? 2 : Math.max(1, [...segment.replace(ZERO_WIDTH, "")].length)), 0);
// Widest rendered table outside code fences: widest cell per header column (min 3) + 3 per column + 1.
function tableWidth(msg) {
  let widest = 0, fence = "", rows = [];
  const flush = () => {
    if (rows.length > 1 && rows[1].every((c) => /^\s*:?-+:?\s*$/.test(c))) {
      const cols = rows[0].map(() => 3);
      for (const r of [rows[0], ...rows.slice(2)]) cols.forEach((w, i) => { cols[i] = Math.max(w, cellWidth(r[i] ?? "")); });
      widest = Math.max(widest, cols.reduce((a, w) => a + w + 3, 1));
    }
    rows = [];
  };
  for (const l of [...msg.split("\n"), ""]) {
    const f = l.match(/^\s*(`{3,}|~{3,})/)?.[1];
    // A closing fence carries no info string.
    if (fence) { if (f && f[0] === fence[0] && f.length >= fence.length && /^\s*[`~]+\s*$/.test(l)) fence = ""; continue; }
    if (f) { flush(); fence = f; continue; }
    if (/^\s*\|/.test(l)) rows.push(l.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/));
    else flush();
  }
  return widest;
}
const proseOf = (msg) => unquote(msg.replace(/```[\s\S]*?```/g, ""));
// Persisted text (writing.md): .md writes, commit messages, PR and issue bodies.
const PERSISTS = /\bgit\b[^\n;&|]*?\bcommit\b|\bgh\s+(?:pr|issue)\s+(?:create|edit|comment)\b/;
const BODY = /(?:^|\s)(?:-[a-zA-Z]*m|--message|-b|--body)(?:\s+|=)("(?:[^"\\]|\\.)*"|'[^']*')/;
const TELLS = /\b(?:[Dd]elve|[Ss]eamless|[Rr]obust|[Ll]everag|[Cc]omprehensive)[a-z]*\b|\b[Ii]t['’]s worth noting\b/;
// Problems as {kind, quote}: tell word, arrow, dash as a connector, nested parentheses, or a paragraph or bullet
// over 60 words; tables, blockquotes, HTML comments, MEMORY.md index lines and code don't count.
// 60, not the rule's 40: slack so only clear run-ons count.
function writingSlip(text, file = "") {
  let t = text.replace(/<!--[\s\S]*?-->/g, "").replace(/^[ \t]*[|>].*$/gm, "");
  if (/(?:^|\/)MEMORY\.md$/.test(file)) t = t.replace(/^\s*- \[[^\]]*\]\([^)]*\.md\).*$/gm, "");
  // CLAUDE.md §2 plan lines keep their `→ verify:` arrow; same length keeps the indexes.
  // A link target is a path, not prose, so `(see [x](a.md))` holds no nested parentheses.
  const keep = (s) => s.replace(/→ verify:/g, "_ verify:").replace(/\]\([^()\s]*\)/g, (l) => "]" + "_".repeat(l.length - 1));
  const prose = keep(proseOf(t.replace(/~~~[\s\S]*?~~~/g, "")));
  // The raw line behind the masked line holding the first non-space character at i.
  const mask = (r) => keep(proseOf(r)).trim();
  const rawLines = t.split("\n");
  const quote = (i) => {
    while (i < prose.length && /\s/.test(prose[i])) i++;
    const end = prose.indexOf("\n", i);
    const line = prose.slice(prose.lastIndexOf("\n", i - 1) + 1, end < 0 ? undefined : end).trim();
    return (rawLines.find((r) => mask(r) === line) ?? line).trim().slice(0, 40);
  };
  const out = [];
  for (const [kind, re] of [["tell word", TELLS], ["nested parentheses", /\([^()]*\(/], ["dash", /—|\s–\s/], ["arrow", /→|=>|->/]]) {
    const m = re.exec(prose);
    if (m) out.push({ kind, quote: quote(m.index) });
  }
  let at = 0;
  for (const p of prose.split(/\n\s*\n|\n(?=\s*(?:[-*+]|\d+[.)]|#+)\s)/)) {
    const i = prose.indexOf(p, at); at = i + p.length;
    if (p.split(/\s+/).filter(Boolean).length > 60) { out.push({ kind: "long paragraph", quote: quote(i + p.length - p.trimStart().length) }); break; }
  }
  return out;
}
// Problems in text whose kind old doesn't already have.
function newWritingSlips(text, old, file) {
  const had = new Set(writingSlip(old ?? "", file).map((p) => p.kind));
  return writingSlip(text, file).filter((p) => !had.has(p.kind));
}
const writingExempt = (file = "", skills = []) => file.includes("/.superpowers/sdd/") || skills.some((s) => s === "caveman-compress" || s.endsWith(":caveman-compress"));
// The -m/--body value; a heredoc only when that value is $(…) or the body is read from stdin.
function bodyOf(full) {
  const cmd = full.slice(full.search(PERSISTS));
  const v = cmd.match(BODY)?.[1].slice(1, -1);
  const stdin = v === undefined && /(?:^|\s)(?:-F|--file|--body-file)(?:\s+|=)?-(?:\s|$)/.test(cmd);
  return v?.startsWith("$(") || stdin ? cmd.match(HEREDOC_RE)?.[3] : v;
}
const isGhWrite = (t) => { const a = ghWords(t); return ["pr", "issue"].includes(a[0]) && ["create", "edit", "comment"].includes(a[1]); };
// The body of a `gh pr|issue create|edit|comment` segment, else null; n counts such segments before this one.
function ghBody(t, full, dir, n = 0) {
  if (!isGhWrite(t)) return null;
  const a = ghWords(t);
  const at = [...full.matchAll(/\bgh\b[^\n;&|]*?\b(?:pr|issue)\s+(?:create|edit|comment)\b/g)][n]?.index ?? 0;
  // A heredoc opened on a later line belongs to a later command.
  const heredoc = () => { const s = full.slice(at), m = s.match(HEREDOC_RE); return m && !s.slice(0, m.index).replace(/\\\n/g, "").includes("\n") ? m[3] : null; };
  for (let i = 2; i < a.length; i++) {
    const m = a[i].match(/^(--body|--body-file)=(.*)$/s);
    const flag = m ? m[1] : a[i];
    const v = m ? m[2] : a[i + 1];
    if (v === undefined) continue;
    if (["--body", "-b"].includes(flag)) return v.includes("$(") ? heredoc() : v;
    if (["--body-file", "-F"].includes(flag)) return v === "-" ? heredoc() : dir && !writtenBefore(v, full.slice(0, at)) ? readBody(dir, v) : null;
  }
  return null;
}
function writingMsg(problems) {
  if (!problems.length) return null;
  const rows = problems.map((p) => `- ${p.kind}: "${p.quote}"`);
  return `${MSG.writing} Fix each problem listed:\n${rows.join("\n")}\nLong paragraphs and bullets: over 60 words (writing.md asks for under 40).\nNot checked: text in backticks or double quotes, code fences, table rows, blockquote lines and HTML comments.`;
}
function writingHit(cwd, hits, body, s) {
  if (body != null && !writingExempt("", s.skills)) hitter(loadConfig(cwd).cfg, hits)("writing", writingMsg(writingSlip(body)));
}
function formatFlags(msg, cfg, cols = 0) {
  const on = (id) => cfg.rules[id] !== "off";
  const prose = proseOf(msg);
  const f = [];
  const lines = msg.replace(/```[\s\S]*?```/g, "").split("\n").filter((l) => l.trim()).length;
  const struct = /^(?:#{2,6} |\s*\||---\s*$)/m.test(prose);
  const needs = lines > cfg.tldrMinLines && struct;
  const has = /^\*\*TL;DR(?::|\*\*)/m.test(prose);
  if (on("tldr") && needs && !has) f.push(["tldr", FLAG.tldr]);
  if (on("tldr") && !needs && has) f.push(["tldr", `${FLAG.tldrExtra} (${lines} lines${struct ? "" : ", no table, heading or ---"})`]);
  // The bold label is the contract: the Baton check reads only it.
  if (on("nextLabel") && /^(?:Next|Picks):/m.test(prose)) f.push(["nextLabel", FLAG.nextLabel]);
  if (on("emoji") && /\p{Emoji_Presentation}/u.test(prose)) f.push(["emoji", FLAG.emoji]);
  if (on("brInTable") && /^\|.*<br\s*\/?>/im.test(prose)) f.push(["brInTable", FLAG.brInTable]);
  const line = on("boxAlign") ? boxError(msg) : 0;
  if (line) f.push(["boxAlign", `${FLAG.boxAlign} at line ${line}`]);
  const w = on("tableWidth") && cols ? tableWidth(msg) : 0;
  if (w && w > cols - TABLE_MARGIN) f.push(["tableWidth", `${FLAG.tableWidth} (${w} > ${cols - TABLE_MARGIN} cols)`]);
  return f;
}

function onStop(d) {
  if (vig) vig.vigilStop(d, stateDir());
  const s = load(d.session_id);
  const { cfg } = loadConfig(d.cwd ?? process.cwd());
  const msg = String(d.last_assistant_message ?? "");
  const flags = formatFlags(msg, cfg, termCols(d.session_id)).map(([, text]) => text);
  // Text the model already judged in a continuation isn't a new claim.
  const claim = cfg.rules.doneClaim !== "off" && s.edited && msg !== s.judged && CLAIM_RE.test(proseOf(msg));
  // Continuing already → next-turn flag, so a claim the fix can't clear doesn't loop.
  if (claim && cfg.rules.doneClaim === "now" && !d.stop_hook_active) {
    const ctx = flags.length ? `${nudge("doneClaim", "Otherwise skip verification.")} Also fix: ${flags.join("; ")}.` : nudge("doneClaim");
    out("Stop", { additionalContext: ctx });
    s.judged = msg;
    save(d.session_id, s);
    return;
  }
  if (claim) flags.unshift(FLAG.doneClaim);
  const turn = s.reportFrom >= 0 ? readFrom(d.transcript_path, s.reportFrom) : undefined;
  if (turn !== undefined && !turn.includes(`"name":"${INTENT_TOOL}"`)) flags.push(FLAG.intentReport);
  if (isOn("bursar") && s.reportFrom >= 0 && s.turn) {
    const t = turnTrace(readFrom(d.transcript_path, s.reportFrom) ?? "");
    Object.assign(s.turn, { first: t.first, last: t.last, toolAfter: t.toolAfter, stopMs: Date.now() });
    const tailText = turnTail(d, s);
    const tail = turnTrace(tailText);
    const newest = tail.last ? { id: tail.lastId, est: tail.last } : s.turn.seen ?? null;
    if (tail.last) s.turn.seen = newest;
    if (t.reports > 0 && !t.first) flags.push("side panel report without an estimate");
    if (s.turn.warnedId !== undefined && newest?.id === s.turn.warnedId && delivered(tailText)) flags.push("passed the estimate and sent no new one");
    // shortcut: readFrom reads at most 1 MiB from the turn start, so a very long turn can lose its first report or toolAfter; the last-estimate checks read the tail, and prevLast comes from seen when set, else from the head; switch to a tail read when the log shows missed turns.
    // Kept on the turn: an agent's result can start one more reply while the Decision waits.
    s.turn.asked ||= asksPrice(msg);
    // An approved price holds up to twice its amount; an earlier estimate under the ask level was never approved.
    const before = s.prevLast?.usd ?? 0;
    const covered = (usd) => s.turn.asked || usd <= Math.max(2 * (s.turn.price ?? 0), (before > s.levels.ask ? 2 : 1.5) * before);
    const askFirst = t.first && t.first.usd > s.levels.ask && t.toolAfter && !covered(t.first.usd);
    if (askFirst) flags.push(`started a ~$${t.first.usd.toFixed(2)} job above the ask level without asking`);
    // shortcut: the rule also asks when the work left passes the ask level, which this can't see; add it when unasked overruns show up in the log.
    if (!askFirst && tail.last && tail.last.usd > s.levels.ask && tail.toolAfterLast && !covered(tail.last.usd))
      flags.push(`went on with a new ~$${tail.last.usd.toFixed(2)} estimate above the ask level without asking`);
  }
  if (isOn("bursar") && s.turn) {
    const seen = s.turn.flagged ?? [];
    const fresh = flags.filter((f) => !seen.includes(f));
    flags.splice(0, flags.length, ...fresh);
    s.turn.flagged = [...seen, ...fresh];
  }
  s.ended = true;
  if (flags.length) s.flags = [...new Set([...s.flags, ...flags])];
  save(d.session_id, s);
}

const EVENT = { UserPromptSubmit: "guard.prompt", PreToolUse: "guard.pretool", PostToolUse: "guard.posttool", PostToolUseFailure: "guard.posttool", Stop: "guard.stop" };
// One entry per handled event: what was decided, which rules fired, which state flags moved.
function traceEvent(d, before, ts) {
  const text = String(emitted?.additionalContext ?? emitted?.permissionDecisionReason ?? "");
  const after = load(d.session_id), changed = {};
  for (const k of Object.keys(after)) if (JSON.stringify(after[k]) !== JSON.stringify(before[k])) changed[k] = after[k];
  const data = {
    decision: emitted?.permissionDecision ?? (emitted ? "nudge" : "none"),
    rules: firedRules(text), state: changed,
  };
  if (d.tool_name) data.tool = d.tool_name;
  if (d.tool_name === "Skill") data.skill = d.tool_input?.skill;
  if (d.tool_name === "Bash") data.command = d.tool_input?.command;
  if (d.hook_event_name === "UserPromptSubmit") data.prompt = d.prompt;
  if (emitted?.permissionDecision) data.reason = text;
  traceWrite({ session: d.session_id, part: "rules-guard", event: EVENT[d.hook_event_name], ts, end: new Date().toISOString(), data });
}

let isOn = () => false;
let vig = null;
let notes = null;
let sessionName = () => "";
let turnUsd = () => { throw new Error("cost-trace unavailable"); };
let estimateLogPath = () => "";
let estimateMapPath, buildEstimateMap;
let priceOf = () => undefined;
const HANDLERS = { UserPromptSubmit: onPrompt, PreToolUse: onPreTool, PostToolUse: onPostTool, PostToolUseFailure: (d) => vig?.vigilPostTool(d, stateDir(), true), Stop: onStop };

// Runs as a hook only when executed; rule-review imports the checks.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--describe")) {
    process.stdout.write(JSON.stringify(describeSettings()));
    process.exit(0);
  }
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) raw += chunk;
  let d = {}, bad;
  try { ({ isOn } = await import("./experimental.mjs")); } catch { /* experiments stay off */ }
  try { d = JSON.parse(raw) ?? {}; } catch (e) { bad = e; }
  const vigilOn = isOn("vigil");
  // Without vigil, a Bash, ListAgents or SendMessage call has nothing here: skip the trace import too.
  if (!vigilOn && (d.hook_event_name === "PostToolUseFailure" || (d.hook_event_name === "PostToolUse" && d.tool_name !== "Skill") || (d.hook_event_name === "PreToolUse" && d.tool_name === "SendMessage"))) process.exit(0);
  if (d.hook_event_name === "PreToolUse" && d.tool_name === "Agent" && !isOn("bursar")) process.exit(0);
  try { ({ write: traceWrite } = await import("./trace.mjs")); } catch { /* run untraced */ }
  let session;
  try {
    if (bad) throw bad;
    if (vigilOn && isOn("stylus")) try { notes = await import("./notes.mjs"); } catch { /* stylus stays off */ }
    if (vigilOn)
      try { vig = await import("./vigil.mjs"); vig.init({ expand, ghWord, gitParse, writes, home, MACHINE_PROMPT, CONFIG_DIR, noteDir: (d) => (notes ? notes.folderFor(d.transcript_path, d.cwd ?? process.cwd()) : "") }); } catch { vig = null; /* vigil stays off */ }
    if (!d.agent_id && (d.hook_event_name === "UserPromptSubmit" || d.hook_event_name === "PreToolUse") && isOn("bursar"))
      try { ({ turnUsd, estimateLogPath, estimateMapPath, buildEstimateMap, priceOf } = await import("./cost-trace.mjs")); } catch { /* spend untracked */ }
    if (d.hook_event_name === "PreToolUse" && /^(Edit|Write)$/.test(d.tool_name))
      try { ({ sessionName } = await import("./actions.mjs")); } catch { /* the note's line shows the id alone */ }
    session = d.session_id;
    const h = d.session_id && HANDLERS[d.hook_event_name];
    if (h) {
      const before = load(d.session_id), t0 = new Date().toISOString();
      h(d);
      if (d.hook_event_name === "PreToolUse" && emitted === null && (pendingNotes.length || (overWarn?.line && !overWarn.sent) || (nearWarn?.line && !nearWarn.sent))) out("PreToolUse", {});
      if (nearWarn?.sent) {
        const st = load(stateId(d));
        save(stateId(d), { ...st, nearWarned: { ...st.nearWarned, ...Object.fromEntries(nearWarn.near.map(({ w, reset }) => [w, reset])) } });
      }
      if (overWarn) {
        const st = load(stateId(d));
        if (st.turn) { st.turn.seen = overWarn.newest; if (overWarn.sent) st.turn.warnedId = overWarn.newest.id; save(stateId(d), st); }
      }
      try { traceEvent(d, before, t0); } catch { /* tracing never breaks the hook */ }
    }
  } catch (e) {
    traceWrite({ session, part: "rules-guard", event: "guard.crash", level: "error", status: "error",
      data: { message: String(e?.message ?? e), stack: String(e?.stack ?? "").split("\n").slice(0, 5).join("\n") } });
  }
}

export {
  BODY, CLAIM_RE, CONFIG_DIR, DEFAULTS, HEREDOC_RE, MACHINE_PROMPT, MSG, PERSISTS, SESSION_RE, TELLS, VERIFY, WHY,
  bodyOf, ghBody, writingMsg, commitSubject, describeSettings, expand, firedRules, forceFlag, formatFlags, skipsHooks, ghPr, ghRepoPush, git, gitParse, keywordRe, loadConfig, mcpPr, nudge, prDescribes, proseOf, notWork, subjectProblem, triggerText, unchecked, unquote, writes, writingExempt, writingSlip, newWritingSlips,
};
