# primer

Adds `/claudzilla`: a pane listing the guide's topics, grouped by part, with the picked section drawn as markdown. `/claudzilla <topic>` opens that topic. The mouse wheel scrolls the topic list or the section, whichever is under the pointer; the scroll keys move the section. In a narrow pane the topics stack over the section: drag the `⇕` divider between them to resize.

<img src="../../.github/assets/primer.png" alt="The primer pane: topics grouped by part beside the What claudzilla is section" width="639">

`/claudzilla` with no topic toggles the pane. `/claudzilla-guide [topic]` opens it, or one topic, and never closes it; `/claudzilla-worlds` opens it on the Worlds part. claudzilla's `install.sh` binds alt+i to `/claudzilla` and alt+w to `/claudzilla-worlds` unless you bound them. Each section shows its topic name under its title.

<img src="../../.github/assets/worlds.png" alt="The primer pane on Worlds: the Lore section beside the topic list" width="639">

`/claudzilla experimental [id on|off]` switches the feature, then opens the Settings pane on its row. Without an id it opens the Settings pane on the experimental features.

`/claudzilla cost [session-id | all [--since d] [--until d] [--project p]]` reports what this session, one session or all sessions cost, at API list prices.

`/claudzilla report [what happened]` has Claude draft a problem report from the local trace (`claudzilla-report` skill). `/claudzilla compact` has Claude draft a `/compact` line naming what to keep and drop; its `compact_draft` tool puts the line in the prompt box when the turn ends. `/claudzilla handoff` (or `/claudzilla-handoff`) writes a note from this session's transcript with no model call, clears the session, and sends the note as your first prompt. Text after the command, such as `/claudzilla handoff fix the failing test`, is sent under a `## User's ask` heading after the note, so the new session starts on it. If the send fails, it puts `@<note>` and your text in the prompt instead.

The handoff note holds a git block for each of the last three worktrees the session touched, the last files it wrote, the plan and ledger paths it cited, up to five short-term notes it used, and its last test or tmux commands.

Every note also carries a chain of the sessions so far, each with its goal and transcript, starting from the first one; a long chain keeps the first session and the last five.

`/claudzilla tour` starts a six-stop walk through claudzilla, run by the `claudzilla-tour` skill. A toast points at it once per profile, when a session starts.

`/claudzilla doctor` checks that every claudzilla part runs the clone's version and prints the fix for each problem. `/claudzilla doctor fix` has Claude apply the fixes on your yes (`claudzilla-doctor` skill).

It finds the claudzilla clone through the `~/.claude/hooks/claudzilla-update.sh` link (as herald does), reads `GUIDE.md` from it, and shows the version as the status line does. With no clone or no `GUIDE.md`, it shows the GitHub URL of `GUIDE.md`.

## Install

claudzilla's `install.sh` installs it.

## Needs

Tested with Claude Code 2.1.357; mod events and methods can change between releases. `sh`, `git` and `readlink -f` on the PATH.

## Develop

`claude --plugin-dir plugins/primer` loads it and writes the API types `tsconfig.json` points at; `claude plugin test plugins/primer` runs the tests.
