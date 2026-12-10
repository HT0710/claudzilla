# Git

## Safety

- Never `push`, PR, or tag unless asked.
- On default branch (`main`/`master`) → branch first, then commit. Solo repo whose history commits to default → ask once; on yes the user sets `{"rulesGuard":{"allowMain":true}}` in `.claude/claudzilla.local.json` (the hook blocks main commits otherwise).
- Never `--force` on shared branch. `--force-with-lease` if truly needed and asked.
- Never `reset --hard`, `clean -fd`, or discard uncommitted work without explicit go-ahead.
- Never bypass hooks (`--no-verify`, `commit -n`) to clear a failing check; fix the cause or ask.
- Manual work, big or risky edit → ask before checkpoint commit.
- Before push: memory files → reorganize (Commits) → `verification-before-completion` → message per template → push.

## Commits

- Manual work: hold uncommitted until final; commit right before push. User says "commit" → commit now.
- Automation (SDD, executing-plans, skill chains): commit freely, local only.
- Before first push: reorganize into logical commits — show proposed commit list, `reset --soft <base>`, re-commit per change, `git diff <old-head> HEAD` empty.
- Already pushed: new commits only; amend + `--force-with-lease` only when asked.
- Conventional Commits: `feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`.
- Subject ≤ 50 chars, imperative. Small commit (1 file, obvious diff) → subject only; else body per template below.
- One logical change per commit. Don't bundle refactor + feature.
- Never commit secrets, `.env`, or generated files. Check `git status` before `add`.
- Prefer `git add <paths>` over `git add -A`.

## Branch / parallel

- Branch name: `<type>/<short-slug>` e.g. `fix/token-expiry`.
  - Slug = outcome the PR title will state, covering every agreed item. Not the code spot or first fix (`fix/panel-first-prompt` for a reminder fix = wrong).
  - Name after scope is agreed. Scope grows before push → `git branch -m` to fit; type too.
- Parallel tasks on same repo → `git worktree add ../repo-<slug> -b <branch>`. Not stash-juggling.
- Rebase local, merge shared. Never rebase pushed history others use.

## Message content — brief + structured

Core info only. No verbose prose, no restating the diff, no "this change improves...".

Body sections, in order, **only those that apply**:

```
<type>(<scope>)?: <subject, imperative, <=50 chars>

Why: <1–2 sentences — trigger or root cause. Skip if subject says it.>

Impact: <who/what is affected — callers, config, data, behaviour; non-obvious cost. 1-2 lines.>

Verify: <command run + result, or how checked>
Depends on: <PR> when merge order matters

Fixes: <12-char sha> ("<subject>")
Closes: #<issue>
Co-Authored-By: ...
```

Rules:
- High level: what + why. Not how — diff shows how.
- No file list in commits — one logical change per commit, `git show --stat` has the files.
- `Why:` = cause, not narration. No paragraph.
- Wrap body at 72 cols. Trailer lines exempt.
- `Impact:` = blast radius, not benefit. Names what changes for a user/caller, plus any non-obvious cost (slower path, new dep). Perf claim → number. None → omit line.
- `Verify:` names a real command run and its result (`777 pass`, `rc 0`). `fix:` with a new test → add that it fails without the change. Not run → say `not run`.
- Trailers go in the last block, with `Co-Authored-By`, so `git log --format='%(trailers)'` parses them. `Fixes:` only when fixing a known commit; `Closes:` only for an issue.
- Breaking change → `BREAKING:` line with migration in one line.
- No emoji, no marketing words, no "comprehensive/robust/seamless".
- Never add a Claude session link: no `Claude-Session:` trailer, no `claude.ai/code/session_…` URL, in commit messages or PR descriptions. No "Generated with Claude Code" line in PR descriptions. `Co-Authored-By` stays.

## PR

- Opening or editing a PR → invoke the `pr` skill first: pre-PR checks + description template.
