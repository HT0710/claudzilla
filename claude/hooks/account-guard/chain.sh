#!/usr/bin/env bash
# Machine-wide git hooks: git's global core.hooksPath points at the folder this is installed in, as `_chain`, with
# every githooks(5) name but push-to-checkout, reference-transaction and post-index-change linked to it
# (claude/hooks/account-guard/setup.sh, run by claudzilla's install.sh for the account-guard part). Owner's rules of 2026-11-06 and 2026-11-09:
# nothing is committed or pushed under the wrong account, the account is always shown, and every refusal hands the
# owner the exact command that fixes it.
#
# Every hook first runs the repository's own hook of the same name, so a repository's guards keep working.
# Environments come from the identity table (CLAUDZILLA_GIT_IDENTITIES, default ~/.config/claudzilla/git-identities):
#   <env> <host/owner prefix, e.g. github.com/acme> <email> <github login>
# A remote URL is reduced to host/path, lower case, without user, password or port (ssh.github.com and www.github.com
# count as github.com; an ssh host alias is resolved with `ssh -G`), then matched against each prefix.
#   - pre-commit: where a remote, or `git config claudzilla.env`, names an environment, the author and committer email
#     must be its email. A repository that names no environment is not checked at commit; its pushes are.
#   - pre-push: the environment comes from the push URL, else from claudzilla.env, else from another remote. Every commit
#     the remote does not have yet must be authored and committed with the environment's email (strict: a colleague's
#     commit new to the remote is refused too), and the push must authenticate as the environment's login (git's
#     credential helper and api.github.com, or `ssh -T`); an account that cannot be read refuses the push. A push
#     from such a repository to a local path or another host is not logged in to GitHub: its commits are checked,
#     not its account. With no identity table a push to github.com is refused. A URL no environment names, from a
#     repository that names none, passes, said once. A commit a remote of the same environment holds
#     counts as published; a refusal's fix rewrites only the other commits.
#   - each check that names an environment prints one "git identity:" line: environment, email, login, remote.
# Limits: `--no-verify`, a repository-local core.hooksPath (husky, herdr's `just install-hooks`) and
# `git -c core.hooksPath=…` skip these hooks; a merge, cherry-pick, rebase or am never reaches pre-commit (its
# commits are checked at push).
set -uo pipefail

TABLE="${CLAUDZILLA_GIT_IDENTITIES:-$HOME/.config/claudzilla/git-identities}"
GITHUB_API_USER="https://api.github.com/user"
NETWORK_TIMEOUT_S=15
ZERO=0000000000000000000000000000000000000000
hook="$(basename "$0")"
own="$(git rev-parse --git-common-dir 2>/dev/null)/hooks/$hook"
top="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"

say() { echo "git identity: $*" >&2; }
refuse() { # <reason> <fix command>
  echo "git identity: refused: $1" >&2
  echo "git identity: fix: $2" >&2
  exit 1
}

# where <url> — host/path of a remote URL: lower case, no scheme, user, password or port; ssh aliases resolved.
where() {
  local url host path resolved
  url="$(printf %s "$1" | tr '[:upper:]' '[:lower:]')"
  local ssh_form=yes
  if [[ "$url" =~ ^[a-z][a-z0-9+.-]*:// ]]; then
    [[ "$url" =~ ^(ssh|git\+ssh|ssh\+git):// ]] || ssh_form=no
    url="${url#*://}"; host="${url%%/*}"; path="${url#*/}"
    [ "$path" != "$url" ] || path=""
  elif [[ "$url" =~ ^([^/:]+):(.*)$ ]]; then
    host="${BASH_REMATCH[1]}"; path="${BASH_REMATCH[2]}"
  else
    echo "$url"; return 0
  fi
  host="${host##*@}"; host="${host%%:*}"
  case "$host" in
    github.com | ssh.github.com | www.github.com) host=github.com ;;
    *) if [ "$ssh_form" = yes ]; then
         resolved="$(ssh -G "$host" 2>/dev/null | awk '$1 == "hostname" {print tolower($2); exit}')"
         case "$resolved" in github.com | ssh.github.com | www.github.com) host=github.com ;; ?*) host="$resolved" ;; esac
       fi ;;
  esac
  echo "$host/${path#/}"
}

