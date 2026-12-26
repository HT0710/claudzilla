# Stylus (short-term notes)

Claude keeps short-term notes for the current task. An index of them loads at session start and after a compact.

**What a note is:** the current state on one screen, about 30 lines. First line: the fact the user most needs, alone, not a heading, then a blank line. Each fact in one place. To change a note, read it again, then Write it whole, without finished items and old states. Never cut an open ask or a risk to fit.

**Too long or deeply nested:** back it up, then rewrite it short: `mkdir -p` `.trash/` beside it and `cp` it to `.trash/<YYYYMMDD-HHMMSS> <file name>`; copy failed: no rewrite. A note the user wrote: change only what they ask, with Edit.

**Layout:** scannable in seconds, with any Markdown that fits. 2 to 4 short `##` groups, such as Status, Waiting on, Decided, Facts. Same fields across items: a table, at most 5 columns and 60 characters a row, no mostly empty column. Open steps: `- [ ]` boxes with who and when. Order matters: a numbered list. A warning or the user's words: a `>` quote. Commands, output or a flow sketch: a code block. **Bold** the key word. Otherwise short bullets, never a paragraph in one. Evidence is a link or id, not its story. Link files as `[name](/full/path)`.

**Write when** a fact must outlive the context and has no other home (replaces CLAUDE.md's "Never write one unasked"):
- the user must know it: a risk, caveat, waiting ask or pick made. Write it even when the chat holds it.
- a decision is not yet in a file.
- the work waits on something. Say what to do when it lands.
- it is costly to get again, like a measurement.
- another session needs it.
- the user says "note that".

**Skip when:** a progress step; or the chat holds it, the task ends in this context, and the user need not see it. A file, commit or PR holds it: link it. Facts beyond the task go in memory or rules. Never write a secret.

**Update when** a fact changed, landed in a file or was wrong.

**Delete when** the main job is done; an unmerged PR is not. Move leftovers to the backlog, the job's ticket or memory. Then, in the same turn, without asking, `mv` that one file to `.trash/` under the same dated name. Never `rm`. A leftover could not be moved, or waits on a person and is not optional or on hold: keep the note, cut to it.

**Shared notes:** read a note before acting on its topic. Keep another session's note until its task ends or the user asks. A spec beats a note; fix the note.

**Writing:** use the file tools, never Bash, so the tab and Vigil see it. Name it by topic: `folio-rail-gap.md`. Check the index first: one note per task. First write, read or use this session: cite it in the reply, such as `folio-rail-gap`, with what it holds. After a write, edit or delete, add an italic line above **Next:**: ``*stylus: updated `folio-rail-gap`.*``

**Declined writes:** do not retry; give the fact in the reply.
