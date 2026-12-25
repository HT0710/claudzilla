#!/usr/bin/env bash
# Experimental loader tests: hook mode and --list against a fake clone.
#   bash tests/experimental.test.sh
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$TMP"' EXIT
. "$REPO/tests/lib.sh"
CL="$TMP/clone"; FEAT="$CL/claude/experimental"; SCRIPT="$CL/claude/hooks/experimental.mjs"
export CLAUDE_CONFIG_DIR="$TMP/cfg"
fresh() {
  rm -rf "$TMP/clone" "$TMP/cfg" "$TMP/my cfg"
  mkdir -p "$FEAT" "$CL/claude/hooks" "$CLAUDE_CONFIG_DIR"
  cp "$REPO/claude/hooks/experimental.mjs" "$SCRIPT"; cp "$REPO/claude/hooks/notes.mjs" "$CL/claude/hooks/"
  printf '# Alpha\n\nFirst feature.\n\nAlpha body.\n' >"$FEAT/alpha.md"
  printf '# Beta\n\nSecond feature.\n\nBeta body.\n' >"$FEAT/beta.md"
  : >"$FEAT/empty.md"
  echo x >"$FEAT/Bad-name.md"; echo x >"$FEAT/notes.txt"
}
conf() { printf '%s' "$1" >"$CLAUDE_CONFIG_DIR/claudzilla.json"; }
ctx() { node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).hookSpecificOutput.additionalContext)'; }
ALPHA=$(printf '# Alpha\n\nFirst feature.\n\nAlpha body.')
BETA=$(printf '# Beta\n\nSecond feature.\n\nBeta body.')

fresh
out=$(node "$SCRIPT" 2>&1); rc=$?
check "hook: nothing on prints nothing" [ -z "$out" -a $rc -eq 0 ]

fresh; conf '{"experimental":{"alpha":true}}'
out=$(node "$SCRIPT")
check "hook: one on prints its text" [ "$(node -e 'const o=JSON.parse(process.argv[1]).hookSpecificOutput;process.stdout.write(o.hookEventName)' "$out")" = SessionStart -a "$(ctx <<<"$out")" = "$ALPHA" ]

fresh; conf '{"experimental":{"alpha":true,"beta":true}}'
check "hook: two on, alphabetical, blank line between" [ "$(node "$SCRIPT" | ctx)" = "$ALPHA"$'\n\n'"$BETA" ]

fresh; conf '{"experimental":{"alpha":"true","beta":1}}'
check "hook: non-true values are off" [ -z "$(node "$SCRIPT")" ]

dflt() { fresh; printf '# Routed\n\nDefault-on feature.\n\nRouted body.\n' >"$FEAT/steward.md"; [ -n "${1:-}" ] && conf "$1"; node "$SCRIPT" | ctx; }
check "hook: default-on feature is on with no config" [ "$(dflt)" = $'# Routed\n\nDefault-on feature.\n\nRouted body.' ]
check "hook: false turns a default-on feature off" [ -z "$(dflt '{"experimental":{"steward":false}}')" ]
check "hook: non-false value keeps a default-on feature on" [ -n "$(dflt '{"experimental":{"steward":"false"}}')" ]

fresh; conf '{'
out=$(node "$SCRIPT"); rc=$?
check "hook: invalid JSON is off" [ -z "$out" -a $rc -eq 0 ]

fresh; conf '{"experimental":true}'
out=$(node "$SCRIPT"); rc=$?
check "hook: experimental not an object is off" [ -z "$out" -a $rc -eq 0 ]

fresh; conf '{"experimental":{"empty":true}}'
check "hook: empty feature file skipped" [ -z "$(node "$SCRIPT")" ]

fresh; conf '{"experimental":{"../../cfg/secret":true}}'; echo secret >"$TMP/cfg/secret.md"
check "hook: traversal key loads nothing" [ -z "$(node "$SCRIPT")" ]

