#!/usr/bin/env bash
# Git credential helper for https://github.com (owner's rule of 2026-11-09, gap G106, incident 20261109T070929-b5e8e3):
# hands git the token of the GitHub account the identity table names for the repository's owner, whatever account gh
# has active. gh's active account is machine-wide and other sessions switch it, so a push can go out
# as the wrong account, which GitHub answers with "Repository not found".
# Made git's first helper for https://github.com by setup.sh, ahead of gh's own helper,
# with credential.https://github.com.useHttpPath true so git says which repository it wants.
#   get: the path's owner (Owner/tool.git -> github.com/owner/tool.git) is matched against each table
#        prefix the way chain.sh matches a remote; the line's login gets `gh auth token --user <login>`. No table, no
#        match, or no gh login for that account: it answers nothing, so the next helper (gh's) answers as before.
#   store, erase: nothing; gh keeps the tokens.
# The token goes to git on stdout only, never on a command line or to stderr.
set -uo pipefail

TABLE="${CLAUDZILLA_GIT_IDENTITIES:-$HOME/.config/claudzilla/git-identities}"

[ "${1:-}" = get ] || exit 0

protocol="" host="" path=""
while IFS='=' read -r key value; do
  [ -n "$key" ] || break
  case "$key" in
    protocol) protocol="$value" ;;
    host) host="$value" ;;
    path) path="$value" ;;
  esac
done
[ "$protocol" = https ] && [ "$(printf %s "$host" | tr '[:upper:]' '[:lower:]')" = github.com ] && [ -n "$path" ] || exit 0
[ -r "$TABLE" ] || exit 0

where="github.com/$(printf %s "$path" | tr '[:upper:]' '[:lower:]')"
login=""
while read -r env prefix _ table_login; do
  case "$env" in '' | '#'*) continue ;; esac
  case "$where" in "$(printf %s "$prefix" | tr '[:upper:]' '[:lower:]')"/*) login="$table_login"; break ;; esac
done < "$TABLE"
[ -n "$login" ] || exit 0

token="$(gh auth token --hostname github.com --user "$login" 2>/dev/null)"
if [ -z "$token" ]; then
  echo "git identity: gh gave no token for $login (not logged in, or gh failed), the account the identity table names for $where; fix: gh auth login (as $login)" >&2
  exit 0
fi
printf 'username=%s\npassword=%s\n' "$login" "$token"
