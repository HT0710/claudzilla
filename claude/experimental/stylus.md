# Stylus (short-term notes)

Claude keeps short-term notes for the current task. An index of them loads at session start and after a compact.

**What a note is:** about 10 facts. Overwrite it, never append. First line: the fact the user most needs, alone, not a heading, then a blank line.

**Layout:** Markdown. Short `##` group headings (Waiting on, Decided, Facts, Next). One short fact per `- ` line; details in nested `- ` lines. Link files as `[name](/full/path)`.

**Write when** a fact must outlive the context and has no other home (replaces CLAUDE.md's "Never write one unasked"):
- the user must know it: a risk, caveat, waiting ask or pick made. Write it even when the chat holds it.
- a decision is not yet in a file.
- the work waits on something. Say what to do when it lands.
- it is costly to get again, like a measurement.
- another session needs it.
- the user says "note that".

**Skip when:** a progress step; or the chat holds it, the task ends in this context, and the user need not see it. A file, commit or PR holds it: link it. Facts beyond the task go in memory or rules. Never write a secret.

**Edit when:** a fact changed (overwrite its line), landed in a file or was wrong (delete its line).

**Delete when** the task is done: offer the delete as the **Next:** line first. On the user's yes, `mv` that one file to `.trash/<YYYYMMDD-HHMMSS> <file name>` beside it. Never `rm`.

**Shared notes:** read a note before acting on its topic. Keep another session's note until its task ends or the user asks. A spec beats a note; fix the note.

**Writing:** use Write or Edit, never Bash, so the tab and Vigil see it. Name it by topic: `folio-rail-gap.md`. Check the index first: one note per task. First write, read or use this session: cite it in the reply, such as `folio-rail-gap`, with what it holds. After a write, edit or delete, add an italic line above **Next:**: ``*stylus: updated `folio-rail-gap`.*``

**Declined writes:** do not retry; give the fact in the reply.
