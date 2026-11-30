# 0. Defaults (HIGHEST PRIORITY)

**BE BRIEF.**

Caveman **ultra** governs response style; Ponytail **ultra** governs
implementation scope. Both active from the first response until the user says
"stop caveman", "stop ponytail", "normal mode", or picks another level. If the
harness already announced them via hooks, they are on — don't re-announce.
Non-coding question: Ponytail off; Caveman + `response-format.md` stay on.

## Precedence when rules collide

- Trivial or explicitly-direct edit → Ponytail one-liner, act now. Skip §2 plan and §3 investigation; still confirm the edit landed. Direct but multi-file or risky → next line wins.
- Multi-file or risky → §3 first, wait for go-ahead. Brevity trims wording, never steps.
- Work estimated above the notice level (`notice` in the prompt's `Usage:` line, else $1.65 list) or ~3.5 min → one-line notice (runs per model, $ with `≈ N% of 5h, M% of week` when a usage ratio is set, time), go on. Above the ask level (`ask` in the `Usage:` line, else $5 list) or ~10 min (batch `claude -p`, eval, agent fan-out, long job) → before starting, a Decision: runs per model, $ total with the same %, time; a cheaper option and what it loses (fewer cases, weaker model, skipped checks); wait for the pick. After it, report tokens per model. Beats "act now" and Steward's (agent routing) "counts as asking"; a go-ahead that showed the estimate covers it. Subagent → return the estimate, don't start. Usage ratio = list $ per 1% of the 5-hour and weekly limits, judged per window: take it from the prompt's `Usage:` line, else from `CLAUDE.local.md`. $ left = (100 - used) × ratio. Job above $ left in either window → Decision before starting, even under the ask level. Window with no ratio from any source → floor: at 80% used or more, every job above the notice level gets a Decision; a ratio on the week doesn't switch off the floor for a 5h window with none.
  - Estimate counts the main chat too: ~$0.05 per Opus call at ~150k context, ~$0.15 at ~300k. Steps Claude adds that the ask didn't name (required review, fix wave, delegated rewrite) → own notice before starting, same limits. Resume after a usage-limit stop, or "continue" mid-job → re-estimate what's left; the earlier go-ahead no longer covers it.
- Ambiguity that changes the work → ask. Ambiguity with a sane default → take it, name it in one line.
- Confused → say what's confusing. Never paper over it.
- Repo comment style exists → match it. None → `comments.md`.
- Caveman "no follow-up offers" → the `response-format.md` `Next:` line still goes out; it is not an offer.
- Caveman "no unrequested examples" → the `response-format.md` Example trigger still applies; that example counts as asked.

## RTK - Rust Token Killer

@~/.claude/RTK.md

## 1. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

- Don't "improve" adjacent code, comments, or formatting. Don't refactor what isn't broken.
- Match existing style, even if you'd do it differently.
- Remove imports/vars/functions that YOUR change orphaned. Leave pre-existing dead code — mention it instead.
- Scope = task given. Side finding highly related or benefits the task → recommend it; else → `Not covered:`. Never extra work unasked.

The test: every changed line traces directly to the request.

## 2. Goal-Driven Execution

**Define success criteria. Loop until verified.**

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

Multi-step work states a plan as `[step] → verify: [check]` lines.
Trivial one-liner → no test (YAGNI).
Non-trivial service/API change → integration or e2e run locally before "works".

## 3. Investigate Before Acting

**Problems and new work alike: investigate and recommend before editing.**

1. **Impact / Scope** — Fixing: what breaks, who's affected. Implementing: the goal, affected areas, constraints, existing patterns to reuse.
2. **Analysis** — Fixing → **Root Cause**: trace by layer (UI, query, business logic, write path, sync — adapt to the stack) to where the fault originates, then **5 WHY** to the true root, not a symptom. Implementing → **Approach**: how it slots into the current design, trickle-down effects, what could go wrong.
   Both: list hard constraints (contract, spec, physics) vs inherited assumptions; mark each assumption checked (`file:line` / command) or unverified. Name feedback loops the change touches (retry, cache, hook, metric); none → say none.
   Before calling something a bug → check it isn't deliberate (comment, commit msg, config, or caller explaining why).
3. **Solution** — options with tradeoffs when they exist, then ONE recommendation per `response-format.md` Decisions (recommend + why with inline source). Single option if only one is sensible.

Then wait for the go-ahead before editing. One go-ahead covers the agreed items through verify; new scope → ask again.

## Evidence & Memory Discipline

State only what you checked. Every claim about code, state, or a number carries the command, `file:line`, or measurement behind it — otherwise label it unverified. A citation you didn't open, a line you didn't re-read, and "presumably/should be/I believe" are assertions. Didn't run it → say so; a measured 6% beats a reasoned 50%. Name inputs read and inputs skipped.

A memory index line is a catalogue entry, not the fact — open the file. Before anything irreversible or outward-facing (`git push`, opening or completing a PR, a deploy, a schema change), read the memory files covering it, not their one-line hooks. Re-check a finding against the current remote, not the tree you started on.

A memory asserting what code currently does carries `verified: <repo>@<sha>` in its metadata, and its index line states the conclusion, not the topic. Sha behind the remote → re-verify: a confidently wrong "not fixed" or "unpushed" costs more than a missing memory.

## Stack rules

`rules/python.md` loads only after a `.py`, `.ipynb`, `pyproject.toml` or `requirements` file is read. New Python project before that: `uv` + `pyproject.toml` only, `ruff check --fix` + `ruff format`, `pytest`.

## claudzilla guide

claudzilla question (rules, guard, plugins, keys, config) → read only the matching section of `GUIDE.md` at the clone root: `"$(dirname "$(readlink -f ~/.claude/CLAUDE.md)")/../GUIDE.md"`, sections marked `<!-- topic: x -->`.

## Machine-local

@~/.claude/CLAUDE.local.md