fresh; conf '{"experimental":{"gone":true}}'
out=$(node "$SCRIPT" 2>&1); rc=$?
check "hook: key with no feature file is ignored" [ -z "$out" -a $rc -eq 0 ]

fresh; conf '{"experimental":{"Bad-name":true}}'
check "hook: bad file name is not a feature" [ -z "$(node "$SCRIPT")" ]

fresh; export CLAUDE_CONFIG_DIR="$TMP/my cfg"; mkdir -p "$CLAUDE_CONFIG_DIR"; conf '{"experimental":{"alpha":true}}'
check "hook: config dir with a space" grep -qF 'Alpha body.' <(node "$SCRIPT")
export CLAUDE_CONFIG_DIR="$TMP/cfg"

fresh; conf '{"experimental":{"alpha":true}}'; mkdir -p "$TMP/cfg/hooks"; ln -s "$SCRIPT" "$TMP/cfg/hooks/experimental.mjs"
check "hook: runs through a symlink" [ "$(node "$TMP/cfg/hooks/experimental.mjs")" = "$(node "$SCRIPT")" -a -n "$(node "$SCRIPT")" ]

fresh; conf '{"experimental":{"alpha":true}}'
check_eq "list: ids, descriptions, state" '[{"id":"alpha","description":"First feature.","on":true,"default":false},{"id":"beta","description":"Second feature.","on":false,"default":false},{"id":"empty","description":"","on":false,"default":false}]' "$(node "$SCRIPT" --list)"

fresh; cp "$REPO/claude/experimental/steward.md" "$REPO/claude/experimental/chancery.md" "$FEAT/"
check_eq "list: default marks steward and chancery only" 'alpha:false steward:true chancery:true' "$(node "$SCRIPT" --list | node -e 'const l=JSON.parse(require("fs").readFileSync(0,"utf8"));const d=Object.fromEntries(l.map(f=>[f.id,f.default]));process.stdout.write(["alpha","steward","chancery"].map(i=>i+":"+d[i]).join(" "))')"

