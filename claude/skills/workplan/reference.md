# Workplan reference

Read the section a case needs. The flow in `SKILL.md` still applies.

## Plan writer brief

- Use only for Project code plans from a settled `spec.md` when Steward is on.
- Pass the `spec.md` path, target `plan.md` path, cited files, and the `## Plan layout` table from `SKILL.md` plus `writing.md` rules.
- State that a reply with no text has failed. If that happens, ask the same agent once more via `SendMessage` for the answer as text, then fall back to inline drafting if it stays empty.
- Send review fix rounds to the same writer agent via `SendMessage`.

## Plans without a spec

- Confirm the goal, hard constraints, and verification check from the chat and code before writing `plan.md`.
- If a design choice is still open, run `blueprint` first instead of guessing in the plan.

## Non-code plans

- Save `plan.md` beside `spec.md`. With no spec, ask where the user keeps notes and save `plan.md` there or in the job folder.
- Leave out `**Architecture:**`, `**Tech Stack:**`, and `**Interfaces:**`.
- Group `- [ ]` checklist items under clear step headings, giving each item a concrete outcome the user can tick.
- Skip the code execution `Decision` table at handoff and ask the user to approve the checklist.
