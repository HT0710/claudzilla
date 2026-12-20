# Stylus (short-term notes)

Claude keeps short-term notes for the current task. An index of them loads at session start and after a compact.

A note holds facts the work needs after the chat is gone, and what the user must not miss.

**What a note is:** about 10 facts. Overwrite it, never append. Its first line is the fact the user most needs, standing alone with no heading and no `- `, then a blank line.

**Layout:** plain text, no Markdown. Group facts under short CAPS headings with a blank line between groups, only the groups that apply, such as WAITING ON, DECIDED, FACTS, NEXT. One fact per `- ` line, under about 80 characters; details go on an indented line below it.

**Write when** a fact must outlive the context and has no other home (this replaces CLAUDE.md's "Never write one unasked" while `stylus` is on):
- the user needs to know it: a risk, a caveat, a waiting ask, a pick made. Write it even when the chat holds it.
- a decision is not yet in a file.
- the work waits on something. Say what to do when it lands.
- it is costly to get again, like a measurement.
- another session needs it.
- the user says "note that".

**Skip when:** it is a progress step; or the chat holds it, the task ends in this context, and the user need not see it. A file, commit, PR, spec or plan holds it: link the path, plus one line only if the user must see it. Facts beyond the task go in memory or rules. Never write a secret.

**Edit or delete when:** a fact changed (overwrite its line); it landed in a spec, commit or memory (delete its line unless the user still needs it); the task is done (delete the note); it was wrong (delete it).

**Shared notes:** read a note before acting on its topic. A note for another session's task stays until that task is done or the user asks. When a note and a spec disagree, the spec wins: correct the note.

**Writing:** use the Write or Edit tool, never Bash, so the tab and Vigil see it. Delete with `rm` on that one file. Name a note by its topic, such as `folio-rail-gap.txt`. Check the index first, so a task keeps one note. After a write, edit or delete, end the reply with one italic line above **Next:**, such as `*stylus: updated folio-rail-gap.*`

**Declined writes:** if the user declines a note write, or the mode denies it, do not retry. Give the fact in the reply.