# env_line <host/path> — "<env> <email> <login>" of the first table line whose prefix starts <host/path>.
env_line() {
  [ -r "$TABLE" ] || return 0
  local env prefix email login
  while read -r env prefix email login; do
    case "$env" in '' | '#'*) continue ;; esac
    case "$1" in "$(printf %s "$prefix" | tr '[:upper:]' '[:lower:]')"/*) echo "$env $email $login"; return 0 ;; esac
  done < "$TABLE"
}

env_named() { # <env> — its "<env> <email> <login>"
  [ -r "$TABLE" ] || return 0
  local env prefix email login
  while read -r env prefix email login; do
    [ "$env" = "$1" ] && { echo "$env $email $login"; return 0; }
  done < "$TABLE"
}

# repo_env — the environment the repository's remotes or claudzilla.env name, as "<env> <email> <login>|<source>";
# refuses when its remotes name two environments.
repo_env() {
  local url line found="" source=""
  while read -r url; do
    [ -n "$url" ] || continue
    line="$(env_line "$(where "$url")")"
    [ -n "$line" ] || continue
    if [ -n "$found" ] && [ "${line%% *}" != "${found%% *}" ]; then
      refuse "this repository's remotes name two environments (${found%% *} and ${line%% *})" \
        "git -C '$top' remote remove <the remote of the environment this repository is not>"
    fi
    found="$line"; source="remote $(where "$url")"
  done < <(git remote -v 2>/dev/null | awk '{print $2}' | sort -u)
  if [ -z "$found" ]; then
    local marked; marked="$(git config --get claudzilla.env || true)"
    [ -n "$marked" ] || return 0
    found="$(env_named "$marked")"
    [ -n "$found" ] || refuse "claudzilla.env is '$marked', which the identity table ($TABLE) does not name" \
      "git -C '$top' config claudzilla.env <$(awk '!/^#/ && NF {printf "%s%s", s, $1; s="|"}' "$TABLE")>"
    source="claudzilla.env $marked"
  fi
  echo "$found|$source"
}

email_of() { sed -n 's/.*<\([^>]*\)>.*/\1/p' <<< "$1"; }

login_for_https() { # <url> — the GitHub login of the credential git will use for <url>, or nothing
  local token
  token="$(printf 'url=%s\n\n' "$1" | GIT_TERMINAL_PROMPT=0 git credential fill 2>/dev/null | sed -n 's/^password=//p')"
  [ -n "$token" ] || return 0
  # The token goes to curl on stdin, never on a command line.
  printf 'Authorization: Bearer %s\n' "$token" |
    curl -fsS --max-time "$NETWORK_TIMEOUT_S" -H @- -H 'Accept: application/vnd.github+json' "$GITHUB_API_USER" 2>/dev/null |
    sed -n 's/^ *"login": *"\([^"]*\)".*/\1/p' | head -1
}

login_for_ssh() { # the GitHub login the SSH key authenticates as
  ssh -T -o BatchMode=yes -o ConnectTimeout="$NETWORK_TIMEOUT_S" -l git github.com 2>&1 | sed -n 's/^Hi \([^!]*\)!.*/\1/p' | head -1
}

check_commit() {
  local found env email login source author committer
  found="$(repo_env)" || exit 1
  [ -n "$found" ] || return 0
  source="${found#*|}"; read -r env email login <<< "${found%%|*}"
  author="$(email_of "$(git var GIT_AUTHOR_IDENT)")"
  committer="$(email_of "$(git var GIT_COMMITTER_IDENT)")"
  if [ "$author" != "$email" ] || [ "$committer" != "$email" ]; then
    refuse "$env commits must be by $email (login $login); this one is authored by ${author:-unset} and committed by ${committer:-unset} ($source)" \
      "git -C '$top' config user.email $email   # then commit again; unset GIT_AUTHOR_EMAIL and GIT_COMMITTER_EMAIL and drop any -c user.email"
  fi
  say "$env, commits as $email, login $login ($source)"
}

