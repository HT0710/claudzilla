# Working on claudzilla

The clone is the live config: `~/.claude` links into it, so the checked-out branch is what every session runs.

- Before any branch, commit or worktree step: read `docs/how-i-work.md` in the main clone (first line of `git worktree list`) if it exists (local, git-excluded), and check `git -C ~/claudzilla branch --show-current`; another session may be using the clone.
- Branch and worktree rules: `docs/how-i-work.md`.
- Never run `install.sh` from a worktree: it relinks `~/.claude` to that worktree.
- After switching branches in the clone, run `./install.sh` so new or removed files get linked.
- `finishing-a-development-branch` here: skip its menu, because the user's ask to finish counts as asking to push, PR and merge. Run `requesting-code-review` first if the branch had no SDD or executing-plans review, and list any parked review findings in the PR body.
- A feature PRs into `release/X.Y` and rebase-merges once CI is green; then rebase the other open features onto it. A fix for released code that hurts users now PRs into `main`. Merging it ships a patch release, so it waits for an explicit yes (`docs/how-i-work.md`).
- Plugin or status-line change: before calling it done, brief `taster` to check it live in a throwaway tmux session with `--plugin-dir`, because installed plugins run from the cache. Taster does not read this file, so the brief must say never to run `install.sh` from a worktree. Start it with `CLAUDZILLA_PROBE=1` so herald neither sends its done and wait lines to real sessions nor shows theirs. To test the incoming toast, start the receiving session without it.
- Hook or rule change: to try it from a worktree without touching `~/.claude`, install into a throwaway home: `H=$(mktemp -d); env -u WSL_DISTRO_NAME -u CLAUDE_CONFIG_DIR HOME=$H CLAUDZILLA_DIR=$PWD CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT=no bash install.sh --full </dev/null`, then pipe a hook event as JSON into `$H/.claude/hooks/<hook>.mjs` run with `HOME=$H CLAUDE_CONFIG_DIR=$H/.claude`. With an API key or token in the environment, `taster` can also start `claude` with that `HOME` and `CLAUDE_CONFIG_DIR` for a full live session. A subscription login stays in the real home, so there only the piped hook check works.
