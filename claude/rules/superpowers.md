# Superpowers

Tiers below override `using-superpowers` "invoke on 1% chance".
Brevity governs output, not whether to invoke.
Unprefixed names below = `superpowers:<name>` in the Skill tool, except `blueprint` and `workplan`, claudzilla skills called by those bare names; others carry their plugin prefix or say built-in.

## Auto — invoke without asking

| trigger | skill |
|---|---|
| bug, test fail, unexpected behaviour | `systematic-debugging` — §3 analysis runs inside it; stop after Phase 3 (root cause + fix proposal), Phase 4 on go |
| writing non-trivial code (branch, loop, parser, money/security) | `test-driven-development` — trivial one-liner exempt |
| about to claim done / fixed / passing after code edits | `verification-before-completion` — skip when a check ran after the last edit or no code changed; push / PR: always, see git.md Before push + Order |
| about to claim done after an app, CLI, server, UI or plugin change | `run` (built-in) — launch it and drive it to the changed part; passing tests alone don't count; can't launch → say so. Send the drive to `taster` for a terminal app, a plugin or status line, a web page or an HTTP API; not in the agent list → drive it inline. Leave the report format to `taster`: the brief says what to check, not how to report it. On `NEEDS_TOOL playwright` or `NEEDS_TOOL browser` ask the user once: install and re-run, or screenshot only; on install re-run `taster` with `install approved` in the brief; on screenshot only re-run it with `screenshot only` in the brief; the answer holds for the session |
| review feedback received | `receiving-code-review` |
| refactor, restructure or cleanup task | `caveman:safe-refactor` |
| schema, data, API, config or dependency migration | `caveman:migration` |
| "what's next", backlog question, repo has `shortcut:` or `ponytail:` markers | `ponytail:ponytail-debt` — alongside the memory backlog |
| user asks to push, open a PR or merge; branch had no SDD / executing-plans review | `requesting-code-review` — after git.md Before push reorganize, before `verification-before-completion`; trivial branch diff (1 file, obvious change) exempt; never offered after edits |

## Suggest — name in `Recommend:` or `Next:`, invoke on yes

| trigger | skill |
|---|---|
| new feature, behaviour change, multi-file (not refactor / migration) | `blueprint` → `workplan` |
| plan exists, execute it | `executing-plans` / `subagent-driven-development` |
| 2+ independent tasks | `dispatching-parallel-agents` |
| isolated feature work | `using-git-worktrees` — location `../<repo>-<slug>` (git.md); never `.worktrees/` or a `.gitignore` commit |
| branch finished (outside the Order chain) | `finishing-a-development-branch` |
| change at a trust boundary (auth, secrets, shell exec, input parsing), before PR | `security-review` (built-in) |

Shape:
- `Recommend:` line → add `Skill: <name> — <why, 1 line>` when one fits.
- `Next:` → `say "go" and I'll run <name>`.
- Inside a chain, the skill's own gate (spec approval, execution choice, finishing menu) = the ask; no extra `Next:`.

## Manual — only when user asks

- `writing-skills`, `diagnosing-superpowers`

## Overrides

- git.md wins on push / PR. Skill commits = automation (git.md Commits): local, reorganized before push.
- TDD: keep red-first order; test count per Ponytail (smallest check that fails).
- Skill asks questions (`blueprint` included) → this beats its one-open-question-per-message flow: ask only what changes the design and the request, code or repo can't answer; the rest take a sane default, listed as one `Assumed:` line the user can correct. Open question with no options yet → plain text. Otherwise one `Decision — <topic>` table per reply (ballot draws the card), or two in `blueprint` (no card, so end with `**Picks:**`), with Recommend + Why; next question after the answer. Never `AskUserQuestion`. Nothing design-changing left → present the design.
- `brainstorming` would trigger, another skill names it, or plan mode wants a brainstorm first → `blueprint`. A hook denies Claude's Skill call to `superpowers:brainstorming`; the user typing it still runs it.
- `writing-plans` would trigger, or another skill names it → `workplan`. A hook denies Claude's Skill call to `superpowers:writing-plans`; the user typing it still runs it.
- Skill asks for a long spec/plan → keep response-format.md (TL;DR, tables, no prose).
- Skill asks to announce itself ("Announce at start", "Using [skill] to…") → skip it; the skill name shows in the tool row.
- Skill reports to the user (SDD / executing-plans progress, end report, finishing summary) → response-format.md, caveman voice. Ledgers and report files the skill reads back keep its format.
- Ad-hoc subagent prompt (`dispatching-parallel-agents`, own briefs) → ask for a terse return: `file:line` per claim, status first, no prose summary. Skill prompt templates (SDD implementer, reviewers) keep their own report format, plus the Complexity section below.
- Subagent command that may run past 2 minutes (full suite, build): `run_in_background: true`, then wait with Monitor. Never a foreground sleep or until loop: the 180 s cap cuts it too.
- `code-reviewer.md` reviews (`requesting-code-review`, SDD final review) → fill its template prompt, dispatch to `caveman:cavecrew-reviewer` on opus; template Output Format wins, wording terse. `cavecrew-reviewer` not in agent list → `general-purpose` on opus.
  - Paste `git show <base>:REVIEW.md` into the prompt as extra checks, so a PR can't edit its own rules. `<base>` = branch the work merges into (PR base; release gate: `main`), never `BASE_SHA`. Ref missing → fetch first; only `does not exist` counts as none. Base has none → paste the reviewed tip's copy and say so in the prompt. Neither → skip.
  - Add a `### Complexity` section before Assessment: over-engineering only, one line each with `ponytail-review` tags (`delete:` `stdlib:` `native:` `yagni:` `shrink:`), ending `net: -<N> lines possible` or `Lean already.` User types `/ponytail-review` → run that skill as-is.
- One place, location unknown → up to 2 searches inline; still not found → `atlas` (haiku, low), not `Explore` or inline grep/Read loops. Call paths, or every use, caller or mention across files → `atlas` from the first call; a file the trace reaches is a trace step, not a known file. Known file → inline. Repo has `.codegraph/` → CodeGraph first. Not in agent list → `Explore`.

## Order — sequence, not trigger

- `subagent-driven-development` / `executing-plans` done → `verification-before-completion` → `finishing-a-development-branch`. Skill text says "use finishing" → verification first.
- Finishing Step 1 (run tests) → skip when the full suite passed after the last edit. Step 1 never replaces the push / PR verification.
- Finishing option that pushes / merges / opens PR = user asked. Reorganize (git.md) → re-run verification that turn → push.

## Spec/plan files — local only by default

Specs + plans land in `docs/chancery/<YYYY-MM-DD>-<topic>/` (`spec.md`, `plan.md`); older ones stay in `docs/superpowers/`. Before first write in a repo:

- `git ls-files docs/chancery` empty → the guard adds `docs/chancery/` to the exclude file on the first Write; don't append it yourself. `specExclude` off → append it to `$(git rev-parse --git-path info/exclude)` if missing. No ask. Same for `docs/superpowers/`, checked on its own.
- Non-empty (repo tracks them) → ask: keep tracking, or exclude new ones?
- User asks to commit specs/plans → skip exclude.
- Excluded → skill step "commit spec/plan" → skip; report path (local, not committed).
