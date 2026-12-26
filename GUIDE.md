# claudzilla guide

This file is the user guide for claudzilla. You can read it here, or type `/claudzilla` in Claude to open it in a pane. Type `/claudzilla <topic>` to jump to one section; in the pane, each section shows its topic name under its title. Each section stands alone.

## Get started

### What claudzilla is
<!-- topic: start -->

[Claude Code](https://code.claude.com/docs/en/how-claude-code-works) is an AI coding agent. It runs in your terminal: you describe a task, and Claude reads your files, edits code and runs commands to do it.

[claudzilla](https://github.com/zillanest/claudzilla) is a layer of configuration on top of Claude Code. It makes Claude a steadier partner for real work, and adds a bit of fun on the side. Its parts are rules that Claude follows, the *guard* (a hook that checks Claude's git commands and its "done" claims), skills for common workflows, and plugins that change what you see. Its files live in a *clone*, `~/claudzilla` by default, and the installer sets them up in `~/.claude`, the folder where Claude Code reads your configuration.

What changes compared with stock Claude Code:

- **Replies:** short, with the answer first. Each claim carries a `file:line` reference or a command, or is marked *unverified*.
- **Changes:** Claude investigates, proposes one fix, and waits for your `go` before a multi-file or risky edit. It changes only what the task needs.
- **Proof:** Claude says "fixed" only after the check ran. The guard sends an unchecked "done" back to be checked.
- **Git:** the guard asks you before a force-push or a command that discards work, and blocks commits on `main`.
- **Permissions:** sessions start in Manual mode, so Claude asks before it edits files or runs commands. Recent versions of stock Claude Code start in auto mode, where a classifier reviews most actions instead of asking you.
- **Screen:** if you installed them, the status line, the margin, the ballot card, the folio dividers and the herald toasts.
- **Subagents:** Claude decides for each task whether to hand parts of it to subagents. This is Steward, on by default.
- **Design and plans:** Claude designs a new feature with `blueprint` and writes its plan with `workplan` before any build. This is Chancery.
- **Handoffs:** in a long session, Claude offers to continue the job in a fresh session after `/claudzilla handoff`. This is Baton, on by default.
- **A bit of fun:** every part has a name and a story. Meet them in *Worlds* (`/claudzilla bestiary`).

A Full install includes every part; a Custom install includes the parts you kept. Sections about an optional part say "if you installed" it.

If you are new to terminals, Claude Code's [terminal guide](https://code.claude.com/docs/en/terminal-guide) shows how to open one and start Claude Code. Then follow *Run your first task* (`/claudzilla first`). To learn the parts in six stops, type `/claudzilla tour`.

If you already use Claude Code, skip *Talk to Claude* and read the rest of *Work with Claude* for the claudzilla changes, then start at *On your screen*.

### Run your first task
<!-- topic: first -->

To see how claudzilla works, take one small fix from question to checked result.

1. Open a terminal in your project folder, for example with `cd /path/to/your/project`. If you are new to terminals, see Claude Code's [terminal guide](https://code.claude.com/docs/en/terminal-guide).
2. Type `claude` and press **Enter**. The first time, Claude Code asks you to log in through your browser.
3. The first time you open a folder, Claude Code asks whether you trust it. Accept only for a folder you know: once trusted, the folder's own settings can allow commands and add plugin marketplaces. Claude Code saves your answer for the project, except in your home folder, where it asks each time.
4. Type one small task, with the result you want, and press **Enter**. For example: `the test in tests/test_math.py fails; find out why`.
5. Claude reads files to investigate; reading needs no approval. When it wants to run a command, such as the test, a permission prompt asks first. Read what it wants to run, then select **Yes**.
6. Read the reply. The answer comes first, then the evidence as `file:line` references, then one proposed fix. *Read a reply* (`/claudzilla replies`) explains each part.
7. Type `go` and press **Enter**. Claude proposes a fix and waits for this before it edits.
8. Select **Yes** when the permission prompt asks to edit the file. Claude makes the edit, runs the check, such as the test, and reports the result.

Claude says "fixed" only after the check ran. If it claims done without one, the guard sends the claim back to be checked.

To stop Claude at any point, press **Esc**. To leave Claude Code, type `/exit`. Claude Code's [quickstart](https://code.claude.com/docs/en/quickstart) covers install and login in more detail.

### Key terms
<!-- topic: words -->

These words come up in Claude Code and in this guide. Each one names a single idea.

- **Session:** one conversation with Claude, tied to the folder you started it in. `/clear` starts a new one; `claude -c` continues the last one in this folder; `/resume` picks an older one.
- **Session name:** the label `/rename` sets, shown in the status line and in herald's toasts. If you installed herald, it names each session after its first task, such as `claudzilla-debug-flaky-test`.
- **Tool:** an action Claude can take, such as reading a file, editing code or running a shell command.
- **Permission prompt:** Claude Code's question before Claude acts. In Manual mode, which claudzilla sets, it asks before most edits, commands and network access. Reading needs no prompt. See *Approve actions* (`/claudzilla approve`).
- **Skill:** a file of instructions for one kind of task, such as debugging. Claude loads it when the task fits, or you run it with `/skill-name`. See *Use skills* (`/claudzilla skills`).
- **Hook:** a script Claude Code runs at a fixed point, such as before a tool runs or when Claude stops. The guard is a hook.
- **Rule file (`CLAUDE.md`):** a markdown file of instructions that Claude Code loads at the start of every session. claudzilla's rules live in `~/.claude/CLAUDE.md` and `~/.claude/rules/`. A project can add its own `CLAUDE.md`.
- **Plugin:** a package of skills, hooks and other parts that installs as one unit. claudzilla installs superpowers and, if you installed them, its own plugins (such as the margin and the ballot card), caveman and ponytail.
- **Mode (caveman, ponytail):** if you installed them, caveman makes replies terse and ponytail keeps code changes to the smallest one that works. Both start at the `ultra` level. Say `stop caveman`, `stop ponytail` or `normal mode` to turn them off.
- **Subagent:** a helper Claude starts for one task. It works in its own context and returns a summary, so a large search does not fill yours.
- **Transcript:** a session saved as a file under `~/.claude/projects/`. Claude Code reads it back when you resume the session.

**Context** is the most important thing to manage. It is everything Claude holds for the current session: your messages, its replies, every file it read and every command output, plus rule files and loaded skills. Context has a limit. As it fills, Claude starts to forget earlier instructions and makes more mistakes. Near the limit, Claude Code compacts it: it summarizes the conversation to free space, and details you gave only in chat can be lost. To keep context useful:

- Run `/clear` between unrelated tasks.
- Run `/context` to see what uses the space.
- If you installed the status line, watch its `ctx` meter.

*Manage context* (`/claudzilla context`) has more. Claude Code's [glossary](https://code.claude.com/docs/en/glossary) defines more terms. For the names claudzilla gives its own parts, such as `herald` or `atlas`, see *Bestiary* (`/claudzilla bestiary`).

## Work with Claude

### Talk to Claude
<!-- topic: talk -->

Claude is a tool you direct. You set the goal, Claude does the work, and you check the result. The more precise your prompt, the fewer corrections you need.

- **Say the result you want**, and how you will know it worked.
- **Point at the file or paste the error.** Type `@` and a path to reference a file. Paste the exact error text.
- **Give one task at a time.** Finish it, or run `/clear`, before you start an unrelated one.
- **Answer its decisions.** When a reply ends with options and a recommendation, type `go` to accept, or name your choice, such as `1B`. See *Read a reply* (`/claudzilla replies`).
- **Stop it when it drifts.** Press **Esc** to stop Claude mid-action. It keeps the context, so you can redirect it. To undo its changes, see *Stop and undo* (`/claudzilla undo`).

Prompts, before and after:

- Instead of `fix the login bug`, try `users report that login fails after session timeout. check the auth flow in src/auth/, especially token refresh. write a failing test that reproduces the issue, then fix it`.
- Instead of `add tests for foo.py`, try `write a test for foo.py covering the edge case where the user is logged out. avoid mocks.`
- Instead of `why does ExecutionFactory have such a weird api?`, try `look through ExecutionFactory's git history and summarize how its api came to be`.

Common mistakes:

- **Mixing tasks in one session.** Context fills with unrelated work. Run `/clear` between tasks.
- **Correcting over and over.** After two failed corrections, run `/clear` and write a better first prompt with what you learned.
- **Exploring without a goal.** "Look into this" makes Claude read many files and fill context. Say what question to answer and where to look.

Claude Code's [best practices](https://code.claude.com/docs/en/best-practices) cover prompting in depth.

### Read a reply
<!-- topic: replies -->

claudzilla's rules shape every reply so you can scan it instead of reading it all. A reply that needs a choice looks like this:

```md
**TL;DR:** the token check uses `<`; it should use `<=`.

### Decision — fix

Expired tokens still pass for one second. Pick how much to change.

| **#** | **option** | **tradeoff** |
|---|---|---|
| **A** | change `<` to `<=` | one line |
| **B** | rewrite the check | more to test |

**Recommend: A**
- **Why:** only the comparison is wrong (`auth/mw.go:42`).
- **Gives up:** the check stays hard to read.

**Next:** say "go" and I'll change line 42.
```

- **TL;DR** (short for "too long; didn't read"): a reply over ten non-blank lines, not counting code, that has a table, header, divider or decision opens with a labelled answer in 30 words or fewer. Other replies open with the answer, unlabelled.
- **Headers and tables:** headers split each part; a table appears only when you compare items down a column, such as files and their status; otherwise it is a list. Its header row is bold, and so is its `#` column when it has one.
- **Evidence:** a claim carries a `file:line` reference (file and line number) or the command that showed it. A claim Claude did not check is marked *unverified*; treat it as a guess.
- **Example:** a decision, or a new idea the answer depends on, comes with one concrete example, such as a sample line or a before and after. Claude skips it when the table already shows code, numbers or a mock, when the choice is a plain yes or no, or in a short reply.
- **Decision:** one or two sentences say what needs deciding and why it matters now. Options `A`, `B` follow in a table. Then `**Recommend:**` gives one pick, a **Why:** line with its source, and a **Gives up:** line naming the pick's cost. With several decisions, they are numbered: `Decision 1`, `Decision 2`.
- **Picks:** with two or more choices, a `**Picks:**` line lists the recommended answers, such as `1B, 2A`.
- **File links:** a code span with the path of an existing file, such as `src/app.ts:42` or `src/app.ts:42:7`, is a link. A range such as `src/app.ts:40-45` lights all its lines. A `:42` or `:40-45` span after a file link on the same line, as in `src/app.ts:8`, `:42`, links to more lines of that file, and a press on the space before it counts too. A relative path also links from the repo root after Claude runs `cd` into a subfolder. Click it to see the lines around it in the margin's Explorer tab, but only in the fullscreen terminal; elsewhere a click does what the terminal does. A path to one of this project's notes or memories opens in the Notes or Memory tab instead, unless it names a line past the first. A memory or note links by its file name alone, such as `use-branch.md` or `plan.txt`, and a name with a dash links without its suffix, such as `use-branch`; a repo file of the same name wins. Memory links draw in `shared.memory` and note links in `shared.note`. A path with a `/` to an existing folder, such as `plugins/folio/`, links too and opens the folder's page in Explorer; a bare word such as `hooks` stays plain. Your terminal's own link click, such as ctrl+click, opens the file; Claude Code does not. Needs the folio and margin parts. Without the margin, a click shows a toast saying so. The `shared.file` colour sets a file link's colour.
- **Web links:** `PR #12`, `issue #12`, or a pushed commit's sha in a code span, such as `908b54be`, links to its page on the repo's host once the reply has finished. A bare `#12` stays plain. Needs the folio part. The `shared.web` colour sets a web link's colour, also for plain `https://` and Markdown links in prose, lists and table cells, which light up on hover too.
- **Ref links:** `Fix 2`, `Group 2` or `1B` in prose, table cells or the `**Picks:**` line links to its table; a press scrolls that row to the middle of the chat, or leaves the view as it is when the row is already on screen, opens its section or turn when folded, and lights the row in sand for 1.5 s. In `Findings 1, 6 and 7` each number links its own row, and a range such as `Fixes 1–3` lights every row it names. A ref to an earlier reply's table, such as `earlier Fix 2`, draws `▸`: a press opens the row's cells in a card over the reply. Hover the card for `↑ Jump`, which goes to the table and closes the card; when a line is cut, `↩ Wrap` also shows in its bottom edge and wraps the long lines. A second press, `✕` or Escape closes it. In a heading or a quote it jumps instead. An unmatched ref stays plain. Needs the folio part and the fullscreen terminal. The `shared.ref` colour sets a ref's colour.
- **Which page it opens:** GitHub and GitLab repos get all three links, Codeberg and SourceHut repos only commits. In a fork, PRs and issues open on the `upstream` remote when there is one. Folio asks only git on your machine, never the network.
- **Run and Copy:** once the reply has finished, each code block sits in a card. Hover the card to show Copy in its bottom edge. A `bash`, `sh`, `zsh`, `shell` or `console` block also gets Run, beside Copy in the bottom edge: click it once and it reads `Run? click again`, click again within 3 seconds and folio runs the block in a shell, with no Claude turn and the prompt box left alone. The output streams into the card in its colours, and `Stop` ends the command. Once it ends, Hide shows in the card's bottom edge; hover the output to show its own Copy. After the first run, `Run again` takes one click. Claude reads the output next turn, as with a typed `!`. Hide takes the output off the card, but Claude keeps it. A card with a line wider than itself also gets Wrap, which wraps the code, or the output on a shell card; Unwrap puts the lines back. A run cannot ask for input, so `sudo` or `ssh` prompts fail; use a typed `!` for those. Needs the folio part.
- **Diff cards:** Claude writes an old and a new version of the same text, such as code, rule text or output, as one `diff` block with the exact old and new lines. A rough sketch or a past commit stays in prose. A `diff` block in a reply draws as Before and After cards side by side when the chat is 90 columns or wider, with the changed words shaded in the theme's `diffRemovedWord` and `diffAddedWord` colours. A narrower chat stacks the Before and After cards, joined by a `↓`. So does a box drawing too wide for a side-by-side card, or a line that would wrap there but fits a full-width card. A hunk that only removes or only adds lines draws one card at any width. A long line wraps inside its card, and side by side the shorter card gets blank rows, so the next line starts level on both. Hover a card to show Copy in its bottom edge. Before copies the old lines, After the new ones.
- **Which blocks are diffs:** a block counts as a diff when every non-blank line starts like a diff line and at least one line is removed or added. A line of only `...` or `…` also counts: it marks skipped lines and starts a new hunk, like `@@`. So does a line starting with `#`, such as `# CLAUDE.md`: it names the file, and its text heads that hunk's cards. Any other block keeps its code card. Needs the folio part.
- **Tables:** a table in a reply draws like a web chat's: a bold header, a line under it, faint lines between the rows and at the bottom, no frame or bars, and no wider than its content, inset a little from the text. Columns stand 3 to 6 cells apart, wider in a wide chat. A 10-row table takes 22 lines instead of 23. A column of numbers aligns right. Hover a table and `⧉ Copy` shows at the right end of its bottom line; click it to copy the table as Markdown with its columns padded to line up, so the paste reads as a grid in plain text and still renders as a table. A file path in a cell is a link, as in text. A table too wide for the chat, or taller wrapped than stacked, draws stacked, as Claude Code's chat does: one bold `name:` line per column, with a line between rows. A table with emoji keeps Claude Code's own box grid. Needs the folio part.
- **Lists:** a list in a reply draws `•`, `◦` and `▪` by level, and numbered items as `1.`, then `a.`, then `i.`, each marker bold. Each level stands 1 cell in from its lead line or its parent item's text, and a wrapped line hangs under the item's text. A reply still streaming shows `-` until it ends. Needs the folio part.
- **Quotes and italic paragraphs:** a quote draws a faint bar per level and its text in dim italic. A paragraph that is italic from start to end draws in dim italic too. Links, refs and code inside keep their full colour. A quote holding a heading, list, code fence or table keeps Claude Code's look. Needs the folio part.
- **Prompt card:** your typed prompt shows as a card at the right edge, with its send time under it when the session transcript has it. In the fullscreen terminal, the card joins the rail when reply text or a tool row follows. In the fullscreen terminal, a card of 13 or more lines folds to its first 10. A handoff note folds to its first line, and its ask shows under the fold. An ask of 13 or more lines folds to its first 10 under its own fold, which opens apart from the note. Click `▸ N more lines` to open a fold. An open fold has `╎` rails beside its text and a `▴ fold` row under it: click `▾ fold`, `▴ fold` or a rail to close it. Hover any of them to light them all. In the fullscreen terminal, hover the card to show Copy in its bottom edge: it copies the prompt as you typed it, without the card's borders. The `shared.prompt` colour sets the card's colour. Needs the folio part.
- **Turn line:** in the fullscreen terminal, the rail ends in the turn's duration line, `╰─ ✻ Crunched for 1m 29s · done 2:48 am ───`, and the done time stays the turn's own after a resume. A background agent or command that finishes after the turn, or a Monitor event, hangs its row under the line, and the corner turns into `├─`. While background agents still run, it reads `╰┄◌ Waiting on 2 agents ┄┄┄`, and it forks to `├┄` once a done row lands under it. The waiting line has no Copy or Fold: the turn that its done row starts takes it and every row before it, so that turn's closing line folds them all. Once another turn starts after it, such as when you send a prompt before the agents finish, the waiting line ends its own turn and gets both. Hover the line or the turn's last reply text to show Copy at the line's right end: it copies that reply as Claude wrote it, Markdown included. Hover also shows `▴ Fold` after Copy: it hides the rows the turn drew under your prompt card. A folded turn keeps its card, its send time, its closing line and, when its last reply has a TL;DR before its first heading, that TL;DR. The line then reads `╰─ ✻ Crunched for 1m 29s · done 2:48 am · 14 rows ─── ▾ Unfold ─`. `▾ Unfold` always shows. Older turns fold by themselves: when a turn ends, every turn before the newest 2 folds once it is off screen. A turn with 12 rows of reply text or fewer stays open. A turn you open again stays open. After a resume or a reload, the next turn end folds the older turns too, also those you have not scrolled to, which show no row count. Set the number with `folio.foldAfterTurns`; 0 turns it off. Turns with no Fold button, such as a handoff or a slash command, stay open and do not count. A press on Fold scrolls the prompt card back into view when its top is out of sight. Folds reset on `/reload-plugins`, and the ctrl+o view shows every turn whole. Needs the folio part.
- **Folded sections:** in the fullscreen terminal, each `##` or `###` heading of a reply shows `▾` in the rail. Click anywhere on a heading's rows to fold the section to its heading, which then shows `▸`, and click again to open it. A folded heading that hides lines ends in a faint `╌` fill and the count of hidden lines, such as `▸ Fix ╌╌╌ 2 lines`. The count is in rows at the chat's current width and leaves out blank lines. A heading draws as bold text, without code or link styling. The reply's opening lines and its `**Next:**` lines never fold. Folds hold across `/reload-plugins` and reset on `/clear`. A resumed session folds the headings of its earlier replies the same way, and a fold saved before the resume stays folded.
- **Heading lines:** in the terminal, a thin line in the table rule colour runs under each `##` and `###` heading of a reply, using the blank row there. A table after a heading keeps one blank row after the line, so the reply gains one row there. A folded section hides it. Needs the folio part.
- **Short tool rows:** in the fullscreen terminal every finished read, search, fetch, command, edit, task stop, message to an agent and MCP call folds into one faint summary line, even a single call, such as `◼ Used 5 tools · 1 failed  +1 −1`. The `◼` mark turns to `◻` when the row is open. While a call runs, a dim line under the summary names the work, such as `Run the auth tests`. A failed call folds like any other, even alone, and adds `· 1 failed`. To get a row with a count per kind instead, set `{"folio": {"toolRows": "detailed"}}` in `claudzilla.json`. That row reads `◼ Edited (1 file)  +12 −3` or `◼ Read (2 files) · Ran (3 commands) · Edited (1 file)  +1 −1`, adds `Edited (N files)` beside `Ran` for a command that writes files, and its `◼` takes the colour of the worst call in the run: blue and blinking while a call runs, red when one failed, gray when one was interrupted, green when all are done. An open row shows its error cut to its reason: the first sentence of a text error, or the first three lines of a command's error output. Click a folded row to list its calls and files, and click a file to open it in margin's Explorer at the edit. In `detailed` and off the fullscreen terminal, a running call reads `● Fetching (example.com)` with a blinking dot; in `simple` fullscreen the work line replaces that row. In `detailed`, a command that writes files and then fails folds as `◼ Ran (1 command) · Edited (1 file) · 1 failed  +1 −1`. Off the fullscreen terminal a single call that fails draws `● Write (a.txt)  failed` with up to three lines of its error under a `└`, and each edit keeps one row, such as `● Updated (a.txt)  +12 −3`, and a fetch reads `● Fetched (example.com)  200 · 577 B`. Every tool row sits 2 columns in, and a `│` rail runs down the left edge from your prompt, a message from another session, or Claude's text through the rows that follow, for the whole turn. The rail also runs beside the `⎿` rows Claude Code draws, such as `⎿ Stop hook says:` or the `⎿ Loaded claude/CLAUDE.md` row of a CLAUDE.md that a read loaded, and beside a `Thought for 5s` line, and the `∷` of `∷ Ran 2 stop hooks` stays on it as a node. It also runs beside the rows of a failed call, such as `⎿ Invalid tool parameters`, and beside a Monitor call, its events and any other notification Claude Code draws. An agent draws `◆ done     sleepy-lynx (Fix the tests)  in 12s`, with its name first; a call with no name keeps `builder (Fix the tests)`. It forks off the rail with `├─`, or `╰─` when it is the last row under the rail. A background agent's launch row forks with `├┄` and reads `◇ working`, and its finish row forks with a solid `├─` once the agent is done. Click either row to see the agent's transcript in the main view. A skill loaded into the chat sits on the rail as a node, such as `✦ loaded   caveman-help (caveman)`, with the `✦` in place of the `│`. A skill that runs as its own agent draws like an agent row, such as `├─✦ done     review (superpowers)`. A row that is still going adds `as haiku medium` for the model and effort. A background command's finish notification joins the run of folded rows around it and counts as one tool in `Used N tools`; in `detailed` it is its own kind, such as `◼ Ran (3 commands) · Finished (2) · 1 failed`. A killed one adds `· 1 stopped` in both. The open tree lists it as its command and state, such as `make build  failed`. One that nothing joins draws `◼ Used 1 tool  done` (`◼ Ran (1 command)  done` in `detailed`), or `failed` or `stopped`, and a click shows the command. ctrl+o shows the full rows everywhere. To keep diffs in the chat, set `{"folio": {"hideEditDiff": false}}` in `claudzilla.json`. Needs the folio part.
- **Next:** the last line, the single next action. When nothing is left to do after a piece of work, the reply ends with `Nothing pending.` instead. A progress report sent while Claude's own agents still run, with nothing for you to do, ends on its status with neither line.
- **Dividers:** a reply that has a TL;DR opens with a `● TL;DR ━━━` line, its answer on the next row. A reply's Next line draws as a `Next ───` line, its text on the next row. Two blank rows mark a change of group: what Claude found, what to choose, what to do. A full-width line in the prompt border's colour follows the TL;DR answer, with two blank rows after it, and one comes before a Picks line. Nothing follows the Next text. A `##` heading gets two blank rows before it and a `###` heading one; after a group change or a line, a `##` heading gets no more. The TL;DR and Next lines get two blank rows before them and one after, and a line right before them takes the place of the two. In the fullscreen terminal, the turn line closes the reply; outside it, a heavy line still closes a TL;DR reply. A streaming reply already shows these lines and spacing; the rail, colours and `•` bullets come when it ends. A resumed reply gets the same lines. Needs the folio part.

To answer, type one of these and press **Enter**, or write a question or correction in your own words:

- `go` accepts every recommendation in the reply.
- `1B` picks option B of Decision 1.
- `go, but 2B` accepts the rest and changes one pick.

A recommendation you leave unanswered stays open. Claude does not take silence, a new topic or an answer about something else as a yes. Memory, handoff notes and specs say who decided, and quote your words for your decisions.

If you installed the ballot plugin, the ballot card numbers the options so a digit answers. See *The ballot card* (`/claudzilla ballot`).

### How a task runs
<!-- topic: flow -->

claudzilla's rules give every task the same order of steps. Each step has a reason, and the order tells you when Claude needs your answer.

1. **Investigate.** Claude reads the code and traces a problem to its root cause, so the fix hits the cause, not a symptom. Before it calls odd code a bug, it checks whether the code is deliberate.
2. **Propose one fix.** The reply lists the options with their tradeoffs and recommends one with its evidence, so you choose with the facts in front of you. See *Read a reply* (`/claudzilla replies`).
3. **Wait for `go`.** Before it edits, Claude stops, so you decide before anything changes. One `go` covers the agreed changes through the check; new work needs a new `go`.
4. **Make the smallest change.** Every changed line traces to your request, so the change is small enough to review. Claude leaves nearby code alone and lists related problems under `Not covered:` instead. If you installed ponytail, it keeps the change to the smallest one that works.
5. **Run the check.** For a bug, Claude writes a test that reproduces it, then makes the test pass, so "fixed" means a test proved it. A trivial one-line change needs no test. Multi-step work comes as a plan of `[step] → verify: [check]` lines.
6. **Report the result.** Claude says "done" or "fixed" only after a check ran. If it claims done without one, the guard sends the claim back. See *Git and safety* (`/claudzilla guard`).

A trivial edit, or one you state exactly, skips steps 1 to 3: Claude makes it at once and confirms it landed. For example: `in README.md, change "colour" to "color"`. If such an edit spans several files or is risky, Claude still investigates and waits for `go`.

Claude decides for each task whether to hand parts of it to subagents. This is Steward (`steward`), on by default from v1.9. Turn it off in *Experimental features* (`/claudzilla labs`).

Some rules apply only to certain files:

- **Python:** these rules load once Claude reads a `.py`, `.pyi`, `.ipynb`, `pyproject.toml` or `requirements` file. An existing project keeps its own tools. New code uses `uv` for packages, `pyproject.toml` for dependencies, `ruff check --fix` and `ruff format` for lint and formatting, and `pytest` for tests.
- **Comments:** if the project has a comment style, Claude matches it. Otherwise it writes a comment only to explain a reason the code cannot show, and never history such as "was X, now Y": git holds that.
- **Writing:** docs, memory, commits, PRs, issues and outside messages get plain, full sentences: one idea per bullet, under 40 words, no arrows or nested parentheses. Chat replies stay terse. `/rule-review` counts slips in its `writing` row. The `writing` gate in the levels table reminds Claude when a commit, PR or issue body breaks them.

Claude Code's [common workflows](https://code.claude.com/docs/en/common-workflows) show how to explore code, fix bugs and refactor with Claude.

### Approve actions
<!-- topic: approve -->

Claude Code asks before Claude acts. These questions are *permission prompts*, and the *permission mode* decides which actions get one. claudzilla's rules shape what Claude tries to do; only permission prompts, modes, permission rules and hooks, such as the guard, decide what Claude Code allows.

claudzilla sets `permissions.defaultMode` to `default`, which Claude Code calls *Manual mode*. The line under the prompt shows `⏸ manual mode on`. Claude reads files in your project without asking, and asks before it edits a file, runs a command that is not read-only, or reaches the network, so you see each action before it happens. Stock Claude Code v2.1.283 and later starts in auto mode instead.

> **Keep Manual mode:** on Pro, Max and Team plans, Claude Code may ask once whether to switch your default to auto mode. Decline to keep Manual mode.

When a permission prompt appears:

- Read what Claude wants to run or change, then select **Yes** or **No**. **Esc** is the same as **No**.
- **Yes, and don't ask again** saves a rule. For a command, the rule holds in later sessions in this repository; for file edits, it lasts until the session ends.
- Run `/permissions` to see or remove the rules you saved.

Press **Shift+Tab** to change the mode of the current session. From Manual mode, it cycles to accept edits, then plan, then auto when auto mode is available, and back to Manual.

| mode | runs without asking | use it to |
|---|---|---|
| Manual (`default`) | reads | review every action |
| accept edits | reads, file edits, and `mkdir`, `touch`, `rm`, `rmdir`, `mv`, `cp`, `sed` in your project | review edits afterwards with `git diff` |
| plan | reads; edits are blocked | explore and agree on a plan first |
| auto | most actions, each reviewed by a second model, the *classifier* | long tasks with fewer prompts |

In plan mode, Claude researches and writes a plan but does not edit until you approve it. Enter it with **Shift+Tab**, or start a single prompt with `/plan`. When the plan is ready, select **Yes, manually approve edits** to approve and review each edit, or **No, keep planning** to say what to change.

To start every session in another mode, see *Customize claudzilla* (`/claudzilla customize`). Claude Code's [permission modes](https://code.claude.com/docs/en/permission-modes) page has the full detail.

### Use skills
<!-- topic: skills -->

A *skill* is a file of instructions for one kind of task, such as debugging or writing a plan. Claude loads a skill when the task fits, or you run one by typing `/` and its name, such as `/superpowers:brainstorming`. A skill makes Claude follow a set method instead of improvising one. claudzilla installs the superpowers plugin, whose skills cover debugging, test-first coding, plans and reviews. claudzilla's rules adjust them to its reply style: no "I'm using the … skill" line, and progress and end reports use the same short format as any other reply.

Claude uses these skills without asking when the task fits:

| when | skill |
|---|---|
| a bug, a failing test or unexpected behaviour | `systematic-debugging`: finds the root cause, proposes the fix, fixes on `go` |
| writing non-trivial code | `test-driven-development`: writes a failing test first |
| before it says "done" after edits | `verification-before-completion`: runs a check |
| before it says "done" after changing an app, CLI, server, UI or plugin | `run` (built in): launches it and uses the changed part, because passing tests alone can miss a broken app |
| you pass on code review feedback | `receiving-code-review` |
| you ask to push, open a pull request or merge, and the branch had no review yet | `requesting-code-review`: an agent reviews the branch first |

A review also checks the traps listed in your repo's `REVIEW.md`, if it has one. The reviewer reads it from the branch the work merges into, so a branch cannot weaken the checks that judge it. claudzilla's own `REVIEW.md` is an example.

With caveman, a refactor or a migration runs `caveman:safe-refactor` or `caveman:migration`; with ponytail, asking what's next runs `ponytail:ponytail-debt`.

When your prompt contains words such as "bug", "error" or "crash", the guard reminds Claude to use the debugging skill.

For bigger steps, Claude suggests a skill and waits. The reply names it on the **Recommend:** line, or ends with `say "go" and I'll run <name>`. Type `go` to run it. For example: `blueprint`, then `workplan`, for a new feature; `subagent-driven-development` to carry out a plan; `finishing-a-development-branch` when a branch is done.

When `brainstorming` or `blueprint` has options for you, it asks its questions as Decisions, so the ballot card lets you answer with a number.

Some skills hand tasks to *subagents*: helpers that each work in their own context and return a summary. They keep your context small, but their requests count toward the same usage limits. Every subagent gets a short name. Claude picks one, and a hook (`claude/hooks/agent-name.mjs`) fills one in when the name is missing or already used this session. The same hook hands Claude random start letters for the next names, and, while Steward is on, a field to draw an easter egg from, so the same task doesn't get the same name every session. A subagent runs a command that may take over 2 minutes, such as a full test suite, in the background and waits for it, because Claude Code stops waiting for a subagent's shell command after 3 minutes.

claudzilla adds these skills of its own:

- **`pr`:** Claude runs it before it opens or edits a pull request: pre-PR checks, then the description template. The guard blocks a pull request without it.
- **`blueprint`:** designs a feature or change before any build. It asks only what it must, writes a short spec, and waits for your go before planning. When the value is in how it feels to use, it also offers a rough version to try first. It is the first skill of Chancery, which keeps each job's spec and plan in one folder under `docs/chancery/`.
  - **Instead of `brainstorming`:** the guard stops Claude from calling `superpowers:brainstorming`. Typing it yourself still runs it.
- **`workplan`:** turns an approved spec or clear request into a checkable `plan.md` in the job's `docs/chancery/` folder, runs a fresh reviewer on project plans, and asks how to carry the plan out. It is Chancery's second skill.
  - **Instead of `writing-plans`:** the guard stops Claude from calling `superpowers:writing-plans`. Typing it yourself still runs it.
- **`/rule-review`:** counts how often each claudzilla rule slipped, from your local transcripts. Only you run it; a weekly summary appears at startup. It shares the counts, never the text, as a GitHub issue only after you say yes.
- **`claudzilla-report` and `claudzilla-compact`:** run by `/claudzilla report` and `/claudzilla compact`. See *Report a problem* and *Manage context*.
- **`claudzilla-tour`:** run by `/claudzilla tour`. See *What claudzilla is*.

If you installed caveman (terse replies), `/caveman` turns it on, `/caveman status` shows its mode, and `stop caveman` turns it off. If you installed ponytail (smallest change), `/ponytail lite`, `/ponytail full` or `/ponytail ultra` sets its level, and `stop ponytail` turns it off. `normal mode` turns both off. ponytail's band over the prompt box (cost, tokens, reuse per task) starts hidden: `/ponytail band on` shows it, and its board needs **Task board** (`ledger`) turned on in `/config`. claudzilla sets both the first time it installs or updates ponytail, then leaves them, so your choice stays through updates.

Claude Code's [skills](https://code.claude.com/docs/en/skills) page explains how skills load.

### Manage context
<!-- topic: context -->

*Context* is everything Claude holds for the current session: your messages, its replies, the files it read, command output, rule files and loaded skills. It has a limit. As it fills, each turn costs more, and Claude starts to forget earlier instructions and makes more mistakes. Near the limit, Claude Code compacts it: it summarizes the conversation, and details you gave only in chat can be lost.

To see how full context is:

- If you installed the status line, its `ctx` meter shows the share used and the token count, such as `150k`.
- Run `/context` to see what uses the space.

To keep context small:

- **Clear between tasks.** Run `/clear` before unrelated work; it costs nothing. To find the old session later, run `/rename` first.
- **Compact with a focus.** To keep going on the same task with less context, run `/compact` with what to keep, such as `/compact Focus on code samples and API usage`. Compacting reads the whole conversation, so on a large context it is a large request.
- **Delegate big searches.** A subagent reads many files in its own context and returns a summary. See *Use skills* (`/claudzilla skills`).
- **Come back later.** `claude -c` reopens the last session in this folder; `/resume` picks another one.

claudzilla also tells you when to compact. Once context passes the `compactNudge` threshold, 150,000 tokens by default, a reply that finishes a task or subtask can end with one **Compact** line: how many tokens are re-sent every turn, what finished, and what to run. That is `/claudzilla compact` when the next step needs decisions settled earlier, or `/clear` when the finished work and the next are unrelated. With Baton turned off, it can also be `/claudzilla handoff` when the next step needs only the last few turns, a plan or committed work. The line never shows on two replies in a row. Mid-task it stays quiet; past four times the threshold it can come on any reply that is not mid-task. The line reads `optional` at first, `suggest` at twice the threshold and `recommend` at four times.

`/claudzilla compact` has Claude draft a `/compact` line that names what to keep and what to drop, and puts it in your prompt box: check it, then press Enter. The draft stays under about 1,500 characters: when a session settled more decisions than fit, Claude appends them to a notes file and the draft names that file, so the next compact reuses it.

If you installed the herald plugin, a toast says the same at each step and every 30 minutes while context stays past the threshold; after 30 minutes with no message, the reminder stays under the prompt until you send one. When you step away past the threshold on a 1-hour prompt cache, herald also puts `/claudzilla compact` in your empty prompt box 15 minutes before the cache goes cold: press Enter when you are back to compact while the cache is still cheap to read. Past twice the threshold, if you have not come back 5 minutes before cold, it compacts by itself; `coldCompact` sets that multiple (`4` waits for four times, `0` never compacts). When the last reply's suggestion is itself a `/claudzilla handoff` line, herald puts that line in the box instead and does not compact by itself. The herald plugin also turns off Claude Code's own idle compaction, which would otherwise compact first, from 200,000 tokens.

`/claudzilla handoff` writes a note from this session, clears it, and sends the note as the first prompt, so a new session starts small. Text after it, such as `/claudzilla handoff fix the failing test`, follows the note as your first ask. Its first reply ends with the old session's last offer as its **Next:** line, so `go` picks the work back up. When that offer was the handoff itself, it offers the work the handoff was for.

When your ask needs more, the new session searches the old transcript by line number. A session that itself started from a handoff passes the chain on: its note lists each earlier session with its goal and transcript, so Claude can search an older one too. A long chain keeps the first session and the last five. The margin's Overview tab carries over as well: its SESSION line and topics start from the old session's.

Herald offers it when the cache went cold past the threshold: it puts `/claudzilla handoff` in an empty prompt box when the cache goes cold, and shows a line under the prompt on the first key you type after that, also in a session you reopened with `claude --resume`. The handoff carries the last reply's dim suggestion as its ask, such as `/claudzilla handoff run blueprint`, so the new session starts on the step the reply offered. Empty the prompt box while that line shows and the same handoff comes back as a dim suggestion: press Tab to take it.

If you installed the ballot plugin, a reply that ends with the Compact line and no **Next:** offers its command as the dim suggestion. With the Baton experiment, on by default, a Decision's Recommend can instead end with a `**Run in:**` line that says whether to run the pick in this session or in a fresh one after `/claudzilla handoff`. When the fresh session is recommended or you pick it, or the reply has no Decision, the reply ends with a **Next:** line holding the command, which ballot suggests the same way. Either way it carries no Compact line (see *Experimental features*). While Baton is on, the Compact line does not offer `/claudzilla handoff`, so every handoff Claude offers in a reply comes with an ask for the new session.

To change the threshold, or set it to `0` to turn it off, see *Customize claudzilla* (`/claudzilla customize`).

The rewind menu can also summarize part of a conversation; see *Stop and undo* (`/claudzilla undo`). Claude Code's [interactive context simulation](https://code.claude.com/docs/en/context-window) shows how context fills during a session.

### Stop and undo
<!-- topic: undo -->

You can stop Claude at any point and take back what it changed.

**Stop.** Press **Esc** to stop Claude in the middle of a turn. Claude keeps the work done so far and waits, so you can redirect it. On a permission prompt, **Esc** declines the action.

**Rewind.** Claude Code saves a *checkpoint* of Claude's file edits at each prompt you send. To go back, press **Esc** twice with an empty prompt, or run `/rewind`. Select the prompt to return to, then choose:

- **Restore code and conversation:** undo both.
- **Restore code:** undo the file changes and keep the conversation.
- **Restore conversation:** go back in the conversation and keep the files.
- **Summarize from here:** compress the later conversation to free context.

If you installed the margin, the `⟲ rewind` button on its History tab opens the same menu. See *The margin* (`/claudzilla margin`).

> **Rewind cannot undo:** files changed by shell commands, such as `rm`, `mv` or `cp`; most edits made by subagents; and changes made outside Claude Code. claudzilla's rules tell Claude to edit files with its edit tools, not shell scripts, so rewind can undo its edits in the main chat.

**Use git as the safety net.** Checkpoints are for quick recovery in one session; git keeps history for good. When you work with Claude step by step, it leaves its changes uncommitted until you say `commit`, so say it when a step works.

**Discard work.** A command that throws away uncommitted work, such as `git reset --hard`, `git clean -f`, `git checkout -- <file>`, `git restore <file>` or `git stash drop`, stops at a permission prompt. The prompt lists what the command would lose, such as the changed files or the stash entry. If an earlier command in the same line could change that list, the prompt says `could not check` instead. Pick Yes to run it, or No to stop Claude. You can also run a command yourself: type it at the prompt after `!`, for example `! git restore src/app.py`.

> **Not checked:** a `!` command runs directly, without going through Claude, so the guard does not check it.

Claude Code's [checkpointing](https://code.claude.com/docs/en/checkpointing) page covers rewind in full.

### Git and safety
<!-- topic: guard -->

The *guard* is a hook: it checks each git and GitHub command Claude runs, before it runs, and each reply when Claude finishes. Rewind cannot undo a git command, so the guard turns claudzilla's git rules into checks that hold even when Claude forgets a rule.

> **A guardrail, not security:** if the guard itself fails, the command goes through.

A force-push, or a command that discards work such as `git reset --hard`, waits for you: the permission prompt lists what it would lose, and you pick Yes to run it or No to stop Claude. A hook bypass, `git commit --no-verify` or `-n` and `git push --no-verify`, waits for your Yes the same way, because it skips the checks the repo's git hooks run. A simple discard, such as `git checkout -- <file>`, `git checkout <ref> -- <file>` or `git reset --hard` with no ref, runs without asking when it would lose nothing or when the repo sits in the temp folder, such as a test repo. See *Stop and undo* (`/claudzilla undo`).

By default, the guard blocks these and tells Claude what to do instead:

| Claude tries to | instead, Claude |
|---|---|
| commit on `main` or `master` | creates a branch first, named `<type>/<short-slug>` |
| push or open a PR before verification | runs `verification-before-completion`, then a check |
| open or edit a PR without the `pr` skill | runs the `pr` skill: checks and description template |
| commit with a subject that is not Conventional Commits | starts it with `feat:`, `fix:`, `refactor:`, `chore:`, `docs:` or `test:`, in 50 characters or fewer |
| put a Claude session link in a commit or PR | removes the link |
| commit a staged `.env` file | unstages it |
| add a worktree inside the repository | puts it at `../<repo>-<slug>` |
| merge a PR while a check is pending, failed or cancelled | waits for the check or re-runs it, then merges |
| search with an unquoted glob in `--include=` or `--exclude=`, in zsh | escapes the glob, such as `--include=\*.ts` |

The writing check reads commit messages and the bodies of `gh pr` and `gh issue` create, edit and comment. When one has a tell word, an arrow, a dash connector, nested parentheses or a paragraph over 60 words, the guard reminds Claude to rewrite it in plain full sentences. It skips code, quoted text, tables, blockquotes and HTML comments.

A `.md` file that Claude writes or edits gets a reminder instead of a block, once per file in each turn. Files in `/tmp` and `.superpowers/sdd/` are skipped, and so is a turn that runs `caveman-compress`.

Set `writing` to `deny` to block the command instead, or to `off` to stop the check.

On each commit, the guard also reminds Claude, without blocking, when the message body has a line over 72 characters, a `Verify:` line with no result, or more than 2 staged files with no `Why:` or `Impact:` line. Set `commitBody` to `off` to stop it. In a repo in the temp folder, such as a test repo, the guard checks neither the subject nor the body.

When Claude edited files and its reply says "done", "fixed" or "passing" with no command run after the last edit, the guard sends the reply back: Claude must run a check, such as the tests, and report the output.

Claude also never pushes, opens a PR or tags unless you ask. Before a push, it regroups its commits into one logical change each. If you installed the byline plugin, it removes session links and the "Generated with Claude Code" line from the commit trailer and PR footer that Claude Code asks Claude to write.

If you installed the ledger plugin and two sessions work in one folder, Claude pauses before it edits a file that the other session edited in the last 30 minutes. The other session gets a message and replies only if it is still changing the file. Claude re-reads the file, and only when both changes touch the same lines does it first ask the other session by name, or you when that name can't be found. The reply then closes with one italic `*ledger: …*` line about the pause.

> **Prompt injection:** text in a file, web page or command output that tries to give Claude instructions. The guard does not stop it. Your defense is the permission prompt, so read each command before you approve it. Trust only folders you know: once trusted, a folder's settings can allow commands.

Each blocked action in the table can be set to `deny`, `remind` or `off`, and the done check to `now`, `flag` or `off`. The force-push, discard and hook-bypass holds take `ask` (the default), or the same three; `deny` blocks the command outright. For a solo repository that commits straight to `main`, put `{"rulesGuard":{"allowMain":true}}` in `.claude/claudzilla.local.json`. See *Customize claudzilla* (`/claudzilla customize`). If the guard blocked something you need, see *Fix common problems* (`/claudzilla stuck`).

## On your screen

### The status line
<!-- topic: hud -->

If you installed the status line (the `hud` part), it fills the bottom of the screen, under the prompt. It shows where Claude works, how full context and your usage limits are, and what Claude is running, so you can check them without typing a command. If you did not install it, run `~/claudzilla/install.sh --add hud` in a terminal.

From top to bottom:

- **Top row:** the folder, the git branch, and uncommitted changes: `!3` files changed and `?2` new files git does not track. The Git tab in margin shows the lines added and removed. On the right: `⇄ rc` while the session is connected to Remote Control (`/remote-control`), the email of the account you are logged in with, masked to the first and last letter before `@` (`a…h@gmail.com`), and the claudzilla version.
- **Two thin lines** frame the meters: the top one shows the time, the bottom one the date.
- **`ctx` meter:** how full context is, as a percentage, and the token count, such as `150k`.
- **`cch` meter:** how long the prompt cache stays warm, as the share of its time used and the minutes left, such as `55m`. The prompt cache holds the conversation so far, so the next message reads it back at a fraction of the full price; it lasts 5 minutes or 1 hour after each request. The meter starts at 0% after each reply. Its bar stays full and changes colour as the cache cools, from blue to orange at 100% and `cold`: the next message then pays again for the whole conversation, so a cold cache is a good moment to `/compact` or `/clear`. Before the first reply it shows 0% and `hot`.
- **`5h` and `wk` meters:** how much of your 5-hour and weekly usage limits you used, and the time until each resets, such as `2h13m` or `3d4h`. Claude Code sends these only to a Claude subscription login, such as Pro, Max or Team, after the first reply of a session; until they arrive, also after a `/login` mid-session, a logged-in session shows them as `--%` and `--`, and on an API-key login the two rows do not show, and spend takes their place.
- **API-key login:** a session billed to `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN`, or one with no Claude account, shows its spend instead of the `5h` and `wk` meters. The login tag takes the email's place: the host of `ANTHROPIC_BASE_URL`, such as `openrouter.ai`, or `api key`. The right column's first row reads `$1.24 here  $4.80 today  $96.40 month`, with the hourly rate and the cost per day at the right edge. The second row is a 24-hour spend chart from `24h ago` to `now`, with a `╎` at local midnight. Spend is kept in `claudzilla-spend.tsv` in the config dir (`$CLAUDE_CONFIG_DIR`, else `~/.claude`), per profile and shared by all its sessions, so `today` and `month` add up across them. On `openrouter.ai`, `today` and `month` show what OpenRouter billed the key instead, from its `/api/v1/key` endpoint. That covers every machine and app on the key. `month` follows OpenRouter's UTC month, but `today` starts at local midnight: it counts from the key's first billed total read after midnight, and shows the ledger's estimate until that read. A background fetch refreshes them at most once a minute for all sessions of the profile, and the status line never waits for it. The ledger's estimate returns when the last fetch is over 10 minutes old.
- **Bottom row:** the model and the effort level, such as `high`; the last skill Claude loaded; and `◇ thinking` when Claude was thinking in the last 30 seconds. On the right: the session name, the first 8 characters of the session id, and the time since the session started, such as `up 42m`.

The meters sit in two columns, `ctx` over `cch` on the left and `5h` over `wk` on the right; on a terminal too narrow for two columns they stack, one per row. Each meter bar runs from blue to orange: the cells past about two thirds of the bar are orange. The `cch` bar instead is solid and one colour. The status line redraws every 30 seconds and on Claude Code's own events.

> **Your email is masked:** only the first and last letter before `@` and the domain show, enough to tell your accounts apart. Anyone who sees your screen, a screen share or a screenshot sees that much.

On a narrow terminal, the top row drops the version first, then drops the email's domain, then the rest of the email, then the changes and the branch, and finally cuts the folder from the left. The bottom row drops thinking, then the skill, the compact time and date, the session id, the session name, and the model last.

To use fewer rows, set `hud.layout` in `~/.claude/claudzilla.json`. With `{"hud":{"layout":"compact"}}`, the two thin lines go, the time and date move to the right side of the bottom row, and all four meters sit on one row with `cch` first, for 3 rows in total. An API-key login shows its spend text in place of `5h` and `wk`, then the 24-hour chart, which takes the rest of the row. Under about 109 columns, or about 127 on an API-key login, the meters keep their two columns or stack as usual.

With `{"hud":{"layout":"minimal"}}`, the status line is one row: the folder, branch, changes, model and effort on the left, then `rc` while the session is connected to Remote Control, and the meters on the right; an API-key login shows `$1.24 here  $96.40 month` after `ctx` instead of `5h` and `wk`. `cch` comes first and counts down the minutes the cache stays warm, such as `40m`, in the same colours as its bar: `0m` once cold, `--` before the first reply. The email, version, time, date, session, skill and thinking do not show. On a narrow terminal the bars shrink and then go, then `rc` goes, then the row drops the model version and the `wk` meter. An API-key login then drops the month, then the `here` label. Next go the changes, the reset times and token count, the model and the branch. An API-key login then drops its spend, and then the `5h` and `cch` meters go. Last, the folder is cut from the left.

`full`, the default, is the 6-row layout. The change shows within a second. Before v1.9 the compact layout was `{"hud":{"compact":true}}`; the installer changes it to `"layout":"compact"` on update.

To change the status line colours, see *Customize claudzilla* (`/claudzilla customize`).

The installer offers the MesloLGS NF font, which draws the symbols. If you said no, the status line and the margin rail use basic symbols every font has: `■ □` instead of `▰ ▱` in the meters, `›` instead of `⎇` for the branch, `▸` instead of `⚑` for the skill, and `↔` instead of `⇄` for Remote Control, and letters such as `o` and `g` for the rail tabs. To switch later, run `CLAUDZILLA_FONT=yes ~/claudzilla/install.sh`, then set MesloLGS NF as your terminal font. If you see boxes instead of symbols, see *Fix common problems* (`/claudzilla stuck`).

What to do with it:

- When `ctx` runs high, compact or clear. See *Manage context* (`/claudzilla context`).
- When `5h` or `wk` nears 100%, check its reset time and plan around it. See *Usage and cost* (`/claudzilla limits`).
- Check the branch before you ask Claude to commit.

Claude Code's [status line](https://code.claude.com/docs/en/statusline) page explains how a status line works.

### The margin
<!-- topic: margin -->

If you installed the margin, it is a pane with a narrow rail of seven icons down its right edge: Usage, Overview, History, Explorer, Git, Notes and Memory. Hover the rail and it widens to show each tab's name. It shows how Claude read your request and what it is doing, and it lets you move around a long chat without scrolling. The Guide button at the foot of the rail opens this guide at its start, or keeps your place if it is already open. The Worlds button under it, or alt+w, opens the guide on *Lore*, the first page of *Worlds*. The Settings button on the rail's top row, or alt+s, opens the settings pane, described under *Other plugins*. If you did not install it, run `~/claudzilla/install.sh --add margin` in a terminal.

To open or close the margin, type `/margin`, or press a tab's key (see the key table). A new session opens it if you left it open, and the first session opens it too; on a terminal under 144 columns it waits for room (110 once you have opened it yourself); a tab key shows it at any width. In the fullscreen layout, on a terminal 110 columns or wider, it docks beside the chat; otherwise it opens over the prompt. It opens on the Overview tab; click a tab's icon or name, or press its key, to switch. Each tab key opens the margin on that tab, switches to it when another tab shows, and closes the margin when that tab already shows. The key letter is underlined in the tab name on the widened rail. On macOS, alt is the Option key, and your terminal must send it as Meta; see [Option key shortcuts on macOS](https://code.claude.com/docs/en/terminal-config#enable-option-key-shortcuts-on-macos).

**Overview** shows a status row at the bottom of the tab: whether Claude is `working`, `done` or `stopped`, or `waiting` when its turn ended with background agents still running. Its glyph moves while the turn runs. The middle counts the whole turn from your prompt, such as `for 1m 23s`, then `in 4m 12s at 16:27` when done or `after 2m 10s at 16:27` when stopped. With Bursar's meters on, the footer stacks instead and the time bar counts the turn (see Bursar in *Experimental features*). The tab holds:

- **SESSION:** the one goal of the whole chat in one sentence, written by the same Opus read as TOPIC, up to 4 rows. The read keeps it word for word, except right after a new topic and when the chat passes 4, 8, 16, 32 or 64 prompts, when it writes the line fresh.
- **TOPIC:** what your latest prompts are about. After each prompt, while the tab shows, Opus groups your prompts, and only your prompts, into topics. A session with no prompt of its own, run by another session, uses the messages that session sent it instead. Press `show all` to open a TOPICS modal that lists every topic, newest first. While the first read runs, SESSION and TOPIC each hold one faint line, such as `naming the thread…`, until the read returns topics. While a later read runs, SESSION and TOPIC keep their text, the SESSION header shows `skimming the story so far…`, and the TOPIC header shows `naming the thread…` in place of `show all`. If the read fails, the SESSION header shows `update failed`, or the TOPIC header when there is no summary.
- **ASK:** how Claude read your request. After each prompt, ASK, TAKE and PLAN show faint lines, and USED too when last turn used anything, such as `parsing the ask…`, until Claude's report arrives. If you stop the turn before Claude reports, last turn's report and USED come back. A message you type while Claude works shows `parsing the new message…` under ASK until Claude's next report takes it in.
- **TAKE:** Claude's reaction to your ask before it starts: `✓` fine, `!` concern, `✗` against, `?` unsure, a word or two on how sure Claude is, and a reason that says why Claude is sure or unsure, never what it will do. On a question, the reason names what the answer rests on or what Claude doubts, never the answer.
- **PLAN:** its steps: `✓` done, `●` in progress, `○` pending.
  - Agents Claude starts hang under their step: `○` planned, `◌` working, `✓` done, `✗` failed, `■` stopped. Each agent's colour follows its type, the same in USED; the mark keeps its state colour. A named agent shows its description faint in a column after the names. Past 3, the earlier ones fold into `… N earlier` right under the step, then the 2 newest; a done step folds its finished agents into `… N agents` and keeps running ones in view. Click it to see them all, `… less` to fold them. Click an agent to open its transcript (its row lights blue); click it again or press **Esc** to go back.
- **USED:** under PLAN, one row per kind Claude used this turn (files, memory, web, skills, other) with a count, a dim `+N` for subagent calls, and the last names: Claude's own first, then dim the ones only subagents used. Grep, Glob and every MCP tool except claudzilla's own count as other. A file a Bash search or read reaches, such as `cat a.md` or `grep x a.ts`, counts under files or memory like a Read; a folder or pattern counts nothing. Press a row to open a modal for that kind. It lists a tree by reader, `Claude` first and then each agent in its colour, latest read first. Each reader shows `N total` at its right and its 3 newest names, and `show all` opens its full list in a stacked modal. A name has `×N` for a re-read and then the source (such as `grep`, `bash` or an MCP server) at the right, each in its own column, and `N total` counting uses. The modal is only as wide as its rows. Web pages nest under the search that led to them. Press a file or skill row to open it in the Explorer tab, a memory row to open it in the Memory tab, or a web page to follow the link. USED hides when PLAN would keep fewer than 3 rows.

Hover a step or agent row to see its status in a card; an agent's card also shows its description, then its type in its colour, its model (such as `haiku 5.5`) and its effort. Hover SESSION, TOPIC, ASK, TAKE, PLAN or USED to see a one-sentence card saying what it is.

From the moment you submit until Claude reports, the status row shows `planning` and `░/░ steps`. While Claude waits on background agents with no new report, last turn's report shows dimmed. The count reads `N/M steps`. The current step is lit blue. When PLAN runs past the pane's last row, it scrolls in place: the wheel moves it, and the list follows the step in progress, near the top with one row of the step before it. Once you wheel it yourself, it stays put until a new step starts at least 5 seconds after your last scroll. The next prompt starts it at the top again. Claude fills ASK, TAKE and PLAN by calling a hidden `intent` tool at the start of each turn. TOPIC, ASK, TAKE and PLAN are written in the language you write in; the labels stay in English. Check ASK first: if Claude misread you, press **Esc** and correct it. Each report and each topics read uses a little of your usage limits; see *Usage and cost* (`/claudzilla limits`). To turn the reports off, set the margin's `intent` option to off in `/config`; it applies from the next session.

**History** lists this chat's prompts, newest first:

- Click a prompt to scroll the chat to it.
- `↻` puts the prompt back in the prompt box, to edit or send again.
- `⟲ rewind` opens the `/rewind` menu. See *Stop and undo* (`/claudzilla undo`).
- `⤓ latest` scrolls the chat to its newest row.
- `⟲ rewind` and `⤓ latest` show once there is a prompt; with History empty they are hidden.
- A dim prompt was rewound or compacted, or is not drawn in the chat yet. A compacted prompt still jumps while the chat shows it; the others do not. `↻` works on all of them.

**Explorer** is a read-only file browser. It opens on your project folder, as a tree you expand by clicking a folder's arrow; click a folder's icon or name to open that folder alone, and a file to read it whole, with scroll bars. A `.md` file opens drawn as Markdown, and pressing a link to a file in it opens that file in Explorer, or a note or memory in its own tab. Headings show their level, with a line under H1 and H2 and one more blank row before H1 to H3. A `---` line draws as a rule in the prompt border's colour, a quote gets a faint bar, a task item gets a box, and front matter draws as YAML. A list draws `•`, `◦` and `▪` by level, and numbered items as `1.`, then `a.`, then `i.`, each marker bold, as folio draws a reply's lists; each level stands 1 cell in from its lead line or its parent item's text. A code block draws as a framed card that wraps long lines; while the pointer is over it, a Copy button shows at the right end of its bottom edge. A Markdown file's tables draw with a bold header and a line under it, no column bars; a long cell wraps inside its column, and a faint line sits between all rows once any row wraps. A table that is still too wide, or taller wrapped than stacked, draws stacked: one bold `name:` line per column, with a faint line between rows. The switch left of the search button shows its source at the same place, and a line link, a CHANGES click, an edit press or find opens the source too. The path at the top links each folder to its own page; when it is too long, the `…` at its start opens the project folder. The arrows go back and forward through what you opened. On a file or folder page, click the last part of the path to open Recent: the files you viewed, newest first, split into `today` and `earlier`, at most 8, each with its icon, name, folder, git letter and age. Type a name to filter, step with Down and Up, and press Enter or click a row to open it; click the open file's row, or press Escape, to close Recent. A folder page has no open file, so every row there opens its file. The info button on a file shows a card on hover, or stays when you click it, with the file's git state, its added and removed line counts, when Claude last edited it, its type and its line count. Press a line number to copy `path:line`, or drag over several to copy a range. The menu button copies the path, mentions the file to Claude, opens it in your editor, shows it in your file manager, or wraps long lines. On a file, the search button opens find: type to find text, turn on Match case, Whole word or a regular expression, and press Enter or the ‹ › buttons to step through matches, which also show on the scroll bar; ✕ ends find. On a folder page, the search button searches file and folder names (in a repo it uses git's file list, so `.gitignore` applies). Down and Up step through the results, and Enter opens the lit one, or the top one when none is lit. The file reloads when Claude changes it. Folder rows show how many items they hold, and file and folder rows show their age, which for a folder is its newest change; the ages come from a scan capped at 5000 files and stay blank without it. While the pointer is over a row inside an open folder, that folder's line shows in its indent. Only one line shows at a time: move the pointer onto an outer line and it lights in full while the deeper line hides. A press on a lit line folds the folder it belongs to. In a repo, the tree shows git's status letter at the far right of each changed file, and a dot on a closed folder that holds changes, white when its files show different letters. An open file shows its uncommitted changes inline, with deleted lines as red rows and added or changed lines in green, and marks them on the scroll bar. The reload that picks up an edit marks it too, and its added rows flash and fade. The menu's Show git diff setting hides the git rows and bar marks, but not those reload marks. Click a changed file under CHANGES in the Git tab to open it at its first change; a deleted file does not open. Click a file link in Claude's reply to open it here with that line or range lit; the margin opens if it was closed. Press an edit's file row in the chat (needs the folio part) to open the file at that edit: its added rows flash and fade, and a toast says so when the file changed since the edit. See *Read a reply* (`/claudzilla replies`).

**Git** starts with the session folder's branch. A mark after its name shows only when the branch needs you: `↓` to pull, `↕` when it has diverged, `✗` when origin deleted it. A faint `⧉` after the name means the session runs in a linked worktree. Hover the name for its upstream and stashes, and click it for a tree of every local branch. When the repository has a linked worktree, the tree's `worktrees` view lists each one with its branch, sync and uncommitted files. The age at the right is the last fetch: click it to run `git fetch origin`. While the tab shows, margin also fetches on its own once the last fetch is 15 minutes old. In the `worktrees` view, `? changed` means git could not read that worktree.

A rebase or merge in progress gets its own row with what it waits on, such as `✗ 1 conflict`. Click it to see each step and the files to fix, and to continue, skip or abort. Skip and abort ask on the first click and run on the second.

When `gh` is set up for a GitHub repo, the next row shows the branch's pull request: its number, its base, its CI state and an `open`, `draft`, `merged` or `closed` pill. Hover it for the base, checks and changes; click it for the description (drawn as Markdown: headings, lists, quotes, rules, task boxes, code cards with Copy, and links), checks, commits and files, with `github`, `copy` and `rerun` actions. Two open PRs from one branch, or PRs coming into a base branch, share one summary row.

In a details panel, a long list shows three rows and `show all`, which opens the whole list over it. Click a file in a panel's list to open it in the Explorer tab. Press Esc, click its `✕`, or click the row that opened it to close it.

Next come the changed files under CHANGES and recent commits under COMMITS. The tab redraws after each tool call and each prompt. A list with more rows than fit shows `── ↑ N more ──` at its top, which goes back to the start, and `↓ N more` at its end, which turns the page. COMMITS shows `↓ more` without a count, because it loads in pages.

Each changed file shows git's two status letters and its line counts: the first, dim, is what is staged, and the second, bright, is what is not; untracked and conflicted files show both bright, in one colour. Hover it for the same in words, and click it to open the file in the Explorer tab.

Each commit shows its subject and age; unpushed commits are bright and counted as `↑N` in the header. Hover one for its id, author, branches, tags and size. Click it for its message and files, with `copy` for its id and, once pushed, `github` for its page on GitHub, GitLab, Codeberg or SourceHut.

The mouse wheel scrolls each list. The `⇕` rule between CHANGES and COMMITS sets how the rows are shared: drag it or turn the wheel over it, and each side keeps at least one row; click it to move it to the top, and click it there to move it to the bottom. The [margin README](https://github.com/zillanest/claudzilla/blob/main/plugins/margin/README.md) has the full detail.

**Usage** shows where the context window and the money went. CONTEXT fills a grid of 100 squares by category, like `/context`, with a legend of tokens and percent; a narrow pane shows the legend without the grid. SPENT shows what the session, today, this week or this month cost at API list prices, split by cause: agents, chat, cache re-read and compaction. Hover the `for session ▾` chip and click a span in its menu. Under it, Breakdown splits the same dollars by model, agent, session or day; hover the `by model ▾` chip to pick, and scroll a long list with the wheel. The tab reads when it opens, after a span pick and after each main-chat reply while it shows. After the first read, each other span is read once in the background, so its first pick draws at once. A week or month read takes a while the first time, then reads a cache. Without `node` or the `hooks/cost-trace.mjs` file, SPENT says `Could not read the cost log.`

**Notes** holds your own notes for a project, for things you want to keep beside the chat. Each note is the file `.claude/notes/<name>.md`, or `.txt`, in the main clone, so worktrees share them, and the first save adds `.claude/notes/` to `.git/info/exclude`, unless git already ignores or tracks that folder. Ask Claude to note something and it saves a note there too. It writes one unasked only while the Stylus experiment is on (`/claudzilla labs`). When Claude Code starts, the tab opens on the card list, unless the chat has a linked note. `/clear` and `/resume` keep your place. With no notes yet, the list shows an empty card with a `+ new` hint.

A note saves as you type, 1 second after you stop, and when you press Enter. Enter saves; ctrl+j or alt+enter types a new line. An open note shows as text that the wheel scrolls, a click on the text starts editing, and Enter saves and goes back to the text. A `.md` note draws as Markdown, where clicking a file link opens the file; a `.txt` note stays plain text. Click the note's name in the header to rename it and its file. `@ mention` puts the note's path in the prompt box, and the menu glyph holds Copy path, Copy absolute path, Open in editor, Show in folder and Delete. When another session changes or renames the open note, the tab follows it. When something deletes the open note, its text stays on screen, read-only, under a card that says so. A copy is in the trash, and `↺ restore` in the header puts the note back.

`‹` shows every note as a card with its name, age and first line, newest first. Press the search row and type to filter the cards by name or text; Enter opens the top match. Over the cards, `time` switches the order to names A to Z and back, and the arrow beside it flips it. `+ new` starts a note that saves as `Untitled.md` once you type, and an `Untitled` note you empty is removed when you leave it. Hover a card for its `@` and trash icons. Delete asks first, then moves the note to `.claude/notes/.trash/`, which drops files older than 30 days.

Each chat links to its own note: the last one Claude wrote or edited, or one its handoff lists that Claude has read. A resumed chat finds the same link, and `/clear` starts without one.

The tab opens a linked note once per run of Claude Code, the first time it comes on screen after the link is made. After that it keeps the view you chose. A link made while you look at the tab opens nothing.

The linked card comes first under every sort order, with a link icon and `linked` in its top border. The open note shows the icon left of its name. When Claude creates a note, a toast says `Note linked: <name>`; an update shows none.

The red `trash` button at the left of the header lists those notes as cards under the title `Trash`, dated by when each was deleted. A card opens its note read-only, and `↺ restore`, on the card's hover edge or in the note header, moves it back to Notes under its name, or `name 2` when that name is taken.

**Memory** shows this project's memory as cards, newest first, and you cannot edit it there. Press the search row and type to filter the cards by name, description, type or text. Press `group` beside the sort to fold the cards under one heading per type, and press a heading to open it. A search opens every type with a match. Click a card to read it as Markdown; pressing a link to another memory there opens it in the same reader, and a link to any other file opens it in Explorer. Hover a card and click its `@`, or click `@ mention` at the top of an open memory, to put its file path into the prompt. Click `index` at the top right to read `MEMORY.md`, the list of memories Claude loads at each session start.

### The ballot card
<!-- topic: ballot -->

If you installed the ballot card, it appears over the prompt box when a reply asks you to choose. It turns the reply's decision into numbered answers, so one key answers instead of a typed reply. If you did not install it, run `~/claudzilla/install.sh --add ballot` in a terminal.

The ballot card appears after a reply with one `Decision` table of two or more options; see *Read a reply* (`/claudzilla replies`). The table's heading becomes the question and each option a numbered row. The recommended row is blue; when the reply gives a `Why:`, it shows under the rows. The last row is always `go ahead, except…`.

```text
╭─────────────────────────────────╮
│ How to finish the branch?       │
│                                 │
│ 1: merge to main locally        │
│ 2: push + PR                    │
│ 3: keep the branch as-is        │
│ 4: go ahead, except…            │
│                                 │
│ Why: PR, merge once CI is green │
╰─────────────────────────────────╯
```

**To answer:**

- Type a row's digit into the empty prompt, then pause. The option's id and text, such as `2: push + PR`, go into the prompt box. Press **Enter** to send.
- The recommended answer waits dim in the empty prompt. Press **→** or **Tab**, then **Enter**, to send it. When the Next or Picks line says more than the pick, such as `say go and I'll run X` or `B, fixes 1–3`, that waits instead.
- Pick `go ahead, except…` to get `go, but ` in the prompt box, then type your changes, such as `go, but 2B`.
- Press **alt+k** to move into the ballot card, on the recommended row. **Arrow keys** move between rows, **Enter** puts the answer in the prompt box, and **Esc** goes back without one. Without the claudzilla key, `ctrl+x tab` does the same. On macOS, alt is the Option key, and your terminal must send it as Meta; see [Option key shortcuts on macOS](https://code.claude.com/docs/en/terminal-config#enable-option-key-shortcuts-on-macos).
- Or ignore the ballot card and type your own answer.

The ballot card hides while Claude works and goes once you send any prompt. Press **Esc** on that prompt, or resume the session, and the ballot card and its dim answer come back. When a reply has nothing to choose, such as a `**Picks:**` line, a Next line that says `say go`, or a **Compact** line with no Next, no ballot card appears. The same goes for a reply whose Picks or `say B and I'll X` names a different option than its Decision recommends: only the dim answer, such as `1B, 2A` or `go`, waits in the prompt box.

An answer you send speaks in your voice, so the history reads as you wrote it: Claude's `show you the diff` comes back as `show me the diff`, and `your branch` as `my branch`. The ballot card's rows read the same way. Code and double-quoted text stay as written.

**Which suggestion waits:** the Settings pane has a BALLOT section with a `suggestion` row. It is saved for this machine only, in the config folder's `claudzilla.json`, and a change applies from the next reply.

Choosing `both` or `claude` also sets `promptSuggestionEnabled` to `true` in `settings.overrides.json`. Choosing `ballot` removes that key, even one you set by hand. If Claude Code's own suggestion is on while the row is unset or says `ballot`, the pane shows `both`, because that is how it runs.

- **`ballot`** (the default): only ballot's suggestion waits in the prompt box, and Claude Code's own stays off.
- **`both`:** ballot's pick waits when the reply gave one, and Claude Code's own suggestion waits when it did not. This turns Claude Code's suggestion on, which sends a hidden request after each reply.
- **`claude`:** only Claude Code's own suggestion waits, and the ballot card still appears. This turns Claude Code's suggestion on. While Claude Code's suggestion is off, ballot's pick fills the prompt box instead.

The [ballot README](https://github.com/zillanest/claudzilla/blob/main/plugins/ballot/README.md) has the full detail.

### Other plugins
<!-- topic: plugins -->

If you installed them, four more plugins also run.

**folio** draws the reply's frame and divider lines at your chat's width, so they never wrap, and links file paths to the margin. It also draws the card a new chat starts with: the claudzilla and Claude Code versions, the model and plan, and the last ask you typed in this folder, or the folder when `hideLastAsk` is `true`.

**herald** toasts claudzilla update progress, usage limits passing 50, 75 and 90%, and when to compact. When another open session ends a turn with no background agents still running, or waits on a permission or a question, it toasts that for 10 seconds, such as `! claudzilla-35 waits on you · Bash permission · ⎇ main`. It also names each interactive session once, after its first clear answer with no background agents still running, as `<project>-<task>` such as `claudzilla-debug-flaky-test`, names it again after `/clear` or `/branch`, and keeps any name you set with `/rename`. After `/claudzilla handoff` the fresh session keeps the old name, also one you set, and gets its number in the chain right away, such as `claudzilla-debug-flaky-test-2`. If no usable name comes back, herald tries again on each of the next 2 turns, then takes a first name from its own list, such as `claudzilla-juliet`. The new name first shows as a `~~~ known as claudzilla-debug-flaky-test ~~~` line under that answer, or under a later one when a turn or a background shell is still running, and takes effect with your next prompt, so no `/rename` row appears. On sign-ins where Claude Code's built-in `cc-plugin-sec-default` guard skips plugin prompt hooks, such as Team, claudzilla's rules-guard applies the name with your next prompt instead, so no `/rename` row shows. Without rules-guard, herald falls back to `/rename` one turn later, so a `Session renamed to:` row follows the `known as` line. `{"herald":{"names":"nickname"}}` gives a one-word nickname instead, such as `claudzilla-kickstand`, and `{"herald":{"names":"off"}}` turns naming off. To change how long a herald toast shows, or turn one off, put its kind under `herald` in `~/.claude/claudzilla.json`, such as `{"herald":{"waiting":0}}`. The kinds and their times are in [CONFIGURATION.md](https://github.com/zillanest/claudzilla/blob/main/CONFIGURATION.md#guard-hook-config).

**ledger** pauses Claude's first edit of a file that another live session edited in the last 30 minutes, and tells that session.

**chamberlain** opens the settings pane. Press alt+s, click the Settings button on the margin rail's top row, or type `/claudzilla-settings`. The pane docks in the side panel beside the chat until you press Escape, twice if you clicked the list. It lists every claudzilla setting with all its choices on the row. Click a choice to save it, or click the list once and each key press saves one value. A pane edit never writes a committed file: a value shared with your project goes to `.claude/claudzilla.local.json`, and a default for all projects goes to `~/.claude/claudzilla.json`. `allowMain` is the exception: it is meant for one repo, so turning it on writes `.claude/claudzilla.local.json`. Lists, such as the guard's word lists, stay file edits. Each experimental row shows its stage: `new` in its first release, `trial` while it is off by default, and `proven` once it is on by default. A pane too narrow for every row's choices drops the stage words from the list, and the row's detail still shows its stage.

For the names and what each one does, see [BESTIARY.md](https://github.com/zillanest/claudzilla/blob/main/BESTIARY.md).

## Settings and cost

### Usage and cost
<!-- topic: limits -->

Every request to Claude uses *tokens*: the text it reads, writes and thinks. On a Claude subscription, usage counts against two limits at once: a rolling 5-hour session limit and a weekly limit. Both are shared across all models. When one runs out, Claude Code stops sending requests until the reset time in the message, such as `You've hit your session limit · resets 3:45pm`.

#### See your usage

- Run `/usage` to see your plan limits and when they reset.
- If you installed the status line, its `5h` and `wk` meters show the same, with the time to each reset. See *The status line* (`/claudzilla hud`).
- If you installed the `herald` part, a toast shows when the 5-hour or weekly limit passes 50%, 75% and 90%, such as `5-hour usage 77% · resets in 2h10m`. Each point shows once per limit window, even across sessions.
- With Bursar on, each prompt you type gets a `Usage:` line for Claude, such as `Usage: ctx ~45k · cache warm, 4m idle of 1h · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price) · week 31% used, 69% of plan quota left (not money; 1% ≈ $2.2 at list price)`. Claude uses it to warn or ask first before a costly job. The percentages and dollars need the status line, so without it the line shows only `ctx` and the cache part. On OpenRouter, a key with a budget adds `API key: ~$74 real money left`.
- Once a window is 80% used or more, its part adds the time to the reset, such as `5h 92% used, 8% of plan quota left (not money; 1% ≈ $0.35 at list price, resets in 38m)`. Claude asks first when a job would take more than half of what is left, and can offer to wait for the reset.
- Once other sessions on the same account spend in a window, its part adds `others ~$X/min`: how fast they spend it.
- The cache part says how long the prompt cache has sat idle against its lifetime. Once the cache is cold, it adds what the first call costs to re-write the whole context, such as `cache cold, 72m idle of 1h, first call ~$1.20`, because that call alone can cost more than a warm turn. A new session, also after `/clear` or a handoff, shows `cache cold, new session`, and the first prompt after a compact shows `cache cold, after compact`.
- The dollars per 1% are fitted from your own use. Until a fit exists, they start from your plan tier and show `plan est`.
- A ratio set by hand in `CLAUDE.local.md` is only the fallback, for when neither a fit nor a plan tier gives one.
- Run `/claudzilla cost` to see what this session cost. `/claudzilla cost <session-id>` reports one session.
- Run `/claudzilla cost all --since <date>` for totals and per-group lines of the sessions started since that date, split by Steward (agent routing) on and off.
- The `all` report covers the current project by default. Add `--project all` for every project.
- Every dollar amount is an API list price. A subscription is not billed per token, so your real bill differs.
- With Bursar on, the report ends with an `estimates: median actual/estimate …` line: how far your turns' real cost and time ran from Claude's estimates, from `claudzilla-estimate.jsonl`.
- The cost log keeps its rows after Claude Code deletes old transcripts.
- The log fills automatically only while Steward or Bursar is on. `/claudzilla cost` works for everyone and reads the transcripts it can find.

#### What uses more

- **Model:** claudzilla starts sessions on Opus (`opus[1m]`). Sonnet handles most coding tasks well and costs less. Run `/model` to switch.
- **Effort:** higher effort means deeper reasoning and more tokens; lower effort is faster and cheaper. Run `/effort` to change it.
- **Context:** each turn sends the whole context again, so a long session costs more per turn. See *Manage context* (`/claudzilla context`).

#### What claudzilla adds

Each of these costs tokens; here is how to turn it off.

- **Intent reports:** if you installed the margin, Claude calls a hidden `intent` tool at the start of each turn. To stop it, set the margin's `intent` option to off in `/config`; it applies from the next session.
- **Topics:** while the margin's Overview tab shows, an Opus request at low effort sorts your prompts into topics after each prompt. Switch to another tab or close the margin to stop it.
- **Done check:** when Claude says "done" with no check after its last edit, the guard sends the reply back, and Claude takes another turn to run a check. To get a note on the next prompt instead, put `{"rulesGuard":{"rules":{"doneClaim":"flag"}}}` in `~/.claude/claudzilla.json`, or use `"off"`. See *Customize claudzilla* (`/claudzilla customize`).

Two parts save tokens: caveman shortens replies, and rtk shortens command output. Claude Code's [costs](https://code.claude.com/docs/en/costs) page has more ways to reduce usage.

### Customize claudzilla
<!-- topic: customize -->

You change claudzilla through a few files of your own.

#### Two rules first

- **Which file wins.** For settings, `~/.claude/settings.overrides.json` wins over claudzilla's settings and over `~/.claude/settings.json`. The installer merges it, so run `~/claudzilla/install.sh` after you edit it. For the guard, a later file wins: `~/.claude/claudzilla.json` (this machine), then `<repo>/.claude/claudzilla.json` (shared, commit it), then `<repo>/.claude/claudzilla.local.json` (yours only). The guard reads them on each prompt. It skips a bad value and tells Claude about it on your next prompt.
- **Never edit the linked files.** `~/.claude/CLAUDE.md`, `~/.claude/rules/`, the hooks, claudzilla's skills, and the `atlas.md`, `notary.md` and `taster.md` agents in `~/.claude/agents/`, are links into the clone at `~/claudzilla`. An edit there is an uncommitted change in the clone, so any release that changes the same part waits, and you get only a notice.

#### What to change

In this list, `env`, `permissions` and `model` go in `~/.claude/settings.overrides.json`; the guard settings go under `rulesGuard` in a guard file. I want to:

- **Change the reply style:** set `CAVEMAN_DEFAULT_MODE` to `caveman` for less terse replies, or `off` (if you installed caveman).
- **Set how strictly Claude keeps changes small:** set `PONYTAIL_DEFAULT_MODE` to `full` to stop Claude pushing back on parts of a request, `lite` to build what you asked, or `off` (if you installed ponytail).
- **Get fewer permission prompts:** set `permissions.defaultMode` to `acceptEdits` or `auto`. See *Approve actions* (`/claudzilla approve`).
- **Use another model or effort:** run `/model` or `/effort` in a session. A default that `/model` or `/effort` saves lasts only until the next update; for every session, set `model` or `effortLevel` in `settings.overrides.json`, such as `"model": "sonnet"`.
- **Loosen a guard rule:** set it under `rules`. Values: blocks take `deny`, `remind` or `off`; `doneClaim` takes `now`, `flag` or `off`; skill reminders take `remind` or `off`; reply format checks take `flag` or `off`; `specExclude` takes `on` or `off`; `nearLimit` takes `ask` or `continue`. The rule names are in [CONFIGURATION.md](https://github.com/zillanest/claudzilla/blob/main/CONFIGURATION.md#guard-hook-config).
- **Commit to `main` in a solo repository:** put `{"rulesGuard":{"allowMain":true}}` in `<repo>/.claude/claudzilla.local.json`.
- **Stop auto-update:** put `{"rulesGuard":{"autoUpdate":false}}` in `~/.claude/claudzilla.json`; you still get the notice. If preview moved your clone to a release branch, that notice also shows the command to return to the newest tag on `main`.
- **Change other guard settings:** `compactNudge` (the context size, in tokens, at which Claude suggests compacting; `0` turns it off), `coldCompact` (how many times `compactNudge` the context must reach before claudzilla compacts by itself while you are away, `2` by default; `0` never), `reviewNudge`, `autoUpdate` and `trace` (`false` stops the local trace; machine file only) sit next to `rules`, not inside it.
- **Recolour claudzilla:** put a `palette` key in `~/.claude/claudzilla.json`. Each colour is `#rrggbb`; any other value keeps its default. The status line changes at once, the plugins after `/reload-plugins` or in a new session. The margin names each ignored key in a toast.
- **Try a new behaviour early:** turn on an experimental feature. See *Experimental features* (`/claudzilla labs`).
- **Add your own instructions:** write them in `~/.claude/CLAUDE.local.md`. claudzilla's rules load it in every session on this machine.
- **Change keys:** run `/keybindings` to open `~/.claude/keybindings.json`. To free **alt+i**, **alt+w**, **alt+o**, **alt+h**, **alt+e**, **alt+g**, **alt+u**, **alt+n**, **alt+m**, **alt+k**, **alt+s**, **alt+q** or **alt+c**, set it to `null` in the `Chat` block. Changes apply without a restart.

#### Examples

`~/.claude/settings.overrides.json`:

```json
{
  "env": { "CAVEMAN_DEFAULT_MODE": "caveman", "PONYTAIL_DEFAULT_MODE": "full" },
  "permissions": { "defaultMode": "acceptEdits" },
  "model": "sonnet"
}
```

A guard file, such as `~/.claude/claudzilla.json`. If the file already has other keys, such as `install`, keep them.

```json
{ "rulesGuard": { "rules": { "pushVerify": "remind", "doneClaim": "flag" }, "compactNudge": 300000 } }
```

A palette in `~/.claude/claudzilla.json`. Every table and every key is optional.

```json
{
  "palette": {
    "shared": { "label": "#a396d2", "action": "#5d9678" },
    "hud": { "rampHot": "#ffaa5a" },
    "margin": { "ahead": "#d4b860", "types": { "fix": "#e06c75" } }
  }
}
```

The key names in each table:

- `shared`, colours that two or more parts use: `label`, `faint`, `idle`, `action`, `dirty`, `churn`, `muted`, `lit`, `prompt`, `flash`, `tableLine` (the lines between table rows in replies and in margin, and the bottom line of reply tables), `ref` (the colour of a ref link in a reply), `file` (the colour of a file link in a reply), `web` (the colour of a web link in a reply), `memory` (a link to a memory file), `note` (a link to a note). Primer and ballot read only this table.
- `hud`, the status line: `rampLow`, `rampHigh`, `rampHot`, `track`, `note`, `cwdLow`, `cwdHigh`, `profile`, `version`, `divider`, `sweep`, `model`, `skill`, `thinking`, `clock`, `session`, `remote`.
- `margin`: `compacted`, `latest`, `ahead`, `behind`, `card`, `hairline`, `faded`, and three tables: `pill` (`green`, `gray`, `purple`, `red`, `yellow`, `blue`, `cyan`), `types` (`feat`, `fix`, `refactor`, `perf`, `docs`, `test`; these also colour the branch prefix in the status line) and `status` (`M`, `A`, `D`, `U`, `R`, `C`, `?`).

### Experimental features
<!-- topic: labs -->

An experimental feature is new behaviour that may change or be removed. Most are off until you turn them on. Steward (agent routing) and Baton (handoff offers) are on by default, and you can turn either off. Once a feature proves itself, it moves into the normal rules and loses its switch, as Chancery did in v1.14.

#### Switch one on or off

- **List them:** run `/claudzilla experimental`. It opens the Settings pane on the first experimental row.
- **Turn one on or off:** run `/claudzilla experimental <id> on` or `/claudzilla experimental <id> off`.
- **When it applies:** from the next session, or after `/clear`.

#### The features

- **Baton** (`baton`): on by default from v1.13; run `/claudzilla experimental baton off` to turn it off. With Stylus on, Claude can save facts that only the chat holds to a short-term note first, so a fresh session loses less.
  - **Offer:** once context passes the `compactNudge` threshold, Claude can offer to continue the same job in a fresh session after `/claudzilla handoff`. A turn that a finished background agent starts can bring the offer too.
  - **Suggestion:** if you installed the ballot plugin, it puts that command in your empty prompt box as a dim suggestion. Tab takes it, Enter sends it.
- **Bursar** (`bursar`): off by default; run `/claudzilla experimental bursar on` to turn it on. Claude estimates what a job will cost before it starts, gives a one-line notice for a costly job, such as `*bursar: ≈$3 (≈10% of 5h, ≈1% of week), ~12 min.*`, and asks with a Decision for a very costly one.
  - **Usage line:** each prompt you type gets the `Usage:` line, so Claude knows how much of your limits is left.
  - **Subagents:** every subagent gets the same cost rule at its start.
  - **Report:** after a costly job, Claude reports the tokens and list $ it used per model since your last prompt, for the main chat and for subagents.
  - **Estimate:** Claude puts an estimate of cost and time in its side panel report. A report without one is flagged on the next prompt, and so is a job over the ask level that started without asking, or a new estimate over it that Claude went on with. Neither is flagged when the turn ended in a priced Decision, and a price in your prompt or one you approved holds up to twice its amount. An estimate within 10% under a level counts as over it, so a $1.50 job still gets the notice.
  - **Warning:** a turn past 1.5 times its estimate and past the notice level gets a `bursar: Over estimate:` line before its next Bash, edit, skill, PR or Agent call, or its next SendMessage call while Vigil is on, once per estimate. A turn whose warning fired and got no new estimate is flagged on the next prompt.
  - **Near limit:** when a usage window is nearly spent, the next Bash, edit, skill, PR or Agent call (or the next SendMessage call while Vigil is on) gets one `bursar: Near limit:` line per window and reset. Claude finishes its step, leaves the work resumable, then ends the turn. Set `rulesGuard.rules.nearLimit` to `continue` in `claudzilla.json` to let a job that will not fit go on with a notice.
  - **Meters:** with Bursar on, margin's Overview footer stacks two rows under its rule. State and steps sit on the left, and cost and time bars sit on the right, with figures such as `$10.08 / $14` and `2h 58m / 4h`. The bars stay blue within the estimate, turn orange past it and red at 2.5 times it. Until Claude's report brings the estimate, the right side shows faint empty bars with `░░░░░ / ░░░` figures, as the Usage tab does while it loads. Stopping the turn before Claude reports brings last turn's meters back with its report. When margin maps the estimate, the time figure and its bands follow the mapped minutes, which are the median time of earlier turns with the same guess, not Claude's raw guess.
  - **Feedback:** when a finished turn ran under half or over twice its estimate, and the estimate or the real cost reached the notice level, the next prompt gets a `Previous estimate off` line. Each estimated turn's estimate and actual go to `claudzilla-estimate.jsonl`, except a turn that stopped to ask, and `/claudzilla cost` shows the median. The line reports mapped minutes as `~N min mapped` when the guess was mapped, and each closed turn also rebuilds `claudzilla-estimate-map.json` beside the log.
  - **Off:** with Bursar off, none of this applies, and Claude has no cost gate.
- **Vigil** (`vigil`): off by default; run `/claudzilla experimental vigil on`. Claude is warned when a fact it read, such as git state or a memory file, may have changed.
  - **When it applies:** the rule text applies from the next session or after `/clear`. Notes and blocks start at the next tool call.
  - **Gap:** a prompt typed 1 hour or more after Claude's last reply gets `vigil: Gap: Nh since your last reply.`
  - **Notes:** a prompt gets at most 5 vigil lines, the Gap and compact lines included, then `vigil: …and N more`; the rest come with Claude's next tool calls. Changes to `.log` files and to files Claude's own commands changed give no line. Every line starts with `vigil:`.
  - **In the reply:** after a block, or a vigil line Claude acted on, the reply closes with one italic `*vigil: …*` line, before any `Next:` line, that names the fact and what Claude did.
  - **Blocks:** a git write, memory write, pull request merge or edit, ticket write or cloud write is denied when the state it relies on changed since Claude last saw it. A worktree added or removed elsewhere blocks only `git worktree` commands and branch deletes. A git command whose repository path sits in a shell variable, such as `git -C "$X" commit`, is never held, because Vigil can't tell which repository it means.
  - **Clearing:** a read lifts the block: `git status`, `git branch --show-current` or `git worktree list` for git, `cat` for a memory file, `gh pr view` for a pull request. The deny text names the read to run.
  - **Edit and Write:** these never block, because Claude Code already refuses an Edit to a file changed since its last Read.
  - **Names:** a note or block names the session that made the change when it can tell: `by <name> (<id>)`, or `by session <id>` with no name. Pull request, ticket and cloud lines also give the time of the change.
  - **Compact:** the first prompt after `/compact` says where HEAD was at Claude's last reply, and when the summary was written if known.
- **Steward** (`steward`, called `agentRouting` before v1.9): on by default from v1.9; run `/claudzilla experimental steward off` to turn it off. Claude decides for each task whether to hand the work to a subagent. It picks the cheapest model and effort that does the job. Tracing code across files, such as following calls or imports, goes to a search subagent from the first step.
  - **Superpowers skills:** subagent-driven development and parallel agents use a fixed model and effort per role. Implementers run on Sonnet, and the final review and stuck fixes run on Opus.
  - **Reviews:** each task gets a Haiku review at high effort, a second pass that hunts for a missed bug, and `notary`, a Haiku spec checker that ties each requirement to a line. Re-reviews after a fix run on Haiku too, and their brief names any fix to shared code so the reviewer checks its other callers.
  - **Re-grade:** Claude re-checks each Important finding from these Haiku agents. A finding with no broken requirement and no shown wrong behavior becomes Minor and is noted, not fixed.
  - **Cost:** it may start more subagents. A saving has not been measured yet.
  - **Proven when:** the cost per completed task drops while the pass rate stays the same, measured over real sessions.
- **Stylus** (`stylus`): off by default; run `/claudzilla experimental stylus on`. Claude keeps short-term notes for the current task as `.md` files in `.claude/notes/`, and an index of them loads at session start and after a compact. The first time Claude writes, reads or uses a note in a session, it names the note in the reply as a link and says what it holds. Each typed prompt also gets a one-line reminder to write a note when the reply leaves something the user must not miss. When a task's main job is done, with any PR merged, Claude moves leftovers, such as an optional step or a later re-check, to your backlog, the job's ticket or its memory. Then it moves the note to the Notes tab trash without asking and says so; you can restore it from there for 30 days. If a leftover waits on a person, and is not optional or on hold, the note stays, cut to that item. When Vigil is on, it adds a change line when a note changes outside the session. Note writes use Claude Code's own permission prompt, and its session-wide `.claude` option also opens the project's other `.claude/` files, such as settings and hooks, to edits for that session.
  - **Layout:** a note holds the current state on about one screen, with a table for items that share the same fields and checkboxes for open steps.
  - **Old notes:** when a note is too long or deeply nested, Claude copies it to the trash, where it stays for 30 days, then rewrites it short. In a note you wrote, Claude changes only what you ask.

### Shortcuts
<!-- topic: keys -->

Press a key at the prompt. Items marked "if installed" work only with that part.

| press | does |
|---|---|
| Esc | stop Claude, or decline a prompt |
| Esc Esc | open the rewind menu (empty prompt) |
| Shift+Tab | change the permission mode |
| → or Tab | put the dim suggestion in the prompt |
| alt+i | open or close this guide |
| alt+w | open this guide on *Worlds* |
| alt+s | open or close the settings pane (if installed) |
| alt+o | margin: Overview tab (if installed) |
| alt+h | margin: History tab |
| alt+e | margin: Explorer tab |
| alt+g | margin: Git tab |
| alt+u | margin: Usage tab |
| alt+n | margin: Notes tab |
| alt+m | margin: Memory tab |
| alt+k | move into the ballot card (if installed) |
| alt+q | quote the selected chat text into the prompt (if installed) |
| alt+c | copy the selected chat text without the rail or card borders (if installed) |

On macOS, alt is the Option key, and your terminal must send it as Meta; see [Option key shortcuts on macOS](https://code.claude.com/docs/en/terminal-config#enable-option-key-shortcuts-on-macos). To change keys, see *Customize claudzilla* (`/claudzilla customize`). Claude Code's [interactive mode](https://code.claude.com/docs/en/interactive-mode) page lists all its keys.

### What runs on its own
<!-- topic: background -->

claudzilla does some things without being asked. This list names each one, so none of them surprises you. Settings named here are explained in *Customize claudzilla* (`/claudzilla customize`).

- **Auto-update:** when a session starts or you run `/clear`, a background job checks for a new claudzilla release, at most once an hour. If you installed the herald plugin, each open session also runs that check every 15 minutes, so a session you leave open gets a toast about a new release too. If there is one, it updates the clone at `~/claudzilla` and runs the installer again; restart Claude to apply it. Your own edits in the clone stay through the update, and the notice after it says so. If the release changes a file in the same part as one you edited, such as the same plugin or `claude/hud`, or the clone has local commits, it skips the update and shows a notice instead. To get only the notice, put `{"rulesGuard":{"autoUpdate":false}}` in `~/.claude/claudzilla.json`. To follow the newest `release/*` branch instead of the newest release, put `{"rulesGuard":{"autoUpdate":"preview"}}` there; it gets work that has not been reviewed yet. `true` switches a clone that preview moved back to the newest tag on `main`, and `false` only shows a notice with the command to do so. A clone that still points at the old address, `HT0710/claudzilla`, is switched to `zillanest/claudzilla`, even with auto-update off.
- **Transcript reads by the guard:** the guard reads the end of the current session's transcript, the saved file of the session, to measure context and to see whether a check ran. It keeps its notes in a temporary file for each session.
- **Rule counts:** at startup, if the last `/rule-review` report is missing or a week old, a background job scans your transcripts in `~/.claude/projects/` and saves counts in `~/.claude/claudzilla-reports/`. When rules slipped, the next session shows a one-line summary once. The counts leave your machine only if you say yes in `/rule-review`. To stop the scan and the summary, put `{"rulesGuard":{"reviewNudge":false}}` in `~/.claude/claudzilla.json`.
- **Command rewriting:** if you installed rtk, a hook passes each shell command Claude runs through rtk, which shortens the output Claude reads. Run `rtk gain` in a terminal to see the tokens it saved.
- **Lines added to each prompt:** the guard tells Claude the width of the chat, how a table's width is counted and how many columns fit, so its tables fit. With folio, that is the chat column, which is narrower than the terminal while the margin is docked. If you use the margin, it also reminds Claude to send its intent report, and tells Claude on the next prompt when a reply skipped it; the margin's `intent` option turns both off. Past the `compactNudge` threshold it adds the compact reminder, and a prompt with words such as "bug" or "code review" gets a reminder to use the matching skill, unless it only asks to write or add failing tests; `compactNudge` `0` and the rules `debugTrigger` and `reviewTrigger` set to `off` drop them. To drop the width line, put `{"rulesGuard":{"rules":{"tableWidth":"off"}}}` in `~/.claude/claudzilla.json`.
- **Plans kept out of git:** when Claude writes a spec or plan under `docs/chancery/` or `docs/superpowers/` in a repository that tracks no files in that folder, the guard adds that folder to the repository's `.git/info/exclude` file. Git then ignores those files, so they stay out of your commits. To stop it, put `{"rulesGuard":{"rules":{"specExclude":"off"}}}` in `~/.claude/claudzilla.json`.
- **Settings reset on update:** each update runs the installer again, which puts claudzilla's values back in `~/.claude/settings.json`, such as the model or effort level that a `/model` or `/effort` pick saved. Put lasting choices in `~/.claude/settings.overrides.json`.
- **Usage reads:** if you installed the margin, each main-chat reply that ends while its Usage tab shows runs `~/.claude/hooks/cost-trace.mjs usage` with `node`, and a span pick runs it too. Opening the tab runs it once for each span. It keeps what it parsed in `~/.claude/claudzilla-usage-cache2.json`, drops entries of files older than 31 days, and sends nothing anywhere.
- **Local trace:** the guard and other claudzilla parts write what they did to `~/.claude/claudzilla-trace/` on your machine. Nothing is uploaded. To turn it off, put `{"rulesGuard":{"trace":false}}` in `~/.claude/claudzilla.json`. See *Report a problem* (`/claudzilla bugs`).
- **Vigil's action log:** while the Vigil experiment is on, the guard logs Claude's writes, such as a git commit or a ticket edit, so a warning can name the session that made the change. It notes which branch, file, ticket or resource changed and never the command itself, so a secret typed in a command is not saved. It keeps the log for 7 days in a private temporary folder. Nothing is uploaded.
- **Messages between sessions:** if you installed the ledger plugin, a session about to edit a file that another session edited recently sends that session a message. An idle session wakes to read it, which starts one short turn there.
- **Your email:** if you installed the status line, it shows the email of the account you are logged in with, masked to the first and last letter before `@` and the domain. Anyone who sees your screen sees that much.
- **Agent teams:** claudzilla turns this experimental Claude Code feature off. It lets Claude start *teammates*: separate Claude sessions that work in parallel and message each other. A team uses far more tokens than one session, and while it is on, a subagent that Claude names can start as a teammate instead. To try it, put `{"env":{"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS":"1"}}` in `~/.claude/settings.overrides.json`, then run `~/claudzilla/install.sh`. See Claude Code's [agent teams](https://code.claude.com/docs/en/agent-teams) page.
- **Prompt suggestions and away recap:** claudzilla turns off these two Claude Code features. Each sends a hidden request that re-reads the whole conversation: the dim suggested next prompt after each reply, and the one-line recap when you come back. Suggestions from claudzilla's own parts, such as ballot's pick, still show, and `/recap` still writes a recap on demand.
- **Getting them back:** to get the suggestion back, set the `suggestion` row in the Settings pane's BALLOT section to `both` or `claude`.
- **The recap:** put `{"awaySummaryEnabled":true}` in `~/.claude/settings.overrides.json`, then run `~/claudzilla/install.sh`. A `/config` toggle you make by hand is reset on the next update.

## Get help

### Fix common problems
<!-- topic: stuck -->

Find the problem you see, then follow its steps.

#### The guard blocked a command

The block message tells Claude what to do instead, such as create a branch before it commits, and Claude usually does that next. *Git and safety* (`/claudzilla guard`) lists each block. If you need the blocked command, run it yourself: type `!` and the command at the prompt, such as `! git push`. To change a rule for good, see *Customize claudzilla* (`/claudzilla customize`).

#### "Done" got sent back

Claude said "done", "fixed" or "passing" with no check after its last edit, so the guard sent the reply back. Wait: Claude runs a check, such as the tests, and reports the output. If the reply made no such claim, Claude answers `no claim`, and you can ignore it.

#### An update failed

The notice reads `claudzilla: auto-update to <version> failed - ask Claude to debug it`, with the path of the log. Ask Claude to debug the claudzilla update: it gets the log path and the command to try again. A notice that says `update <version> skipped (local changes)` means the release changes files next to ones you edited in the clone at `~/claudzilla`, and `(local commits)` means the clone has commits of its own. Ask Claude to update: it brings your changes onto the release; see *Customize claudzilla* (`/claudzilla customize`).

#### Boxes instead of symbols

The status line and margin draw their symbols with the MesloLGS NF font. The installer adds the font, but your terminal keeps its own font, such as SF Mono in macOS Terminal, until you change it. Set MesloLGS NF as your terminal font. If it is not installed, run `CLAUDZILLA_FONT=yes ~/claudzilla/install.sh` first. To use basic symbols in both instead, run `CLAUDZILLA_FONT=no ~/claudzilla/install.sh`.

#### A plugin misbehaves

Run `/plugin`, press **Tab** to reach the Installed tab, select the plugin and press **Space** to turn it off. The installer turns the plugins it installed back on when it runs again, such as on an auto-update. To keep one off, remove its part in a terminal, such as `~/claudzilla/install.sh --remove ballot`.

#### Claude keeps missing

After two failed corrections, run `/clear` and write a better first prompt with what you learned. If you installed the margin, check its ASK line to see how Claude read your request. See *Talk to Claude* (`/claudzilla talk`).

For problems with Claude Code itself, run `/doctor`, or see Claude Code's [troubleshooting](https://code.claude.com/docs/en/troubleshooting) page.

### Check the install
<!-- topic: doctor -->

`/claudzilla doctor` checks that every claudzilla part runs the version your clone is on, and prints one line per problem with the command that fixes it. It only reads, so it is free and safe to run at any time.

It checks:

- **Plugins:** each claudzilla plugin in the plugin cache matches the clone. A cache can stay old when an update ran but the plugins did not, so the status line shows a new version while a plugin still runs the old one.
- **Restart:** a plugin changed after this session started, so the session still runs the old code.
- **Links, plugins and settings:** the files in `~/.claude` point into the clone, the parts you picked are installed and turned on, and `settings.json` still has claudzilla's hooks and status line.
- **Tools:** `node`, `perl` and `git` are on your PATH, and `rtk` when you picked it.
- **Status line, hooks and the last update:** the status line runs and shows the version, each hook file parses, and the last auto-update did not fail.
- **Symbols:** the margin rail icons and status line symbols, printed so you can see them. Doctor cannot read your terminal's font, so this row starts with `?`. Boxes mean the font lacks them: set MesloLGS NF as your terminal font, or switch to basic symbols and restart Claude.

```text
claudzilla doctor  v1.10.0 @ cee0f89
✗ margin      cache at 6dfdb1b, clone at cee0f89
  fix: claude plugin update margin@claudzilla
✓ links       19/19
Fix all: /claudzilla doctor fix
```

`/claudzilla doctor fix`, or asking Claude to fix claudzilla, lets Claude apply the fixes. Claude lists them first and runs nothing until you say yes. When your permission mode denies a command, Claude gives you the commands to run yourself.

A row that starts with `!` has no automatic fix, and its second line says why. A restart row clears when you restart Claude. `/reload-plugins` also loads the new plugins, but the row may stay until the next session.

When a session starts and something is wrong, claudzilla shows one line, such as `claudzilla: margin out of date`. A healthy install shows nothing.

### Report a problem
<!-- topic: bugs -->

claudzilla keeps a trace of each session so a problem can be reported with facts, not memory. It stays on your machine: nothing is uploaded, except that a report sends a short search phrase to GitHub to look for an existing issue. Nothing else leaves your machine unless you say yes to filing or commenting.

When you ask Claude to debug a claudzilla problem, such as a blank margin, it reads the trace first and then offers `/claudzilla report`.

#### What is recorded

- **Where:** `~/.claude/claudzilla-trace/` (or `$CLAUDE_CONFIG_DIR/claudzilla-trace/`). The folder is readable only by you.
- **What:** which claudzilla hooks and plugins (margin, ballot, primer and the rest) ran and what they decided, plus a snapshot of your setup. The snapshot lists enabled claudzilla plugins and the names of settings, never their values. Secrets are masked before anything is written: API keys, tokens, and passwords in `curl -u`, `--user`, URLs, `Authorization: Basic`, `X-Api-Key`, `--secret-string` and `PGPASSWORD=`. Other forms, such as `mysql -pSECRET`, are not, so read a report draft before you say yes.
- **Doctor:** the report snapshot replaces local project and configuration paths in doctor results with `<path>`. Running `/claudzilla doctor` yourself still shows the paths you need for repairs.
- **How long:** files older than 7 days are removed, and the folder is kept under 500 MB. Both happen when a session starts.
- **Off switch:** put `{"rulesGuard":{"trace":false}}` in `~/.claude/claudzilla.json`. It takes effect at the next session start. Traces already written stay and are removed after 7 days. With tracing off nothing is written, and a report uses the conversation plus a snapshot built on the spot.

#### Report it

Run `/claudzilla report` and, if you like, add what happened, such as `/claudzilla report the guard blocked a safe command`. Claude then:

- asks questions if the problem is unclear, and can mark a window while you make it happen again;
- decides whether it is a bug or expected behaviour, and points to the guide topic if it is expected;
- searches for an issue that already covers it;
- drafts the whole report in `~/.cache/claudzilla/report-drafts/`. The trace part leaves out your prompt text and shows only its length. Claude files a GitHub issue (label `report`) only when you say yes to the draft; otherwise you get text to copy.
- if filing through `gh` fails, gives you a prefilled link plus a saved `.txt` file to attach. The saved `.txt` goes in `~/.claude/claudzilla-reports/` (or `$CLAUDE_CONFIG_DIR/claudzilla-reports/`); it holds the full masked report, and nothing removes it or the drafts, so delete them when you are done.

If your Claude account or `git config user.email` is not a common personal address (a Claude account with no email also counts; a malformed git email too), or the account uses an API key, an auth token, an `apiKeyHelper` in settings, Bedrock, Vertex or Foundry, GitHub is off: you get text to copy and share through your company's channel.

### Quick reference
<!-- topic: ref -->

Type a word or command at the prompt and press **Enter**. Items marked "if installed" work only with that part. Keys are in *Shortcuts* (`/claudzilla keys`).

#### Words to Claude

| type | does |
|---|---|
| `go` | accept every recommendation |
| `1B` | pick option B of Decision 1 |
| `go, but 2B` | accept the rest, change one pick |
| `stop caveman` | turn caveman off (if installed) |
| `stop ponytail` | turn ponytail off (if installed) |
| `normal mode` | turn both off |

#### claudzilla commands

| type | does |
|---|---|
| `/claudzilla [topic]` | open or close this guide, or open one section |
| `/claudzilla-guide [topic]` | open this guide, or one section; never closes it |
| `/claudzilla-worlds` | open this guide on *Worlds* |
| `/claudzilla-settings` | open or close the settings pane, if installed |
| `/claudzilla report [what happened]` | draft a problem report from the local trace |
| `/claudzilla compact` | draft a `/compact` line into the prompt box |
| `/claudzilla tour` | walk through claudzilla in six stops, one per reply |
| `/claudzilla handoff [ask]` or `/claudzilla-handoff [ask]` | start fresh with a note from this session; text after it is the new session's first ask |
| `/claudzilla cost [session-id]` | show what this session or one session cost |
| `/claudzilla doctor [fix]` | check that every part runs your clone's version; `fix` lets Claude apply the fixes once you say yes |
| `/claudzilla experimental [<id> on\|off]` | open the Settings pane on the feature's row, or on the list without an id |
| `/rule-review` | count how often each claudzilla rule slipped |
| `/margin` | open or close the margin (if installed) |
| `/margin-overview`, `-history`, `-explorer`, `-git`, `-usage`, `-notes`, `-memory` | margin: that tab |
| `/folio-quote` | quote the selected chat text into the prompt (if installed) |
| `/folio-copy` | copy the selected chat text without the rail or card borders (if installed) |
| `/caveman` | turn caveman on (if installed) |
| `/ponytail lite` | set ponytail's level: `lite`, `full`, `ultra` (if installed) |

#### Claude Code commands

| type | does |
|---|---|
| `/compact` | summarize context to free space |
| `/clear` | start a new session |
| `/rewind` | go back to an earlier prompt |
| `/context` | show what fills context |
| `/usage` | show your usage limits |
| `/help` | list Claude Code's commands |
| `!` and a command | run the command yourself |

### Update and get help
<!-- topic: more -->

#### How updates arrive

Each feature, fix or refactor pushed to claudzilla's `main` branch ships as a release once its tests pass. At most once an hour, a new session or `/clear` installs the newest release in the background. A notice appears when a session starts; if you installed the herald plugin, a toast also tells you when an update is available, installing, installed, or failed, even in a session that is already open. Restart Claude to apply an update; `/claudzilla news` lists what changed. If the release changes a part you edited in the clone, the update waits and the notice asks you to let Claude update. Auto-update is described in *What runs on its own* (`/claudzilla background`).

#### Update by hand

Run this in a terminal. It takes the latest `main`, which can be ahead of the newest release:

```bash
cd ~/claudzilla && git pull && ./install.sh
```

#### Add or remove parts

Run `~/claudzilla/install.sh --add margin` to add a part, or `--remove margin` to take it out. The [README](https://github.com/zillanest/claudzilla/blob/main/README.md#install) lists the other flags, such as `--full`, `--custom` and `--yes`. The parts are `hud` (the status line), `rtk`, `caveman`, `ponytail`, `folio`, `margin`, `ballot`, `chamberlain` (the settings pane), `herald`, `byline` and `ledger`.

#### Uninstall

Run this in a terminal:

```bash
~/claudzilla/install.sh --uninstall
```

It asks first, then removes claudzilla's links, settings entries, keys and plugins from `~/.claude`, and undoes what the install recorded, such as the node, fonts and shell lines it added. What is still there, such as rtk, copies it did not install and the clone, it lists with the commands to delete them.

#### Get help

- Run `/help` to list Claude Code's commands, or `/doctor` to check your Claude Code setup.
- Report a claudzilla problem or ask a question in [claudzilla's GitHub issues](https://github.com/zillanest/claudzilla/issues).
- Read every claudzilla setting in [CONFIGURATION.md](https://github.com/zillanest/claudzilla/blob/main/CONFIGURATION.md).
- Read each plugin's README: [margin](https://github.com/zillanest/claudzilla/blob/main/plugins/margin/README.md), [ballot](https://github.com/zillanest/claudzilla/blob/main/plugins/ballot/README.md), [chamberlain](https://github.com/zillanest/claudzilla/blob/main/plugins/chamberlain/README.md), [folio](https://github.com/zillanest/claudzilla/blob/main/plugins/folio/README.md), [byline](https://github.com/zillanest/claudzilla/blob/main/plugins/byline/README.md), [primer](https://github.com/zillanest/claudzilla/blob/main/plugins/primer/README.md), [herald](https://github.com/zillanest/claudzilla/blob/main/plugins/herald/README.md), [ledger](https://github.com/zillanest/claudzilla/blob/main/plugins/ledger/README.md).
- Learn Claude Code itself in [Claude Code's docs](https://code.claude.com/docs/en/overview).
- claudzilla is built on [caveman](https://github.com/JuliusBrussee/caveman), [ponytail](https://github.com/DietrichGebert/ponytail), [superpowers](https://github.com/obra/superpowers) and [rtk](https://github.com/rtk-ai/rtk).

### What's new
<!-- topic: news -->

Headline features of recent versions. Restart Claude after an update to use them.

#### v1.13.0

- **Fold a reply:** in the fullscreen terminal, press a reply's heading to fold that section, or press Fold on a turn's last line to fold the whole turn (`/claudzilla replies`).
- **Older turns fold by themselves:** when a turn ends, turns before the newest 2 fold once they are off screen. A folded turn keeps your prompt and its short answer, and a short turn stays open. Set the number with `folio.foldAfterTurns`; `0` turns it off (`/claudzilla replies`).
- **Jump to a table row:** press a ref such as `Fix 2` or `1B` in a reply, and the chat scrolls to that row and lights it. A ref to an earlier reply's table opens the row in a card (`/claudzilla replies`).
- **Quiet tool rows:** finished tool calls fold into one faint line, such as `◼ Used 5 tools`. Click it for the list. Set `folio.toolRows` to `detailed` to get the counts per kind back (`/claudzilla replies`).
- **Replies stream in their finished layout:** lines and spacing show while Claude writes, so the reply no longer jumps when it ends (`/claudzilla replies`).
- **Quote and copy:** select chat text, then press alt+q to quote it into your prompt or alt+c to copy it without the rail and card borders (`/claudzilla keys`).
- **Notes:** a `.md` note draws as Markdown, and the red `trash` button lists deleted notes so you can read and restore them (`/claudzilla margin`).
- **Merge hold:** the guard holds `gh pr merge` until every check on the pull request passed or was skipped (`/claudzilla guard`).
- **Baton on by default:** when a long session passes the `compactNudge` threshold, Claude offers to continue the job in a fresh session after `/claudzilla handoff`, and ballot suggests the command. Run `/claudzilla experimental baton off` to go back (`/claudzilla labs`).
- **Stylus:** a new experiment, off by default; run `/claudzilla experimental stylus on`. Claude keeps short-term notes for the current task, and later sessions in the project see them (`/claudzilla labs`).
- **Vigil sees more:** with Vigil on, Claude is also warned about pull requests, tickets and cloud writes, and the warning names the session that made the change when it can tell (`/claudzilla labs`).
- **First-session tour:** a one-time toast points at `/claudzilla tour`, which walks through claudzilla in six stops.

#### v1.12.0

- **Notes tab:** keep your own notes beside the chat. They save as you type, every session and worktree of the project shares them, and a deleted note waits 30 days in the trash (alt+n, `/claudzilla margin`).
- **Memory tab:** read what Claude remembers about this project as cards you can search, sort and group by type (alt+m, `/claudzilla margin`).
- **Diff cards and tables:** a change shows as Before and After cards with the changed words shaded, and a table draws with a bold header and faint lines. Hover either one to copy it (`/claudzilla replies`).
- **Copy a reply:** in the fullscreen terminal, hover a turn's last line and click Copy to take its reply as Markdown (`/claudzilla replies`).
- **Start card:** a new chat opens with claudzilla's own card, which shows the last thing you asked in that folder and when (`/claudzilla plugins`).
- **Vigil:** a new experiment, off by default; run `/claudzilla experimental vigil on`. Claude is warned when git state or a memory file changed since it last looked. A git write, or a shell write to a memory file, is held until Claude looks again (`/claudzilla labs`).
- **Bursar near the limit:** with Bursar on, Claude is warned once when a usage window is nearly spent, so it finishes its step and leaves the work ready to resume. The `Usage:` line also counts what your other sessions spend (`/claudzilla labs`).
- **Stricter guard:** a commit or push that skips git's checks with `--no-verify` now waits for your Yes, and commit or PR text that breaks the writing rules gets a reminder (`/claudzilla guard`).

#### v1.11.0

- **Usage tab:** the margin's fifth tab shows what fills the context window, and what this session, today, this week or this month cost at API list prices, split by cause: agents, chat, cache re-reads and compaction (alt+u, `/claudzilla margin`).
- **Bursar:** a new experiment, off by default; run `/claudzilla experimental bursar on`. Claude estimates a job's cost and time before it starts, and asks first when the job is costly or would not fit in what is left of your limits. Each prompt carries a `Usage:` line with your 5-hour and weekly use and the dollars left, and the Overview tab shows the estimate as cost and time meters (`/claudzilla labs`).
- **Settings pane:** chamberlain lists every claudzilla setting with all its choices beside the chat, and a click saves one. Open it with alt+s, the Settings button in the margin rail, or `/claudzilla-settings` (`/claudzilla plugins`).
- **Session names:** herald names each session after its first task, such as `claudzilla-debug-flaky-test`, and names it again after `/clear`. A handoff keeps the name and adds a number (`/claudzilla plugins`).
- **Reply rail:** in the fullscreen terminal, folio's rail runs beside the whole reply, so a turn reads as one line from your prompt to its last row. A prompt card of 13 or more lines, such as a handoff note, folds until you click it (`/claudzilla replies`).
- **taster:** a lean haiku scout checks a change live in a terminal app, a Claude Code plugin or the status line, a web page or an HTTP API, and starts on about 11K tokens instead of 30K (`/claudzilla bestiary`).
- **Theme renamed:** claudzilla's theme is now `custom:claudzilla`. If you set `custom:mine` in `settings.overrides.json`, change it to `custom:claudzilla`. A theme file you put in the old linked `themes` folder stays in the clone; move it to `~/.claude/themes`.
- **Chancery on by default:** Claude designs features with the `blueprint` skill instead of `brainstorming`. It asks fewer questions, gives each pick a reason, and keeps each job's papers in one folder (`/claudzilla skills`).

## Worlds

### Lore
<!-- topic: lore -->

Long ago, which in claudzilla time means a few releases back, Claude was a plain helper in a terminal. Then some grew big and wild: claudzilla, Claude plus "zilla", the old word for a beast too large to ignore.

Wild claudzilla need taming, and only one tamer knows how: [HT0710](https://github.com/HT0710). The rulebook and the guard are the reins, and `go` is the word every claudzilla waits for.

No two claudzilla are alike. When one comes to live in your `~/.claude`, it is yours to raise. It waits for your `go`, wears your colours (`/claudzilla customize`), and picks up your ways as you train it.

Some say yours will one day learn your world, with your names and your stories.

On its back, creatures soon moved in. They live in three places:

- **The print shop:** folio, margin, ledger, byline and primer set the type, keep the records and mind this guide.
- **The court:** herald brings the news, ballot counts your vote, steward decides who goes where, and chancery drafts and files every job.
- **The road:** atlas scouts the code and comes back with a map, and baton runs a long job on to a fresh session.

Each release is a chapter in the story, and the *Chronicle* tells them all (`/claudzilla chronicle`).

Rare beasts roam here too. When steward sends out a subagent, about one in ten gets a name that nods to a famous figure, such as `sisyphus-the-retrier` for a retry. Spot one while Claude works, and you have seen something few have.

New creatures arrive with each release. Each one takes a name from the print shop or the court, and its entry goes in the *Bestiary* (`/claudzilla bestiary`).

### Bestiary
<!-- topic: bestiary -->

Every part of claudzilla is a creature with a name. Most come from the print shop, such as folio and ledger, and a few are old court roles, such as herald and steward. Here is who lives where.

#### Familiars (plugins)

- **ballot:** a court clerk who waits by the prompt. After a reply with a Decision, it holds out a card of numbered options. Press a key, and it carries your vote back to Claude.
  - **Habit:** it numbers every option on its card, and the recommended one glows blue. Type a digit into an empty prompt, wait a breath, and that row is picked.
  - **Quirk:** it speaks in your voice, so "show you the diff" leaves its paws as "show me the diff".
  - **First seen:** v1.0, then called picks.
- **byline:** a quiet scribe who sits at the end of every commit and PR. It scrubs Claude's session links and the "Generated with Claude Code" line before anyone reads them.
  - **Habit:** it hunts `Claude-Session:` lines and `claude.ai/code/session_…` links in the trailer Claude writes, and eats them before they reach a commit or PR.
  - **First seen:** v1.0, then called attribution.
- **chamberlain:** the court officer who keeps the household's arrangements. Ring for it with alt+s or the Settings button in the margin rail, and it lays out every claudzilla setting beside the chat, each with all its choices.
  - **Habit:** it saves one value per click or key press, and only to a file your project never commits.
  - **Quirk:** it leaves lists, such as the guard's word lists, to you as file edits.
  - **First seen:** v1.11.
- **folio:** a typesetter who lives in the chat. Before every reply it measures the page and sets the frame to fit, so not one line wraps, and it turns file paths into doors to the margin.
  - **Habit:** it draws every code block as a card with Copy, and a shell block also gets Run. The first click arms Run, the second runs it, and the output streams into the card.
  - **Habit:** in the fullscreen layout, finished tool calls fold into rows such as `◼ Ran (1 command)`, strung along a `│` rail.
  - **Habit:** it lays a change out as two cards, Before and After, and greets each new chat with a card that recalls the last thing you asked in that folder.
  - **First seen:** v1.0, then called response-dividers.
- **herald:** a messenger who rides through the toasts. It cries the news: an update on its way, usage limits passing 50, 75 and 90%, and the moment to compact.
  - **Habit:** every 15 minutes it rides out to check for a new release, so a session left open still hears the news.
  - **Habit:** on a long chat with an hour-long prompt cache, when you step away and the cache is about to go cold, it puts `/claudzilla compact` in the empty prompt.
  - **Habit:** once the cache has gone cold, it offers `/claudzilla handoff` instead, with the next step from the last reply in its saddlebag.
  - **Habit:** after a session's first task, it names the session after it, such as `claudzilla-debug-flaky-test`.
  - **First seen:** v1.0, then called update-toast.
- **ledger:** a record keeper who watches every live session. When another one touched a file in the last 30 minutes, it stops Claude's first edit there and sends word to that session.
  - **Habit:** it guards the Edit, Write and NotebookEdit tools. It cannot see files changed by shell commands, such as `sed -i`.
  - **Memory:** it forgets a session's entries when that session ends, and any entry after 30 minutes.
  - **First seen:** v1.6.
- **margin:** a chronicler who lives in the side pane. It writes down Claude's plan and your prompts, and keeps a file view and git close at hand.
  - **Lair:** it keeps seven tabs on a narrow rail down its edge: Usage, Overview, History, Explorer, Git, Notes and Memory.
  - **Habit:** click a prompt in History, and the chat scrolls to it. `⟲ rewind` opens the `/rewind` picker.
  - **Habit:** it pins your notes and Claude's memories up as cards. You write the first kind, and you can only read the second.
  - **First seen:** v1.0, then called panel.
- **primer:** the keeper of this guide, who lives in the Primer tab beside the margin. Call it with `/claudzilla [topic]`, and it opens one page at a time.
  - **Habit:** `/claudzilla` with no topic opens or closes its pane, and alt+i calls it too, unless you gave that key another job.
  - **Habit:** it also runs `/claudzilla report`, `/claudzilla compact`, `/claudzilla handoff` and `/claudzilla cost`, and it leads newcomers round with `/claudzilla tour`.
  - **First seen:** v1.4, then called guide.

#### Scouts (agents)

- **atlas:** a read-only scout on haiku who roams the code. Ask where X is defined, and it comes back with a `file:line` map. It never tells you how to fix what it finds.
  - **Habit:** it travels light. It skips `CLAUDE.md`, carries only Read, Grep, Glob and read-only Bash, and sends its searches out side by side.
  - **First seen:** v1.9.
- **notary:** a read-only haiku scout who checks one task against its spec. Give it the brief, the diff, the controller rulings and the global constraints, and it ties every requirement to a line without judging code style.
  - **Habit:** it travels light, skips `CLAUDE.md`, and replies only with a status table (`MET`, `PARTIAL`, `MISSING` or `CANNOT-VERIFY`) plus `Important:` lines for gaps.
  - **First seen:** v1.14.
- **taster:** a haiku scout who tries a change where you would see it. It starts the terminal app, the plugin and status line, the web page or the HTTP call in a throwaway place, and comes back with pass or fail for each item and a screen capture. It never edits your files.
  - **Habit:** it travels light too. It skips `CLAUDE.md` and carries only the `run` skill, so it starts on about 11K tokens, where a `general-purpose` agent starts on about 30K.
  - **First seen:** v1.11.

#### Wild ones (experiments)

- **baton:** awake by default from v1.13. It waits near the end of long sessions, and when the work grows heavy, it offers to hand the job to a fresh session, the way a runner passes a baton.
  - **Habit:** its offer comes as a Decision row or a **Next:** line holding `/claudzilla handoff`, and ballot holds the command out as a dim suggestion.
  - **Taming:** it still counts as a wild one, so `/claudzilla experimental baton off` puts it back to sleep.
  - **First seen:** v1.10.
- **bursar:** asleep by default. Awake, it guards the purse: before a costly job, Claude estimates the cost, gives a notice, or asks you first when the job is very costly.
  - **Habit:** it gives each prompt a `Usage:` line and hands every subagent the same cost rule at its start.
  - **Habit:** when a usage window is nearly spent, it taps Claude once, so the work stops at a clean step.
  - **Taming:** `/claudzilla experimental bursar on` wakes it.
  - **First seen:** v1.11.
- **steward:** a court officer who stands behind every task. It decides which parts to send off to subagents, and on which model. Tamed in v1.9, it now runs by default.
  - **Habit:** the third inline search in a turn with no subagent call is refused, so a long lookup goes to a scout such as atlas.
  - **Taming:** it still counts as a wild one, so `/claudzilla experimental steward off` puts it back to sleep.
  - **First seen:** v1.8, then called agent routing.
- **stylus:** asleep by default. A scribe's pen with a point for writing and a flat end for wiping. Awake, Claude keeps short-term notes for the task in `.claude/notes/`, rewrites them as facts change and, when the task ends, wipes them into the trash.
  - **Taming:** `/claudzilla experimental stylus on` wakes it.
  - **First seen:** v1.13.
- **vigil:** asleep by default. Awake, it keeps the night watch: it warns Claude when git state, a memory file, a pull request or a ticket may have changed since it last looked, and holds a git, memory, pull request, ticket or cloud write until Claude checks again.
  - **Habit:** when it can tell which session made the change, it names it.
  - **Taming:** `/claudzilla experimental vigil on` wakes it.
  - **First seen:** v1.12.

#### Summons (skills)

- **chancery:** the court's keeper of papers. Summoned whenever a job needs designing or planning, it keeps one folder for every job.
  - **Habit:** `blueprint` asks what you want, writes the spec, and waits for your go; `workplan` turns that spec into a checkable plan.
  - **Lair:** `docs/chancery/`, one folder per job.
  - **First seen:** v1.10.

For each creature's full entry, and the rules for naming a new one, see [BESTIARY.md](https://github.com/zillanest/claudzilla/blob/main/BESTIARY.md).

### Chronicle
<!-- topic: chronicle -->

Every release leaves a chapter in claudzilla's story. Each one is told as it happened: a problem met in the wild, the choice the tamer made, and the paths left untaken. The oldest comes first.

#### v1.0, The First Howl

The first claudzilla stepped out of the terminal with five creatures on its back, and two of them led the way.

One, then called update-toast and now herald, cried the news. The other, then called picks and now ballot, held out a card of choices.

The beast needed reins. Rules read once at session start slipped away mid-session, so the tamer made the rules-guard: a hook that stops a bad move, or reminds Claude of the rule, as it happens.

Each rule got its own strength, `deny`, `remind` or `off`, set in layered `claudzilla.json` files instead of being carved in stone.

A public default of `dontAsk` would have let the beast quietly refuse tool calls for anyone who started a plain `claude`. The tamer turned it down, so claudzilla asks first.

Settings brought a quieter trouble. Claude Code rewrote `settings.json` with its keys in a new order, and the old merge, which compared raw JSON, laid every hook down twice. Now a three-way merge remembers what it last laid down.

The rules for pull requests loaded into every session, though they matter only when a PR opens. They moved into a `pr` skill that wakes only when Claude opens or edits one.

#### v1.1, One Look Decides

The card learned to hold back. A card with a lone `go` row asked for a press that meant nothing, because the dim suggestion already said it.

Now the card shows only for a real choice, with two or more options.

A pressed answer once went straight to Claude through `$.prompt.submit`. That path skipped the prompt box's own submit, so the old dim suggestion came back to haunt the next reply.

The card now fills the box, and your Enter sends it.

#### v1.2, Two Heads, One Go

With a Picks line, the suggestion used to drop what `go` starts, so history read "1A, 2A" and nothing more. Now it reads like `1A, 2A, then X`: two heads, one `go`.

The `go: ` prefix fell away, because it repeated in history and Tab on the suggestion already saves the typing. Replies that end with `say "push" and I'll X` now get a suggestion too.

#### v1.3, Called by Name

The panel, now margin, began opening on the Overview, where Claude reports its own plan. Getting Claude to answer that call took three tries.

First the rule sat in a mod's `prompt.compose`, which the guard skips, so the Overview showed only topics. The rule moved into the tool's own text.

In long chats it still faded, with 4 reports in 21 turns, so a one-line reminder now rides along with every prompt.

A background agent set another trap. Its call ended Claude's turn, and the panel marked every step done while the agent still worked. Now steps stay open until the agent comes back.

The release bell changed twice in one season. Eight tags in about a day felt like noise, so releases moved to a weekly Monday bell.

Then fixes sat waiting up to a week, and the weekly bell was turned down: now every push to `main` that changes code, such as a fix or a feature, releases.

Updates stopped chasing the tip of `main`, which brought every merge to users within a day. claudzilla now follows the newest `v*` tag. Shallow clones carried no tags at all, so the first background fetch now digs them up.

The stop nudge asked for the verify skill after every claim of done. A 14-day replay counted 546 nudges, and the skill caught 0 real bugs in 355 calls.

Now the nudge speaks only when a work file changed and no command ran after it.

#### v1.4, Mother of Parts

claudzilla learned to bring its parts out one by one. Full brings them all, and Custom lets you pick.

A third mode named "auto" was turned down, because the word already belonged to `autoUpdate` and to Claude Code's own auto mode.

The keeper of this guide, then called guide and now primer, got a den of its own instead of crowding into the panel, now margin, whose code had already grown to 73.6K.

It is always there, because someone who turned parts off needs help most.

Bug reports used to arrive as words alone. Now every part leaves tracks in a local trace, and `/claudzilla report` turns them into a report.

Sending the tracks off on their own through Sentry was chosen, then deferred, because company networks may block it.

A report must not carry work secrets out of a company. With a company sign-in, the report comes back as copyable text, and nothing is filed for you.

Leaving got kinder too. claudzilla keeps a record of what it brought, and when it goes, it takes only those things, never yours.

#### v1.5, Doors in the Margin

File names in replies turned into doors. The creature then called response-dividers, now folio, cut them.

One click on a file Claude names opens it in the panel's new File tab, beside the chat, with the line marked. The panel is now margin.

A fourth tab broke the bar. At 40 columns, four labels in one bar left too few columns each, so the tabs split into two bars by scope.

Picks, now ballot, spoke in Claude's voice, sending lines like "show you the result" as if you had said them. Now its answers speak in yours.

The compact reminder was a whole drafted section, and it showed on too many replies. It shrank to one line at the end of a reply that finishes a task.

#### v1.6, Cards on the Table

Code blocks became cards with a Run button. Filling `! cmd` into the prompt was turned down, because a mod cannot switch the prompt to shell mode, so every run cost a Claude turn.

Now the first click arms Run, and the second runs the block.

The cards stream output as it comes, a run can be stopped, and the buttons sit beside the block they act on.

Then came the naming. Every creature took one distinct word from the print shop or the court: picks became ballot, attribution became byline, response-dividers became folio, update-toast became herald, panel became margin, and guide became primer.

A new creature arrived to keep the peace. Two sessions sharing one clone could edit the same file unaware, so ledger pauses the first such edit and sends word to the other session.

The guard used to flatly deny a force push or a discard, and you had to retype the command after `!`. Now it asks, and lists what you would lose, so you can say yes in place.

One idea was left in the wild. A note for repeated identical Bash failures was dropped, because 30 days of transcripts, with 15,628 Bash calls, held no three identical failures in a row. Its name, `ditto`, waits for it.

#### v1.7, Many Branches

The margin grew a Git tab. Its top rows show the branch and the fetch, rebase and PR state at a glance, with detail one hover or press away.

CHANGES and COMMITS lists followed, and then a list of worktrees.

One hung worktree once froze the whole tab, and a failed status read as a clean tree. Now each worktree gets 5 seconds to answer, and one that fails or stays silent shows `? changed`.

Big edits filled the chat with their full diffs. folio began folding each edit into one row with a file tree.

ballot met a riddle. A reply recommended "A + B", but the card picks one row, so B dropped out. A combination now gets its own option row.

#### v1.8, The Herald's Horn

herald learned to blow its horn in open sessions. The update check ran only when a session started, so sessions left open never heard of a new release.

Now herald checks every 15 minutes, and every open session hears the news.

Rules could not be switched off, so new behaviour could not be tried without changing every user's sessions. Experiments arrived as `experimental.<id>` keys, all off by default.

The first wild one was agent routing, now steward. Its rule text alone was missed in practice, so a hook came along: the third inline search in a turn with no Agent call is stopped.

Plans written on Opus cost $5.45 to $9.35 each.

With agent routing on, which in v1.8 was off by default, haiku writes the plan, Opus reviews it, and sonnet re-checks the fixes. In a one-spec trial, all of that cost $4.07 against $8.76.

Tool calls each drew their own row, and read and search groups never folded. folio now folds every tool group onto a section rail. Changing the engine's own grouping was turned down, because no API allows it.

#### v1.9, The Steward Wakes

Steward woke. Agent routing took the name steward and now runs by default for everyone, though it is still marked experimental. Only an explicit `false` puts it back to sleep.

Reviews found a cheaper watchman. On 4 past reviews with 11 known bugs, haiku with a second pass caught 9.5 of 11 for $0.21, where sonnet caught 6 for $0.87. Per-task reviews moved to haiku.

The margin's two tab bars became one side rail. A setting to choose bars or rail was turned down, because it meant two layouts to draw and test, and nobody asked for it.

Every subagent now gets a name, and margin and folio show it. A hook that refuses unnamed calls was turned down, because each refusal costs one more main-chat call, about $0.05.

Instead, a hook fills in a name when Claude forgets.

#### v1.10, Ink on Every Paw

The print shop on claudzilla's back went quiet after steward woke. Then the tamer climbed down the ladder with one request.

"Finish the Explorer," the tamer said. "I want to read the work and mark it in one place."

folio spoke first, because folio always did. "Before we mark anything, look at the chat. I can't tell where one of your turns begins."

So folio set the season's first ink on the tamer's own words. Each prompt became a card on the right, the way a letter stands apart from its answer.

Its corner tied into folio's rail: one thread from the question to the work it started.

The diff boxes were harder. Every edit Claude made opened a box of changed lines in the middle of the chat, torn out of the file it came from, like scraps nailed to a wall.

"I'll build a rail beside the chat," folio said. "A row for each diff. One press, and it opens."

margin said nothing, which was its way of saying wait and see.

folio built the rail and tried it. A press closed the right diff 15 times in 15. Then folio scrolled right after a press, and the whole chat went blank. Out of 5 tries, the page vanished twice.

"A page that goes blank under the tamer's eyes," margin said at last, "is worse than a page full of scraps."

folio tore the rail down. "Then where do the diffs go?"

"Home," said margin. "To the file they came from."

Now a click on an edited file opens the Explorer at the edit, and the new lines flash there once, like fresh ink catching the light.

margin had been learning git's marks all along: a letter on each changed file, a mark on each changed line, and removed lines drawn faint, so no one mistakes them for live code.

A second diff view had been planned. margin never built it, because it would show the same lines twice. For `.md` scrolls, it borrowed the Markdown skill it already used for pull requests in the Git tab.

By midseason, all this ink made the page heavy. A long chat dragged under the wheel.

Every reply row worked out its file links again on each redraw, and margin redrew everything about 18 times in a single turn of the wheel.

folio learned to remember. Each row now keeps its links, and redraws in 0.16 ms instead of 22.9 ms.

margin learned the harder lesson, which was to keep still. It draws in full only once the wheel stops, and its scroll work fell from 20.2 s to 3.7 s. The page was light again.

Out on the beast's back, herald had troubles of its own. The tamer kept several sessions open, each on its own branch, and could watch only one.

Behind the others, a session would finish its turn or stop at a permission, and wait with nobody to hear it.

"Let me ride to each one and knock," herald said. "A message, straight into the session."

The tamer shook their head. "A knock wakes an idle session, and a woken session starts a turn I pay for."

So herald cries into a shared scroll that every open session reads on its own, and it never knocks on a door. When one session finishes or waits, the others hear its name, its branch and the reason.

A board pinned under every prompt was turned down too, because a board for two sessions becomes a wall for ten.

Even the status line learned to count coin. For a claudzilla ridden with an API key, its empty meters now show what was spent, read from the bill on OpenRouter, where the estimate once ran 51% high.

The strangest trouble came quietly. The status line said v1.9 while margin still ran v1.8, and nothing on the beast's back was built to notice.

So the doctor came. It walks the whole beast without a single model call and speaks at session start only when something is wrong. Its cure, `doctor fix`, waits for the tamer's yes.

Two wild ones were caught that season, and both sleep until woken. chancery keeps each job's papers in one folder.

baton came because long sessions so rarely let go. In v1.9, only 1 of 24 sessions past 250k tokens offered to pass its work on.

"What will I lose?" the tamer asked baton the first time. baton told them. It always does, before the tamer says go.

Then came the gate, where every chapter is read once more before it is bound.

folio's rail would not hold. The thread from a prompt card to its tool rows kept snapping.

A cancelled prompt broke it. A prompt that arrived with a background task's news broke it again, and left a card with a broken corner where a clean one should be.

Each snap was found, tested and tied back. herald's scroll of cries was locked, so only the tamer's own account can read it.

The guide's pictures were checked against the code they draw, because the last gate had missed 8 stale ones.

When the last thread held, the tamer walked through the shop one more time. There was ink on folio's paws from the cards and ink on margin's from the marks. Even herald's were grey from the scroll of cries.

"Good," said the tamer, and the chapter was bound.

Rumours already ride ahead of the next one: a room for settings, and a tab that counts what each session spends.

#### v1.11, The Measure of the Beast

The tamer had ridden a whole season without knowing what it cost. So the first request of the new season was plain.

"Show me what I spend," the tamer said. "And show me what is left."

margin opened a fifth door in its rail and called it Usage. Behind it sat a grid of what fills the context, a list of where the coin went, and menus that open when the pointer rests on them. It sorts every reply by its cause: agents, chat, cache re-reads and compaction.

Seeing the bill was not enough. Claude had to feel it too. Each prompt now carries one short Usage line with the dollars that buy one percent of the 5-hour and weekly wells. A job that cannot fit in what remains must ask first, even a small one. Four direct Opus calls asked at 95% of the 5-hour well and went on at 30%.

The cost rule then got a house of its own. Subagents never read the main chat's rules, so a spawned job could spend freely and say nothing. The tamer moved the rule and the Usage line into an experiment called bursar, which also speaks to every subagent as it wakes.

bursar learned to guess, and then to be checked. Claude states an estimate before a long job, and margin draws a cost meter and a time meter beside it. The guesses ran long: 506 turns finished at a median 0.44 of their time estimate, so the tamer halved them. Dollar guesses crowded just under the notice level, so a guess within 10% under a level began to count as over it. Halving then left long jobs under the 10 minute ask level. In a replay of 40 past turns, anchoring on the job type caught 5 more of 20 long jobs than halving did, and lost none. The tamer took the job types.

"Where do I turn all this on?" the tamer asked next.

The court sent its officer at last. chamberlain keeps a pane opened by `/claudzilla-settings`, with a button on the rail and a key on alt+s. It lists every setting with its choices, and it saves one key per edit, never to a file your project commits. Each experiment shows its default and a stage word, new, trial or proven, so a tamer sees how well tested a thing is before trusting it.

Until then, a setting meant editing JSON by hand, with the key, the file and the choices to remember. That was the trouble the pane was built to end.

herald found a better name for sessions. The old nickname told nothing, so sessions now get a task title such as `claudzilla-debug-flaky-test`. The nickname stays one setting away, and `off` stops the naming. herald waits until a session's background agents finish, and names it again after `/clear` or a handoff.

folio's thread grew, as the rumours said. The rail now runs beside the whole reply, so a turn reads as one line from the question to the last row. Long prompt cards, such as a handoff note, fold away in fullscreen, and the text sent to the model stays the same. Agent rows open the agent's own view.

Out on the road, one new habit grew in the guard. In zsh, an unquoted glob in `grep --include=*.ts` stops with "no matches found" before grep runs. At least 40 searches hit it in 19 days, so the quoteGlob rule now refuses it and shows the quoted flag. And a new scout, taster, joined atlas. It checks live changes in its own tmux server. In a replay of 4 past checks it matched the old results 6 times in 6, for about $0.02 a check against $0.16.

Subagents had been quietly breaking the guard. Their tool calls reached it under the main chat's session id, and could erase a skill the chat had just recorded, so a verified push was denied. Now each subagent keeps its own record, so its own checks clear its own push.

Two old names changed as well. The pane called Guide became Primer, because it was the only pane not named after its plugin. The beast's colours took their own name, so the theme is now `custom:claudzilla`.

Last came chancery, asleep since v1.10. A trace of 22 blueprint sessions and 48 brainstorming sessions settled it. blueprint reached a plan in 3 turns against 7, with fewer questions. The tamer woke chancery for everyone.

Then the gate came, as it always does. Small fixes filled the last days: the status line learned to draw without `Digest::SHA`, and chamberlain learned to keep `allowMain` in the one repo it was meant for.

Rumours already ride ahead of the next chapters: a notebook that holds the tamer's notes between sessions, replies so long they need a map, and a ride where one session speaks to another on a different machine. Some of these tracks may lead nowhere.

#### v1.12, Ravens at Dusk

Two ravens came at dusk and would not leave the rail. One carried the tamer's words. The other carried the beast's.

An old tale from the north tells of a pair like them, named Thought and Memory. Each morning they flew out over the world, and each evening they came home and told what they had seen.

The tamer had need of such birds. When a session ends, its context goes, and whatever nobody wrote down goes with it.

"Where do I put a thought I am not ready to say to Claude?" the tamer asked.

margin built the first raven a perch and called it Notes. A note saves itself one second after the typing stops. Every session of a project shares the same notes, so a line written in one shows up in the others.

"Shall I dress them in Markdown?" margin asked.

The tamer turned that down, because a note is plain text and reads fine as typed. Later the notes gave up the `.md` ending too. It tempted Claude to write headings and tables, and those showed as raw marks.

One note became many, so they turned into cards with a search row over them. Then came the question every keeper of papers meets: what becomes of a note thrown away by mistake?

"It waits 30 days in the trash," said margin. "Then I forget it for you."

The second raven was shyer. Claude had long kept memories of each project, in a folder far from the project itself. Now a tab shows them as cards, and a click opens one. The tamer may read them there, but not change them.

But a raven can bring home old news.

A search through past sessions turned up 125 turns where Claude held a fact gone stale. Another session had changed some of them, and Claude's own paw had changed others.

So vigil came to stand the night watch. It compares what Claude read with what is true now, and speaks when the two part ways. If Claude reaches for a git write on an old view, vigil holds its paw until it looks again.

"Will you watch over every claudzilla?" the tamer asked.

"Only the ones that wake me," said vigil. It sleeps by default, as new wild ones do.

While the ravens settled in, folio was busy at the press. A change used to arrive as plain code. Now it comes as two cards, Before and After, with only the changed words shaded. Tables lost their boxes and kept a bold header and faint lines.

Then folio looked at the first thing a tamer sees. Claude Code's opening block named the model and the folder, which the status line already shows, and said nothing of where the work had stopped. folio's own card keeps the logo and adds the last thing you asked there.

bursar learned that a purse can run dry in the middle of a job. Now it taps Claude once as a usage window runs low, so the step is finished and the work can be picked up later. It also counts the other sessions that drink from the same well.

Its guesses found a memory of their own. Each time guess is now matched with how long past turns with the same guess really took.

herald changed what it carries. When a cache went cold, it used to offer a handoff with an empty saddlebag. Now the next step from the last reply rides along, so the fresh session knows where the road goes.

The guard closed a small door. With `--no-verify`, Claude could slip a commit past a failing check, and nothing stopped it. Now that command waits for the tamer's yes.

Not every idea earned a perch. A paragraph meant to keep atlas working longer was put to a test of 300 replays, with and without it, and it did not help. Smaller errands did. Briefs of 1 to 3 items came back complete 92% of the time, and briefs of 7 or more only 35%.

At dusk the ravens still come home to the rail. The beast forgets, as it always has. But now it knows where to look.

Two rumours from the last chapter still ride ahead: a map for replies too long to hold in one look, and a voice that carries from one machine to another.

#### v1.13, The Folded Map

One rumour came true, though not in the shape anyone had drawn.

The tamer had asked for a map, because some replies had grown longer than one look could hold. folio thought about it for a while. A map drawn beside a road is one more thing to read. So folio folded the road itself.

Now every heading in a reply is a crease. Press it, and its section folds away until you press again. The last line of a turn folds the whole turn the same way.

"Then I must fold every turn by hand," said the tamer, looking back over a long day.

So folio learned to fold the old ones alone. When a turn ends, all but the newest two close, and the chat reads as a list of what you asked. A turn still on the screen stays open, even an old one. The tamer tried it live and said to keep the rule.

The first folds hid too much. To find an old answer, the tamer had to open turns one by one. Now a folded turn keeps its short answer showing, and a turn of a few lines does not fold at all.

A map needs its marks as well. When a reply says `Fix 2`, press it, and the chat travels to that row and lights it in sand.

The noise along the road went next. Each finished tool call used to leave its own line. Now a whole run of them says only `◼ Used 5 tools`, and opens if you ask.

Not every fold held. One idea dimmed the whole chat except the section in view. It was built and tested, and then the tamer used it for real and found it less good than hoped. It rests on its branch.

Another was a line in the margin naming the goal behind each ask. In its last replay, only 1 goal in 5 clearly said more than the ask itself. The tamer let it go, and kept one small repair it had brought along.

Meanwhile a new creature was found scratching in wax. stylus writes down what a task must not forget, and wipes it away when the task ends. Of 57 notes it left, a later session opened 29 again. It still sleeps by default, but its scratching is worth hearing.

The ravens' perch changed too. The tamer had once turned Markdown away from Notes. Now a note that ends in `.md` is drawn in full dress, and a note thrown away by mistake can be picked out of the trash and put back.

Then came the reckoning. Six readers went through 474 sessions to ask whether each wild one had earned its keep.

baton had. Of 108 handoffs it offered, 103 were run, and it now wakes by default. vigil had not, or not yet. Of its 112 blocks, only 4 changed what Claude did next. It learned to stop fewer things and to name who moved them, and went back to sleep.

The guard found a hole in its own gate. Three pull requests had been merged with a check cancelled, because the command that watches the checks called that a success. Now a merge waits until every check has passed or was skipped.

Last, someone thought of the newcomers. A tamer's first day had always begun with a long guide and no hand to hold. Now `/claudzilla tour` walks them round in six stops.

A folded map is a small thing to carry. Open it where you are, and leave the rest closed.

One rumour still rides ahead: a voice that carries from one machine to another.
