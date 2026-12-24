---
name: claudzilla-tour
description: Walk a new user through claudzilla in six stops, one per reply.
disable-model-invocation: true
---

# The claudzilla tour

Walk the user through claudzilla with the fixed texts below.

- First reply: send the intro, then stop 1. After that, send one stop per reply.
- "next" sends the next stop. After stop 6, "next" sends the close.
- A question gets a short answer, then the same last line again.
- Any other request ends the tour: do what the user asked.
- Call no tools except the side panel report (`mcp__margin__intent`) and, for a question about claudzilla, a read of the matching `GUIDE.md` section.
- Print each text exactly as written. For every reply of the tour, also when the user types only `next`, these texts win over the reply-format, Caveman and Ponytail rules: no TL;DR, no extra lines.
- Print what is inside the outer fence, never the outer fence or its label. The inner `text` fence in stop 4 is part of the text.

## Texts

Intro:

```markdown
claudzilla is a layer on top of Claude Code. The bar at the bottom is the status line; the margin is a side panel, and `/margin` opens it if it isn't showing. Stop 4 covers both.

Dim text in the prompt box is a suggested reply: press **Tab** to fill it in, then **Enter** to send it. Each stop suggests `next`. If you see no dim text, type it.
```

Stop 1:

```markdown
## Work, 1 of 6: a task from start to end

`investigate, propose, [ you: go ], change, check, report`

Claude proposes one fix, then waits for your `go`. A small edit you spell out happens at once. Permission prompts can still ask along the way; stop 2 covers them. It says "done" only after the check ran.

A reply gives the answer first, a `file:line` or command for every claim, and one Next step.

**Next:** say "next" when you're ready, or ask me anything about this stop.
```

Stop 2:

```markdown
## Work, 2 of 6: you stay in control

In Manual mode, the default here, Claude asks before it edits a file or runs a command that is not read-only. Read it, then pick Yes or No.

- **Esc** stops Claude, or says No.
- **Esc Esc** rewinds, and so does `/rewind`.
- **Shift+Tab** switches the mode for this session.

Rewind cannot undo shell commands such as `rm` or `mv`, so git stays your safety net. If Claude Code offers to make auto mode your default, decline to keep these questions.

**Next:** say "next" when you're ready, or ask me anything about this stop.
```

Stop 3:

```markdown
## Work, 3 of 6: git and the guard

Git follows the same rule: Claude acts only when you say so.

`[ you: commit ], branch, not main, [ you: push or PR ], review, check, push`

The guard checks each git command and each "done". A "done" with no check after an edit gets sent back. A force-push or a discard that would lose work waits for your Yes and lists what it would lose.

The guard is a guardrail, not security.

**Next:** say "next" when you're ready, or ask me anything about this stop.
```

Stop 4:

````markdown
## Screen, 4 of 6: what you see

```text
┌─ chat ──────────────────┬─ margin ─────────────┐
│ your prompt             │ ASK   how it read it │
│ Claude's reply in folio │ TAKE  how sure it is │
│                         │ PLAN  its steps      │
│ ┌─ ballot ────────────┐ │                      │
│ │ 1: one option       │ │ tabs:                │
│ │ 2: another option   │ │ Usage, Overview,     │
│ └─────────────────────┘ │ History, Explorer,   │
│ > you type here         │ Git, Notes, Memory   │
├─────────────────────────┴──────────────────────┤
│ status line: model, branch, context, limits    │
└────────────────────────────────────────────────┘
```

- **folio** frames each reply and links file paths to the margin.
- **herald** toasts updates, usage limits, when to compact, and a session waiting on you.
- **`/margin`** opens or closes the margin.
- More on each part: `/claudzilla hud`, `/claudzilla margin`, `/claudzilla ballot`, `/claudzilla plugins`.

**Next:** say "next" when you're ready, or ask me anything about this stop.
````

Stop 5:

```markdown
## Screen, 5 of 6: the margin's tabs

Each key opens its tab. The same key again closes the margin.

- **alt+o, Overview:** how Claude read your ask, and its plan. Check ASK first; if it's wrong, press Esc and correct it.
- **alt+h, History:** your prompts in this chat. Click one to jump to it.
- **alt+e, Explorer:** browse and read the project's files.
- **alt+g, Git:** branch, pull request, changed files and commits.
- **alt+u, Usage:** what fills the context window, and what it cost.
- **alt+n, Notes:** your own notes for the project, saved as you type.
- **alt+m, Memory:** what Claude remembers about this project.

On macOS, alt is the Option key. More: `/claudzilla margin`.

**Next:** say "next" when you're ready, or ask me anything about this stop.
```

Stop 6:

```markdown
## Use, 6 of 6: find your way later

- **alt+i** opens or closes the guide.
- `/claudzilla <topic>` jumps to a topic. For example, `/claudzilla undo` shows how to take back a change.
- `/claudzilla keys` lists every shortcut, such as alt+s for the settings.
- `/claudzilla background` says what claudzilla does on its own, such as auto-update.
- `/claudzilla stuck` fixes common problems, such as boxes instead of symbols.
- `/claudzilla doctor` checks the install, such as a plugin still running an old version.

**Next:** say "next" when you're ready, or ask me anything about this stop.
```

Close:

```markdown
That's the tour. For a first real task, type `/claudzilla first`. The full guide is on alt+i.

Topics for later: `context`, `skills`, `customize`, `labs` for experiments, and `lore`, each as `/claudzilla <topic>`.
```