fresh; rm -f "$FEAT"/*.md; cp "$REPO"/claude/experimental/*.md "$FEAT/"
check_eq "list: releases per feature" 'baton:1.10:1.13 bursar:1.11:null chancery:1.10:1.11 steward:1.8:1.9 stylus:1.13:null vigil:1.12:null' "$(node "$SCRIPT" --list | node -e 'const l=JSON.parse(require("fs").readFileSync(0,"utf8"));process.stdout.write(l.map(f=>f.id+":"+f.since+":"+f.defaultSince).join(" "))')"
check_eq "list: every feature has since, defaultSince set exactly when default" 'true' "$(node "$SCRIPT" --list | node -e 'const l=JSON.parse(require("fs").readFileSync(0,"utf8"));process.stdout.write(String(l.length>0&&l.every(f=>/^\d+\.\d+$/.test(f.since)&&(f.defaultSince===null)===!f.default&&(f.default?/^\d+\.\d+$/.test(f.defaultSince):true))))')"

fresh; conf '{"experimental":{"stylus":true}}'; cp "$REPO/claude/experimental/stylus.md" "$FEAT/"
check "stylus: rule text not in the main SessionStart string" bash -c '! grep -qF "$(head -1 "$1")" <<<"$2"' _ "$FEAT/stylus.md" "$(node "$SCRIPT")"
check "stylus rule: a declined note write is not retried" grep -qF 'do not retry' "$REPO/claude/experimental/stylus.md"
check "stylus rule: Write when replaces the unasked limit" grep -qF 'replaces CLAUDE.md' "$REPO/claude/experimental/stylus.md"
check "stylus rule: the after-write italic line" grep -qF '*stylus:' "$REPO/claude/experimental/stylus.md"
check "stylus rule: writes use the Write or Edit tool, never Bash" grep -qF 'never Bash' "$REPO/claude/experimental/stylus.md"
check "stylus rule: delete moves that one file to the trash, never rm" grep -qF '`mv` that one file to `.trash/' "$REPO/claude/experimental/stylus.md"
check "stylus rule: a rewrite backs the note up under a dated name first" grep -qF '`cp` it to `.trash/<YYYYMMDD-HHMMSS> <file name>`; copy failed: no rewrite' "$REPO/claude/experimental/stylus.md"
check "stylus rule: a finished note goes to the trash in the same turn, unasked" grep -qF 'in the same turn, without asking, `mv`' "$REPO/claude/experimental/stylus.md"
check "stylus rule: check the index first" grep -qF 'Check the index first' "$REPO/claude/experimental/stylus.md"
check "stylus rule: never write a secret" grep -qF 'Never write a secret' "$REPO/claude/experimental/stylus.md"
check "stylus rule: no repo paths or machine names" bash -c '[ -f "$1" ] && ! grep -Eq "roadmap|how-i-work|/home/|claude/CLAUDE" "$1"' _ "$REPO/claude/experimental/stylus.md"
check "stylus rule: at most 2,800 characters" [ "$(node -e 'process.stdout.write(String([...require("fs").readFileSync(process.argv[1],"utf8")].length))' "$REPO/claude/experimental/stylus.md")" -le 2800 ]
check "stylus rule: no .txt left" bash -c '! grep -q "\.txt" "$1"' _ "$REPO/claude/experimental/stylus.md"
check "claude rule: notes are .md" bash -c '! grep -q "notes/<topic>\.txt" "$1"' _ "$REPO/claude/CLAUDE.md"

proj() { rm -rf "$TMP/$1"; mkdir -p "$TMP/$1/.claude/notes"; git -C "$TMP/$1" init -q -b main; echo "$TMP/$1"; }
start() { printf '{"cwd":"%s","transcript_path":"%s"}' "$1" "${2:-$TMP/none.jsonl}" | node "$SCRIPT" --subagent SessionStart; }
idx() { start "$@" | ctx | awk '/^Notes(: none yet in | \(short-term, in )/{p=1} p'; }
ago() { node -e 'const f=require("fs"),p=process.argv[1],t=Date.now()/1e3-Number(process.argv[2]);f.utimesSync(p,t,t)' "$1" "$2"; }
chars() { node -e 'process.stdout.write(String([...require("fs").readFileSync(0,"utf8")].length))'; }
fresh; cp "$REPO/claude/experimental/stylus.md" "$FEAT/"; conf '{"experimental":{"stylus":true}}'
N=$(proj index); NOTES=$N/.claude/notes
printf 'line of b\n' >"$NOTES/b.txt"; ago "$NOTES/b.txt" 7200
printf 'first line of a\n' >"$NOTES/a.txt"; ago "$NOTES/a.txt" 172800
printf 'not a note\n' >"$NOTES/old.log"
printf 'md note\n' >"$NOTES/c.md"; ago "$NOTES/c.md" 10800
check_eq "stylus index: newest first, with age and first line" '- b.txt · 2h · line of b
- c.md · 3h · md note
- a.txt · 2d · first line of a' "$(idx "$N" | grep '^- ')"
check "stylus index: header names the folder" has "$(idx "$N")" "Notes (short-term, in $NOTES/; read a body when the ask needs it):"
check "stylus index: only .txt and .md files are listed" bash -c 'grep -q "^- c.md" <<<"$1" && ! grep -q "old.log" <<<"$1"' _ "$(idx "$N")"
printf '\n\nreal first\n' >"$NOTES/blank.txt"
check "stylus index: a leading blank line is skipped" has "$(idx "$N")" "- blank.txt · now · real first"
printf '%0100d\n' 0 >"$NOTES/long.txt"
check_eq "stylus index: first line cut at 80 characters" 80 "$(idx "$N" | grep '^- long.txt' | node -e 'process.stdout.write(String(require("fs").readFileSync(0,"utf8").trim().split(" · ")[2].length))')"
head -c 2000000 /dev/zero | tr '\0' x >"$NOTES/huge.txt"
check "stylus index: a 2 MB note adds one short line" bash -c 'l=$(grep "^- huge.txt" <<<"$1"); [ -n "$l" ] && [ "${#l}" -lt 120 ] && grep -q "^- b.txt" <<<"$1"' _ "$(idx "$N")"
mkdir "$NOTES/dir.txt"
check "stylus index: a directory named .txt is not listed" bash -c 'grep -q "^- b.txt" <<<"$1" && ! grep -q "dir.txt" <<<"$1"' _ "$(idx "$N")"
printf '{"type":"summary"}\n' >"$TMP/nocwd.jsonl"
check "stylus start: transcript without a cwd row falls back to the hook cwd" has "$(start "$N" "$TMP/nocwd.jsonl" | ctx)" "in $NOTES/; read"
C=$(proj cap); for i in $(seq 21); do printf 'note %s\n' "$i" >"$C/.claude/notes/n$i.txt"; done
check "stylus cap: 20 notes listed, then the rest counted" bash -c '[ "$(grep -c "^- " <<<"$1")" -eq 20 ] && grep -qxF "…and 1 more" <<<"$1"' _ "$(idx "$C")"
E=$(proj empty); rm -rf "$E/.claude/notes"
check_eq "stylus index: none yet line" "Notes: none yet in $E/.claude/notes." "$(idx "$E")"
check "stylus index: rule text prints with no notes" has "$(start "$E" | ctx)" "$(head -1 "$FEAT/stylus.md")"
W=$(proj wtmain); printf 'main note\n' >"$W/.claude/notes/m.txt"; git -C "$W" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
git -C "$W" worktree add -q "$TMP/wtlinked" -b wt
check "stylus worktree: linked session lists the main clone's notes" has "$(idx "$TMP/wtlinked")" "in $W/.claude/notes/; read"
NR="$N/nested"; mkdir -p "$NR"; git -C "$NR" init -q; TX="$TMP/cd.jsonl"; printf '{"cwd":"%s"}\n' "$N" >"$TX"
check "stylus cd: nested repo keeps the start folder" has "$(start "$NR" "$TX" | ctx)" "in $NOTES/; read"
check "stylus cd: the nested repo's own folder is not used" bash -c '! grep -qF "$2" <<<"$1"' _ "$(start "$NR" "$TX" | ctx)" "$NR/.claude/notes"
check "stylus start: missing transcript falls back to the hook cwd" has "$(start "$N" "$TMP/missing.jsonl" | ctx)" "in $NOTES/; read"
NCD=$(proj cdhost); mkdir -p "$NCD/nested/.claude/notes"; printf 'n\n' >"$NCD/nested/.claude/notes/n.txt"; git -C "$NCD/nested" init -q
check "stylus start: missing transcript and a nested cwd use the nested repo (known limit)" has "$(start "$NCD/nested" "$TMP/missing.jsonl" | ctx)" "in $NCD/nested/.claude/notes/; read"
P0=$TMP/plain; rm -rf "$P0"; mkdir -p "$P0/.claude/notes"; printf 'plain note\n' >"$P0/.claude/notes/p.txt"
check "stylus outside git: folder is the start dir" has "$(idx "$P0")" "in $P0/.claude/notes/; read"
conf '{"experimental":{"stylus":false}}'
check "stylus off: SessionStart prints nothing" [ -z "$(start "$N")" ]
conf '{"experimental":{"stylus":true}}'
cp "$REPO"/claude/experimental/{bursar,vigil}.md "$FEAT/"; conf '{"experimental":{"stylus":true,"vigil":true,"bursar":true}}'
D="$TMP/$(printf 'deep-folder-%.0s' {1..8})"; mkdir -p "$D/.claude/notes"; git -C "$D" init -q -b main
for i in $(seq 20); do printf 'x\n' >"$D/.claude/notes/$(printf '%0200d' "$i").txt"; done
check "stylus budget: second string under 10,000 characters with long names" [ "$(start "$D" | ctx | chars)" -lt 10000 ]
check "stylus budget: the index folds the rest into a …and N more line" has "$(idx "$D")" "…and"
own_stylus() {
  conf '{"experimental":{"stylus":true,"bursar":true}}'
  local a; a=$(node "$SCRIPT" --subagent SubagentStart)
  [[ "$a" == *'# Bursar'* ]] && [[ "$a" != *'Notes ('* ]] && [[ "$a" != *'Notes:'* ]] && [[ "$a" != *'# Stylus'* ]] && [[ "$(node "$SCRIPT")" != *'# Stylus'* ]]
}
check "stylus: SubagentStart keeps the rule text and index out" own_stylus
conf '{"experimental":{"stylus":true}}'
OUT=$TMP/outside.txt; printf 'OUTSIDE FIRST LINE\n' >"$OUT"; ln -s "$OUT" "$NOTES/link.txt"
check "stylus index: a symlinked note is not listed" bash -c '! grep -q "link.txt\|OUTSIDE" <<<"$1" && grep -q "^- b.txt" <<<"$1"' _ "$(idx "$N")"
check "stylus start: stdin null still prints the rule text" has "$(printf null | node "$SCRIPT" --subagent SessionStart | ctx)" "$(head -1 "$FEAT/stylus.md")"
mv "$CL/claude/hooks/notes.mjs" "$TMP/notes.bak"
check "stylus start: a missing notes.mjs still prints the rule text" has "$(start "$N" | ctx)" "$(head -1 "$FEAT/stylus.md")"
mv "$TMP/notes.bak" "$CL/claude/hooks/notes.mjs"

fresh; rm -rf "$FEAT"
out=$(node "$SCRIPT" --list); rc=$?
check "list: no features folder" [ "$out" = '[]' -a $rc -eq 0 ]

CFG() { printf '%s/claudzilla.json' "$CLAUDE_CONFIG_DIR"; }
has() { [[ $1 == *"$2"* ]] && echo y; }
jget() { node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(JSON.stringify(eval(process.argv[2])))' "$(CFG)" "$1"; }

fresh
node "$SCRIPT" --set alpha on; rc=$?
check "set: creates a missing file" [ $rc -eq 0 -a "$(jget j)" = '{"experimental":{"alpha":true}}' ]

node "$SCRIPT" --set alpha off
check_eq "set: off writes false" false "$(jget j.experimental.alpha)"

fresh; conf '{"install":{"skip":["hud"]},"rulesGuard":{"rules":{"tldr":"off"}}}'
node "$SCRIPT" --set alpha on
check_eq "set: keeps other keys" '[{"skip":["hud"]},{"rules":{"tldr":"off"}},true]' "$(jget '[j.install,j.rulesGuard,j.experimental.alpha]')"

fresh; conf '{"experimental":{"beta":true}}'
node "$SCRIPT" --set alpha on
check_eq "set: keeps other features" '[true,true]' "$(jget '[j.experimental.alpha,j.experimental.beta]')"

fresh; conf '{"experimental":true,"install":{}}'
node "$SCRIPT" --set alpha on
check_eq "set: replaces a non-object experimental" '[{"alpha":true},{}]' "$(jget '[j.experimental,j.install]')"

fresh; conf '{'
err=$(node "$SCRIPT" --set alpha on 2>&1 >/dev/null); rc=$?
check "set: invalid file refused" [ $rc -eq 2 -a "$(cat "$(CFG)")" = '{' -a "$(has "$err" 'is not valid JSON')" = y ]

fresh
err=$(node "$SCRIPT" --set nope on 2>&1 >/dev/null); rc=$?
check "set: unknown id refused" [ $rc -eq 3 -a "$err" = 'No experimental feature "nope". Known: alpha, beta, empty' -a ! -e "$(CFG)" ]

fresh
node "$SCRIPT" --set alpha maybe 2>/dev/null; rc=$?
check "set: bad state refused" [ $rc -eq 4 ]

fresh; mkdir -p "$TMP/dot"; printf '{}' >"$TMP/dot/claudzilla.json"; ln -s "$TMP/dot/claudzilla.json" "$(CFG)"
node "$SCRIPT" --set alpha on
check "set: writes through a symlink" [ -L "$(CFG)" -a "$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).experimental.alpha))' "$TMP/dot/claudzilla.json")" = true ]

has_alpha_only() { [[ "$(node "$SCRIPT" | ctx)" == *'Alpha body.'* ]]; }
fresh; conf '{"experimental":{"alpha":true}}'; mkdir "$FEAT/broken.md"
check "hook: unreadable feature file skipped" has_alpha_only
list_skips() { local o; o=$(node "$SCRIPT" --list) || return 1; [ "$(node -e 'const l=JSON.parse(process.argv[1]).map(f=>f.id);process.stdout.write(String(l.includes("alpha")&&!l.includes("broken")))' "$o")" = true ]; }
check "list: unreadable feature file skipped" list_skips

fresh; mkdir -p "$(CFG)"
err=$(node "$SCRIPT" --set alpha on 2>&1 >/dev/null); rc=$?
check "set: config path a directory fails cleanly" [ $rc -eq 1 -a "$(has "$err" 'Could not write')" = y -a -z "$(printf '%s\n' "$err" | grep '^    at ')" -a "${err:0:15}" = 'Could not write' ]

fresh; mkdir -p "$TMP/dang"; ln -s "$TMP/dang/new.json" "$(CFG)"
node "$SCRIPT" --set alpha on
check "set: dangling symlink stays a symlink" [ -L "$(CFG)" -a "$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).experimental.alpha))' "$TMP/dang/new.json")" = true ]

if [ "$(id -u)" != 0 ]; then
  fresh; conf '{}'; chmod 555 "$CLAUDE_CONFIG_DIR"
  err=$(node "$SCRIPT" --set alpha on 2>&1 >/dev/null); rc=$?
  chmod 755 "$CLAUDE_CONFIG_DIR"
  check "set: unwritable folder" [ $rc -eq 1 -a "$(cat "$(CFG)")" = '{}' -a "$(has "$err" 'Could not write')" = y ]
fi

fresh; node "$SCRIPT" --set alpha on
check "set then hook" grep -qF 'Alpha body.' <(node "$SCRIPT" | ctx)

bursar() { printf '# Bursar\n\nCost rule.\n\nBursar body.\n' >"$FEAT/bursar.md"; }
BURSAR=$(printf '# Bursar\n\nCost rule.\n\nBursar body.')
sub() { node "$SCRIPT" --subagent "$1"; }
evt() { node -e 'process.stdout.write(JSON.parse(process.argv[1]).hookSpecificOutput.hookEventName)' "$1"; }

fresh; bursar; conf '{"experimental":{"alpha":true,"bursar":true}}'
out=$(sub SubagentStart)
check_eq "subagent: SubagentStart prints bursar text alone" "SubagentStart|$BURSAR" "$(evt "$out")|$(ctx <<<"$out")"

fresh; bursar; conf '{"experimental":{"alpha":true,"bursar":true}}'
out=$(sub SessionStart)
check_eq "subagent: SessionStart arg prints bursar text alone" "SessionStart|$BURSAR" "$(evt "$out")|$(ctx <<<"$out")"

fresh; bursar; conf '{"experimental":{"bursar":true}}'
out=$(sub Stop); rc=$?
check "subagent: unknown event prints nothing" [ -z "$out" -a $rc -eq 0 ]

fresh; bursar
check "subagent: bursar off prints nothing, both events" [ -z "$(sub SubagentStart)$(sub SessionStart)" ]

fresh; bursar; printf '# Routed\n\nDefault-on feature.\n\nRouted body.\n' >"$FEAT/steward.md"
check "subagent: steward on prints nothing" [ -z "$(sub SubagentStart)" ]

fresh; bursar; conf '{'
out=$(sub SubagentStart); rc=$?
check "subagent: invalid JSON prints nothing" [ -z "$out" -a $rc -eq 0 ]

fresh; conf '{"experimental":{"bursar":true}}'
out=$(sub SubagentStart); rc=$?
check "subagent: missing bursar.md prints nothing" [ -z "$out" -a $rc -eq 0 ]

fresh; bursar; conf '{"experimental":{"alpha":true,"bursar":true}}'
check "session: main run leaves bursar out" not has "$(node "$SCRIPT")" 'Bursar body.'

fresh; bursar; conf '{"experimental":{"alpha":true}}'
check "session: bursar off prints no bursar text" not has "$(node "$SCRIPT")" 'Bursar body.'

# Hook additionalContext is capped at 10000 characters per string (code.claude.com/docs/en/hooks.md, "Output cap").
LIMIT=10000
RF="$REPO/claude/experimental"
fresh; rm -rf "$TMP/rcfg"; mkdir -p "$TMP/rcfg"
check_eq "repo: steward listed and on by default" y "$(has "$(CLAUDE_CONFIG_DIR="$TMP/rcfg" node "$REPO/claude/hooks/experimental.mjs" --list)" '{"id":"steward","description":"Picks, per task, whether to delegate to a subagent and at which model and effort.","on":true,"default":true,"since":"1.8","defaultSince":"1.9"}')"
check_eq "repo: baton listed and on by default" y "$(has "$(CLAUDE_CONFIG_DIR="$TMP/rcfg" node "$REPO/claude/hooks/experimental.mjs" --list)" '{"id":"baton","description":"Offers a fresh session with a handoff note at a finished step once context passes compactNudge.","on":true,"default":true,"since":"1.10","defaultSince":"1.13"}')"
each_under_limit() {
  local d="$TMP/allcfg" ids main sub sub2
  rm -rf "$d"; mkdir -p "$d"
  ids=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" --list | node -e 'const l=JSON.parse(require("fs").readFileSync(0,"utf8"));process.stdout.write(JSON.stringify({experimental:Object.fromEntries(l.map(f=>[f.id,true]))}))')
  printf '%s' "$ids" >"$d/claudzilla.json"
  main=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" | ctx) || return 1
  sub=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" --subagent SessionStart <<<"{\"cwd\":\"$d\"}" | ctx) || return 1
  sub2=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" --subagent SubagentStart | ctx) || return 1
  [ ${#main} -gt 0 ] && [ ${#main} -le $LIMIT ] && [ ${#sub} -le $LIMIT ] && [ ${#sub2} -le $LIMIT ] && [[ "$main" != *'Estimate counts the main chat'* ]] && [[ "$sub" == *'Estimate counts the main chat'* ]]
}
titled() { local f n=0; for f in "$RF"/*.md; do [ -f "$f" ] || return 1; [[ "$(head -n 1 "$f")" == "# "* ]] || return 1; n=1; done; [ $n -eq 1 ]; }
valid_names() { [ -d "$RF" ] && [ -n "$(ls "$RF")" ] && [ -z "$(ls "$RF" | grep -Ev '^[a-z][A-Za-z0-9]*\.md$')" ]; }
AR="$RF/steward.md"
no_machine_parts() { [ -f "$AR" ] && ! grep -Eq 'effort-eval-results|\$[0-9]|20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]|nested|1 or 2 searches' "$AR"; }
names_fallback() { grep -qF '`atlas`' "$AR" && grep -qF 'Explore' "$AR"; }
names_taster() { grep -qF '`taster`' "$AR"; }
names_notary() { grep -qF '`notary`' "$AR" && ! grep -qF 'You are a spec checker for one task' "$AR"; }
has_authority() { grep -qF 'counts as the user asking' "$AR" && grep -qF 'authorize setting `effort`' "$AR"; }
check "size: each SessionStart string under 10,000" each_under_limit
check "bursar: names the mapped line" grep -qF 'bursar: Mapped:' "$RF/bursar.md"
check "bursar: a priced go-ahead holds up to twice its price" grep -qF 'the total passes twice the approved price' "$RF/bursar.md"
own_vigil() {
  local d="$TMP/owncfg" a b c
  rm -rf "$d"; mkdir -p "$d"; printf '{"experimental":{"vigil":true}}' >"$d/claudzilla.json"
  a=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" --subagent SessionStart | ctx) || return 1
  b=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" --subagent SubagentStart)
  c=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs")
  [[ "$a" == *'# Vigil'* ]] && [ -z "$b" ] && [[ "$c" != *'# Vigil'* ]]
}
check "own: vigil in --subagent SessionStart only" own_vigil
sget() { node -e 'const s=require(process.argv[1]).hooks;process.stdout.write(JSON.stringify(eval(process.argv[2])))' "$REPO/settings.base.json" "$1" 2>/dev/null; }
jq1() { node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$1"; }
CMD='node "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/hooks/experimental.mjs" --subagent'
check_eq "settings: SubagentStart runs --subagent SubagentStart" "[1,null,$(jq1 "$CMD SubagentStart"),5]" "$(sget 'const g=s.SubagentStart;[g.length,g[0].matcher??null,g[0].hooks[0].command,g[0].hooks[0].timeout]')"
check_eq "settings: own SessionStart entry runs --subagent SessionStart" "[\"startup|clear|compact\",$(jq1 "$CMD SessionStart"),5]" "$(sget 'const g=s.SessionStart.find(g=>g.hooks.some(h=>h.command.endsWith("--subagent SessionStart")));[g.matcher,g.hooks[0].command,g.hooks[0].timeout]')"
check "repo: chancery listed and on by default" [ "$(CLAUDE_CONFIG_DIR="$TMP/rcfg" node "$REPO/claude/hooks/experimental.mjs" --list | node -e 'const f=JSON.parse(require("fs").readFileSync(0,"utf8")).find(f=>f.id==="chancery");process.stdout.write(String(f&&f.on===true))')" = true ]
check "repo: bursar listed and off by default" [ "$(CLAUDE_CONFIG_DIR="$TMP/rcfg" node "$REPO/claude/hooks/experimental.mjs" --list | node -e 'const f=JSON.parse(require("fs").readFileSync(0,"utf8")).find(f=>f.id==="bursar");process.stdout.write(String(f&&f.on===false))')" = true ]
check "repo: vigil listed and off by default" [ "$(CLAUDE_CONFIG_DIR="$TMP/rcfg" node "$REPO/claude/hooks/experimental.mjs" --list | node -e 'const f=JSON.parse(require("fs").readFileSync(0,"utf8")).find(f=>f.id==="vigil");process.stdout.write(String(f&&f.on===false&&f.default===false))')" = true ]
check_eq "settings: rules-guard sees Bash, ListAgents and SendMessage after a tool, SendMessage before" '["Skill|Bash|ListAgents|SendMessage",true]' "$(sget 'const rg=g=>g.hooks.some(h=>/rules-guard/.test(h.command));[s.PostToolUse.find(rg).matcher,s.PreToolUse.some(g=>g.matcher==="SendMessage"&&rg(g))]')"
check "repo: every feature starts with a title line" titled
check "repo: every feature file name is a valid id" valid_names
check "steward feature: no machine-only parts" no_machine_parts
check "steward feature: names the fallback" names_fallback
check "steward feature: names taster" names_taster
check "steward feature: names notary without inline spec checker" names_notary
check "steward feature: carries the authority lines" has_authority
check "steward feature: carries the naming rule" grep -qF 'kebab case' "$AR"

summary experimental
