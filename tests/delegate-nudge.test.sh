#!/usr/bin/env bash
# delegate-nudge hook tests: gate, search detection, message, no log.
#   bash tests/delegate-nudge.test.sh
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
. "$REPO/tests/lib.sh"
H="$REPO/claude/hooks/delegate-nudge.mjs"; SID=s1; CWD=/
export CLAUDE_CONFIG_DIR="$TMP/cfg" TMPDIR="$TMP"
mkdir -p "$CLAUDE_CONFIG_DIR"
on() { printf '%s' '{"experimental":{"steward":true}}' >"$CLAUDE_CONFIG_DIR/claudzilla.json"; }
# Empty SID leaves session_id out of the event.
# A variable, not a literal: bash 3.2 (macOS) keeps the backslash in "${3:-{\}}".
NO_INPUT='{}'
ev() { node -e 'const [s,e,t,c,x]=process.argv.slice(1);const o={hook_event_name:e,tool_name:t,cwd:c,...JSON.parse(x)};if(s)o.session_id=s;process.stdout.write(JSON.stringify(o))' "$SID" "$1" "${2:-}" "$CWD" "${3:-$NO_INPUT}" | node "${HOOK:-$H}"; }
prompt() { ev UserPromptSubmit; }
warm() { prompt; ev PreToolUse Grep >/dev/null; ev PreToolUse Grep >/dev/null; }
denied() { [[ "$1" == *'"deny"'* ]] && echo yes || echo no; }
bash_ev() { ev PreToolUse Bash "$(node -e 'process.stdout.write(JSON.stringify({tool_input:{command:process.argv[1]}}))' "$1")"; }
grepTool() { ev PreToolUse Grep "$(node -e 'process.stdout.write(JSON.stringify({tool_input:{path:process.argv[1]}}))' "$1")"; }
on

