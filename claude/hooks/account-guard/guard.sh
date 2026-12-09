#!/usr/bin/env bash
# Claude Code PreToolUse hook (Bash, Write, Edit), registered in the user's settings so it runs in every project
# (claude/hooks/account-guard/setup.sh, run by claudzilla's install.sh for the account-guard part). Owner's rules of 2026-11-06 and 2026-11-09, after incident 20261106T050306-aa7d58,
# where a script Claude wrote committed for a client with the owner's global (personal) identity:
#   - refuses a command or a written file that puts the global identity into a commit (`-c user.email=$(git config
#     --global …)`, `GIT_AUTHOR_EMAIL=$(git config --global …)`);
#   - refuses a Bash command that sets the global identity (`git config [set] --global user.email <value>`) or changes
#     git's global core.hooksPath, which would switch the machine-wide identity hooks off;
#   - refuses a git command that does not name its repository by full path and its account (command-check.py);
#     a read-only one (status, log, diff, a listing) passes without them; a push to main, master, develop or test
#     is refused;
#   - refuses a gh command that can write and does not name its repository and its account, and any gh merge, account change or
#     repository delete (owner's rule of 2026-12-07; command-check.py);
#   - for a git commit or push, tells the user which email and remote the current repository uses; for a gh call,
#     which account a gh write acts as on which repository.
# Defence in depth behind the git hooks (chain.sh): a value passed through a variable or
# backticks is not caught here, and is caught there. Exit 2 refuses; exit 0 passes; bad input or no jq passes, and so does an unparsable git command, except a push.
set -uo pipefail

# No identity table: this machine never set the guard up, so it stays off.
[ -r "${CLAUDZILLA_GIT_IDENTITIES:-$HOME/.config/claudzilla/git-identities}" ] || exit 0

input="$(cat)"
tool="$(jq -r '.tool_name // ""' <<< "$input" 2>/dev/null)"
case "$tool" in mcp__*__merge_pull_request)
  echo "Blocked (gh critical): merging a pull request is the owner's; ask the user to merge it." >&2; exit 2 ;;
esac
cwd="$(jq -r '.cwd // ""' <<< "$input" 2>/dev/null)"
text="$(jq -r '.tool_input.command // .tool_input.content // .tool_input.new_string // ""' <<< "$input" 2>/dev/null)"
[ -n "$text" ] || exit 0

block() { echo "Blocked (git identity): $1 Use the repository's own identity: the one its remote's environment names in ~/.config/claudzilla/git-identities (git config --local, or the includeIf in ~/.gitconfig), and state that account to the owner." >&2; exit 2; }

takes_global='(user\.(name|email)=|GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL)=)["'"'"']?\$\([^)]*--global'
grep -qE -- "$takes_global" <<< "$text" && block "this $tool puts the global git identity (the owner's personal account) into a commit."

if [ "$tool" = Bash ]; then
  # A value is set when one follows the key and is not a redirect such as 2>/dev/null.
  while read -r value; do
    [[ -z "$value" || "$value" =~ ^[0-9]*[\<\>] ]] && continue
    block "this command sets the global git identity (the owner's personal account)."
  done < <(grep -oE -- 'git[[:space:]]+config[[:space:]]+(set[[:space:]]+)?--global[[:space:]]+user\.(name|email)[[:space:]]+[^[:space:]|;&)]+' <<< "$text" |
           sed -E 's/.*user\.(name|email)[[:space:]]+//')
  grep -qE -- 'git[[:space:]]+config[[:space:]]+((set|unset)[[:space:]]+--global|--global[[:space:]]+--(unset|unset-all|replace-all|add))[[:space:]]+core\.hookspath|git[[:space:]]+config[[:space:]]+--global[[:space:]]+core\.hookspath[[:space:]]+[^-[:space:]|;&)<>]' <<< "$(printf %s "$text" | tr '[:upper:]' '[:lower:]')" &&
    block "this command changes git's global core.hooksPath, which switches the machine-wide identity hooks off. To install the pre-commit framework in one repository, run: GIT_CONFIG_GLOBAL=/dev/null pre-commit install"
fi

# Every git command names its repository by full path and its account (owner's rule, 2026-11-23), every gh command
# its repository and its account (2026-12-07). The check prints the account each gh call acts as.
notes=""
if [ "$tool" = Bash ]; then
  notes="$(python3 -I "$(dirname "$0")/command-check.py" <<< "$input")"; code=$?
  [ "$code" -ne 2 ] || exit 2
  # A crash of the checker is not a refusal: refusing would stop every Bash call.
  [ "$code" -eq 0 ] || { notes=""; echo "account-guard: the check failed (exit $code), so this command was not checked" >&2; }
fi

if [ "$tool" = Bash ] && grep -qE '(^|[^[:alnum:]_-])git([[:space:]]+-[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?)*[[:space:]]+(commit|push)([[:space:]]|$)' <<< "$text"; then
  dir="${cwd:-.}"
  email="$(git -C "$dir" config user.email 2>/dev/null || true)"
  remote="$(git -C "$dir" remote get-url origin 2>/dev/null | sed -E 's#://[^/@]*@#://#' || true)"
  [ -z "$email" ] || notes="${notes:+$notes$'\n'}git identity: this command commits as $email (remote ${remote:-none}, from $dir); a cd inside the command can change that"
fi
[ -z "$notes" ] || jq -cn --arg m "$notes" '{systemMessage: $m}'
exit 0
