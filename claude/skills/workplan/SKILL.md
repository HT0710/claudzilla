---
name: workplan
description: Use when an approved spec or a clear request needs an implementation plan before building, in code or outside it. Writes plan.md in the job's docs/chancery/ folder, reviews project plans, then asks how to run it. Replaces superpowers:writing-plans.
---

# Workplan

Turn an approved spec or settled request into a short, checkable plan before building. Record decisions an implementer cannot make alone: files, names, signatures, spec values, and checks. Omit full function bodies when signatures and assertions suffice.

## Every reply

- Skip any "using workplan" announcement; the skill name already shows in the tool row.
- Never use `AskUserQuestion`. Ask in plain text, or use one `Decision` table when comparing options.
- Keep chat replies short. Save the full plan in `plan.md` and show only a summary table and execution choice in chat.

## Flow

```text
job folder, scope and size, files and tasks, draft,
self-check (Small) or reviewer (Project), approval and handoff
```

1. **Job folder.** When `blueprint` hands off a spec, save `plan.md` beside `spec.md` in `docs/chancery/<YYYY-MM-DD>-<topic>/`, unless the user names a path.
   - With no spec on a code job, save `docs/chancery/<YYYY-MM-DD>-<topic>/plan.md` dated today (see `reference.md`). For non-code work, see `reference.md`.
   - If several Chancery folders could match, or `plan.md` already exists and the user did not ask to update it, ask in one line first.
   - Never commit an excluded plan unless the user asks.
2. **Scope and size.** Keep `blueprint`'s size when a spec gives one; otherwise size the work.
   - Small means one sitting, one task, and a clear done. A project has several tasks or sittings.
   - Suggest splitting a spec that spans independent subsystems into separate plans before drafting.
   - For non-code work, see `reference.md`.
3. **Files and tasks.** Map every file to create or modify before defining tasks, giving each file one clear job.
   - Make each task the smallest unit with its own failing check, implementation, and pass check. Fold setup and docs into the task that needs them.
4. **Draft.** Draft inline for a Small plan, a non-code plan, a plan with no spec, or when Steward is off.
   - Small work gets a short plan, a line or two per section. A project gets the full plan.
   - For a Project code plan from a settled `spec.md` with Steward on, send the writer brief in `reference.md` to a `plan writer` agent and send fix rounds via `SendMessage`.
   - Leave out the `**Spec:**` line when a plan has no spec.
   - Check `plan.md` against the writing rules before the check step.
5. **Check.**
   - **Small:** run an inline self-check. Confirm every requirement maps to a step, steps give signatures and assertions instead of full function bodies, code fences close, `Task 1` uses the English word `Task` on code plans, and no spec lines disagree.
   - **Project:** give a one-line cost notice first, then send a fresh agent the prompt in `reviewer-prompt.md` with the domain, `plan.md` path, and `spec.md` path (or chat requirements when there is no spec) filled in.
   - Fix clear gaps in `plan.md`, and run a scoped re-check when a fix alters shared interfaces or several tasks.
   - Never pick a side when two spec lines disagree. Bring spec contradictions or design-changing findings back to the user as Decisions first.
6. **Gate and handoff.** Build nothing until the user approves `plan.md`. Reply with `**TL;DR:**` naming the `plan.md` path and task count, followed by a compact task table (`#`, `task`, `files`, `verify`).
   - For a code plan when the user has not chosen an execution method, add one two-row `Decision` table (`Subagent-driven` via `superpowers:subagent-driven-development` vs `Native` via `superpowers:executing-plans`) with `**Recommend:**`, `**Why:**` (task count, interface coupling, mistake cost), and `**Gives up:**`.
   - Add no fresh-session option row to that table. When context is large, suggest a fresh session separately, or follow Baton's `**Run in:**` line after a blank line under `**Gives up:**`.
   - When the user already chose an execution method, or for a non-code plan, skip the `Decision` table and end with `**Next:**` asking to approve `plan.md`.

```markdown
### Decision — execution

Approve `plan.md` and pick how to run these tasks.

| **#** | **option** | **tradeoff** |
| --- | --- | --- |
| **A** | Subagent-driven | Fresh agent and review per task; highest thoroughness and token cost. |
| **B** | Native | Single session implements tasks, one final review; cheapest and fastest. |

**Recommend: A**
- **Why:** three tasks share interfaces, so per-task review catches mismatches early.
- **Gives up:** extra tokens for a fresh context per task.
```

## Plan layout

The plan follows reply layout and `writing.md`. Keep every prose bullet and paragraph under 40 words, use `→ verify:` on task steps, and leave out `**Spec:**` when a plan has no spec.

| section | content |
| --- | --- |
| Header | `# <Title> Implementation Plan`, `**TL;DR:**` under 30 words, `**Goal:**`, `**Architecture:**` and `**Tech Stack:**` on code plans, and `**Spec:** <path>` only when a spec file exists |
| `## Files` | table of `action`, `path`, and `job` (`Create`, `Modify`, `Test`) |
| `## Global Constraints` | project-wide limits and exact values from the spec or request, one bullet each |
| `## Review Focus` | up to 5 unstated inputs or failure modes likely to bite a user, each pinned to a task test, or `None found.` after checking |
| `### Task N: <Name>` | English word `Task` with a numbered ID (`Task 1`), `**Files:**`, `**Interfaces:**` (`Consumes:` and `Produces:` with exact signatures), and `- [ ]` steps ending in `→ verify: <command and expected result>` |