check_eq "Read never counts" no "$(prompt; denied "$(ev PreToolUse Read; ev PreToolUse Read; ev PreToolUse Read)")"
check_eq "plain Bash never counts" no "$(prompt; denied "$(bash_ev 'git status'; bash_ev 'git log --find-renames'; bash_ev 'npm test')")"
check_eq "search past the free limit denied" yes "$(warm; denied "$(ev PreToolUse Grep)")"
check_eq "Grep in one file allowed" no "$(warm; denied "$(grepTool "$H")")"
check_eq "Bash grep in one file allowed" no "$(warm; denied "$(bash_ev "grep -n x $H")")"
# A variable set earlier in the command to one file is that known file; any other value stays a search.
check "grep on a \$VAR set to one file allowed" eq "$(warm; denied "$(bash_ev "F=$H; grep -n x \"\$F\""; bash_ev "F=$H; grep -n x \$F"; bash_ev "F=$H; grep -n x \${F}")")" no
check "grep in \$( ) on a \$VAR set to one file allowed" eq "$(warm; denied "$(bash_ev "T=$H; L=\$(grep -n x \$T | head -1)")")" no
# A file the same command writes is a known file, though it does not exist yet; find -delete cleans up, it looks nothing up.
check "find -delete never counts" eq "$(warm; denied "$(bash_ev "find \$T -name '*.test.ts*' ! -name a.test.ts -delete && npm test")")" no
check "find without -delete denied" eq "$(warm; denied "$(bash_ev "find \$T -name '*.test.ts*' && npm test")")" yes
check "grep on a file the command writes allowed" eq "$(warm; denied "$(bash_ev "npm test > \$T/out.txt 2>&1; grep -E C5 \$T/out.txt"; bash_ev "npm test &> \"\$T/out.txt\"; grep -E C5 \$T/out.txt | head"; bash_ev "npm test | tee /nope/out.txt; grep -E C5 /nope/out.txt")")" no
check "grep on a file the command does not write denied" eq "$(warm; denied "$(bash_ev "npm test > \$T/out.txt; grep -E C5 \$T/other.txt")")" yes
check "recursive grep into a file it then reads denied" eq "$(warm; denied "$(bash_ev "grep -rn x /etc > \$T/out.txt; grep y \$T/out.txt")")" yes
check "a search for the word -delete denied" eq "$(warm; denied "$(bash_ev "grep -rn -- -delete /etc")")" yes
check "a glob grep for the word tee denied" eq "$(warm; denied "$(bash_ev "grep -n tee /etc/*.conf")")" yes
check "a glob grep ending in a written file denied" eq "$(warm; denied "$(bash_ev "npm test > \$T/o; grep -n x /etc/*.conf \$T/o")")" yes
check_eq "grep after VAR= on one file allowed" no "$(warm; denied "$(bash_ev "LC_ALL=C grep -n x $H")")"
check_eq "grep by full path on one file allowed" no "$(warm; denied "$(bash_ev "/usr/bin/grep -n x $H")")"
check "grep on a \$VAR set to a folder denied" eq "$(warm; denied "$(bash_ev 'F=/etc; grep -n x "$F"')")" yes
check "grep on a \$VAR set by \$( ) denied" eq "$(warm; denied "$(bash_ev 'F=$(ls); grep -n x "$F"')")" yes
check_eq "xargs grep with one file denied" yes "$(warm; denied "$(bash_ev "ls | xargs grep x $H")")"
check_eq "listing piped to a prefixed grep denied" yes "$(warm; denied "$(bash_ev 'git ls-files | LC_ALL=C grep foo')")"
# ~ must reach the repo, and a checkout can sit outside HOME (such as /mnt/c under WSL).
OLD_HOME=$HOME; HOME=$(dirname "$REPO")
check_eq "Bash grep on a ~ path allowed" no "$(warm; denied "$(bash_ev "grep -n x ~/${H#"$HOME"/}")")"
check "Bash grep on a \$HOME path allowed" eq "$(warm; denied "$(bash_ev "grep -n x \$HOME/${H#"$HOME"/}"; bash_ev "grep -n x \${HOME}/${H#"$HOME"/}")")" no
HOME=$OLD_HOME
check_eq "relative path resolved from cwd" no "$(warm; denied "$(CWD="$REPO/claude/hooks" bash_ev 'grep -n x delegate-nudge.mjs')")"
check_eq "pattern with | ( in quotes allowed" no "$(warm; denied "$(bash_ev "grep -nE '^(a|b) *=' $H")")"
check_eq "file greps joined by ; and | head allowed" no "$(warm; denied "$(bash_ev "grep -n x $H; ls /tmp; grep -n y $H 2>/dev/null | head -5")")"
check_eq "2>&1 after a file grep allowed" no "$(warm; denied "$(bash_ev "grep -n x $H 2>&1")")"
check "\$( elsewhere does not block a file grep" eq "$(warm; denied "$(bash_ev "cd \$(pwd) && grep -n x $H")")" no
check_eq "heredoc text never counts" no "$(warm; denied "$(bash_ev $'cat > /tmp/n.md <<\'EOF\'\nuse a; grep -r x here\nEOF')")"
check_eq "grep mentioned in quotes never counts" no "$(warm; denied "$(bash_ev "echo 'a; grep -r b .'")")"
check "grep in \$() on a variable denied" eq "$(warm; denied "$(bash_ev 'for f in a; do echo $(grep -c x $f); done')")" yes
check_eq "search after a heredoc denied" yes "$(warm; denied "$(bash_ev $'cat <<EOF\nhi\nEOF\ngrep -rn x /etc')")"
check_eq "search on a new line denied" yes "$(warm; denied "$(bash_ev $'echo hi\ngrep -rn x /etc')")"
check_eq "search after do denied" yes "$(warm; denied "$(bash_ev 'for f in a; do grep -rn x /etc; done')")"
check_eq "search after then denied" yes "$(warm; denied "$(bash_ev 'if true; then grep -rn x /etc; fi')")"
check_eq "search after VAR= denied" yes "$(warm; denied "$(bash_ev 'LC_ALL=C grep -rn x /etc')")"
check_eq "search by full path denied" yes "$(warm; denied "$(bash_ev '/usr/bin/grep -rn x /etc')")"
check_eq "xargs grep denied" yes "$(warm; denied "$(bash_ev 'ls | xargs grep -l x')")"
check_eq "search in ( ) denied" yes "$(warm; denied "$(bash_ev '(grep -rn x /etc)')")"
check_eq "search in <( ) denied" yes "$(warm; denied "$(bash_ev 'diff <(grep -rn x /etc) /dev/null')")"
check_eq "search in backticks denied" yes "$(warm; denied "$(bash_ev 'echo `grep -rn x /etc`')")"
check_eq "escaped quote does not hide a search" yes "$(warm; denied "$(bash_ev "echo don\\'t && grep -rn x . && echo 'y'")")"
check_eq "fd with no arguments denied" yes "$(warm; denied "$(bash_ev 'fd')")"
check_eq "Bash grep -rn denied" yes "$(warm; denied "$(bash_ev "grep -rn x $H")")"
check_eq "grep on piped input never counts" no "$(warm; denied "$(bash_ev "cat $H | grep x")")"
check_eq "Bash grep on a dir denied" yes "$(warm; denied "$(bash_ev "grep x /etc")")"
check_eq "Glob denied" yes "$(warm; denied "$(ev PreToolUse Glob)")"
check_eq "new prompt still blocks" yes "$(warm; denied "$(bash_ev 'git grep x')")"
check_eq "grep in text never counts" no "$(warm; denied "$(bash_ev 'echo use grep here'; bash_ev 'cat a.jsonl')")"
check_eq "find counts" yes "$(warm; denied "$(bash_ev 'find . -name q')")"
check_eq "Agent ends the count" no "$(warm; ev PreToolUse Agent; denied "$(ev PreToolUse Grep)")"
check_eq "subagent never counts" no "$(prompt; denied "$(for i in 1 2 3; do ev PreToolUse Grep '{"agent_id":"a"}'; done)")"
check_eq "subagent does not unblock main" yes "$(warm; ev PreToolUse Grep '{"agent_id":"a"}' >/dev/null; denied "$(ev PreToolUse Grep)")"
parallel() { warm; local o; o=$(for i in 1 2 3 4 5 6; do ev PreToolUse Grep & done; wait); grep -o '"deny"' <<<"$o" | wc -l | tr -d ' '; }
check_eq "parallel: all denied" 6 "$(parallel)"
pathesc() { local SID=../x; prompt; [ ! -e "$TMP/x" ]; }
check "session id cannot escape tmpdir" pathesc
private() { on; prompt; local d="$TMP/delegate-nudge-$(id -u)"; [ -f "$d/s1" ] && [ "$(ls -ld "$d" | cut -c1-10)" = drwx------ ]; }
check "the counter lives in a private per-user dir" private
planted() {
  local d="$TMP/delegate-nudge-$(id -u)"; rm -rf "$d"; mkdir -p "$TMP/victim"; ln -s "$TMP/victim" "$d"; on; prompt
  local ok=1; [ -z "$(ls -A "$TMP/victim")" ] || ok=0; rm "$d"; [ $ok -eq 1 ]
}
check "a planted symlink dir is never written through" planted
open_dir() {
  local d="$TMP/delegate-nudge-$(id -u)"; rm -rf "$d"; mkdir -p "$d"; chmod 777 "$d"; on; prompt
  local ok=1; [ -z "$(ls -A "$d")" ] || ok=0; rm -rf "$d"; [ $ok -eq 1 ]
}
check "a dir others can write is never used" open_dir
check_eq "bad JSON exits 0" 0 "$(echo nope | node "$H"; echo $?)"

