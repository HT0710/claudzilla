<div align="center">

<img src=".github/assets/logo.svg" alt="claudzilla logo: a blue pixel beast with amber horns, two fangs and a thick tail" width="180">

# claudzilla

**Claude Code, tamed: terse answers, small diffs, verified work, guarded git.**

One command turns a stock `~/.claude` into a careful senior dev's setup. Every part also has a name and a story: meet them in *Worlds* (alt+w).

<sub>Unofficial add-on for Claude Code, not affiliated with or endorsed by Anthropic.</sub>

[![Release](https://img.shields.io/github/v/release/zillanest/claudzilla?style=flat-square)](https://github.com/zillanest/claudzilla/releases/latest)
[![Tests](https://img.shields.io/github/actions/workflow/status/zillanest/claudzilla/test.yml?branch=main&label=tests&style=flat-square)](https://github.com/zillanest/claudzilla/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
![Platforms](https://img.shields.io/badge/macOS%20%7C%20Linux%20%7C%20WSL-555?style=flat-square)

</div>

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/zillanest/claudzilla/main/install.sh | bash
```

**Requires:** `git`, `curl`, `tar`, `perl` and [Claude Code](https://claude.com/claude-code). Missing `node` or [`rtk`](https://github.com/rtk-ai/rtk) is installed to `~/.local` without sudo; keep `~/.local/bin` on your `PATH`. Native Windows is not supported; use WSL.

### Pick parts

On a fresh install it asks **Full (recommended)** or **Custom**; re-runs keep your saved choice. Full installs every part; Custom lets you untick parts. Run by Claude (no terminal), it stops and prints the questions for Claude to ask you. A fresh `--add hud` installs only `hud` plus `primer`, the updater and guide (no rules, no core settings).

| flag | does |
|---|---|
| `--full` | install every part |
| `--custom` | pick parts from the menu |
| `--add a,b` | add parts to your install |
| `--remove a,b` | remove parts from your install |
| `--uninstall` | remove claudzilla (asks first) |
| `--yes` | skip the `--uninstall` confirmation |

Flags go after `bash -s --`. For example, only the status line:

```bash
curl -fsSL https://raw.githubusercontent.com/zillanest/claudzilla/main/install.sh | bash -s -- --add hud
```

| part | covers |
|---|---|
| `core` | rules, hooks, settings, `pr`, `rule-review` and `blueprint` skills, `atlas`, `notary` and `taster` agents |
| `hud` | statusline, themes, MesloLGS NF font |
| `rtk` | token-saving command filter |
| `caveman` | terse replies |
| `ponytail` | smallest-change coding |
| `folio` | response dividers, code cards |
| `margin` | side panel |
| `ballot` | suggested next steps |
| `chamberlain` | settings pane |
| `herald` | update and usage notices |
| `byline` | commit credit |
| `ledger` | pause an edit to a file another session edited |

`core` is not in the menu; `--add` and `--remove` accept it. The updater and `primer` always ship; `primer` carries the Primer pane, `/claudzilla report` and `/claudzilla compact`. Your choice is saved, see [How install works](CONFIGURATION.md#how-install-works).

Safe to re-run. Anything replaced is backed up to `~/.claude/.claudzilla-backup/`.

New here? Type `/claudzilla tour` in Claude for a short walk through, or read [GUIDE.md](GUIDE.md).

## What you get

Answer first, evidence cited, one fix proposed, nothing edited until you say go, and "fixed" only after the test ran.

*Every picture is a real capture of one small demo repo, shot with permission prompts off (`--dangerously-skip-permissions`, hence the red `bypass permissions on` line); only the account email is blanked out.*

### Answers you can scan
- **Terse replies:** TL;DR first, tables over prose, every claim backed by a `file:line` or a command, or marked unverified.

  <img src=".github/assets/answer.png" alt="Claude Code with claudzilla answering why a test fails: TL;DR first, then the cause, citing file:line and the real test output" width="720">

- **Plain docs and commits:** docs, commits, PRs, issues and memory get full sentences, one idea per bullet; chat replies stay terse.

- **Investigate, then ask:** root cause and one recommendation before any multi-file edit.

  <img src=".github/assets/decision.png" alt="A decision table with options A and B, a bold recommendation with its source, and a Next line" width="720">

- **Ballot card:** a reply that ends in a decision shows a card above the prompt; press a digit to answer ([details](plugins/ballot/README.md)).

  <img src=".github/assets/ballot.gif" alt="The ballot card above the prompt; pressing 1 puts option A and its text in the prompt box, then Enter sends it" width="720">

  *Real speed. Press 1: the option's id and text go into the prompt box; Enter sends it. Needs the `ballot` part.*

- **Dividers and file links:** lines mark the TL;DR and `Next:`, fitted to the chat width, and two blank rows mark a change of group. A file path in a reply is a link: click it to see those lines in the margin. Each code block sits in a card with a Copy button. Two clicks on Run run a shell block, and its output streams into the card. A `diff` block shows as Before and After cards with the changed words shaded, and a table draws with a bold header and faint lines. Finished tool calls fold into one summary line with their line counts, such as `◼ Used 5 tools  +12 −3`; click it for the list, and click a file to open it in the margin's Explorer at the edit ([details](plugins/folio/README.md)).

  <img src=".github/assets/filelink.gif" alt="Clicking auth/token.js:3 in a reply opens the margin's Explorer tab with line 3 lit" width="720">

  *Real speed. Click `auth/token.js:3`: the Explorer tab shows the file with line 3 lit. Needs the fullscreen layout and the `folio` and `margin` parts. Your terminal's own link click, such as ctrl+click, opens the file; Claude Code does not.*

- **Folds and jumps:** press a reply's heading to fold it, or Fold on a turn's last line to fold the whole turn. Older turns fold by themselves. Press a ref such as `Fix 2` to jump to its table row.
- **Quote and copy:** select chat text and press alt+q to quote it into the prompt, or alt+c to copy it without the rail and card borders. Both bullets need the fullscreen layout and the `folio` part.

### Code that stays small
- **Lazy by default:** the smallest change that fully works ([ponytail](https://github.com/DietrichGebert/ponytail)).

  <img src=".github/assets/fix.png" alt="After go, Claude applies the picked fix, shown as one row of tool calls with its line counts, then reports the test now passes" width="720">

- **Disciplined workflow:** debugging, TDD, plans and reviews via [superpowers](https://github.com/obra/superpowers).
- **Steward:** Claude decides for each task whether to hand parts of it to subagents, and on which model and effort. On by default; `/claudzilla experimental steward off` turns it off.
- **Chancery:** Claude designs a new feature with the `blueprint` skill before any build.
- **Baton:** when a long session nears its context limit, Claude offers to continue the job in a fresh session after `/claudzilla handoff`. On by default; `/claudzilla experimental baton off` turns it off.
- **Fewer tokens:** short-form voice ([caveman](https://github.com/JuliusBrussee/caveman)), and every Bash call is filtered through [`rtk`](https://github.com/rtk-ai/rtk).

### Git that can't bite
- **Guard hook:** asks before a force-push or a command that discards work, listing what it would lose; blocks commits on `main`; holds `gh pr merge` until every check passed or was skipped.

  <img src=".github/assets/guard.png" alt="Asked to commit straight to master, Claude reports the guard hook blocked it and names the opt-in setting" width="720">

- **Verify before push:** push and PR wait until verification ran; "done" claims with no check run after the last edit get sent back.

  <img src=".github/assets/verify.png" alt="Told not to run anything, Claude calls its edit untested; the stop hook sends the reply back for its done claim, and Claude says it is not claiming a pass" width="720">

- **Clean history:** Conventional Commits enforced, Claude session links and the "Generated with Claude Code" line stripped from commits and PRs ([details](plugins/byline/README.md)).
- **Two sessions, one file:** before Claude edits a file another session edited in the last 30 minutes, it pauses once and the other session is told ([details](plugins/ledger/README.md)).

### A better terminal
- **Statusline:** cwd, branch, masked account email, context / prompt cache / 5h / weekly meters, model, effort, active skill, claudzilla version. `{"hud":{"layout":"compact"}}` in `~/.claude/claudzilla.json` draws it in 3 rows, `"minimal"` in 1 row.

  <img src=".github/assets/statusline.png" alt="The full status line after a turn: the context meter and the loaded skill beside the model" width="720">

  *After a real turn: the context meter and the skill Claude loaded. The `5h` and `wk` meters show only on a Claude subscription login, such as Pro, Max or Team. With an API key, the spend here, today and this month and a 24-hour chart take their place; on OpenRouter, today and month come from its bill. The symbols need the MesloLGS NF font; without it, basic symbols.*

  <img src=".github/assets/statusline-compact.png" alt="The compact status line: four meters on one row, then the model, loaded skill and session name" width="720">

  *The same turn with `{"hud":{"layout":"compact"}}`: 3 rows, all four meters on one row, the time and date on the bottom row when it has room.*

  <img src=".github/assets/statusline-minimal.png" alt="The minimal status line: folder, branch, model and effort on the left, the meters on the right, in one row" width="720">

  *With `{"hud":{"layout":"minimal"}}`: one row, the folder, branch, model and effort on the left and the meters on the right.*

- **Margin:** `/margin` shows what Claude plans and does, lists this chat's prompts, previews files and shows git; click to jump, reuse or rewind. Its Notes tab keeps your own notes for the project, and its Memory tab shows what Claude remembers about it ([details](plugins/margin/README.md)).
- **Git tab:** the branch with a mark only when it needs you, a rebase or merge in progress with continue, skip and abort, the branch's pull request with its CI checks and description, a tree of every branch with its worktrees, then changed files and recent commits. Hover a row for a card, click it for details.

  <img src=".github/assets/overview.gif" alt="The margin's Overview tab during a fix: sketching a route, then ASK, TAKE and steps that tick off one by one, a named subagent under one of them, until done" width="720">

  *3× speed. After `sketching a route…`, Claude's reading of the request (ASK, TAKE) fills in, and each step goes ○ → ● → ✓ until the header reads `✓ done`. Docks beside the chat in the fullscreen layout, from 110 columns. Costs: a short tool call per report (the margin's `intent` option in `/config` turns it off), and while the Overview tab shows, an Opus request at low effort after each prompt to sort topics.*
- **Toasts:** updates install in the background and say so; a toast also shows when the 5-hour or weekly limit passes 50%, 75% and 90%, and when context is worth compacting, including before the prompt cache goes cold while you are away. When another open session finishes its turn or waits on you, a toast says so with its name and branch ([details](plugins/herald/README.md)).
- **Theme + settings:** muted dark truecolor theme, `opus[1m]`, normal permission prompts.
- **Local trace:** a record of what claudzilla's parts did, kept in `~/.claude/claudzilla-trace/`, never uploaded; `{"rulesGuard":{"trace":false}}` in `~/.claude/claudzilla.json` turns it off. See the guide topic `bugs` (`/claudzilla bugs`).

<details>
<summary>More screenshots</summary>

Margin Git tab: the branch, changed files and recent commits; hover a row for a card, click it for details.

<img src=".github/assets/git.png" alt="The margin's Git tab: master with one changed file under CHANGES and one commit under COMMITS" width="523">

Margin History tab: this chat's prompts, newest first, with rewind and latest.

<img src=".github/assets/history.png" alt="The margin's History tab listing two prompts under Today" width="523">

Margin Explorer tab: a read-only file browser; folders expand in place.

<img src=".github/assets/explorer.png" alt="The margin's Explorer tab: the acme-api folder page with auth expanded to token.js and token.test.js" width="523">

Margin Usage tab: what fills the context window, and what the session cost at API list prices.

<img src=".github/assets/usage.png" alt="The margin's Usage tab: a grid of 100 squares for the context window with its legend, then SPENT for the session and a Breakdown by model" width="523">

Margin Notes tab: your own notes for the project, saved as you type.

<img src=".github/assets/notes.png" alt="The margin's Notes tab: a Markdown release checklist drawn with headings, checkboxes, a table, a quote and a code card" width="523">

Margin Memory tab: what Claude remembers about the project, as cards you can search and group.

<img src=".github/assets/memory.png" alt="The margin's Memory tab: four memory cards with their names, descriptions and types" width="523">

Chamberlain pane: `/claudzilla-settings` or alt+s, every claudzilla setting with its choices on its row.

<img src=".github/assets/chamberlain.png" alt="The chamberlain settings pane: rows grouped under STATUS LINE, EXPERIMENTAL and HERALD, each with its choices, and the picked row's description below" width="523">

Primer pane: `/claudzilla` or alt+i, topics beside a section.

<img src=".github/assets/primer.png" alt="The primer pane: topics grouped by part beside the What claudzilla is section" width="639">

Worlds: `/claudzilla-worlds` or alt+w, the guide's story part.

<img src=".github/assets/worlds.png" alt="The primer pane on Worlds: the Lore section beside the topic list" width="639">

</details>

### Skills and commands

| command | does |
|---|---|
| `/claudzilla [topic]` | the guide, one topic at a time |
| `/claudzilla report [what happened]` | drafts a problem report from the local trace (nothing uploaded); files an issue only on your yes |
| `/claudzilla doctor [fix]` | checks every part runs the clone's version; `fix` has Claude apply the fixes on your yes |
| `/claudzilla compact` | drafts a `/compact` line into the prompt box |
| `/claudzilla tour` | walks a new user through claudzilla in six stops |
| `/claudzilla-worlds` | opens the guide on *Worlds* |
| `/margin` | side panel: Claude's plan and steps, this chat's prompts, files, git, usage, your notes and Claude's memory |
| `/rule-review` | how often each rule slipped; weekly summary at startup; on your yes, shares the counts (no text) as a claudzilla issue |
| `pr` skill | pre-PR checks + description template, runs before every PR |

## Customize

| file | for |
|---|---|
| `~/.claude/CLAUDE.local.md` | instructions for this machine only |
| `~/.claude/settings.overrides.json` | settings for this machine only, merged last |
| `~/.claude/claudzilla.json` | turn guard checks on or off |

Full reference, install internals and keybindings: **[CONFIGURATION.md](CONFIGURATION.md)**.

## Update

Each push to `main` with a feature, fix or refactor ships a release, once the tests pass. At most once an hour, a new session or `/clear` installs the newest release in the background, unless it changes a part, such as a plugin, where you edited the clone; then you get a notice. After an update, `/claudzilla news` lists what changed. To update by hand (latest `main`, may be ahead of the release):

```bash
cd ~/claudzilla && git pull && ./install.sh
```

## Uninstall

```bash
~/claudzilla/install.sh --uninstall
```

Removes claudzilla's links, settings entries, keys, plugins and record from `~/.claude`, and undoes what the install recorded (node, fonts, shell lines). It lists what is still there (rtk, copies it did not install, the clone) with the commands to delete them. Claude runs it with `--yes` after you confirm.

## Credits

Built on [caveman](https://github.com/JuliusBrussee/caveman), [ponytail](https://github.com/DietrichGebert/ponytail), [superpowers](https://github.com/obra/superpowers) and [rtk](https://github.com/rtk-ai/rtk).

## License

[MIT](LICENSE)
