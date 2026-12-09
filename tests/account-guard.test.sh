#!/usr/bin/env bash
# Self-test of the account guard (claude/hooks/account-guard): the machine-wide git hooks (chain.sh), the Claude-side
# guard (guard.sh, with command-check.py) and the credential helper (credential.sh), in throwaway repositories under
# a throwaway HOME. Changes no global setting. The GitHub account is stubbed: a fake curl and ssh on PATH answer with
# $FAKE_LOGIN; the fake ssh also resolves the host alias github-work. Guard inputs spell the global flag with a JSON
# escape, which jq decodes, so this file never holds the text the guard refuses.
set -uo pipefail
repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
here="$repo_dir/claude/hooks/account-guard"
chain="$here/chain.sh"
guard="$here/guard.sh"
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
export HOME="$t/home" GIT_CONFIG_NOSYSTEM=1 CLAUDZILLA_GIT_IDENTITIES="$t/identities" GIT_TERMINAL_PROMPT=0
mkdir -p "$HOME" "$t/hooks" "$t/bin"
for v in "${!GIT_@}"; do case "$v" in GIT_CONFIG_NOSYSTEM|GIT_TERMINAL_PROMPT) ;; *) unset "$v" ;; esac; done
# A system helper git is told to skip, as on a macOS runner with osxkeychain: setup.sh must not copy it.
printf '[credential]\n\thelper = system-fake\n' > "$t/system.gitconfig"; export GIT_CONFIG_SYSTEM="$t/system.gitconfig"
cat > "$CLAUDZILLA_GIT_IDENTITIES" <<'EOF'
# env  host/owner prefix  email  github login
acme github.com/acme work@example.test work-login
personal github.com/kasaiharcore me@example.test KasaiHarcore
EOF
cat > "$t/bin/curl" <<'EOF'
#!/bin/sh
cat >/dev/null
[ -n "${FAKE_LOGIN:-}" ] || exit 22
printf '{\n  "login": "%s",\n  "id": 1\n}\n' "$FAKE_LOGIN"
EOF
cat > "$t/bin/ssh" <<'EOF'
#!/bin/sh
if [ "$1" = -G ]; then case "$2" in github-work | github.com-work) echo "hostname github.com" ;; *) echo "hostname $2" ;; esac; exit 0; fi
[ -n "${FAKE_LOGIN:-}" ] && echo "Hi $FAKE_LOGIN! You've successfully authenticated, but GitHub does not provide shell access." >&2
exit 1
EOF
chmod +x "$t/bin/curl" "$t/bin/ssh"
export PATH="$t/bin:$PATH"
install -m 0755 "$chain" "$t/hooks/_chain"
for h in pre-commit commit-msg pre-push; do ln -s _chain "$t/hooks/$h"; done
zero=0000000000000000000000000000000000000000
pass=0 fail=0
ok() { echo "ok   $1"; pass=$((pass+1)); }
bad() { echo "FAIL $1"; fail=$((fail+1)); }
passes() { [ "$2" = 0 ] && ok "$1" || bad "$1 (exit $2): $(head -2 "$t/err")"; }
refused() { # name, exit; a refusal is a nonzero exit with the refusal text and a fix line
  if [ "$2" != 0 ] && grep -q '^git identity: refused:' "$t/err" && grep -q '^git identity: fix: ' "$t/err"; then ok "$1"
  else bad "$1 (exit $2): $(head -3 "$t/err")"; fi
}
says() { grep -qF -- "$2" "${3:-$t/err}" && ok "$1" || bad "$1: no '$2' in: $(head -3 "${3:-$t/err}")"; }
repo() { # dir, remote url or "", repo email
  git init -q -b main "$1"
  git -C "$1" config core.hooksPath "$t/hooks"
  git -C "$1" config user.name x
  git -C "$1" config user.email "$3"
  git -C "$1" config credential.helper '!f() { echo username=x; echo password=tok; }; f'
  [ -z "$2" ] || git -C "$1" remote add origin "$2"
}
commit() { local dir="$1"; shift; git -C "$dir" "$@" commit -q --allow-empty -m "c$RANDOM" 2>"$t/err"; }
push() { # dir, remote, url[, "local_sha remote_sha"] ; pushes main through the pre-push hook; stderr to $t/err
  local shas="${4:-$(git -C "$1" rev-parse HEAD) $zero}"
  (cd "$1" && printf 'refs/heads/main %s refs/heads/main %s\n' ${shas% *} ${shas#* } | "$t/hooks/pre-push" "$2" "$3" 2>"$t/err" >/dev/null)
}
cov=https://github.com/acme/app.git
mine=https://github.com/KasaiHarcore/tool.git

echo "== chain: commits and pushes"
repo "$t/c2" "$cov" work@example.test
commit "$t/c2"; passes "an acme repository commits with the work email" $?
commit "$t/c2" -c user.email=me@example.test; refused "  and refuses the personal email there" $?
repo "$t/m1" "$mine" me@example.test
commit "$t/m1"; passes "a personal repository commits with the personal email" $?
commit "$t/m1" -c user.email=work@example.test; refused "  and refuses the work email there" $?
repo "$t/l1" "" me@example.test
git -C "$t/l1" config claudzilla.env acme
commit "$t/l1"; refused "a folder marked claudzilla.env acme refuses the personal email" $?
FAKE_LOGIN=work-login push "$t/c2" origin "$cov"; passes "an acme push as the work login passes" $?
FAKE_LOGIN=KasaiHarcore push "$t/c2" origin "$cov"; refused "  and as the personal login is refused" $?
mv "$CLAUDZILLA_GIT_IDENTITIES" "$t/identities.off"
FAKE_LOGIN=work-login push "$t/c2" origin "$cov"; refused "with no identity table a push to github.com is refused" $?
says "  and the fix names the claudzilla install" "install.sh --add account-guard"
mv "$t/identities.off" "$CLAUDZILLA_GIT_IDENTITIES"

echo "== Claude-side guard"
g() { printf '%s' "$3" > "$t/in.json"; bash "$guard" < "$t/in.json" > "$t/gout" 2>"$t/err"; local got=$?
      [ "$got" = "$2" ] && ok "$1" || bad "$1 (exit $got, wanted $2)"; }
g "a command that commits with the global identity is refused" 2 '{"tool_name":"Bash","cwd":"/","tool_input":{"command":"git -c user.email=\"$(git config --\u0067lobal user.email)\" commit -m x"}}'
g "a script written to commit with the global identity is refused" 2 '{"tool_name":"Write","cwd":"/","tool_input":{"file_path":"/x/pr.sh","content":"#!/bin/sh\ngit -c user.email=$(git config --\u0067lobal user.email) commit -m x\n"}}'
g "an author env var taken from the global identity is refused" 2 '{"tool_name":"Bash","cwd":"/","tool_input":{"command":"GIT_AUTHOR_EMAIL=$(git config --\u0067lobal user.email) git commit -m x"}}'
g "setting the global identity is refused" 2 '{"tool_name":"Bash","cwd":"/","tool_input":{"command":"git config --\u0067lobal user.email someone@example.test"}}'
g "setting it with git config set is refused" 2 '{"tool_name":"Bash","cwd":"/","tool_input":{"command":"git config set --\u0067lobal user.email someone@example.test"}}'
g "changing the global core.hooksPath is refused" 2 '{"tool_name":"Bash","cwd":"/","tool_input":{"command":"git config --\u0067lobal --unset-all core.hooksPath"}}'
g "reading the global identity passes" 0 "{\"tool_name\":\"Bash\",\"cwd\":\"/\",\"tool_input\":{\"command\":\"git -C $t/c2 -c user.name=work-login -c user.email=work@example.test config --\u0067lobal user.email 2>/dev/null\"}}"
g "a CI workflow that sets its bot identity passes" 0 '{"tool_name":"Write","cwd":"/","tool_input":{"file_path":"/x/.github/workflows/ci.yml","content":"run: git config --\u0067lobal user.email \"github-actions[bot]@users.noreply.github.com\"\n"}}'
g "an ordinary command passes" 0 '{"tool_name":"Bash","cwd":"/","tool_input":{"command":"ls -la"}}'
g "a commit in an acme repository passes and names the account" 0 "{\"tool_name\":\"Bash\",\"cwd\":\"$t/c2\",\"tool_input\":{\"command\":\"git -C $t/c2 -c user.name=work-login -c user.email=work@example.test commit -m x\"}}"
says "  with the email and the remote in a message to the user" "commits as work@example.test" "$t/gout"

# The credential helper: a fake gh prints "token-for-<login>" for a login it holds; FAKE_GH_MISSING names one it
# does not.
helper="$here/credential.sh"
cat > "$t/bin/gh" <<'EOF'
#!/bin/sh
[ "$1 $2" = "auth token" ] || exit 1
while [ $# -gt 0 ]; do [ "$1" = --user ] && user="$2"; shift; done
[ -n "${user:-}" ] && [ "$user" != "${FAKE_GH_MISSING:-}" ] || exit 1
echo "token-for-$user"
EOF
chmod +x "$t/bin/gh"
ask() { printf '%s\n' "$@" "" | bash "$helper" get 2>"$t/err"; }
answers() { [ "$2" = "$3" ] && ok "$1" || bad "$1: got '$(tr '\n' ' ' <<< "$2")'"; }
answers "credential: a personal repository gets the personal account's token" \
  "$(ask protocol=https host=github.com path=KasaiHarcore/tool.git)" "$(printf 'username=KasaiHarcore\npassword=token-for-KasaiHarcore')"
[ ! -s "$t/err" ] && ok "  and nothing on stderr, where a token would leak" || bad "  stderr is not empty: $(head -c 80 "$t/err")"
answers "credential: an acme repository gets the work account's token" \
  "$(ask protocol=https host=github.com path=Acme/dashboard)" "$(printf 'username=work-login\npassword=token-for-work-login')"
answers "credential: an owner the table does not name gets nothing" "$(ask protocol=https host=github.com path=someone/x.git)" ""
answers "credential: an owner whose name only starts like a table owner gets nothing" \
  "$(ask protocol=https host=github.com path=kasaiharcorefoo/x.git)" ""
answers "credential: another host gets nothing" "$(ask protocol=https host=gist.github.com path=KasaiHarcore/x)" ""
answers "credential: no path (useHttpPath off) gets nothing" "$(ask protocol=https host=github.com)" ""
answers "credential: store and erase do nothing" \
  "$(for action in store erase; do printf 'protocol=https\nhost=github.com\npath=KasaiHarcore/x\npassword=x\n\n' | bash "$helper" "$action"; done)" ""
answers "credential: an account gh holds no login for gets nothing" \
  "$(FAKE_GH_MISSING=KasaiHarcore ask protocol=https host=github.com path=KasaiHarcore/tool.git)" ""
says "  and the reason with its fix, on stderr" "fix: gh auth login (as KasaiHarcore)"
cat > "$t/bin/active-helper" <<'EOF'
#!/bin/sh
[ "$1" = get ] && printf 'username=active-account\npassword=active-token\n'
EOF
chmod +x "$t/bin/active-helper"
fill() {
  printf 'url=%s\n\n' "$1" | git -c credential.https://github.com.helper= -c "credential.https://github.com.helper=$helper" \
    -c "credential.https://github.com.helper=$t/bin/active-helper" -c credential.https://github.com.useHttpPath=true \
    credential fill 2>/dev/null | sed -n 's/^username=//p'
}
answers "credential: git takes the table's account although another one is active" "$(fill https://github.com/KasaiHarcore/tool.git)" KasaiHarcore
answers "credential: git falls back to the active account for an owner the table does not name" \
  "$(fill https://github.com/someone/x.git)" active-account

echo "== setup.sh in the throwaway HOME"
key=credential.https://github.com.helper
git config --file "$HOME/.gitconfig" "$key" '!/usr/bin/gh auth git-credential'
git config --file "$HOME/.gitconfig" --add "$key" /old/place/credential.sh
bash "$here/setup.sh" > "$t/setup.out" 2>"$t/err"; passes "setup.sh runs" $?
[ "$(readlink "$HOME/.config/git/hooks/_chain")" = "$here/chain.sh" ] && ok "  and links _chain to chain.sh" || bad "  _chain: $(readlink "$HOME/.config/git/hooks/_chain")"
[ "$(readlink "$HOME/.config/git/hooks/pre-push")" = _chain ] && ok "  and links pre-push to _chain" || bad "  pre-push is not linked"
[ "$(git config --file "$HOME/.gitconfig" core.hooksPath)" = "$HOME/.config/git/hooks" ] && ok "  and points core.hooksPath there" || bad "  core.hooksPath is not set"
helpers="$(git config --file "$HOME/.gitconfig" --get-all "$key" | tr '\n' '|')"
answers "  and puts credential.sh first, drops the old copy, keeps gh's" "$helpers" "|$here/credential.sh|!/usr/bin/gh auth git-credential|"
bash "$here/setup.sh" > /dev/null 2>&1
answers "  and a second run changes nothing" "$(git config --file "$HOME/.gitconfig" --get-all "$key" | tr '\n' '|')" "$helpers"

echo "== setup.sh keeps the user's generic helper, and --undo"
cat > "$t/gen.sh" <<'EOF'
#!/bin/sh
[ "$1" = get ] && printf 'username=gen\npassword=x\n'
exit 0
EOF
chmod +x "$t/gen.sh"
# The generic helper sits above the github.com section, as in a usual ~/.gitconfig: git then drops it at the reset.
{ printf '[credential]\n\thelper = %s\n' "$t/gen.sh"; cat "$HOME/.gitconfig"; } > "$t/gitconfig.new" && mv "$t/gitconfig.new" "$HOME/.gitconfig"
bash "$here/setup.sh" > /dev/null 2>"$t/err"; passes "setup.sh runs with a generic helper set" $?
answers "  and git still logs in as the generic helper for an owner not in the table" \
  "$(printf 'protocol=https\nhost=github.com\npath=other-owner/x\n\n' | git credential fill 2>/dev/null | sed -n 's/^username=//p')" gen
helpers="$(git config --file "$HOME/.gitconfig" --get-all "$key" | tr '\n' '|')"
bash "$here/setup.sh" > /dev/null 2>&1
answers "  and a second run keeps the same helper list" "$(git config --file "$HOME/.gitconfig" --get-all "$key" | tr '\n' '|')" "$helpers"
git init -q -b main "$t/u1"; git -C "$t/u1" config user.name x; git -C "$t/u1" config user.email x@example.invalid
printf '#!/bin/sh\nexit 1\n' > "$t/u1/.git/hooks/pre-commit"; chmod +x "$t/u1/.git/hooks/pre-commit"
bash "$here/setup.sh" --undo > /dev/null 2>"$t/err"; passes "setup.sh --undo runs" $?
[ -z "$(git config --file "$HOME/.gitconfig" core.hooksPath)" ] && ok "  and unsets core.hooksPath" || bad "  core.hooksPath still set"
answers "  and leaves gh's helper and drops the reset, credential.sh and the generic copy" \
  "$(git config --file "$HOME/.gitconfig" --get-all "$key" | tr '\n' '|')" "!/usr/bin/gh auth git-credential|"
[ -z "$(git config --file "$HOME/.gitconfig" credential.https://github.com.useHttpPath)" ] && ok "  and unsets useHttpPath" || bad "  useHttpPath still set"
[ ! -e "$HOME/.config/git/hooks/_chain" ] && [ ! -e "$HOME/.config/git/hooks/pre-push" ] && ok "  and removes _chain and its links" || bad "  hook links remain"
git -C "$t/u1" commit -q --allow-empty -m x 2>/dev/null; [ $? -ne 0 ] && ok "  and the repository's own pre-commit refuses a commit again" || bad "  the repository's own hook was skipped"
bash "$here/setup.sh" --undo > /dev/null 2>"$t/err"; passes "  and a second --undo is a no-op" $?

echo "== rule check"
node "$repo_dir/tests/account-guard-rule.mjs" > "$t/rule.out" 2>&1; passes "account-guard-rule.mjs passes" $?

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