check_push() { # <remote name or url> <url>; the updates in $updates
  local remote="$1" url="$2" place found env email want login source on_github=yes
  place="$(where "$url")"
  if [ ! -r "$TABLE" ]; then
    [[ "$place" == github.com/* ]] && refuse "no identity table at $TABLE, so a push to github.com cannot be checked" \
      "write the table (one line per owner: <env> github.com/<owner> <email> <login>), then: bash <claudzilla>/install.sh --add account-guard"
    return 0
  fi
  found="$(env_line "$place")"; source="remote $place"
  if [ -z "$found" ]; then
    found="$(repo_env)" || exit 1
    if [ -z "$found" ]; then
      [[ "$url" == *://* || "$url" == *@*:* ]] && say "$place names no known environment; account not checked"
      return 0
    fi
    source="${found#*|} (pushing to $place)"; found="${found%%|*}"
  fi
  read -r env email want <<< "$found"
  [[ "$place" == github.com/* ]] || on_github=no
  # The remotes that hold this URL; their refs are what the remote already has. A URL as $1 is never printed raw:
  # it can hold a token.
  local names shown="$remote" held_names
  names="$(git remote 2>/dev/null | while read -r name; do
    [ "$name" = "$remote" ] && echo "$name" && continue
    git remote get-url --all "$name" 2>/dev/null | while read -r u; do [ "$(where "$u")" = "$place" ] && echo "$name"; done
  done | sort -u)"
  # A commit a remote of this same environment already holds is published: a backup, mirror or fork of the same
  # client may carry it. Remotes of another environment hold nothing for this check.
  held_names="$( { echo "$names"; git remote 2>/dev/null | while read -r name; do
    git remote get-url --all "$name" 2>/dev/null | while read -r u; do
      [ "$(env_line "$(where "$u")" | cut -d' ' -f1)" = "$env" ] && echo "$name"; done
  done; } | sed '/^$/d' | sort -u)"
  if [[ "$remote" == *://* || "$remote" == *@* ]]; then
    shown="$(head -1 <<< "$names")"
    [ -n "$shown" ] || shown="$(sed -E 's#://[^/@]*@#://#' <<< "$remote")"
  fi
  local refs="" local_ref local_sha remote_ref remote_sha
  while read -r local_ref local_sha remote_ref remote_sha; do
    [ -n "${local_sha:-}" ] && [ "$local_sha" != "$ZERO" ] && refs="$refs $(printf %q "$local_ref:$remote_ref")"
  done <<< "$updates"
  local again="git -C '$top' push $shown${refs}"
  if [ "$on_github" = yes ]; then
    case "$(printf %s "$url" | tr '[:upper:]' '[:lower:]')" in
      https://*) login="$(login_for_https "$url")" ;;
      *) login="$(login_for_ssh)" ;;
    esac
    [ -n "$login" ] || refuse "could not read which GitHub account this push to $env would use (no credential or no network)" \
      "gh auth status   # then: gh auth switch -u $want && $again"
    [ "$login" = "$want" ] || refuse "this push to $env would authenticate as '$login', not $want" \
      "gh auth switch -u $want && $again && gh auth switch -u $login"
  fi
  local commits commit a c bad_refs="" fixes=""
  while read -r local_ref local_sha remote_ref remote_sha; do
    [ -z "${local_sha:-}" ] || [ "$local_sha" = "$ZERO" ] && continue
    local not=() name oldest=""
    for name in $held_names; do not+=("--remotes=$name"); done
    [ ${#not[@]} -gt 0 ] || not=(--remotes)
    [ "$remote_sha" != "$ZERO" ] && git cat-file -e "$remote_sha^{commit}" 2>/dev/null && not+=("$remote_sha")
    commits="$(git rev-list --reverse "$local_sha" --not "${not[@]}")"
    while read -r commit a c; do
      [ -n "$commit" ] || continue
      if [ "$a" != "$email" ] || [ "$c" != "$email" ]; then
        echo "git identity: commit ${commit:0:7} ($local_ref) is authored by $a and committed by $c, not $email" >&2
        [ -n "$oldest" ] || oldest="$commit"
      fi
    done < <([ -z "$commits" ] || git log --no-walk=unsorted --format='%H %ae %ce' $commits)
    [ -n "$oldest" ] || continue
    # Rewrite only the commits no remote-tracking ref holds, on the branch being pushed; a commit the remote
    # already has keeps its hash.
    local base="$oldest^" held="refs/remotes" branch="${local_ref#refs/heads/}" tip=""
    git cat-file -e "$oldest^" 2>/dev/null || base="--root"
    [ -z "$held_names" ] || held="$(for name in $held_names; do printf 'refs/remotes/%s ' "$name"; done)"
    [ "$remote_sha" != "$ZERO" ] && git cat-file -e "$remote_sha^{commit}" 2>/dev/null && tip=" || git merge-base --is-ancestor HEAD $remote_sha"
    bad_refs="$bad_refs $local_ref"
    fixes="$fixes && git -C '$top' rebase -r $base $(printf %q "$branch") --exec 'test -n \"\$(git for-each-ref --contains HEAD ${held% })\"$tip || git commit --amend --no-edit --reset-author --allow-empty'"
  done <<< "$updates"
  [ -z "$bad_refs" ] || refuse "push to $env stopped: every new commit must be by $email (login $want);${bad_refs} carry others" \
    "git -C '$top' config user.email $email${fixes} && $again"
  if [ "$on_github" = yes ]; then say "pushing to $env as $login, commits by $email ($source)"
  else say "pushing $env commits by $email to $place, which is not on github.com; account not checked"; fi
}

case "$hook" in
  pre-push)
    updates="$(cat)"
    if [ -x "$own" ]; then
      if [ -n "$updates" ]; then printf '%s\n' "$updates" | "$own" "$@" || exit $?
      else "$own" "$@" < /dev/null || exit $?; fi
    fi
    check_push "${1:-}" "${2:-}"
    ;;
  pre-commit)
    if [ -x "$own" ]; then "$own" "$@" || exit $?; fi
    check_commit
    ;;
  *)
    if [ -x "$own" ]; then exec "$own" "$@"; fi
    ;;
esac
exit 0
