#!/usr/bin/env bash
# The git side of the account guard, run by claudzilla's install.sh when the account-guard part is picked and the
# identity table (~/.config/claudzilla/git-identities) exists. Idempotent.
#   1. chain.sh as the machine-wide git hooks: ~/.config/git/hooks/_chain links to it, every githooks(5) name but
#      push-to-checkout, reference-transaction and post-index-change links to _chain (a hook file already there that
#      is not ours is left alone), and git's global core.hooksPath points at that folder. Refused when core.hooksPath
#      already points elsewhere.
#   2. credential.sh as git's first credential helper for https://github.com, ahead of the helpers already there
#      (gh's), with useHttpPath on: git then logs in to a table owner's repository as the table's account, whatever
#      account gh has active. `gh auth setup-git` rewrites the list without it: run install.sh again after that.
# Undo: bash setup.sh --undo. Idempotent; install.sh --remove account-guard and --uninstall run it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
hooks="$HOME/.config/git/hooks"
helper_key="credential.https://github.com.helper"
hook_names="applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit prepare-commit-msg commit-msg
  post-commit pre-rebase post-checkout post-merge pre-push pre-receive update proc-receive post-receive post-update
  pre-auto-gc post-rewrite sendemail-validate
  p4-changelist p4-prepare-changelist p4-post-changelist p4-pre-submit"

# Generic helpers git would use for github.com if the reset entry did not drop them. Read with no scope, outside any
# repository, because an explicit --system ignores GIT_CONFIG_NOSYSTEM.
generic_helpers() { { git -C / config --get-all credential.helper || true; } | grep -v '^$' || true; }
has_line() { printf '%s\n' "${@:2}" | grep -qxF -- "$1"; }

if [ "${1:-}" = --undo ]; then
  path_key=core.hooksPath
  [ "$(git config --global "$path_key" || true)" != "$hooks" ] || git config --global --unset "$path_key"
  generic=(); while IFS= read -r found; do generic+=("$found"); done < <(generic_helpers)
  helpers=(); while IFS= read -r found; do helpers+=("$found"); done < <(git config --global --get-all "$helper_key" || true)
  git config --global --unset-all "$helper_key" || true
  for found in ${helpers[@]+"${helpers[@]}"}; do
    [ -n "$found" ] && [[ "$found" != */credential.sh ]] || continue
    ! has_line "$found" ${generic[@]+"${generic[@]}"} || continue
    git config --global --add "$helper_key" "$found"
  done
  git config --global --unset credential.https://github.com.useHttpPath || true
  for link in "$hooks"/*; do
    [ "$(readlink "$link" 2>/dev/null)" != _chain ] || rm "$link"
  done
  case "$(readlink "$hooks/_chain" 2>/dev/null)" in */account-guard/chain.sh) rm "$hooks/_chain" ;; esac
  echo "account-guard: git hooks and credential helper undone"
  exit 0
fi

existing="$(git config --global core.hooksPath || true)"
[ -z "$existing" ] || [ "$existing" = "$hooks" ] ||
  { echo "account-guard: core.hooksPath already points at $existing, so the git hooks are not set up" >&2; exit 1; }
mkdir -p "$hooks"
ln -sfn "$here/chain.sh" "$hooks/_chain"
# These run on every ref and index write (about 40 ms each), and push-to-checkout would skip git's own work.
for hook in push-to-checkout reference-transaction post-index-change; do
  [ "$(readlink "$hooks/$hook" 2>/dev/null)" != _chain ] || rm "$hooks/$hook"
done
for hook in $hook_names; do
  if [ -e "$hooks/$hook" ] && [ "$(readlink "$hooks/$hook")" != _chain ]; then
    echo "account-guard: $hooks/$hook is not a link to _chain, left as it is" >&2
    continue
  fi
  ln -sfn _chain "$hooks/$hook"
done
git config --global core.hooksPath "$hooks"

credential="$here/credential.sh"
helpers=(); while IFS= read -r found; do helpers+=("$found"); done < <(git config --global --get-all "$helper_key" || true)
# Index 0 is the reset entry "", which drops helpers set at system level, so this helper sits at index 1.
want=("" "$credential")
for found in ${helpers[@]+"${helpers[@]}"}; do
  # An older copy of this helper is replaced, not kept behind the new one.
  [ -z "$found" ] || [[ "$found" == */credential.sh ]] || want+=("$found")
done
# The reset also drops the user's own generic helpers for github.com, so they come back after the specific ones.
while IFS= read -r found; do
  [[ "$found" == */credential.sh ]] || has_line "$found" "${want[@]}" || want+=("$found")
done < <(generic_helpers)
if [ "$(printf '%s\n' ${helpers[@]+"${helpers[@]}"})" != "$(printf '%s\n' "${want[@]}")" ]; then
  git config --global --unset-all "$helper_key" || true
  for found in "${want[@]}"; do git config --global --add "$helper_key" "$found"; done
fi
git config --global credential.https://github.com.useHttpPath true
echo "account-guard: git hooks in $hooks (core.hooksPath), credential helper $credential"
