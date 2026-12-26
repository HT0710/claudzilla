# Configuration

Everything past the defaults. Back to the [README](README.md).

- [How install works](#how-install-works)
- [Machine-local files](#machine-local-files)
- [Guard hook config](#guard-hook-config)
- [Experimental features](#experimental-features)
- [Keybindings](#keybindings)
- [Notes](#notes)

## How install works

```text
~/claudzilla/claude/*  ──symlink──▶  ~/.claude/*              edit either side, see it in git status
settings.base.json     ──merge────▶  ~/.claude/settings.json  your own keys survive re-installs
```

- **Linked:** instructions, rules, hooks (rules guard, trace, updater, subagent names, doctor, experimental features, cost trace, Vigil and its action log, notes), skills (`pr`, `blueprint`, `workplan`, `rule-review`, `claudzilla-report`, `claudzilla-compact`, `claudzilla-doctor`, `claudzilla-tour`; your own stay), the `atlas`, `notary` and `taster` agents (your own agents stay), theme and statusline. The repo stays the source of truth.
- **Merged:** `settings.json` (Claude Code rewrites it). Repo values win, and extras you add on a machine are kept.
- **Plugins:** claudzilla's own (`margin`, `ballot`, `chamberlain`, `primer`, `herald`, `folio`, `byline`, `ledger`) install from this clone as a local marketplace; `primer` always installs, with the updater. Sessions run each plugin from a copy in Claude Code's plugin cache, made at install, so a `git pull` alone changes only the clone. Running `install.sh`, which the updater does, refreshes the cache. A session that is already open loads the new copy after a restart or `/reload-plugins`. `/claudzilla doctor` flags a stale cache and a session that started before the refresh. caveman and ponytail stay on the `ref` tag in `settings.base.json`; change the tag to upgrade.
- **WSL:** adds `export COLORTERM=truecolor` to existing `~/.bashrc` / `~/.zshrc` that don't set COLORTERM, else the theme falls back to 256 colours.
- **Font:** unless MesloLGS NF is already installed, asks (in the terminal, or as a Claude question when Claude runs the install; not when `hud` is chosen this run) to install MesloLGS NF (draws the statusline symbols) to `~/.local/share/fonts` or `~/Library/Fonts`. On WSL it also installs it on Windows and sets it in Windows Terminal unless you picked a font. Elsewhere, set it as your terminal font. Say no and the statusline uses basic symbols; the no is remembered, also against a later `hud` install. `CLAUDZILLA_FONT=yes` or `no` answers without asking.
- **Saved choice:** `install` key in `~/.claude/claudzilla.json`. `{"skip":[...]}` = Full minus those parts; new parts reach these installs. `{"only":[...]}` = just those parts; new parts stay out. No key = Full. `--full` clears it; `--add` / `--remove` edit it. Other keys stay.
- **Record:** `~/.claude/.claudzilla-installed.json` lists what install added outside `~/.claude` (node, rc lines, plugins, marketplaces, Windows fonts, the Windows Terminal font), plus `seeds`: defaults set once, such as ponytail's band and Task board off (`~/.claude/.ponytail-band`, `pluginConfigs` in `settings.json`). `--uninstall` undoes only the outside ones; those two stay.
- **Theme:** with `hud` installed, a `"theme"` in `settings.overrides.json` wins over claudzilla's. Put your own theme files in `~/.claude/themes`, beside the linked `claudzilla.json`.
- **Side requests off:** `settings.base.json` turns off Claude Code's prompt suggestions (`promptSuggestionEnabled`) and away recap (`awaySummaryEnabled`). Each runs a hidden request that re-reads the whole context; on the maintainer's machine in November 2026, measured with the cost trace, they cost about 5% and 1.3% of spend. To get the recap back, put `true` for `awaySummaryEnabled` in `settings.overrides.json`. `/recap` still works on demand.
- **Suggestion back on:** set the `suggestion` row in the Settings pane's BALLOT section to `both` or `claude`. `ballot`, the default, shows only ballot's own suggestion. For the other two, the pane writes two keys: `{"ballot":{"suggestion":"claude"}}` in `~/.claude/claudzilla.json` (machine file only), and `{"promptSuggestionEnabled":true}` in `~/.claude/settings.overrides.json`. To do it by hand, write the two keys, then run `~/claudzilla/install.sh`.
- **Font and `hud`:** newly choosing `hud` (Full, Custom, `--add hud`) installs the font without asking, unless MesloLGS NF is already installed (on WSL it is still copied to Windows).
- **Safe to re-run:** anything replaced is backed up to `~/.claude/.claudzilla-backup/<timestamp>/`.

## Machine-local files

| file | for |
|---|---|
| `~/.claude/CLAUDE.local.md` | instructions for this machine only |
| `~/.claude/settings.overrides.json` | settings for this machine only, merged last (e.g. `{"permissions":{"defaultMode":"dontAsk"}}`) |
| `.claude/claudzilla.local.json` | the project file the settings pane saves a shared value to; git-ignore it, the pane never writes a committed file |
| `claudzilla.json` | turn guard checks on or off, see below; `{"hud":{"layout":"compact"}}` draws the status line in 3 rows on a wide terminal, `"minimal"` in 1 row (`~/.claude/claudzilla.json` only); `palette` recolours claudzilla, with its keys listed in `/claudzilla customize` (same file only) |

## Guard hook config

Optional JSON files, applied in this order. Later files win; objects merge and arrays replace.

1. `~/.claude/claudzilla.json`: this machine
2. `<repo>/.claude/claudzilla.json`: shared, commit it
3. `<repo>/.claude/claudzilla.local.json`: yours, git-ignore it

An example; some values are not the defaults. Defaults: `subjectMax` 50, `commitTypes` without `ci`, `coldCompact` 2, `tldrMinLines` 10 (non-blank lines outside code blocks).

```json
{"rulesGuard": {
  "rules": { "pushVerify": "remind", "tldr": "off" },
  "keywords": { "debug": ["bug", "broken", "crash"], "review": ["code review", "PR comment"] },
  "commitTypes": ["feat", "fix", "refactor", "chore", "docs", "test", "ci"],
  "subjectMax": 72,
  "tldrMinLines": 15,
  "allowMain": false,
  "reviewNudge": true,
  "autoUpdate": true,
  "trace": true,
  "compactNudge": 150000,
  "coldCompact": 4
}}
```

| rules | values |
|---|---|
| holds: `forcePush` `discard` `hookBypass` | `ask` `deny` `remind` `off` |
| gates: `pushVerify` `prSkill` `mainCommit` `commitSubject` `sessionLink` `envStaged` `worktreePath` `quoteGlob` `mergeChecks` | `deny` `remind` `off` |
| `writing` | `deny` `remind` `off` |
| triggers: `debugTrigger` `reviewTrigger` `debugGate` | `remind` `off` |
| `commitBody` | `remind` `off` |
| `releaseSync` | `remind` `off` |
| `doneClaim` | `now` `flag` `off` |
| `specExclude` | `on` `off` |
| Bursar: `nearLimit` | `ask` `continue` |
| format: `tldr` `nextLabel` `emoji` `brInTable` `boxAlign` `tableWidth` | `flag` `off` |

`ask` (the default for holds): the command waits for your Yes or No in a permission prompt that lists what it would lose: the changed files, the files `git clean` removes, the stash entry, or the remote commits a force push drops, as of the last fetch. When an earlier command in the same line could change that, such as `git stash && git stash drop`, it says `could not check` instead. A hook bypass, `--no-verify` or `commit -n`, has nothing to list, so the prompt says it skips the repo's git hooks. A `claude -p` run has nobody to answer, so the command is refused.

`writing` (remind by default): a commit message that breaks the writing rule gets a reminder, and so does the body of a `gh pr` or `gh issue` create, edit or comment. Set it to `deny` to refuse them instead. The message lists each problem.

The check flags tell words, arrows, dashes used as connectors, nested parentheses, and paragraphs or bullets over 60 words. Backticks, double quotes, code fences, table rows, blockquote lines and HTML comments are not checked.

Set to `remind`, Claude is told but the command runs. A `.md` file written or edited by Claude is only ever reminded, once per file in each turn, and only for problems the edit adds.

Files in `/tmp` and `.superpowers/sdd/`, and any turn that runs `caveman-compress`, are skipped.

`commitBody` (remind by default): on `git commit`, Claude is reminded when a body line runs past 72 columns, a `Verify:` line gives no result (a number, `pass`, `rc` or `not run`), or more than 2 staged files come with no `Why:` or `Impact:` line. It never blocks. A message from `-F <file>` is read when the file already exists; files staged in the same command are not counted.

`quoteGlob` (deny by default): in zsh, a Bash command with an unquoted `*` or `?` in a `--include=`, `--exclude=` or `--exclude-dir=` word is refused, because zsh stops with `no matches found` before grep runs. The message shows the glob escaped, such as `--include=\*.ts`, because grep never expands a brace list such as `'*.{ts,js}'` once it is quoted. Quoted or escaped globs, heredoc text and bash shells are never checked.

`nearLimit` (ask by default, needs Bursar): what Claude does with a job that will not fit in what is left of a usage window. `ask` stops for your Decision. `continue` gives a one-line notice and goes on, and Claude wraps up near the limit. A job over Bursar's ask level still stops for your Decision.

With either value, Claude gets one warning per window and reset once about $2 or 1% is left. When Bursar has no dollar figure for the window, the warning comes at 95% used.

`mergeChecks` (deny by default): `gh pr merge` is refused unless every check on the pull request passed or was skipped. The message names each check that is not green, such as `macos (cancel)`. With `--auto`, a pending check is fine. The same check covers `rtk gh pr merge`, a `gh api` `PUT` on a pull request's `merge` path and a GitHub MCP merge tool, while a GraphQL `mergePullRequest` call is refused as one it cannot tell. A merge whose pull request or commit the hook cannot tell, such as `gh pr merge $PR` or a push earlier in the same command, is refused too, and Claude runs it again as its own command. When GitHub returns no checks, Claude gets a reminder and the merge runs.

`releaseSync` (off by default): for a release-branch flow, where features collect on `release/X.Y` before `main`. Set to `remind`, every `gh pr merge` in a repo with a `release/*` branch reminds Claude that a merge into `main` means rebasing the newest release branch onto it and pushing with `--force-with-lease`, after your ok.

`reviewNudge` sits next to `allowMain`, not under `rules`: `false` turns off the weekly `/rule-review` summary at startup.

`autoUpdate` (machine file only): at startup or `/clear`, a background job (fetching at most hourly) fast-forwards the clone to the newest release tag (cut on each push to `main`) and re-runs `install.sh`; the next session says it updated (or failed, with the log). Uncommitted edits stay; skipped when the release changes the same part (first two path segments, such as `plugins/margin`) as an edit, or the clone has local commits. `"preview"` follows the newest `origin/release/<version>` branch instead of the newest tag, so it gets work that has not been reviewed yet. `true` switches a clone that preview moved back to the newest `v*` tag on `main`, and `false` only shows a notice with the command to do so.

`trace` (machine file only): `false` stops the local trace in `~/.claude/claudzilla-trace/` (mode 0700, files 0600, secrets masked, 7 days / 500 MB kept, never uploaded) from the next session start. `/claudzilla report` then drafts from the conversation and a snapshot built on the spot.

`tableWidth`: each prompt tells Claude the chat width (folio's width, else `COLUMNS`, which Claude Code passes to hooks), and a reply whose table renders wider gets flagged.

`tldr`: a reply over `tldrMinLines` with a table, heading or `---` but no `**TL;DR**` label gets flagged, and so does a label on any other reply.

`nextLabel`: a reply with a plain `Next:` or `Picks:` line, outside code blocks, gets flagged, because the Baton offer check reads only the bold `**Next:**` label.

`compactNudge` (tokens, `0` = off): past it, a reply that finishes a task or subtask (at 4×, any reply not mid-task) whose next step won't need the older context ends with one **Compact** line pointing to `/claudzilla compact` (drafts a `/compact` line into the prompt box), `/claudzilla handoff` (only with Baton off, when the next step needs only recent turns) or `/clear`; wording strengthens at 2× and 4×. It never shows on two replies in a row. Herald reminds at 1×, 2×, 4× and every 30 min; after 30 idle min the reminder stays under the prompt until the next message.

`coldCompact` (times `compactNudge`, `0` = never): with a 1-hour prompt cache and context past `compactNudge`, 45 min after you go idle (15 min before the cache goes cold) herald fills `/claudzilla compact` into an empty prompt box, so the compact runs before the cache goes cold. Past `coldCompact` times `compactNudge` (2×, 300,000 tokens, by default) it also compacts on its own 5 min before cold, with the default summary, if the box is still empty or holds only that command. `compactNudge` `0` turns both off. Any compact empties the box if it still holds only that command. When the cache goes cold, herald puts `/claudzilla handoff` there instead. The timers run only while the machine is awake, so after a suspend the first key you type shows the handoff offer under the prompt. The herald part sets Claude Code's own `idleCompaction` to `false`, so it does not compact first at 200,000 tokens: with `coldCompact` `0`, nothing compacts while you are away. To keep Claude Code's idle compaction, put `"idleCompaction": true` in `~/.claude/settings.overrides.json`.

A bad file or value is skipped and named on your next prompt; unknown keys are ignored.

The same three files hold four folio options, under their own key. `hideEditDiff` is read when a session starts:

```json
{"folio": {"hideEditDiff": false}}
```

`hideEditDiff` (default `true`): folio folds tool calls into one row, and ctrl+o shows the full diffs. `false` keeps the diffs in the chat and turns the folding off, whatever `toolRows` says. A bad value is ignored without a message.

```json
{"folio": {"toolRows": "detailed"}}
```

`toolRows` (default `simple`): `simple` folds finished tool calls into one faint line such as `◼ Used 5 tools · 1 failed  +1 −1`, and shows a dim line naming the work while a call runs. `detailed` draws a row with a count per kind instead, such as `◼ Edited (1 file)  +12 −3`. It is read when a session starts, so it takes effect in the next session. A value other than `simple` or `detailed` is ignored without a message.

```json
{"folio": {"foldAfterTurns": 3}}
```

`foldAfterTurns` (default `2`): folio folds a turn of more than 12 rows of reply text once this many newer turns end and the turn is off screen. `0` turns it off, and the Fold button still works. It is read when a session starts, so it takes effect in the next session. Anything but a whole number of 0 or more is ignored without a message.

```json
{"folio": {"hideLastAsk": true}}
```

`hideLastAsk` (default `false`): `true` makes folio's start card show the folder in place of the last ask you typed there, and folio does not read your prompt history. It is read when a new chat's start card first draws, so it takes effect in the next new chat or after `/clear`. A bad value is ignored without a message.

And herald's toast times, under its own key:

```json
{"herald": {"default": 8, "cacheCold": 60, "usage": 0}}
```

Each key but `names` is a toast kind, and its value is how many seconds the toast shows, up to 60; larger values count as 60. `0` turns that toast off. A kind without its own key takes `default`, and with no `default` its built-in time. A bad value is ignored without a message.

| key | toast | built-in |
|---|---|---|
| `update` | claudzilla update progress | 10 |
| `usage` | a usage limit passing 50, 75 or 90% | 10 |
| `context` | context passing `compactNudge` | 10 |
| `cacheCold` | the prompt cache goes cold in 15 minutes | 60 |
| `waiting` | another open session ended a turn or waits on you | 10 |

`waiting`: when a session ends a turn, asks for a permission or asks a question, every other open session toasts it, such as `! claudzilla-35 waits on you · Bash permission · ⎇ main`. `0` stops this session from both sending and showing these toasts, also when it comes from `default`. `false` still works as `0`.

`cacheCold` `0` hides only the toast: the prompt box still gets `/claudzilla compact`. `context` `0` also hides only the toast: the reminder under the prompt after 30 idle minutes still shows.

`names` picks how herald names a session after its first clear answer. `"task"`, the default, gives 2 to 4 words that say the first task, such as `claudzilla-debug-flaky-test`. When another session already has that title, herald asks once more, and a title that still clashes ends in `-2`, `-3` and so on. `"nickname"` gives a one-word nickname, such as `claudzilla-kickstand`. `"off"` turns naming off, so a session keeps the name Claude Code gives it. A bad value is ignored without a message.

The margin's one option, `intent` (default on), lives in Claude Code's `/config`, not in these files. Claude reports how it reads each request for the Overview tab, at the cost of a short tool call per report. Off stops the reports and their reminders from the next session.

## Experimental features

Steward (agent routing, `steward`) and Baton (handoff offers, `baton`) are on by default. Bursar (cost estimates, `bursar`), Vigil (stale fact warnings, `vigil`) and Stylus (short-term notes, `stylus`) are off until you turn them on. The key sits at the top level of `claudzilla.json`:

```json
{"experimental": {"steward": false}}
```

Only an exact `true` turns a feature on, and only an exact `false` turns Steward or Baton off. Any other value leaves a feature at its default. A `chancery` key from before v1.14 does nothing, because Chancery is no longer an experiment. Install moves the `agentRouting` key from before v1.9 to `steward`, so an `agentRouting: false` keeps Steward off. claudzilla reads this key only from `~/.claude/claudzilla.json`, never from a project file. Run `/claudzilla experimental` to open the Settings pane on the features and see whether each is on, and `/claudzilla labs` for what each one does.

## Keybindings

`~/.claude/keybindings.json` holds your keys. Install adds alt+o, alt+h, alt+e, alt+g, alt+u, alt+n and alt+m for the margin's Overview, History, Explorer, Git, Usage, Notes and Memory tabs, alt+k to focus the ballot card, alt+i to toggle the guide (`/claudzilla`), alt+w to open it on Worlds (`/claudzilla-worlds`), alt+q to quote the selected chat text into the prompt (`/folio-quote`), alt+c to copy the selected chat text without the rail and card borders (`/folio-copy`) and alt+s to open the settings pane (`/claudzilla-settings`), each with its part (removing the part removes the key), and each unless you bound that key (`Chat` or `Global`) or gave its action a key; a symlinked file is left alone; `"alt+o": null`, `"alt+h": null`, `"alt+e": null`, `"alt+g": null`, `"alt+u": null`, `"alt+n": null`, `"alt+m": null`, `"alt+k": null`, `"alt+i": null`, `"alt+w": null`, `"alt+s": null`, `"alt+q": null` or `"alt+c": null` in `Chat` opts out.

## Notes

- Only the default `~/.claude` config dir is supported. `CLAUDE.md` imports from `@~/.claude/...`.
- `/rule-review` counts a rule only from when it reached your machine (`~/.claude/.claudzilla-rules.json`, written by the installer). The `writing` row is the exception: it counts the whole window, so a report from before `writing.md` arrived serves as its baseline. Compare against it only once a full window has passed since the rule arrived.
- Tests run offline: `bash tests/install.test.sh` (the other suites are in `tests/`).
