#!/usr/bin/env bash
# Experimental loader tests: hook mode and --list against a fake clone.
#   bash tests/experimental.test.sh
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
. "$REPO/tests/lib.sh"
CL="$TMP/clone"; FEAT="$CL/claude/experimental"; SCRIPT="$CL/claude/hooks/experimental.mjs"
export CLAUDE_CONFIG_DIR="$TMP/cfg"
fresh() {
  rm -rf "$TMP/clone" "$TMP/cfg" "$TMP/my cfg"
  mkdir -p "$FEAT" "$CL/claude/hooks" "$CLAUDE_CONFIG_DIR"
  cp "$REPO/claude/hooks/experimental.mjs" "$SCRIPT"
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
check "stylus rule: delete with rm on that one file" grep -qF '`rm` on that one file' "$REPO/claude/experimental/stylus.md"
check "stylus rule: check the index first" grep -qF 'Check the index first' "$REPO/claude/experimental/stylus.md"
check "stylus rule: never write a secret" grep -qF 'Never write a secret' "$REPO/claude/experimental/stylus.md"
check "stylus rule: no repo paths or machine names" bash -c '[ -f "$1" ] && ! grep -Eq "roadmap|how-i-work|/home/|claude/CLAUDE" "$1"' _ "$REPO/claude/experimental/stylus.md"
check "stylus rule: at most 2,000 characters" [ "$(node -e 'process.stdout.write(String([...require("fs").readFileSync(process.argv[1],"utf8")].length))' "$REPO/claude/experimental/stylus.md")" -le 2000 ]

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
  sub=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" --subagent SessionStart | ctx) || return 1
  sub2=$(CLAUDE_CONFIG_DIR="$d" node "$REPO/claude/hooks/experimental.mjs" --subagent SubagentStart | ctx) || return 1
  [ ${#main} -gt 0 ] && [ ${#main} -le $LIMIT ] && [ ${#sub} -le $LIMIT ] && [ ${#sub2} -le $LIMIT ] && [[ "$main" != *'Estimate counts the main chat'* ]] && [[ "$sub" == *'Estimate counts the main chat'* ]]
}
titled() { local f n=0; for f in "$RF"/*.md; do [ -f "$f" ] || return 1; [[ "$(head -n 1 "$f")" == "# "* ]] || return 1; n=1; done; [ $n -eq 1 ]; }
valid_names() { [ -d "$RF" ] && [ -n "$(ls "$RF")" ] && [ -z "$(ls "$RF" | grep -Ev '^[a-z][A-Za-z0-9]*\.md$')" ]; }
AR="$RF/steward.md"
no_machine_parts() { [ -f "$AR" ] && ! grep -Eq 'effort-eval-results|\$[0-9]|20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]|nested|1 or 2 searches' "$AR"; }
names_fallback() { grep -qF '`atlas`' "$AR" && grep -qF 'Explore' "$AR"; }
names_taster() { grep -qF '`taster`' "$AR"; }
has_authority() { grep -qF 'counts as the user asking' "$AR" && grep -qF 'authorize setting `effort`' "$AR"; }
check "size: each SessionStart string under 10,000" each_under_limit
check "bursar: names the mapped line" grep -qF 'bursar: Mapped:' "$RF/bursar.md"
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
check "steward feature: carries the authority lines" has_authority
check "steward feature: carries the naming rule" grep -qF 'kebab case' "$AR"

summary experimental
