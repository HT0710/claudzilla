# Bestiary

Every name claudzilla gives its parts, with what each one does. Most are paper and print words, such as a folio, a ledger or a byline, and a few are old roles, such as herald and steward.

For Claude Code's own words, such as session, hook or skill, see *Key terms* in [GUIDE.md](GUIDE.md) (`/claudzilla words`).

## Familiars (plugins)

Each plugin installs as its own part, except `primer`, which always installs. Pick parts with `install.sh --custom` (see [README.md](README.md#pick-parts)).

| name | what it does |
|---|---|
| `ballot` | After a reply with a Decision, shows a card above the prompt with numbered options, so you pick by key instead of typing. |
| `byline` | Strips Claude session links and the "Generated with Claude Code" line from the commit and PR text Claude writes. |
| `chamberlain` | Opens a settings pane in the side panel that lists every claudzilla setting with all its choices and saves one value per key press. A chamberlain is the court officer who keeps the household's arrangements. |
| `folio` | Draws the reply's frame and divider lines at the chat's live width, so they never wrap, and links file paths to the margin. Draws code, diffs and tables with a Copy of their own, and the card a new chat starts with. |
| `herald` | Toasts claudzilla update progress, usage limits passing 50, 75 and 90%, when to compact, and when another open session finishes or waits on you. Names each session after its first task. |
| `ledger` | Pauses Claude's first edit of a file that another live session edited in the last 30 minutes, and tells that session. |
| `margin` | Shows a side pane with what Claude plans and does, this chat's prompts, a file view, git, your notes, Claude's memory of the project, and where the context and money went. |
| `primer` | Serves the guide in [GUIDE.md](GUIDE.md) one section at a time with `/claudzilla [topic]`, plus `/claudzilla report`, `/claudzilla compact`, `/claudzilla handoff`, `/claudzilla cost` and `/claudzilla tour`. |

## Scouts (agents)

| name | what it does |
|---|---|
| `atlas` | A read-only code locator on haiku. It answers "where is X defined" or "what calls Y" with a `file:line` table and never suggests fixes. |
| `notary` | A read-only spec checker on haiku. For one task, it ties each brief requirement, controller ruling and global constraint to a diff line, and marks each row met, partial, missing or cannot verify. It never edits files or judges code quality. |
| `taster` | A live checker on haiku. It runs a change in a throwaway place: a terminal app in tmux, a Claude Code plugin or the status line, a web page or an HTTP API. It reports pass or fail per item with screen evidence. It never edits project files. |

## Wild ones (experiments)

Experiments are off by default unless the row says otherwise. Switch one with `/claudzilla experimental <id> on|off` (see [CONFIGURATION.md](CONFIGURATION.md)); `/claudzilla labs` says what each one does.

| name | what it does |
|---|---|
| Baton (`baton`) | On by default from v1.13. Past the `compactNudge` threshold, Claude can offer to continue the job in a fresh session after `/claudzilla handoff`. ballot suggests the command. A runner hands a baton to the next one in a relay. |
| Bursar (`bursar`) | Off by default. Claude estimates a job's cost before it starts, gives a one-line notice for a costly job, and asks with a Decision for a very costly one. Each prompt gets a `Usage:` line, and subagents get the rule at their start. Warns Claude once when a usage window is nearly spent. A bursar keeps the purse and signs off on large spending. |
| Chancery (`chancery`) | On by default from v1.11. Claude designs features with the `blueprint` skill instead of `superpowers:brainstorming`. Its summons entry is below. |
| Steward (`steward`) | On by default. Picks, per task, whether Claude hands work to a subagent, and at which model and effort, for the best work per token spent. A steward manages the budget and assigns the work. |
| Stylus (`stylus`) | Off by default. Claude keeps short-term notes for the current task in `.claude/notes/`, and an index of them loads at session start and after a compact. A stylus wrote in wax with its point and wiped it with its flat end. |
| Vigil (`vigil`) | Off by default. Claude is warned when a git, memory, pull request, ticket or session fact it relied on may have changed. It names the session that changed it when it can tell. A git, memory, pull request, ticket or cloud write is held when the change is proven. A vigil is a night watch over what others might alter. |

## Summons (skills)

Each entry here is a skill that Claude calls up for one job. A summons leaves when the job is done.

| name | what it does |
|---|---|
| `chancery` | The court's keeper of papers. Keeps one folder per job in `docs/chancery/`. Its first skill is `blueprint`, which designs a feature before any build. Still a wild one: it is awake by default from v1.11, and `/claudzilla experimental chancery off` puts it to sleep. |

## Naming a new part

- Pick a single word that fits the theme: a paper and print word, or an old role.
- Check that no file in the repo already uses it, so a search finds only the new part.
- Add it here in the same change that ships it.
