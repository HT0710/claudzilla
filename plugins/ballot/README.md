# ballot

After a reply with one `Decision — <topic>` (or `Decision: <topic>`, or an `## Options` heading with a Recommend) table of two or more options, a card above the prompt asks the reply's question and numbers the answers:

<img src="../../.github/assets/ballot.gif" alt="The ballot card above the prompt; pressing 1 puts option A and its text in the prompt box, then Enter sends it" width="720">

*Real speed. Press 1, then Enter.*

- **One `Decision` table in the reply:** its heading is the question, and each option row is a choice; its tradeoff stays in the reply's table, just above. The recommended row is blue, and when the reply gives a `Why:`, a `Why:` line in the same blue under the rows gives the reason. A choice puts its option's id and text (`2: push + PR`) in the prompt box, so the history reads on its own; Enter sends it.
- **Nothing to choose** (a `**Picks:**` line, a `**Next:**` that says "say go" or `say <word> and I'll X`, or a one-option table; with a `Decision` table too, when its Picks or `say B and I'll X` names another option than the Recommend): no card, only the dim answer in the prompt box: `1B, 2A` with the Picks (`1B, 2A, then X` when Next says `say go and I'll X`; a bare Picks id hidden by a `Decision` table gives `<id>: <option>`), else `run X` from `say go → I run X` (or `X` from `say go and I'll X` or `say commit and I'll X`; `B: X` from `say B and I'll X`; `say W. I'll X` reads the same; a leading `when/once/after/if …,` is allowed), else `go`; a one-option table with no Picks gives its option. X stops at its first sentence or at `, or say`. A Next that asks `want me to X?` or `should I X?` suggests `X`, and `Go?` suggests `go`.
- **Your voice:** an answer put in the prompt box swaps I and you (`show you the diff` → `show me the diff`, `then you run` → `then I run`, `your branch` → `my branch`); `code`, double-quoted text and "we" stay. The card's rows read the same way.
- **Compact line:** a reply ending with a **Compact** line and no `Next:` offers its command (`/claudzilla compact`, `/claudzilla handoff` or `/clear`) as the dim suggestion.
- **Handoff Next:** with the Baton experiment on, a reply can end with **Next:** run `/claudzilla handoff <ask>` in one code span. That command, word for word, is the dim suggestion, ahead of any other answer. Text before the code span still counts, unless it holds a say offer: that offer keeps its own suggestion.
- **Last row, `go ahead, except…`:** puts `go, but ` in the prompt box for your exceptions (`go, but 2B`).
- **Which suggestion waits:** the Settings pane's BALLOT `suggestion` row, saved per machine, picks one of three values. A change applies from the next reply.
- **`ballot`:** the default. Only ballot's pick waits, and Claude Code's own suggestion stays off.
- **`both`:** ballot's pick waits when the reply gave one, else Claude Code's own suggestion does.
- **`claude`:** Claude Code's own suggestion waits while it is on. While it is off, ballot's pick fills the prompt box.
- **Plain labels:** a plain `Next:` or `Picks:` label reads the same as a bold one; an unpaired `**Next:` is no label.

A digit typed into an empty prompt, then a short pause, picks a row. The recommended row's answer (or the `go` answer, also when a Next or Picks line says more than the pick, such as `X` from `say go and I'll X`) waits dim in the empty prompt: → or Tab, then Enter, sends it. alt+k (`abovePrompt:focus`, which claudzilla's `install.sh` binds; `ctrl+x tab` by default) focuses the card on that row: arrows move, Enter puts the answer in the prompt box and returns there, Esc returns without one. The card hides while Claude works and goes once you send any prompt. Esc on that prompt, or resuming the session (`--resume`, `--continue` or `/resume`), brings the card and the dim answer back. A `/btw` side answer empties the prompt box; the dim answer comes back when it closes. When a Stop hook sends Claude back to finish with a "no claim" reply, the offer survives: the card and the dim suggestion, a handoff or Compact command included, come from the message before it.

## Install

claudzilla's `install.sh` installs it.

## Needs

Tested with Claude Code 2.1.312; mod events and methods can change between releases.

## Develop

`claude --plugin-dir plugins/ballot` loads it and writes the API types `tsconfig.json` points at; `claude plugin test plugins/ballot` runs the tests.