third() { warm; ev PreToolUse Grep; }
off() { printf '%s' '{"experimental":{"steward":false}}' >"$CLAUDE_CONFIG_DIR/claudzilla.json"; }
gate_default() { rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"; [ "$(denied "$(third)")" = yes ]; }
check "gate: on by default" gate_default
gate_off() { off; prompt; local i o; for i in 1 2 3; do o=$(ev PreToolUse Grep); [ -z "$o" ] || return 1; done; }
check "gate: false turns it off" gate_off
nonfalse() { printf '%s' '{"experimental":{"steward":"false"}}' >"$CLAUDE_CONFIG_DIR/claudzilla.json"; [ "$(denied "$(third)")" = yes ]; }
check "gate: non-false value stays on" nonfalse
on_blocks() { on; [[ "$(third)" == *'"permissionDecision":"deny"'* ]]; }
check "gate: on blocks the third search" on_blocks
evalwins() { on; [ "$(denied "$(EVAL_ROUTING=off third)")" = no ]; }
check "gate: EVAL_ROUTING=off wins" evalwins
msg_explore() { on; [[ "$(third)" == *Explore* ]]; }
check "message: names the Explore fallback" msg_explore
msg_name() { on; [[ "$(third)" == *'"permissionDecisionReason":"steward: Third search'* ]]; }
check "message: starts with steward:" msg_name
msg_mention() { on; [[ "$(third)" == *'*steward: blocked my third search;'* ]]; }
check "message: asks for the steward line in the reply" msg_mention
nolog() { on; third >/dev/null; [ -z "$(find "$TMP/cfg" -name 'delegate-nudge-denies.log')" ]; }
check "no deny log" nolog

# Rewrites of a search over a glob or several folders count; reads of named files and command-output filters stay free.
mkdir -p "$TMP/w/a" "$TMP/w/b"; : >"$TMP/w/a/1.yml"; : >"$TMP/w/a/2.yml"; : >"$TMP/w/b/3.yml"
W="$TMP/w"
dn() { warm; denied "$(CWD="$W" bash_ev "$1")"; }
check_eq "cat glob | grep denied" yes "$(dn 'cat a/*.yml | grep x')"
check_eq "sed over a glob denied" yes "$(dn "sed -n '/x/p' a/*.yml")"
check_eq "awk over a glob denied" yes "$(dn "awk '/x/' a/*.yml")"
check_eq "git ls-files | grep denied" yes "$(dn 'git ls-files | grep x')"
check_eq "git ls-files with a quoted glob denied" yes "$(dn "git ls-files '*.sh'")"
check_eq "ls two dirs | grep denied" yes "$(dn 'ls a b | grep x')"
check_eq "ls -R | grep denied" yes "$(dn 'ls -R a | grep x')"
check_eq "tree denied" yes "$(dn 'tree')"
check_eq "head of a glob | grep denied" yes "$(dn 'head -5 a/*.yml | grep x')"
check_eq "cat one file | grep allowed" no "$(dn 'cat a/1.yml | grep x')"
check_eq "git diff | grep allowed" no "$(dn 'git diff | grep x')"
check_eq "sed on one file allowed" no "$(dn 'sed -n 1,5p a/1.yml')"
check_eq "sed -i on two files allowed" no "$(dn "sed -i 's/a/b/' a/1.yml a/2.yml")"
check_eq "sed --in-place over a glob allowed" no "$(dn "sed --in-place 's/a/b/' a/*.yml")"
check_eq "sed -Ei over a glob allowed" no "$(dn "sed -Ei 's/a/b/' a/*.yml")"
check_eq "awk on one file allowed" no "$(dn "awk '/x/' a/1.yml")"
check_eq "awk on two named files allowed" no "$(dn "awk '/x/' a/1.yml a/2.yml")"
check_eq "cat of named files | grep -v allowed" no "$(dn "cat a/1.yml a/2.yml b/3.yml | grep -v '^---'")"
check_eq "git ls-files | head allowed" no "$(dn 'git ls-files | head -50')"
check_eq "ls of a glob | awk fields allowed" no "$(dn "ls -l a/*.yml | awk '{print \$5}'")"
check_eq "glob | grep -v allowed" no "$(dn 'cat a/*.yml | grep -v x')"
check_eq "cat glob | sed -n pattern denied" yes "$(dn "cat a/*.yml | sed -n '/x/p'")"
check_eq "ls one dir | grep allowed" no "$(dn 'ls /tmp | grep x')"
check_eq "ls -lrt one dir | grep allowed" no "$(dn 'ls -lrt a | grep x')"
check_eq "git ls-files --error-unmatch one file allowed" no "$(dn 'git ls-files --error-unmatch a/1.yml')"
check_eq "grep with a quoted space in one file allowed" no "$(dn 'grep -n "a b" a/1.yml')"
msg_skip() { on; [[ "$(third)" == *"Never skip the lookup"* ]]; }
check "message: says never skip the lookup" msg_skip

bigdrain() {
  local big="$TMP/big.json"
  off
  node -e 'process.stdout.write(JSON.stringify({session_id:"s1",hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:"x".repeat(200000)}}))' >"$big"
  local o; o=$(node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1],"utf8"))' "$big" | node "$H"; echo "rc=${PIPESTATUS[*]}")
  [ "$o" = "rc=0 0" ]
}
check "gate: off drains large input" bigdrain
broken() {
  mkdir -p "$TMP/solo"; cp "$H" "$TMP/solo/delegate-nudge.mjs"; on
  local o rc; o=$(HOOK="$TMP/solo/delegate-nudge.mjs" third); rc=$?
  [ $rc -eq 0 ] && [ -z "$o" ]
}
check "gate: broken loader fails open" broken
nosid() {
  on; local SID="" o="" i
  for i in 1 2 3; do o+=$(ev PreToolUse Grep); done
  [ -z "$o" ] && [ ! -e "$TMP/delegate-nudge-$(id -u)/undefined" ]
}
check "no session id: never counts" nosid

# settings commands: node always starts, because the hook reads the default itself
mkdir -p "$TMP/bin"; printf '#!/bin/sh\ncat > "%s/node.in"\necho called >> "%s/node.rec"\n' "$TMP" "$TMP" >"$TMP/bin/node"; chmod +x "$TMP/bin/node"
gate_cmd() { REPO="$REPO" node -p 'const h=require(process.env.REPO+"/settings.base.json").hooks; [h.UserPromptSubmit, h.PreToolUse].flat().flatMap(e=>e.hooks).map(x=>x.command).filter(c=>c.includes("delegate-nudge")).join("\n")' ; }
ungated() {
  local c rc=0
  while IFS= read -r c; do
    rm -f "$TMP/node.rec" "$TMP/node.in"; rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"
    echo '{"x":1}' | PATH="$TMP/bin:$PATH" sh -c "$c"
    [ -e "$TMP/node.rec" ] && [ "$(cat "$TMP/node.in")" = '{"x":1}' ] || rc=1
  done <<<"$(gate_cmd)"
  [ "$(gate_cmd | wc -l | tr -d " ")" = 2 ] && return $rc
}
check "settings: both nudge commands start node with no config, pass stdin" ungated

summary delegate-nudge
