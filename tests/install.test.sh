#!/usr/bin/env bash
# Offline install tests. Every case runs install.sh against a throwaway HOME.
#   bash tests/install.test.sh
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
trap 'kill $(jobs -p) 2>/dev/null; exit 130' INT TERM   # stop running sections, then the EXIT trap cleans up
. "$REPO/tests/lib.sh"
q() { node -p "JSON.stringify(require(process.argv[1])$2)" "$1"; }
clean_env() { env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME "$@"; }   # never reach a real Windows side
run_install() { clean_env HOME="$1" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" >"$1/install.log" 2>&1; }
new_home() { mktemp -d "$TMP/home.XXXX"; }
notty() { perl -MPOSIX -e 'if (fork) { wait; exit $? >> 8 } POSIX::setsid(); exec @ARGV' "$@"; }   # run with no controlling terminal
seedbase() { mkdir -p "$1/.claude"; cp "$REPO/settings.base.json" "$1/.claude/.claudzilla-base.json"; }   # marks the home as an existing install
export CLAUDZILLA_FONT_URL="file://$TMP/nofont"   # never hit the network; font cases override
export CLAUDZILLA_TTY=/dev/null   # menu reads EOF = Full, so fresh cases need no terminal
export CLAUDZILLA_FONT=yes   # answer the font prompt; declined case overrides
key() { node -p 'const [f,c,k]=process.argv.slice(1);JSON.stringify(require(f).bindings.filter(b=>b.context===c).map(b=>b.bindings[k]).find(v=>v!==undefined))' "$1/.claude/keybindings.json" "$2" "$3" 2>/dev/null; }
inst() { local h=$1; shift; clean_env HOME="$h" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" "$@" >"$h/install.log" 2>&1; }
new_stub() {  # fake claude logs argv, prints list/mlist; fake rtk keeps deps offline
  local d; d=$(mktemp -d "$TMP/stub.XXXX")
  printf '#!/bin/sh\necho "$*" >> "$(dirname "$0")/log"\ngrep -qxF "$*" "$(dirname "$0")/fail" 2>/dev/null && exit 1\ncase "$1 $2 $3" in "plugin list"*) cat "$(dirname "$0")/list" ;; "plugin marketplace list") cat "$(dirname "$0")/mlist" ;; esac\n' > "$d/claude"
  printf '#!/bin/sh\n' > "$d/rtk"; chmod +x "$d/claude" "$d/rtk"; echo '[]' > "$d/list"; echo '[]' > "$d/mlist"; : > "$d/log"; echo "$d"
}
pinst() { local h=$1 s=$2; shift 2; clean_env HOME="$h" CLAUDZILLA_OFFLINE=0 PATH="$s:$PATH" bash "$REPO/install.sh" "$@" >"$h/install.log" 2>&1; }
FD=".local/share/fonts"; STYLES=("Regular" "Bold" "Italic" "Bold Italic")
stubs() {  # PATH stubs and font files several sections use; each section gets its own copy
local s
mkdir -p "$TMP/badfont"; for s in "${STYLES[@]}"; do echo tampered > "$TMP/badfont/MesloLGS NF $s.ttf"; done
mkdir -p "$TMP/linux" "$TMP/darwin"; printf '#!/bin/sh\necho Linux\n' > "$TMP/linux/uname"; printf '#!/bin/sh\necho Darwin\n' > "$TMP/darwin/uname"; chmod +x "$TMP/linux/uname" "$TMP/darwin/uname"
# WSL: stub the Windows side
WB="$TMP/winbin"; mkdir -p "$WB"; cp "$TMP/linux/uname" "$WB/"
cat > "$WB/cmd.exe" <<'S'
#!/bin/sh
printf 'C:\\Users\\u\\AppData\\Local\r\n'
S
cat > "$WB/wslpath" <<'S'
#!/bin/sh
case $1 in -u) echo "$WINLA" ;; -w) printf 'C:\\fonts\\%s\n' "$(basename "$2")" ;; esac
S
cat > "$WB/reg.exe" <<'S'
#!/bin/sh
printf '%s\n' "$*" >> "$REGLOG"
S
chmod +x "$WB"/*
# fc-list stubs: the host's own fonts must not decide these cases
mkdir -p "$TMP/nofc" "$TMP/fc"; printf '#!/bin/sh\n' > "$TMP/nofc/fc-list"; printf '#!/bin/sh\necho "MesloLGS Nerd Font Mono"\n' > "$TMP/fc/fc-list"; chmod +x "$TMP/nofc/fc-list" "$TMP/fc/fc-list"
}

# Each sec_* function is an independent group of cases; they run in parallel at the end of the file.
sec_basics() {
# --- content ---
check "content: no home paths" \
  bash -c "! grep -rqE '/home/|/Users/' '$REPO/claude' '$REPO/settings.base.json'"
check "content: no emails" \
  bash -c "! grep -rqE '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}' '$REPO/claude' '$REPO/settings.base.json' '$REPO/install.sh' '$REPO/README.md' '$REPO/CONFIGURATION.md'"
check "content: settings.base.json valid" node -e "require('$REPO/settings.base.json')"
mcpHooked() { node -e 'const t=process.argv[2],m=require(process.argv[1]).hooks.PreToolUse.map(e=>e.matcher);process.exit(m.some(x=>new RegExp(`^(?:${x})$`).test(t))?0:1)' "$1" "$2"; }
check "content: GitHub MCP PR tools hooked" mcpHooked "$REPO/settings.base.json" mcp__github__create_pull_request
notHooked() { ! mcpHooked "$@"; }
check "content: GitHub MCP reads not hooked" notHooked "$REPO/settings.base.json" mcp__github__get_pull_request
check "content: CLAUDE.md imports RTK via ~" grep -qx '@~/.claude/RTK.md' "$REPO/claude/CLAUDE.md"
check "content: CLAUDE.md imports local" grep -qx '@~/.claude/CLAUDE.local.md' "$REPO/claude/CLAUDE.md"
check "content: python.md scoped to Python files" bash -c "head -1 '$REPO/claude/rules/python.md' | grep -qx -e '---' && head -3 '$REPO/claude/rules/python.md' | grep -qx 'paths:'"
check "content: CLAUDE.md covers new Python projects" grep -q "New Python project before that" "$REPO/claude/CLAUDE.md"
check "content: hook cites superpowers.md by section" bash -c "grep -q 'superpowers.md Order' '$REPO/claude/hooks/rules-guard.mjs' && grep -q '^## Order' '$REPO/claude/rules/superpowers.md' && ! grep -q 'superpowers.md:[0-9]' '$REPO/claude/hooks/rules-guard.mjs'"
check "content: no CodeGraph section" bash -c "! grep -qi codegraph '$REPO/claude/CLAUDE.md'"
check "content: CLAUDE.md has no cost rule" bash -c "! grep -q 'Estimate counts the main chat' '$REPO/claude/CLAUDE.md'"
check "content: bursar.md holds the cost rule" grep -q 'Estimate counts the main chat' "$REPO/claude/experimental/bursar.md"
check "content: bursar.md has the near limit clause" grep -q 'near limit: continue' "$REPO/claude/experimental/bursar.md"
check "content: reviewNudge not documented under rules" bash -c "! grep -q '^| \`reviewNudge\`' '$REPO/CONFIGURATION.md'"
check "content: README documents every parse_args flag" bash -c "for f in \$(sed -n '/^parse_args/,/^}/p' '$REPO/install.sh' | grep -oE -e '--[a-z]+' | sort -u); do grep -q -e \"\\\`\$f\" '$REPO/README.md' || { echo missing \$f; exit 1; }; done"
check "content: no omc" bash -c "! grep -rqi omc '$REPO/claude' '$REPO/settings.base.json' '$REPO/README.md' '$REPO/CONFIGURATION.md'"
tour_texts() {
  local skill=$REPO/claude/skills/claudzilla-tour/SKILL.md line
  [ "$(grep -c '^\*\*Next:\*\* ' "$skill")" -eq 6 ] || return 1
  while IFS= read -r line; do
    grep -qF -- "$line" "$REPO/plugins/ballot/tests/ballot.test.ts" || { echo "not in the ballot test: $line"; return 1; }
  done < <(grep '^\*\*Next:\*\* ' "$skill")
  for line in "## Work, 1 of 6: a task from start to end" "## Work, 2 of 6: you stay in control" "## Work, 3 of 6: git and the guard" "## Screen, 4 of 6: what you see" "## Screen, 5 of 6: the margin's tabs" "## Use, 6 of 6: find your way later"; do
    grep -qF -- "$line" "$skill" || { echo "missing: $line"; return 1; }
  done
}
check "content: tour skill has six Next lines and its stop headings" tour_texts

# --- parts ---
check "parts: every base key/hook/plugin claimed exactly once" node "$REPO/tests/parts-check.mjs" "$REPO"
check_eq "parts: links == old LINKS set" "CLAUDE.md RTK.md agents/atlas.md agents/notary.md agents/taster.md hooks/actions.mjs hooks/agent-name.mjs hooks/claudzilla-update.sh hooks/cost-trace.mjs hooks/doctor.mjs hooks/experimental.mjs hooks/notes.mjs hooks/rules-guard.mjs hooks/trace.mjs hooks/trace.pl hooks/vigil.mjs hud rules skills/blueprint skills/claudzilla-compact skills/claudzilla-doctor skills/claudzilla-report skills/claudzilla-tour skills/pr skills/rule-review skills/workplan themes/claudzilla.json" "$(node -p 'Object.values(require(process.argv[1])).flatMap(p=>p.links||[]).sort().join(" ")' "$REPO/parts.json")"
H=$(new_home); run_install "$H"; cp -a "$H/.claude" "$H/before"; run_install "$H"
check "existing: re-run byte-identical" diff -r --exclude=.claudzilla-backup "$H/before" "$H/.claude"

# --- fresh machine ---
H=$(new_home); run_install "$H"; rc=$?
check "fresh: exit 0" [ "$rc" -eq 0 ]
for f in CLAUDE.md RTK.md rules themes/claudzilla.json hud agents/atlas.md agents/notary.md agents/taster.md hooks/claudzilla-update.sh hooks/cost-trace.mjs hooks/rules-guard.mjs hooks/experimental.mjs hooks/agent-name.mjs hooks/trace.mjs hooks/trace.pl hooks/vigil.mjs skills/pr skills/blueprint skills/workplan skills/rule-review skills/claudzilla-report skills/claudzilla-compact skills/claudzilla-doctor skills/claudzilla-tour hooks/doctor.mjs; do
  check "fresh: $f linked" [ "$(readlink "$H/.claude/$f")" = "$REPO/claude/$f" ]
done
H2=$(new_home); mkdir -p "$H2/.claude/skills/mine"; echo x > "$H2/.claude/skills/mine/SKILL.md"; run_install "$H2"
check_eq "skills: own skill kept" x "$(cat "$H2/.claude/skills/mine/SKILL.md")"
check "skills: pr linked beside own" [ "$(readlink "$H2/.claude/skills/pr")" = "$REPO/claude/skills/pr" ]
HB=$(new_home); mkdir -p "$HB/.claude/skills/blueprint"; echo blueprint > "$HB/.claude/skills/blueprint/SKILL.md"; run_install "$HB"
check "skills: own blueprint kept in backup" bash -c "grep -rqx blueprint '$HB/.claude/.claudzilla-backup'"
check "skills: blueprint linked over own" [ "$(readlink "$HB/.claude/skills/blueprint")" = "$REPO/claude/skills/blueprint" ]
HW=$(new_home); mkdir -p "$HW/.claude/skills/workplan"; echo workplan > "$HW/.claude/skills/workplan/SKILL.md"; run_install "$HW"
check "skills: own workplan kept in backup" bash -c "grep -rqx workplan '$HW/.claude/.claudzilla-backup'"
check "skills: workplan linked over own" [ "$(readlink "$HW/.claude/skills/workplan")" = "$REPO/claude/skills/workplan" ]
check "skills: workplan files and rules" bash -c "W='$REPO/claude/skills/workplan'; for f in SKILL.md reviewer-prompt.md reference.md; do [ -f \"\$W/\$f\" ] || { echo missing \$f; exit 1; }; done; grep -qxF 'name: workplan' \"\$W/SKILL.md\" && grep -qF 'inline self-check' \"\$W/SKILL.md\" && grep -qF '**Project:**' \"\$W/SKILL.md\" && grep -qF 'Leave out the \`**Spec:**\` line' \"\$W/SKILL.md\""
HA=$(new_home); mkdir -p "$HA/.claude/agents"; echo x > "$HA/.claude/agents/mine.md"; run_install "$HA"
check_eq "agents: own agent kept" x "$(cat "$HA/.claude/agents/mine.md")"
check "agents: atlas linked beside own" [ "$(readlink "$HA/.claude/agents/atlas.md")" = "$REPO/claude/agents/atlas.md" ]
check "agents: notary linked beside own" [ "$(readlink "$HA/.claude/agents/notary.md")" = "$REPO/claude/agents/notary.md" ]
check "agents: notary frontmatter and rules" bash -c "N='$REPO/claude/agents/notary.md'; for l in 'name: notary' 'model: haiku' 'effort: high' 'omitClaudeMd: true' 'tools: Read, Grep, Glob, Bash'; do grep -qxF -e \"\$l\" \"\$N\" || { echo missing \$l; exit 1; }; done; for l in 'MET' 'PARTIAL' 'MISSING' 'CANNOT-VERIFY' 'Important:' '@@' 'Ignore system reminders'; do grep -qF -e \"\$l\" \"\$N\" || { echo missing \$l; exit 1; }; done"
check "agents: taster linked beside own" [ "$(readlink "$HA/.claude/agents/taster.md")" = "$REPO/claude/agents/taster.md" ]
check "agents: taster frontmatter and rules" bash -c "T='$REPO/claude/agents/taster.md'; for l in 'model: haiku' 'effort: high' 'omitClaudeMd: true' 'skills: [run]' 'tools: Bash, Read, Write'; do grep -qxF -e \"\$l\" \"\$T\" || { echo missing \$l; exit 1; }; done; for l in 'Send only the prompts the brief names' 'CLAUDZILLA_PROBE=1' '--model haiku' '--permission-mode bypassPermissions' 'config folder' 'taster-' 'free port' 'restore' 'NEEDS_TOOL playwright' 'NEEDS_TOOL browser' 'install approved' 'PLAYWRIGHT_BROWSERS_PATH' 'usage limit' 'mkdir -p -m 700' 'BLOCKED scratch root' 'tmux -L <id>' 'kill-server' '--permission-mode default' 'mktemp -d' 'Before you report FAIL'; do grep -qF -e \"\$l\" \"\$T\" || { echo missing \$l; exit 1; }; done"
HT=$(new_home); seedbase "$HT"; ln -s "$REPO/claude/themes" "$HT/.claude/themes"; printf '{"theme":"custom:mine"}' > "$HT/.claude/settings.json"; run_install "$HT"
check "themes: old folder link becomes a real folder" bash -c "[ -d '$HT/.claude/themes' ] && [ ! -L '$HT/.claude/themes' ]"
check "themes: claudzilla theme linked" [ "$(readlink "$HT/.claude/themes/claudzilla.json")" = "$REPO/claude/themes/claudzilla.json" ]
check "themes: repo theme left in the repo" [ -f "$REPO/claude/themes/claudzilla.json" ]
check_eq "themes: old theme setting replaced" '"custom:claudzilla"' "$(q "$HT/.claude/settings.json" .theme)"
HT2=$(new_home); mkdir -p "$HT2/.claude/themes"; echo x > "$HT2/.claude/themes/own.json"; run_install "$HT2"
check_eq "themes: own theme kept" x "$(cat "$HT2/.claude/themes/own.json")"
check "themes: claudzilla linked beside own" [ "$(readlink "$HT2/.claude/themes/claudzilla.json")" = "$REPO/claude/themes/claudzilla.json" ]
ln -s "$REPO" "$TMP/repo-alias"; HT3=$(new_home); mkdir -p "$HT3/.claude"; ln -s "$TMP/repo-alias/claude/themes" "$HT3/.claude/themes"; run_install "$HT3"
check "themes: old link by another path, repo theme left a file" bash -c "[ -f '$REPO/claude/themes/claudzilla.json' ] && [ ! -L '$REPO/claude/themes/claudzilla.json' ]"
check "themes: old link by another path, claudzilla linked" [ "$(readlink "$HT3/.claude/themes/claudzilla.json")" = "$REPO/claude/themes/claudzilla.json" ]
HT4=$(new_home); mkdir -p "$HT4/.claude"; ln -s "$TMP/gone/claude/themes" "$HT4/.claude/themes"; run_install "$HT4"; rc=$?
check "themes: dead old link, exit 0" [ "$rc" -eq 0 ]
check "themes: dead old link, claudzilla linked" [ "$(readlink "$HT4/.claude/themes/claudzilla.json")" = "$REPO/claude/themes/claudzilla.json" ]
check "themes: dead old link kept in backup" bash -c "ls -d '$HT4'/.claude/.claudzilla-backup/*/themes >/dev/null"
check "fresh: CLAUDE.local.md created" [ -f "$H/.claude/CLAUDE.local.md" ]
check "fresh: settings == base + ponytail seed" [ "$(node -p 'const j=require(process.argv[1]);delete j.pluginConfigs["ponytail@ponytail"];if(!Object.keys(j.pluginConfigs).length)delete j.pluginConfigs;JSON.stringify(j)' "$H/.claude/settings.json")" = "$(q "$REPO/settings.base.json" '')" ]
check_eq "fresh: permissions ask by default" '"default"' "$(q "$H/.claude/settings.json" .permissions.defaultMode)"
check_eq "fresh: no bypass-prompt skip" undefined "$(q "$H/.claude/settings.json" .skipDangerousModePermissionPrompt)"
check "fresh: update hook in settings" grep -q 'claudzilla-update.sh' "$H/.claude/settings.json"
ssMatcher() { node -e 'const [p,re,m]=process.argv.slice(1),e=require(p).hooks.SessionStart.filter(x=>x.hooks.some(h=>new RegExp(re).test(h.command)));process.exit(e.length===1&&e[0].matcher===m?0:1)' "$H/.claude/settings.json" "$1" "$2"; }
check "fresh: update hook runs on startup and /clear" ssMatcher claudzilla-update 'startup|clear'
check "fresh: rule-review nudge stays startup only" ssMatcher 'rule-review/scan' startup
check "fresh: nudge hook in settings" grep -q 'rule-review/scan.mjs\\" --nudge' "$H/.claude/settings.json"
nudge_cmd=$(node -p 'require(process.argv[1]).hooks.SessionStart.flatMap(e=>e.hooks).find(h=>h.command.includes("--nudge")).command' "$H/.claude/settings.json" 2>/dev/null)
mkdir -p "$H/.claude/projects"
run_nudge() { [ -n "$nudge_cmd" ] && echo '{}' | env -u CLAUDE_CONFIG_DIR HOME="$H" sh -c "$nudge_cmd"; }
check "fresh: nudge hook runs from install" run_nudge
RS="$H/.claude/.claudzilla-rules.json"
rule_ids() { node --input-type=module -e "import { DEFAULTS } from '$REPO/claude/hooks/rules-guard.mjs'; console.log(Object.keys(DEFAULTS.rules).sort().join(','))" </dev/null; }
check "fresh: every rule stamped" [ "$(node -p "Object.keys(require('$RS')).sort().join(',')" 2>/dev/null)" = "$(rule_ids)" ]
node -e 'const f=process.argv[1],s=require(f);s.tldr="2001-01-01T00:00:00.000Z";s.emoji=5;delete s.pushVerify;require("fs").writeFileSync(f,JSON.stringify(s))' "$RS" 2>/dev/null
run_install "$H"
check_eq "rerun: rule date kept" 2001-01-01T00:00:00.000Z "$(node -p "require('$RS').tldr" 2>/dev/null)"
check "rerun: missing rule stamped" node -e 'process.exit(/^\d{4}-\d\d-\d\dT.*Z$/.test(require(process.argv[1]).pushVerify) ? 0 : 1)' "$RS"
check "rerun: non-string stamp restamped" node -e 'process.exit(/^\d{4}-\d\d-\d\dT.*Z$/.test(require(process.argv[1]).emoji) ? 0 : 1)' "$RS"
H3=$(new_home); mkdir -p "$H3/.claude/.claudzilla-rules.json"; run_install "$H3"; rc=$?
check "stamp fail: install still exits 0" [ "$rc" -eq 0 ]
check "stamp fail: warns" grep -q 'rule dates not saved' "$H3/install.log"
check "stamp fail: install finishes" grep -q 'claudzilla installed' "$H3/install.log"
check "fresh: rules-guard hook in settings" grep -q 'rules-guard.mjs' "$H/.claude/settings.json"
check "fresh: experimental hook in settings" grep -q 'experimental.mjs' "$H/.claude/settings.json"
check "fresh: agent-name hook in settings" grep -q 'agent-name.mjs' "$H/.claude/settings.json"
check "fresh: doctor hook in settings" grep -q 'doctor.mjs' "$H/.claude/settings.json"
check "fresh: doctor hook runs on startup, /clear and resume" ssMatcher doctor.mjs 'startup|clear|resume'
check_eq "fresh: agent teams 0 from base" '"0"' "$(q "$H/.claude/settings.json" .env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS)"
HT=$(new_home); mkdir -p "$HT/.claude"; echo '{"env":{"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS":"1"}}' > "$HT/.claude/settings.overrides.json"; run_install "$HT"
check_eq "overrides: a user's 1 wins over base 0" '"1"' "$(q "$HT/.claude/settings.json" .env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS)"
echo '{"experimental":{"steward":true}}' > "$H/.claude/claudzilla.json"
check "fresh: experimental hook finds features via link" bash -c "CLAUDE_CONFIG_DIR='$H/.claude' node '$H/.claude/hooks/experimental.mjs' </dev/null | grep -q 'Steward'"
old_display() {  # a home from before md-display.pl was removed: its link, and its entry in the settings and the record
  seedbase "$1"; mkdir -p "$1/.claude/hooks"; ln -s "$REPO/claude/hooks/md-display.pl" "$1/.claude/hooks/md-display.pl"
  node -e 'const fs=require("fs"),[r,s]=process.argv.slice(1),j=JSON.parse(fs.readFileSync(r,"utf8"));j.hooks.MessageDisplay=[{hooks:[{type:"command",command:"perl \"${CLAUDE_CONFIG_DIR:-$HOME/.claude}/hooks/md-display.pl\""}]}];for(const f of [r,s])fs.writeFileSync(f,JSON.stringify(j,null,2))' "$1/.claude/.claudzilla-base.json" "$1/.claude/settings.json"
}
no_display() { [ ! -L "$1/.claude/hooks/md-display.pl" ] && ! grep -q 'MessageDisplay\|md-display' "$1/.claude/settings.json"; }
HD=$(new_home); old_display "$HD"; run_install "$HD"
check "upgrade: md-display link and settings entry removed" no_display "$HD"
HD=$(new_home); old_display "$HD"; inst "$HD" --uninstall --yes
check "uninstall: md-display link removed" [ ! -L "$HD/.claude/hooks/md-display.pl" ]
old_nudge() {  # the same for delegate-nudge.mjs, which sat beside other hooks on two events
  seedbase "$1"; mkdir -p "$1/.claude/hooks"; ln -s "$REPO/claude/hooks/delegate-nudge.mjs" "$1/.claude/hooks/delegate-nudge.mjs"
  node -e 'const fs=require("fs"),[r,s]=process.argv.slice(1),j=JSON.parse(fs.readFileSync(r,"utf8")),hooks=[{type:"command",command:"exec node \"${CLAUDE_CONFIG_DIR:-$HOME/.claude}/hooks/delegate-nudge.mjs\"",timeout:5}];j.hooks.UserPromptSubmit.push({hooks});j.hooks.PreToolUse.unshift({matcher:"Bash|Grep|Glob|Agent",hooks});for(const f of [r,s])fs.writeFileSync(f,JSON.stringify(j,null,2))' "$1/.claude/.claudzilla-base.json" "$1/.claude/settings.json"
}
HD=$(new_home); old_nudge "$HD"; run_install "$HD"
check "upgrade: delegate-nudge link removed" [ ! -L "$HD/.claude/hooks/delegate-nudge.mjs" ]
check_eq "upgrade: only the delegate-nudge entries leave the settings" "$(q "$REPO/settings.base.json" .hooks)" "$(q "$HD/.claude/settings.json" .hooks)"
HD=$(new_home); old_nudge "$HD"; inst "$HD" --uninstall --yes
check "uninstall: delegate-nudge link removed" [ ! -L "$HD/.claude/hooks/delegate-nudge.mjs" ]
check_eq "uninstall: delegate-nudge settings entries removed" "" "$(grep delegate-nudge "$HD/.claude/settings.json" 2>/dev/null)"
HD=$(new_home); seedbase "$HD"; mkdir -p "$HD/.claude/hooks"; ln -s "$TMP/own.mjs" "$HD/.claude/hooks/delegate-nudge.mjs"; run_install "$HD"
check_eq "upgrade: a user's own link at the retired path stays" "$TMP/own.mjs" "$(readlink "$HD/.claude/hooks/delegate-nudge.mjs")"
check "fresh: one unfiltered Bash rules-guard hook" node -e 'const h=require(process.argv[1]).hooks.PreToolUse.filter(e=>e.matcher==="Bash").flatMap(e=>e.hooks).filter(x=>/rules-guard/.test(x.command));process.exit(h.length===1&&!h[0].if?0:1)' "$H/.claude/settings.json"
check "fresh: rtk hook kept once" [ "$(grep -c 'rtk hook claude' "$H/.claude/settings.json")" -eq 1 ]
check "fresh: no backup dir" [ ! -e "$H/.claude/.claudzilla-backup" ]
sl=$(cd /tmp && clean_env HOME="$H" sh -c "$(node -p 'require(process.argv[1]).statusLine.command' "$H/.claude/settings.json")" \
     <<<'{"cwd":"/tmp","session_id":"t","model":{"display_name":"M"}}' 2>/dev/null | perl -pe 's/\e\[[0-9;]*m//g')  # hud colours letters one by one
check "fresh: statusline shows ctx" grep -q '^ctx ' <<<"$sl" || printf '%s\n' "$sl" | sed -n 1,8p >&2

# --- existing machine with its own extras ---
H=$(new_home); S="$H/.claude/settings.json"; mkdir -p "$H/.claude"
echo old > "$H/.claude/CLAUDE.md"
echo 'keep me' > "$H/.claude/CLAUDE.local.md"
echo '{"permissions":{"defaultMode":"dontAsk"},"theme":"dark"}' > "$H/.claude/settings.overrides.json"
cat > "$S" <<'JSON'
{"model":"opus","env":{"FOO":"1"},
 "hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"rtk hook claude"}]},
                        {"matcher":"Edit","hooks":[{"type":"command","command":"mine"}]}]},
 "enabledPlugins":{"extra@x":true}}
JSON
run_install "$H"
check_eq "merge: repo scalar wins" '"opus[1m]"' "$(q "$S" .model)"
check_eq "merge: machine env kept" '"1"' "$(q "$S" .env.FOO)"
check_eq "merge: repo env added" '"truecolor"' "$(q "$S" .env.COLORTERM)"
check "merge: machine hook kept" grep -q '"mine"' "$S"
check "merge: rtk hook not duplicated" [ "$(grep -c 'rtk hook claude' "$S")" -eq 1 ]
check_eq "merge: machine plugin kept" true "$(q "$S" '.enabledPlugins["extra@x"]')"
check "backup: old CLAUDE.md saved" grep -rqx old "$H/.claude/.claudzilla-backup"
check "backup: old settings saved" bash -c "ls '$H'/.claude/.claudzilla-backup/*/settings.json >/dev/null"
check_eq "override: beats repo value" '"dontAsk"' "$(q "$S" .permissions.defaultMode)"
check_eq "override: beats repo theme" '"dark"' "$(q "$S" .theme)"
check "local: CLAUDE.local.md untouched" grep -qx 'keep me' "$H/.claude/CLAUDE.local.md"

# --- hooks left pointing at files moved to the backup (#175) ---
M=$(new_home); mkdir -p "$M/.claude/hud"; : > "$M/.claude/hud/busy.sh"; : > "$M/.claude/hud/hud.pl"; : > "$M/.claude/hud/mine.mjs"
cat > "$M/.claude/settings.json" <<'JSON'
{"hooks":{"UserPromptSubmit":[{"hooks":[{"type":"command","command":"sh ${CLAUDE_CONFIG_DIR:-$HOME/.claude}/hud/busy.sh on"},{"type":"command","command":"perl ~/.claude/hud/hud.pl"}]}]}}
JSON
echo '{"statusLine":{"type":"command","command":"node ~/.claude/hud/mine.mjs"}}' > "$M/.claude/settings.overrides.json"
run_install "$M"
check "moved: hook on a moved file named with its backup" bash -c "grep -F 'hud/busy.sh on' '$M/install.log' | grep -qF '.claudzilla-backup/'"
check "moved: statusLine on a moved file named" bash -c "grep -F 'node ~/.claude/hud/mine.mjs' '$M/install.log' | grep -F 'warning:' | grep -qF .claudzilla-backup/"
check "moved: no warning for a file the new link still has" bash -c "! grep -qF 'perl ~/.claude/hud/hud.pl' '$M/install.log'"
M2=$(new_home); mkdir -p "$M2/myhud" "$M2/.claude"; : > "$M2/myhud/busy.sh"; ln -s "$M2/myhud" "$M2/.claude/hud"
echo '{"hooks":{"Stop":[null,{"hooks":[{"type":"command","command":"sh ~/.claude/hud/busy.sh"}]}]}}' > "$M2/.claude/settings.json"
run_install "$M2"
check "moved: hook on a file behind a moved symlink named" bash -c "grep -F 'sh ~/.claude/hud/busy.sh' '$M2/install.log' | grep -qF .claudzilla-backup/"

# --- statusLine redraws every 30 s ---
N=$(new_home); inst "$N"
check_eq "refresh: fresh install -> refreshInterval 30" 30 "$(q "$N/.claude/settings.json" .statusLine.refreshInterval)"
N3=$(new_home); mkdir -p "$N3/.claude"; echo '{"statusLine":{"refreshInterval":5}}' > "$N3/.claude/settings.overrides.json"; inst "$N3"
check_eq "refresh: settings.overrides.json still wins" 5 "$(q "$N3/.claude/settings.json" .statusLine.refreshInterval)"

# --- re-run is a no-op ---
nb=$(ls "$H/.claude/.claudzilla-backup" | wc -l); cp "$S" "$H/s1"; sleep 1
run_install "$H"
check "rerun: no new backup" [ "$(ls "$H/.claude/.claudzilla-backup" | wc -l)" -eq "$nb" ]
check "rerun: settings unchanged" cmp -s "$S" "$H/s1"

# --- key-order-safe merge + prune of stale claudzilla entries ---
hasCmd() { node -e 'const s=require(process.argv[1]);process.exit(Object.values(s.hooks||{}).flat().some(e=>(e.hooks||[]).some(h=>h.command===process.argv[2]))?0:1)' "$1" "$2"; }
lacksCmd() { ! hasCmd "$@"; }
rgBash() { node -p 'require(process.argv[1]).hooks.PreToolUse.filter(x=>x.matcher==="Bash"&&x.hooks.some(h=>/rules-guard/.test(h.command))).length' "$1"; }
H=$(new_home); S="$H/.claude/settings.json"; R="$H/.claude/.claudzilla-base.json"; mkdir -p "$H/.claude"
node -e '
const b=require(process.argv[1]),e=b.hooks.PreToolUse.find(x=>x.matcher==="Bash"&&x.hooks.some(h=>/rules-guard/.test(h.command)));
e.hooks=e.hooks.map(({type,command,...r})=>({command,...r,type}));
b.hooks.PreToolUse.push({matcher:"Edit",hooks:[{type:"command",command:"mine"}]});
require("fs").writeFileSync(process.argv[2],JSON.stringify(b))' "$REPO/settings.base.json" "$S"
run_install "$H"
check "order: reordered base entry merged once" [ "$(rgBash "$S")" -eq 1 ]
check "no record: machine hook kept" hasCmd "$S" mine
check "record: written as base" cmp -s "$R" "$REPO/settings.base.json"
node -e '
const fs=require("fs"),[r,s]=process.argv.slice(1),old={matcher:"Old",hooks:[{type:"command",command:"old"}]};
const b=JSON.parse(fs.readFileSync(r,"utf8"));b.hooks.Stop.push(old);b.x=1;b.y=1;fs.writeFileSync(r,JSON.stringify(b));
const d=JSON.parse(fs.readFileSync(s,"utf8"));d.hooks.Stop.push(old);d.x=1;d.y=2;fs.writeFileSync(s,JSON.stringify(d))' "$R" "$S"
check "prune: setup planted old in settings" hasCmd "$S" old
check "prune: setup planted old in record" hasCmd "$R" old
check_eq "prune: setup planted x and y" "1 2" "$(q "$S" .x) $(q "$S" .y)"
run_install "$H"
check "prune: stale entry from record removed" lacksCmd "$S" old
check "prune: machine hook kept with record" hasCmd "$S" mine
check_eq "prune: removed key deleted when unchanged" undefined "$(q "$S" .x)"
check_eq "prune: removed key kept when changed" 2 "$(q "$S" .y)"
check "record: rewritten as base" cmp -s "$R" "$REPO/settings.base.json"
run_install "$H"
check "prune: rerun is a no-op" bash -c "! grep -q 'settings.json merged' '$H/install.log'"
HV=$(new_home); mkdir -p "$HV/.claude"
node -e '
const fs=require("fs"),b=JSON.parse(fs.readFileSync(process.argv[1],"utf8")),h=process.argv[2];
const e=b.hooks.PostToolUse.find(x=>x.hooks.some(y=>/rules-guard/.test(y.command)));e.matcher="Skill";
for(const f of [".claudzilla-base.json","settings.json"])fs.writeFileSync(h+"/.claude/"+f,JSON.stringify(b))' "$REPO/settings.base.json" "$HV"
run_install "$HV"
check_eq "prune: old PostToolUse rules-guard entry replaced by the widened one" '["Skill|Bash|ListAgents|SendMessage"]' "$(q "$HV/.claude/settings.json" '.hooks.PostToolUse.filter(x=>x.hooks.some(h=>/rules-guard/.test(h.command))).map(x=>x.matcher)')"
check_eq "base: rules-guard hooks PostToolUseFailure for Bash only" '["Bash"]' "$(q "$HV/.claude/settings.json" '.hooks.PostToolUseFailure.filter(x=>x.hooks.some(h=>/rules-guard/.test(h.command))).map(x=>x.matcher)')"
node -e '
const fs=require("fs"),s=process.argv[1],d=JSON.parse(fs.readFileSync(s,"utf8"));
const e=d.hooks.PreToolUse.find(x=>x.matcher==="Bash"&&x.hooks.some(h=>/rules-guard/.test(h.command)));
d.hooks.PreToolUse.push({...e,hooks:e.hooks.map(({type,command,...r})=>({command,...r,type}))});
fs.writeFileSync(s,JSON.stringify(d))' "$S"
run_install "$H"
check "prune: existing duplicate collapsed (record)" [ "$(rgBash "$S")" -eq 1 ]
H2=$(new_home); S2="$H2/.claude/settings.json"; mkdir -p "$H2/.claude"
node -e '
const b=require(process.argv[1]),e=b.hooks.PreToolUse.find(x=>x.matcher==="Bash"&&x.hooks.some(h=>/rules-guard/.test(h.command)));
b.hooks.PreToolUse.push({...e,hooks:e.hooks.map(({type,command,...r})=>({command,...r,type}))});
require("fs").writeFileSync(process.argv[2],JSON.stringify(b))' "$REPO/settings.base.json" "$S2"
run_install "$H2"
check "no record: existing duplicate collapsed" [ "$(rgBash "$S2")" -eq 1 ]
echo '{bad' > "$R"; run_install "$H"; rc=$?
check "record: unparsable record falls back" [ "$rc" -eq 0 ]
check "record: unparsable record rewritten" cmp -s "$R" "$REPO/settings.base.json"
}

sec_keys() {
# --- keybindings: alt+h toggles the panel, alt+k focuses the band, alt+g opens the guide ---
K=$(new_home); run_install "$K"
check_eq "keys: fresh alt+o opens overview" '"command:margin-overview"' "$(key "$K" Chat alt+o)"
check_eq "keys: fresh alt+h opens history" '"command:margin-history"' "$(key "$K" Chat alt+h)"
check_eq "keys: fresh alt+e opens explorer" '"command:margin-explorer"' "$(key "$K" Chat alt+e)"
check_eq "keys: fresh alt+l unbound" undefined "$(key "$K" Chat alt+l)"
check_eq "keys: fresh alt+g opens git" '"command:margin-git"' "$(key "$K" Chat alt+g)"
check_eq "keys: fresh alt+u opens usage" '"command:margin-usage"' "$(key "$K" Chat alt+u)"
check_eq "keys: fresh alt+n opens notes" '"command:margin-notes"' "$(key "$K" Chat alt+n)"
check_eq "keys: fresh alt+m opens memory" '"command:margin-memory"' "$(key "$K" Chat alt+m)"
check_eq "keys: fresh alt+k focuses band" '"abovePrompt:focus"' "$(key "$K" Chat alt+k)"
check_eq "keys: fresh alt+i opens guide" '"command:claudzilla"' "$(key "$K" Chat alt+i)"
check_eq "keys: fresh alt+w opens worlds" '"command:claudzilla-worlds"' "$(key "$K" Chat alt+w)"
check_eq "keys: fresh alt+s opens settings" '"command:claudzilla-settings"' "$(key "$K" Chat alt+s)"
check_eq "keys: fresh alt+q quotes with folio" '"command:folio-quote"' "$(key "$K" Chat alt+q)"
check_eq "keys: fresh alt+c copies clean with folio" '"command:folio-copy"' "$(key "$K" Chat alt+c)"
K=$(new_home); mkdir -p "$K/.claude"
echo '{"bindings":[{"context":"Global","bindings":{"ctrl+t":"app:toggleTodos"}},{"context":"Chat","bindings":{"ctrl+e":"chat:externalEditor"}}]}' > "$K/.claude/keybindings.json"
run_install "$K"
check_eq "keys: own binding kept" '"app:toggleTodos"' "$(key "$K" Global ctrl+t)"
check_eq "keys: own Chat binding kept" '"chat:externalEditor"' "$(key "$K" Chat ctrl+e)"
check_eq "keys: alt+h added beside own" '"command:margin-history"' "$(key "$K" Chat alt+h)"
check_eq "keys: alt+k added beside own" '"abovePrompt:focus"' "$(key "$K" Chat alt+k)"
check "keys: added to existing Chat block" node -e 'process.exit(require(process.argv[1]).bindings.filter(b=>b.context==="Chat").length===1?0:1)' "$K/.claude/keybindings.json"
check "keys: own file backed up" bash -c "ls '$K'/.claude/.claudzilla-backup/*/keybindings.json >/dev/null"
cp "$K/.claude/keybindings.json" "$K/k1"; nb=$(ls "$K/.claude/.claudzilla-backup" | wc -l); sleep 1; run_install "$K"
check "keys: rerun unchanged" cmp -s "$K/.claude/keybindings.json" "$K/k1"
check "keys: rerun no new backup" [ "$(ls "$K/.claude/.claudzilla-backup" | wc -l)" -eq "$nb" ]
# Each key is judged alone: the user's own alt+h leaves alt+k still added, and the reverse.
n() { grep -o "$2" "$1" | wc -l; }
for own in '{"bindings":[{"context":"Chat","bindings":{"alt+h":null}}]}' \
           '{"bindings":[{"context":"Chat","bindings":{"opt+h":null}}]}' \
           '{"bindings":[{"context":"Global","bindings":{"Meta+H":"app:toggleTodos"}}]}' \
           '{"bindings":[{"context":"Global","bindings":{"ctrl+p":"command:margin-history"}}]}'; do
  K=$(new_home); mkdir -p "$K/.claude"; printf '%s\n' "$own" | tee "$K/k0" > "$K/.claude/keybindings.json"; run_install "$K"
  check "keys: alt+h left alone: $own" [ "$(n "$K/.claude/keybindings.json" command:margin-history)" -eq "$(n "$K/k0" command:margin-history)" ]
  check_eq "keys: alt+k still added: $own" '"abovePrompt:focus"' "$(key "$K" Chat alt+k)"
done
for own in '{"bindings":[{"context":"Chat","bindings":{"alt+k":null}}]}' \
           '{"bindings":[{"context":"Global","bindings":{"ctrl+f":"abovePrompt:focus"}}]}'; do
  K=$(new_home); mkdir -p "$K/.claude"; printf '%s\n' "$own" | tee "$K/k0" > "$K/.claude/keybindings.json"; run_install "$K"
  check "keys: alt+k left alone: $own" [ "$(n "$K/.claude/keybindings.json" abovePrompt:focus)" -eq "$(n "$K/k0" abovePrompt:focus)" ]
  check_eq "keys: alt+h still added: $own" '"command:margin-history"' "$(key "$K" Chat alt+h)"
done
K=$(new_home); mkdir -p "$K/.claude"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+o":null,"alt+h":null,"alt+e":null,"alt+g":null,"alt+u":null,"alt+k":null,"alt+i":null,"alt+w":null,"alt+s":null,"alt+n":null,"alt+m":null,"alt+q":null,"alt+c":null}}]}' | tee "$K/k0" > "$K/.claude/keybindings.json"; run_install "$K"
check "keys: all own, file untouched" cmp -s "$K/.claude/keybindings.json" "$K/k0"
for own in '{"bindings":[{"context":"Chat","bindings":"x"}]}' '{bad'; do
  K=$(new_home); mkdir -p "$K/.claude"; printf '%s\n' "$own" | tee "$K/k0" > "$K/.claude/keybindings.json"; run_install "$K"; rc=$?
  check "keys: left alone: $own" cmp -s "$K/.claude/keybindings.json" "$K/k0"
done
check "keys: bad file, install exits 0" [ "$rc" -eq 0 ]
check "keys: bad file warns" grep -q 'keybindings.json' "$K/install.log"
K=$(new_home); mkdir -p "$K/.claude" "$K/dots"; echo '{"bindings":[]}' | tee "$K/k0" > "$K/dots/kb.json"
ln -s "$K/dots/kb.json" "$K/.claude/keybindings.json"; run_install "$K"
check "keys: symlink kept" [ "$(readlink "$K/.claude/keybindings.json")" = "$K/dots/kb.json" ]
check "keys: symlink target untouched" cmp -s "$K/dots/kb.json" "$K/k0"
check "keys: symlink warns" grep -q 'symlink' "$K/install.log"
K=$(new_home); mkdir -p "$K/.claude" "$K/dots"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+h":"command:panel"}}]}' > "$K/dots/kb.json"
ln -s "$K/dots/kb.json" "$K/.claude/keybindings.json"; run_install "$K"
check "keys: symlink with command:panel says move keys" grep -q 'command:margin-history.*alt+i' "$K/install.log"
K=$(new_home); mkdir -p "$K/.claude" "$K/dots"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+l":"command:margin-file"}}]}' > "$K/dots/kb.json"
ln -s "$K/dots/kb.json" "$K/.claude/keybindings.json"; run_install "$K"
check "keys: symlink with command:margin-file says rename it" grep -q 'command:margin-explorer.*alt+e' "$K/install.log"

# tab keys: released users move to the per-tab commands, the guide to alt+i
tk() { K=$(new_home); mkdir -p "$K/.claude"; printf '%s\n' "$1" > "$K/.claude/keybindings.json"; run_install "$K"; }
tk '{"bindings":[{"context":"Chat","bindings":{"alt+h":"command:panel","alt+g":"command:claudzilla","alt+k":"abovePrompt:focus"}}]}'
check "tabkeys: released user migrated" bash -c "[ '$(key "$K" Chat alt+h)' = '\"command:margin-history\"' ] && [ '$(key "$K" Chat alt+g)' = '\"command:margin-git\"' ] && [ '$(key "$K" Chat alt+i)' = '\"command:claudzilla\"' ] && [ '$(key "$K" Chat alt+o)' = '\"command:margin-overview\"' ] && [ '$(key "$K" Chat alt+e)' = '\"command:margin-explorer\"' ] && [ \"\$(grep -c 'command:panel\|\"command:margin\"' '$K/.claude/keybindings.json')\" -eq 0 ]"
tk '{"bindings":[{"context":"Chat","bindings":{"alt+h":"command:margin"}}]}'
check_eq "tabkeys: dev user migrated" '"command:margin-history"' "$(key "$K" Chat alt+h)"
tk '{"bindings":[{"context":"Chat","bindings":{"alt+i":null,"alt+g":"command:claudzilla"}}]}'
check "tabkeys: own alt+i keeps guide on alt+g" [ "$(key "$K" Chat alt+g)$(key "$K" Chat alt+i)" = '"command:claudzilla"null' ]
tk '{"bindings":[{"context":"Global","bindings":{"Meta+I":"app:x"}},{"context":"Chat","bindings":{"alt+g":"command:claudzilla"}}]}'
check_eq "tabkeys: own alt+i (alias, Global) keeps guide on alt+g" '"command:claudzilla"' "$(key "$K" Chat alt+g)"
tk '{"bindings":[{"context":"Chat","bindings":{"alt+q":"command:claudzilla"}}]}'
check "tabkeys: guide on alt+q moves to alt+i, quote takes alt+q" bash -c "[ '$(key "$K" Chat alt+i)' = '\"command:claudzilla\"' ] && [ '$(key "$K" Chat alt+q)' = '\"command:folio-quote\"' ] && grep -q 'alt+q -> alt+i' '$K/install.log'"
tk '{"bindings":[{"context":"Chat","bindings":{"alt+i":"chat:x","alt+q":"command:claudzilla"}}]}'
check "tabkeys: own alt+i keeps guide on alt+q" [ "$(key "$K" Chat alt+q)$(key "$K" Chat alt+i)" = '"command:claudzilla""chat:x"' ]
check "keys: guide kept on alt+q names the quote" grep -q 'alt+q kept for /claudzilla; bind command:folio-quote yourself' "$K/install.log"
K=$(new_home); mkdir -p "$K/.claude"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+o":null,"alt+h":null,"alt+e":null,"alt+g":null,"alt+u":null,"alt+k":null,"alt+i":"chat:x","alt+w":null,"alt+s":null,"alt+n":null,"alt+m":null,"alt+q":"command:claudzilla","alt+c":null}}]}' | tee "$K/k0" > "$K/.claude/keybindings.json"; run_install "$K"
check "keys: kept note alone prints" grep -q 'alt+q kept for /claudzilla' "$K/install.log"
check "keys: kept note alone, file untouched" cmp -s "$K/.claude/keybindings.json" "$K/k0"
tk '{"bindings":[{"context":"Chat","bindings":{"alt+i":"chat:x","alt+q":"command:claudzilla","alt+y":"command:folio-quote"}}]}'
check "keys: no kept note once the quote has a key" bash -c "! grep -q 'alt+q kept' '$K/install.log'"
tk '{"bindings":[{"context":"Global","bindings":{"ctrl+p":"command:margin"}}]}'
check "tabkeys: command:margin on another key kept" bash -c "[ '$(key "$K" Global ctrl+p)' = '\"command:margin\"' ] && [ '$(key "$K" Chat alt+h)' = '\"command:margin-history\"' ]"
tk '{"bindings":[{"context":"Chat","bindings":{"alt+l":"command:margin-file"}}]}'
check "tabkeys: alt+l file moves to alt+e explorer" bash -c "[ '$(key "$K" Chat alt+e)' = '\"command:margin-explorer\"' ] && [ '$(key "$K" Chat alt+l)' = undefined ]"
tk '{"bindings":[{"context":"Chat","bindings":{"alt+l":"command:margin-file","alt+e":"chat:x"}}]}'
check "tabkeys: own alt+e keeps alt+l, renamed" bash -c "[ '$(key "$K" Chat alt+l)' = '\"command:margin-explorer\"' ] && [ '$(key "$K" Chat alt+e)' = '\"chat:x\"' ]"
tk '{"bindings":[{"context":"Global","bindings":{"ctrl+p":"command:margin-file"}}]}'
check "tabkeys: margin-file on another key renamed" bash -c "[ '$(key "$K" Global ctrl+p)' = '\"command:margin-explorer\"' ] && [ '$(key "$K" Chat alt+e)' = undefined ]"
}

sec_modes() {
# --- install modes: --full, --add, --remove ---
A=$(new_home); inst "$A" --add hud
check "add: hud linked" [ -L "$A/.claude/hud" ]
check "add: no rules" [ ! -e "$A/.claude/rules" ]
check "add: updater linked" [ -L "$A/.claude/hooks/claudzilla-update.sh" ]
check_eq "add: alt+i without core" '"command:claudzilla"' "$(key "$A" Chat alt+i)"
check_eq "add: only saved" '{"only":["hud"]}' "$(q "$A/.claude/claudzilla.json" .install)"
inst "$A" --add margin
check_eq "add: stacks" '["hud","margin"]' "$(q "$A/.claude/claudzilla.json" .install.only)"
check_eq "add: alt+h with margin" '"command:margin-history"' "$(key "$A" Chat alt+h)"
check_eq "add: no alt+k without picks" undefined "$(key "$A" Chat alt+k)"
check_eq "add: no alt+s without chamberlain" undefined "$(key "$A" Chat alt+s)"
check_eq "add: no alt+q without folio" undefined "$(key "$A" Chat alt+q)"
check_eq "add: no alt+c without folio" undefined "$(key "$A" Chat alt+c)"
inst "$A" --remove hud
check "remove: hud unlinked" [ ! -e "$A/.claude/hud" ]
check_eq "remove: statusLine gone" undefined "$(q "$A/.claude/settings.json" .statusLine)"
inst "$A" --remove margin
check "tabkeys: --remove margin drops the seven tab keys, keeps alt+i" [ "$(key "$A" Chat alt+o)$(key "$A" Chat alt+h)$(key "$A" Chat alt+e)$(key "$A" Chat alt+g)$(key "$A" Chat alt+u)$(key "$A" Chat alt+n)$(key "$A" Chat alt+m)$(key "$A" Chat alt+i)" = 'undefinedundefinedundefinedundefinedundefinedundefinedundefined"command:claudzilla"' ]
R=$(new_home); inst "$R" --remove rtk
check_eq "remove fresh: skip saved" '{"skip":["rtk"]}' "$(q "$R/.claude/claudzilla.json" .install)"
check "remove fresh: rtk hook absent" bash -c "! grep -q 'rtk hook' '$R/.claude/settings.json'"
check "remove fresh: rules-guard hooks kept" bash -c "grep -q 'rules-guard' '$R/.claude/settings.json' && [ \"\$(node -p 'require(process.argv[1]).hooks.PreToolUse.length' '$R/.claude/settings.json')\" -ge 2 ]"
inst "$R"; check "saved: re-run keeps skip" bash -c "! grep -q 'rtk hook' '$R/.claude/settings.json'"
inst "$R" --full; check_eq "full: clears install key" undefined "$(q "$R/.claude/claudzilla.json" .install)"
X=$(new_home); inst "$X" --add nope; rc=$?
check "unknown part: exit 1" [ "$rc" -eq 1 ]; check "unknown part: no change" [ ! -e "$X/.claude" ]
B=$(new_home); (cd "$B" && clean_env HOME="$B" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_REPO="$REPO" bash -s -- --add hud < "$REPO/install.sh" >"$B/install.log" 2>&1)
check "bootstrap: flags forwarded" [ ! -e "$B/.claude/rules" ]
J=$(new_home); mkdir -p "$J/.claude"; echo '{"rulesGuard":{"allowMain":true}}' > "$J/.claude/claudzilla.json"; inst "$J" --remove rtk
check_eq "save: keeps rulesGuard" true "$(q "$J/.claude/claudzilla.json" .rulesGuard.allowMain)"
I=$(new_home); mkdir -p "$I/.claude"; echo '{bad' > "$I/.claude/claudzilla.json"; inst "$I" --remove rtk; rc=$?
check "save: invalid json exit 1, untouched" bash -c "[ $rc -eq 1 ] && [ \"\$(cat '$I/.claude/claudzilla.json')\" = '{bad' ]"
D=$(new_home); inst "$D" --remove rtk
node -e 'const f=process.argv[1],j=require(f);j.install.skip=["rtk","gone"];require("fs").writeFileSync(f,JSON.stringify(j))' "$D/.claude/claudzilla.json"; inst "$D"; rc=$?
check "saved: dropped part ignored" [ "$rc" -eq 0 ]
E=$(new_home); inst "$E"
node -e 'const f=process.argv[1],j=require(f);j.statusLine.command="mine";require("fs").writeFileSync(f,JSON.stringify(j))' "$E/.claude/settings.json"; inst "$E" --remove hud
check_eq "remove: user-edited key kept" '"mine"' "$(q "$E/.claude/settings.json" .statusLine.command)"
}

sec_deps_update() {
# Bad flag on a real run: no rtk download, nothing under ~/.local.
S="$TMP/stub"; mkdir -p "$S/bin"; printf '#!/bin/sh\necho "$@" >> "%s/curl.log"\nexit 1\n' "$S" > "$S/bin/curl"; chmod +x "$S/bin/curl"
ln -s "$(command -v node)" "$S/bin/node"
N=$(new_home); clean_env HOME="$N" PATH="$S/bin:/usr/bin:/bin" bash "$REPO/install.sh" --add nope >"$N/install.log" 2>&1; rc=$?
check "unknown part online: exit 1" [ "$rc" -eq 1 ]
check "unknown part online: curl never called" [ ! -e "$S/curl.log" ]
check "unknown part online: nothing written" bash -c "[ ! -e '$N/.claude' ] && [ ! -e '$N/.local' ]"
# Node + rtk: recorded when this run installed them; present or unpicked = nothing.
OB="$TMP/onb"; mkdir -p "$OB/bin" "$OB/pkg/bin"
printf '#!/bin/sh\nexec %s "$@"\n' "$(command -v node)" > "$OB/pkg/bin/node"; chmod +x "$OB/pkg/bin/node"
case "$(uname -m)" in aarch64|arm64) NA=arm64 ;; *) NA=x64 ;; esac
case "$(uname -s)" in Darwin) NOS=darwin ;; *) NOS=linux ;; esac
NF="node-v1.0.0-$NOS-$NA.tar.gz"; tar czf "$OB/$NF" -C "$OB" pkg
SUM="$( (sha256sum "$OB/$NF" 2>/dev/null || shasum -a 256 "$OB/$NF") | cut -d' ' -f1)"
cat > "$OB/bin/curl" <<'S'
#!/bin/sh
echo "$*" >> "$LOG"
case "$*" in
  *SHASUMS256*) echo "$SUM  $NF" ;;
  *"$NF"*) while [ $# -gt 0 ]; do [ "$1" = -o ] && o=$2; shift; done; cp "$OB/$NF" "$o" ;;
  *rtk-ai*) echo 'mkdir -p "$HOME/.local/bin"; printf "#!/bin/sh\n" > "$HOME/.local/bin/rtk"; chmod +x "$HOME/.local/bin/rtk"' ;;
  *) exit 1 ;;
esac
S
chmod +x "$OB/bin/curl"
online() { local h=$1; shift; clean_env HOME="$h" LOG="$h/curl.log" OB="$OB" SUM="$SUM" NF="$NF" PATH="$OB/bin:/usr/bin:/bin" bash "$REPO/install.sh" "$@" >"$h/install.log" 2>&1; }
O=$(new_home); online "$O"; rc=$?
check "deps: online install exit 0" [ "$rc" -eq 0 ]
check "deps: node dir, link and rtk recorded" [ "$(q "$O/.claude/.claudzilla-installed.json" .files)" = "[\"$O/.local/share/node-v1.0.0-$NOS-$NA\",\"$O/.local/bin/node\",\"$O/.local/bin/rtk\"]" ]
online "$O"
check_eq "deps: re-run records nothing new" 3 "$(q "$O/.claude/.claudzilla-installed.json" .files.length)"
O2=$(new_home); online "$O2" --remove rtk
check "deps: rtk not picked, not downloaded" bash -c "! grep -q rtk-ai '$O2/curl.log' && [ ! -e '$O2/.local/bin/rtk' ]"
check_eq "deps: node still recorded without rtk" 2 "$(q "$O2/.claude/.claudzilla-installed.json" .files.length)"
O3=$(new_home); mkdir -p "$O3/.local/bin"; printf '#!/bin/sh\n' > "$O3/.local/bin/rtk"; chmod +x "$O3/.local/bin/rtk"; online "$O3"
check "deps: rtk already present not recorded" bash -c "! grep -q '/rtk' '$O3/.claude/.claudzilla-installed.json'"
O4=$(new_home); mkdir -p "$O4/.claude"; echo '{bad' > "$O4/.claude/.claudzilla-installed.json"; online "$O4"; rc=$?
check "deps: corrupt record warns, install exits 0" bash -c "[ $rc -eq 0 ] && grep -q 'could not update the install record' '$O4/install.log'"
N5=$(new_home); online "$N5" --add nope; rc=$?
check "deps: bad flag, no node: exit 1, DEST absent" bash -c "[ $rc -eq 1 ] && [ ! -e '$N5/.claude' ]"
O6=$(new_home); mkdir -p "$O6/.local/share/node-v1.0.0-$NOS-$NA" "$O6/.local/bin"; ln -s /nonexistent "$O6/.local/bin/node"; online "$O6"
check "deps: existing node dir and link not recorded" [ "$(q "$O6/.claude/.claudzilla-installed.json" .files)" = "[\"$O6/.local/bin/rtk\"]" ]
mkdir -p "$OB/cl"; printf '#!/bin/sh\ncase "$*" in *"list --json"*) echo "[]" ;; esac\nexit 0\n' > "$OB/cl/claude"; chmod +x "$OB/cl/claude"
O7=$(new_home); mkdir -p "$O7/.claude"; echo '{bad' > "$O7/.claude/.claudzilla-installed.json"
clean_env HOME="$O7" LOG="$O7/curl.log" OB="$OB" SUM="$SUM" NF="$NF" PATH="$OB/cl:$OB/bin:/usr/bin:/bin" bash "$REPO/install.sh" >"$O7/install.log" 2>&1; rc=$?
check "plugins: corrupt record warns, install exits 0" bash -c "[ $rc -eq 0 ] && grep -q 'could not update the install record' '$O7/install.log' && grep -q 'claudzilla installed' '$O7/install.log'"
for bad in '{"only":["gone"]}' '{"only":"hud"}' '{"skip":"rtk"}'; do
  Y=$(new_home); inst "$Y"; echo "{\"install\":$bad}" > "$Y/.claude/claudzilla.json"; cp -a "$Y/.claude" "$Y/before"; inst "$Y"; rc=$?
  check "bad saved choice $bad: exit 1" [ "$rc" -eq 1 ]
  check "bad saved choice $bad: message" grep -q 'saved choice names no known part' "$Y/install.log"
  check "bad saved choice $bad: no change" diff -r --exclude=.claudzilla-backup "$Y/before" "$Y/.claude"
done
Z=$(new_home); inst "$Z"; echo '{"install":{"only":[]}}' > "$Z/.claude/claudzilla.json"; inst "$Z"; rc=$?
check "only []: valid, exit 0" [ "$rc" -eq 0 ]
check "only []: core unlinked, updater kept" bash -c "[ ! -e '$Z/.claude/rules' ] && [ -L '$Z/.claude/hooks/claudzilla-update.sh' ]"

# --- curl | bash bootstrap (clones committed HEAD of $REPO) ---
H=$(new_home)
(cd "$H" && clean_env HOME="$H" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_REPO="$REPO" bash < "$REPO/install.sh" >"$H/install.log" 2>&1); rc=$?
check "bootstrap: exit 0" [ "$rc" -eq 0 ]
check "bootstrap: cloned" [ -f "$H/claudzilla/settings.base.json" ]
check "bootstrap: links point at clone" [ "$(readlink "$H/.claude/CLAUDE.md")" = "$H/claudzilla/claude/CLAUDE.md" ]

# --- home path with a space ---
H="$(new_home)/sp ace"; mkdir -p "$H"; run_install "$H"
sl=$(cd /tmp && clean_env HOME="$H" sh -c "$(node -p 'require(process.argv[1]).statusLine.command' "$H/.claude/settings.json")" \
     <<<'{"cwd":"/tmp","session_id":"t","model":{"display_name":"M"}}' 2>/dev/null | perl -pe 's/\e\[[0-9;]*m//g')  # hud colours letters one by one
check "space: statusline shows ctx" grep -q '^ctx ' <<<"$sl" || printf '%s\n' "$sl" | sed -n 1,8p >&2

# --- update notice (SessionStart hook) ---
g() { git -c user.name=t -c user.email=t@t -c init.defaultBranch=main "$@" >/dev/null 2>&1; }
U="$TMP/upd"; mkdir -p "$U"; g init --bare "$U/origin.git"; g clone "$U/origin.git" "$U/seed"
g -C "$U/seed" commit --allow-empty -m one; g -C "$U/seed" push origin main
g clone "$U/origin.git" "$U/clone"; mkdir -p "$U/clone/claude/hooks" "$U/home/.claude/hooks"
cp "$REPO/claude/hooks/claudzilla-update.sh" "$U/clone/claude/hooks/"
ln -s "$U/clone/claude/hooks/claudzilla-update.sh" "$U/home/.claude/hooks/claudzilla-update.sh"
cp "$REPO/claude/hooks/rules-guard.mjs" "$U/clone/claude/hooks/"
notice() { clean_env HOME="$U/home" sh "$U/home/.claude/hooks/claudzilla-update.sh"; }
ev="$(git -C "$U/clone" rev-parse --absolute-git-dir)/claudzilla-update.events"
# The herald mod's repo lookup, run as the mod runs it (sh -c, the session's cwd).
FIND=$(node -e 'const s=require("fs").readFileSync(process.argv[1],"utf8");process.stdout.write(eval(s.match(/const FIND = (\x27.*\x27)\n/)[1]))' "$REPO/plugins/herald/hooks/register.ts")
find_repo() { (cd "$1" && clean_env "${@:2}" sh -c "$FIND" 2>/dev/null); }
# The lookup resolves links (macOS: /var -> /private/var), so expect the physical path.
mkdir -p "$U/nohome"; clone=$(cd "$U/clone" && pwd -P); gdir=$(git -C "$clone" rev-parse --absolute-git-dir)
check "toast find: clone via the linked hook" [ "$(find_repo /tmp HOME="$U/home")" = "$(printf '%s\n%s' "$clone" "$gdir")" ]
check "toast find: honours CLAUDE_CONFIG_DIR" [ "$(find_repo /tmp HOME="$U/nohome" CLAUDE_CONFIG_DIR="$U/home/.claude")" = "$(printf '%s\n%s' "$clone" "$gdir")" ]
check "toast find: no link never falls back to the cwd repo" [ -z "$(find_repo "$U/seed" HOME="$U/nohome")" ]
echo '{"rulesGuard":{"autoUpdate":false}}' > "$U/home/.claude/claudzilla.json"
check "update: silent when current" [ -z "$(notice)" ]
g -C "$U/seed" commit --allow-empty -m two; g -C "$U/seed" push origin main
touch -t 200001010000 "$(git -C "$U/clone" rev-parse --absolute-git-dir)/FETCH_HEAD"
check "update: silent until the fetch lands" [ -z "$(notice)" ]
for i in 1 2 3 4 5 6 7 8 9 10; do [ -n "$(notice)" ] && break; sleep 0.5; done
out=$(notice)
check "update: stale fetch refreshed in background" [ -n "$out" ]
check "update: user sees 'update available'" node -e 'const j=JSON.parse(process.argv[1]);if(!/update [0-9a-f]{7,} available/.test(j.systemMessage)||/\d+ update/.test(j.systemMessage))process.exit(1)' "$out"
check "update: Claude gets the update command" node -e 'const h=JSON.parse(process.argv[1]).hookSpecificOutput;if(h.hookEventName!=="SessionStart"||!/merge --ff-only @\{u\}/.test(h.additionalContext)||!/install\.sh/.test(h.additionalContext))process.exit(1)' "$out"
check "events: available is a start line" grep -qE $'^[0-9]+\tstart\tclaudzilla: update [0-9a-f]{7,} available - ' "$ev"
mkdir -p "$U/nogit"; cp "$REPO/claude/hooks/claudzilla-update.sh" "$U/nogit/"
check "update: not a git repo is silent" [ -z "$(clean_env HOME="$U/home" sh "$U/nogit/claudzilla-update.sh" 2>&1)" ]
# autoUpdate on (default): background pull + install.sh, result shown next session
res="$(git -C "$U/clone" rev-parse --absolute-git-dir)/claudzilla-update.result"
waitres() { for i in $(seq 60); do [ -f "$res" ] && break; sleep 0.5; done; }
# Until the hook's background job exits; it writes no result when it skips the update.
waitjob() { for i in $(seq 60); do pgrep -f "$U/home/.claude/hooks/claudzilla-update.sh" >/dev/null || break; sleep 0.5; done; }
rm "$U/home/.claude/claudzilla.json"
printf 'echo ran > "$HOME/ran"\n' > "$U/clone/install.sh"
out=$(notice); waitres
check "auto: user told it updates in background" grep -qE 'updating to [0-9a-f]{7,} in background' <<<"$out"
check "auto: pulled to upstream" [ "$(git -C "$U/clone" rev-parse HEAD)" = "$(git -C "$U/seed" rev-parse HEAD)" ]
check "auto: install.sh ran" [ -f "$U/home/ran" ]
check "events: updating is a live line" grep -qE $'^[0-9]+\tlive\tclaudzilla: updating to [0-9a-f]{7,}$' "$ev"
check "events: updated is a live line" grep -qE $'^[0-9]+\tlive\tclaudzilla: updated to [0-9a-f]{7,} - restart Claude to apply$' "$ev"
check "events: background update is no line" bash -c '! grep -q "updating in background" "$1"' _ "$ev"
check "auto: next session reports update" grep -q "updated to [0-9a-f]\\{7,\\} - for changes: /claudzilla news\"" <<<"$(notice)"
check "events: consumed result is a start line" grep -qE $'^[0-9]+\tstart\tclaudzilla: updated to [0-9a-f]{7,} - for changes: /claudzilla news$' "$ev"
check "auto: report shown once" [ -z "$(notice)" ]
printf 'x\n' > "$U/seed/f"; mkdir -p "$U/seed/p/x"; printf 'a\n' > "$U/seed/p/x/a"; printf 'b\n' > "$U/seed/p/x/b"
g -C "$U/seed" add f p; g -C "$U/seed" commit -m three; g -C "$U/seed" push origin main
g -C "$U/clone" pull --ff-only; echo local >> "$U/clone/f"
mkdir -p "$U/seed/q/y"; printf 'z\n' > "$U/seed/q/y/z"; g -C "$U/seed" add q; g -C "$U/seed" commit -m four; g -C "$U/seed" push origin main
g -C "$U/clone" fetch
notice >/dev/null; waitres; out=$(notice)
check_eq "auto: edit the update leaves alone still updates" four "$(git -C "$U/clone" log -1 --format=%s)"
check "auto: edit kept through update" grep -q local "$U/clone/f"
check "auto: updated notice says edits kept" grep -q 'updated to [0-9a-f]\{7,\}, your edits kept - for changes: /claudzilla news' <<<"$out"
g -C "$U/clone" mv p/x/a r; printf 'y\n' > "$U/seed/p/x/b"; g -C "$U/seed" commit -am edit-b; g -C "$U/seed" push origin main
g -C "$U/clone" fetch
out=$(notice); waitjob
check_eq "auto: rename next to a changed file skips update" four "$(git -C "$U/clone" log -1 --format=%s)"
check "auto: skip keeps the edit" [ -f "$U/clone/r" ]
check "auto: skip notice says local changes" grep -qE 'update [0-9a-f]{7,} skipped \(local changes\) - ask Claude to update"' <<<"$out"
check "auto: Claude gets the part to resolve" node -e 'const h=JSON.parse(process.argv[1]).hookSpecificOutput;if(!/local changes in p\/x/.test(h.additionalContext)||!/install\.sh/.test(h.additionalContext))process.exit(1)' "$out"
check "events: skipped is a start line" grep -qE $'\tstart\tclaudzilla: update [0-9a-f]{7,} skipped \\(local changes\\) - ask Claude to update$' "$ev"
g -C "$U/clone" reset -q --hard; printf 'exit 3\n' > "$U/clone/install.sh"
notice >/dev/null; waitres
check "events: failure is a fail line" grep -qE $'^[0-9]+\tfail\tclaudzilla: auto-update to [0-9a-f]{7,} failed - ask Claude to debug it \\(log: .*claudzilla-update\\.log\\)$' "$ev"
out=$(notice)
check "auto: failed install reported" grep -qE 'auto-update to [0-9a-f]{7,} failed - ask Claude to debug it \(log: .*claudzilla-update.log\)' <<<"$out"
check "auto: Claude gets the failure log" node -e 'const h=JSON.parse(process.argv[1]).hookSpecificOutput;if(!/claudzilla-update\.log/.test(h.additionalContext)||!/install\.sh/.test(h.additionalContext))process.exit(1)' "$out"
check "events: consumed failure is a start line" grep -qE $'^[0-9]+\tstart\tclaudzilla: auto-update to [0-9a-f]{7,} failed - ' "$ev"
printf 'echo ran > "$HOME/ran"\n' > "$U/clone/install.sh"
g -C "$U/clone" commit --allow-empty -m mine
g -C "$U/seed" commit --allow-empty -m five; g -C "$U/seed" push origin main; g -C "$U/clone" fetch
out=$(notice); waitjob
check_eq "auto: local commit skips update" mine "$(git -C "$U/clone" log -1 --format=%s)"
check "auto: local commit keeps notice" grep -qE 'update [0-9a-f]{7,} skipped \(local commits\) - ask Claude to update' <<<"$out"
g -C "$U/clone" reset -q --hard origin/main
printf 'up\n' > "$U/seed/u"; g -C "$U/seed" add u; g -C "$U/seed" commit -m six; g -C "$U/seed" push origin main
g -C "$U/clone" fetch; printf 'mine\n' > "$U/clone/u"
notice >/dev/null; waitres
check "auto: failure still behind is reported" grep -qE 'auto-update to [0-9a-f]{7,} failed.*updating to [0-9a-f]{7,} in background' <<<"$(notice)"
# A local branch with no upstream: notice against origin's default branch, never auto-update.
waitres; rm -f "$res" "$U/clone/u"; g -C "$U/clone" switch -c feat/x
out=$(notice)
check "no upstream: user sees 'update available'" grep -qE 'update [0-9a-f]{7,} available' <<<"$out"
check "no upstream: hint switches to main first" grep -q 'git switch main && git merge --ff-only origin/main' <<<"$out"
check "no upstream: no auto-update" bash -c '! grep -q "updating in background" <<<"$1"' _ "$out"
check "events: no upstream hint is a start line" grep -qE $'\tstart\tclaudzilla: update [0-9a-f]{7,} available - ask Claude to update, or run: cd ' "$ev"
# Tagged upstream: auto-update stops at the newest release tag, not the branch tip.
g -C "$U/clone" switch main; g -C "$U/seed" tag v1.0.0; g -C "$U/seed" commit --allow-empty -m seven; g -C "$U/seed" push origin main v1.0.0
g -C "$U/clone" fetch --tags; g -C "$U/clone" reset -q --hard v1.0.0
check "release: untagged commits are no update" [ -z "$(notice)" ]
g -C "$U/seed" tag v1.1.0; g -C "$U/seed" commit --allow-empty -m eight; g -C "$U/seed" push origin main v1.1.0
touch -t 200001010000 "$(git -C "$U/clone" rev-parse --absolute-git-dir)/FETCH_HEAD"
notice >/dev/null; waitres
check "release: background fetch gets new tags" git -C "$U/clone" rev-parse -q --verify v1.1.0
check_eq "release: updated to the tag, not the tip" seven "$(git -C "$U/clone" log -1 --format=%s)"
check "release: report names the tag" grep -qx 'claudzilla: updated to v1.1.0' "$res"
rm -f "$res"; g -C "$U/seed" tag v1.2.0; g -C "$U/seed" tag aa-old; g -C "$U/seed" push origin v1.2.0 aa-old
echo '{"rulesGuard":{"autoUpdate":false}}' > "$U/home/.claude/claudzilla.json"; g -C "$U/clone" fetch
check "release: hint updates to the tag" grep -q 'git merge --ff-only v1.2.0 && ./install.sh' <<<"$(notice)"
check "release: toast names the tag" grep -q 'update v1.2.0 available' "$ev"
g -C "$U/seed" commit --allow-empty -m nine; g -C "$U/seed" tag backup; g -C "$U/seed" push origin main backup; g -C "$U/clone" fetch
check "release: non-release tag is no target" grep -q 'merge --ff-only v1.2.0' <<<"$(notice)"
rm "$U/home/.claude/claudzilla.json"; g -C "$U/clone" pull --ff-only
check "release: ahead of tag is no update" [ -z "$(notice)" ]
check_eq "release: ahead of tag keeps HEAD" nine "$(git -C "$U/clone" log -1 --format=%s)"
# A curl install is a --depth 1 clone with no tags: the background fetch fills in history, so it still waits for a tag.
S="$TMP/shallow"; g clone --depth 1 "file://$U/origin.git" "$S/clone"; mkdir -p "$S/clone/claude/hooks" "$S/home/.claude/hooks"
cp "$REPO/claude/hooks/claudzilla-update.sh" "$REPO/claude/hooks/rules-guard.mjs" "$S/clone/claude/hooks/"
ln -s "$S/clone/claude/hooks/claudzilla-update.sh" "$S/home/.claude/hooks/claudzilla-update.sh"
g -C "$U/seed" commit --allow-empty -m ten; g -C "$U/seed" push origin main
sgd=$(git -C "$S/clone" rev-parse --absolute-git-dir)
touch "$sgd/FETCH_HEAD"   # an older curl install that fetched today: shallow alone must trigger the fetch
clean_env HOME="$S/home" sh "$S/home/.claude/hooks/claudzilla-update.sh" >/dev/null
for i in $(seq 20); do [ ! -f "$sgd/shallow" ] && [ ! -d "$sgd/claudzilla-update.lock" ] && break; sleep 0.5; done
check "shallow: background fetch unshallows" [ ! -f "$sgd/shallow" ]
check "shallow: background fetch gets tags" git -C "$S/clone" rev-parse -q --verify v1.2.0
check_eq "shallow: untagged commit is no update" nine "$(git -C "$S/clone" log -1 --format=%s)"
# Timer mode (herald, open sessions): fetch only, a new release is a live line, the next session's result stays.
timer() { clean_env HOME="$U/home" CLAUDZILLA_UPDATE_TIMER=1 sh "$U/home/.claude/hooks/claudzilla-update.sh"; }
echo '{"rulesGuard":{"autoUpdate":false}}' > "$U/home/.claude/claudzilla.json"; echo keep > "$res"
g -C "$U/seed" tag v1.3.0; g -C "$U/seed" push origin v1.3.0
touch -t 200001010000 "$gdir/FETCH_HEAD"
out=$(timer); waitjob
check "timer: prints nothing" [ -z "$out" ]
check "timer: keeps the next session's result" grep -qx keep "$res"
check "timer: new release is a live line" grep -qE $'^[0-9]+\tlive\tclaudzilla: v1.3.0 released - ask Claude to update$' "$ev"
check "timer: no start line" bash -c '! grep -q "v1.3.0 available" "$1"' _ "$ev"
touch -t 200001010000 "$gdir/FETCH_HEAD"; timer >/dev/null; waitjob
check_eq "timer: known release toasts once" 1 "$(grep -c 'v1.3.0 released' "$ev")"
# Another fetch (margin's Git tab, a manual one) pulled the tag first: the timer still tells the open session.
g -C "$U/seed" commit --allow-empty -m tenb; g -C "$U/seed" tag v1.3.1; g -C "$U/seed" push origin main v1.3.1; g -C "$U/clone" fetch -q
timer >/dev/null; waitjob
check "timer: a release another fetch brought is a live line" grep -qF $'\tlive\tclaudzilla: v1.3.1 released' "$ev"
timer >/dev/null; waitjob
check_eq "timer: that release toasts once" 1 "$(grep -c 'v1.3.1 released' "$ev")"
# autoUpdate on: a release the timer's fetch brings starts the update; a failed one waits for the next session.
rm -f "$res" "$U/home/.claude/claudzilla.json"; printf 'mine\n' > "$U/clone/w"   # untracked w makes the merge fail
printf 'up\n' > "$U/seed/w"; g -C "$U/seed" add w; g -C "$U/seed" commit -m eleven; g -C "$U/seed" tag v1.4.0; g -C "$U/seed" push origin main v1.4.0
touch -t 200001010000 "$gdir/FETCH_HEAD"; timer >/dev/null; waitjob
check "timer: new release starts the update" grep -qF $'\tfail\tclaudzilla: auto-update to v1.4.0 failed' "$ev"
timer >/dev/null; waitjob
check_eq "timer: failed update not retried each tick" 1 "$(grep -c 'updating to v1.4.0' "$ev")"
rm -f "$res" "$U/clone/w"   # autoUpdate off again, so the trim check below starts no update job
echo '{"rulesGuard":{"autoUpdate":false}}' > "$U/home/.claude/claudzilla.json"
for i in $(seq 150); do printf '0\tlive\tx%s\n' "$i"; done > "$ev"; notice >/dev/null
check "events: trimmed past 100 lines" [ "$(wc -l < "$ev" | tr -d ' ')" -le 22 ]
check "events: trim keeps the newest" grep -qF $'0\tlive\tx150' "$ev"
}

sec_font() {
# --- truecolor on WSL ---
W=$(new_home); echo 'alias x=y' > "$W/.bashrc"; echo 'export COLORTERM=24bit' > "$W/.zshrc"
wsl_install() { clean_env HOME="$1" WSL_DISTRO_NAME=Ubuntu CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" >"$1/install.log" 2>&1; }
wsl_install "$W"; wsl_install "$W"
check_eq "wsl: bashrc gets COLORTERM once" 1 "$(grep -c '^export COLORTERM=truecolor$' "$W/.bashrc")"
check_eq "wsl: rc with COLORTERM untouched" 'export COLORTERM=24bit' "$(cat "$W/.zshrc")"
N=$(new_home); echo 'alias x=y' > "$N/.bashrc"; clean_env -u WSL_DISTRO_NAME HOME="$N" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" >/dev/null 2>&1
check_eq "non-wsl: bashrc untouched" 'alias x=y' "$(cat "$N/.bashrc")"
M=$(new_home); wsl_install "$M"
check "wsl: missing rc not created" [ ! -e "$M/.bashrc" ] && [ ! -e "$M/.zshrc" ]
T=$(new_home); printf 'alias x=y' > "$T/.bashrc"; wsl_install "$T"
check "wsl: rc without trailing newline keeps last line" [ "$(cat "$T/.bashrc")" = $'alias x=y\nexport COLORTERM=truecolor' ]
R=$(new_home); echo 'alias x=y' > "$R/.bashrc"; chmod 444 "$R/.bashrc"; wsl_install "$R"; rc=$?
check "wsl: read-only rc does not abort install" [ "$rc" -eq 0 ]
check "wsl: read-only rc gets a manual hint" grep -q "export COLORTERM=truecolor' yourself" "$R/install.log"
check "wsl: appended rc line recorded" [ "$(q "$W/.claude/.claudzilla-installed.json" .rcLines)" = "[{\"file\":\"$W/.bashrc\",\"line\":\"export COLORTERM=truecolor\"}]" ]
check "wsl: read-only rc not recorded" bash -c "! grep -q bashrc '$R/.claude/.claudzilla-installed.json' 2>/dev/null"

# --- font ---
seed_fonts() { mkdir -p "$1/$FD"; for s in "${STYLES[@]}"; do echo x > "$1/$FD/MesloLGS NF $s.ttf"; done; }
F=$(new_home); clean_env HOME="$F" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT_URL="file://$TMP/badfont" bash "$REPO/install.sh" >"$F/install.log" 2>&1; rc=$?
check "font: checksum mismatch does not abort" [ "$rc" -eq 0 ]
check "font: tampered file not installed" bash -c "! ls '$F/$FD' '$F/Library/Fonts' 2>/dev/null | grep -q ttf"
check "font: mismatch warned" grep -q 'MesloLGS NF.*checksum' "$F/install.log"
U2=$(new_home); run_install "$U2"; rc=$?
check "font: unreachable exits 0" [ "$rc" -eq 0 ]
check "font: unreachable warned" grep -q 'font: download failed' "$U2/install.log"
P=$(new_home); seed_fonts "$P"; clean_env HOME="$P" CLAUDZILLA_OFFLINE=1 PATH="$TMP/linux:$PATH" bash "$REPO/install.sh" >"$P/install.log" 2>&1
check "font: present fonts not re-downloaded" bash -c "! grep -q 'font:' '$P/install.log'"
check "font: seeded fonts not recorded" bash -c "! grep -q ttf '$P/.claude/.claudzilla-installed.json' 2>/dev/null"
# good fonts: file:// source + a sha256sum stub that returns the pinned sums in download order
mkdir -p "$TMP/goodfont" "$TMP/sha"; for s in "${STYLES[@]}"; do echo good > "$TMP/goodfont/MesloLGS NF $s.ttf"; done
cat > "$TMP/sha/sha256sum" <<'S'
#!/bin/sh
n=$(cat "$SHAN" 2>/dev/null || echo 0); echo $((n+1)) > "$SHAN"
set -- d97946186e97f8d7c0139e8983abf40a1d2d086924f2c5dbf1c29bd8f2c6e57d b6c0199cf7c7483c8343ea020658925e6de0aeb318b89908152fcb4d19226003 6f357bcbe2597704e157a915625928bca38364a89c22a4ac36e7a116dcd392ef 56b4131adecec052c4b324efb818dd326d586dbc316fc68f98f1cae2eb8d1220
shift $n; echo "$1  -"
S
chmod +x "$TMP/sha/sha256sum"
G=$(new_home); clean_env HOME="$G" SHAN="$G/shan" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT_URL="file://$TMP/goodfont" PATH="$TMP/sha:$TMP/linux:$PATH" bash "$REPO/install.sh" >"$G/install.log" 2>&1
check "font: new fonts recorded" [ "$(q "$G/.claude/.claudzilla-installed.json" .files)" = "[\"$G/$FD/MesloLGS NF Regular.ttf\",\"$G/$FD/MesloLGS NF Bold.ttf\",\"$G/$FD/MesloLGS NF Italic.ttf\",\"$G/$FD/MesloLGS NF Bold Italic.ttf\"]" ]
rm "$G/$FD/MesloLGS NF Bold.ttf"; echo 1 > "$G/shan"
clean_env HOME="$G" SHAN="$G/shan" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT_URL="file://$TMP/goodfont" PATH="$TMP/sha:$TMP/linux:$PATH" bash "$REPO/install.sh" >"$G/install.log" 2>&1
check_eq "font: re-download not recorded twice" 4 "$(q "$G/.claude/.claudzilla-installed.json" .files.length)"
D=$(new_home); clean_env HOME="$D" CLAUDZILLA_OFFLINE=1 PATH="$TMP/darwin:$PATH" bash "$REPO/install.sh" >"$D/install.log" 2>&1
check "font: macOS targets ~/Library/Fonts" grep -q 'Library/Fonts' "$D/install.log"

WTREL="Packages/Microsoft.WindowsTerminal_8wekyb3d8bbwe/LocalState/settings.json"
wsl_font() {  # $1 home, $2 WT settings content ('' = none)
  local la="$1/win"; mkdir -p "$la/$(dirname "$WTREL")"; [ -n "$2" ] && printf '%s' "$2" > "$la/$WTREL"
  seed_fonts "$1"
  clean_env HOME="$1" WSL_DISTRO_NAME=Ubuntu WINLA="$la" REGLOG="$1/reg.log" PATH="$WB:$PATH" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" >"$1/install.log" 2>&1
}
X=$(new_home); wsl_font "$X" '{"profiles":{"defaults":{},"list":[]}}'; rc=$?
check "wsl font: exit 0" [ "$rc" -eq 0 ]
check_eq "wsl font: copied to Windows fonts" 4 "$(ls "$X/win/Microsoft/Windows/Fonts" | grep -c 'MesloLGS NF')"
check "wsl font: registered per user" bash -c "grep -c 'HKCU.*Fonts.*/v MesloLGS NF Bold Italic (TrueType).*C:.fonts.MesloLGS NF Bold Italic.ttf' '$X/reg.log' | grep -qx 1 && [ \$(wc -l < '$X/reg.log') -eq 4 ]"
check_eq "wsl font: Windows Terminal face set" '"MesloLGS NF"' "$(q "$X/win/$WTREL" .profiles.defaults.font.face)"
check "wsl font: Windows Terminal settings backed up" bash -c "find '$X/.claude/.claudzilla-backup' -path '*windows-terminal/*/settings.json' | grep -q ."
: > "$X/reg.log"; wsl_font "$X" ''
check_eq "wsl font: re-run re-registers (repairs)" 4 "$(wc -l < "$X/reg.log" | tr -d ' ')"
check "wsl font: re-run is quiet" bash -c "! grep -q 'font:' '$X/install.log'"
check "wsl font: copies recorded with registry name" [ "$(q "$X/.claude/.claudzilla-installed.json" .winFonts)" = "[$(for s in "Bold Italic" Bold Italic Regular; do printf '{"file":"%s/win/Microsoft/Windows/Fonts/MesloLGS NF %s.ttf","reg":"MesloLGS NF %s (TrueType)"},' "$X" "$s" "$s"; done | sed 's/,$//')]" ]
check "wsl font: Windows Terminal path recorded" [ "$(q "$X/.claude/.claudzilla-installed.json" .wtFont)" = "[\"$X/win/$WTREL\"]" ]
check_eq "wsl font: re-run copies nothing new" 4 "$(ls "$X/win/Microsoft/Windows/Fonts" | wc -l | tr -d ' ')"
Y0=$(new_home); mkdir -p "$Y0/win/Microsoft/Windows/Fonts"; for s in "${STYLES[@]}"; do echo x > "$Y0/win/Microsoft/Windows/Fonts/MesloLGS NF $s.ttf"; done
wsl_font "$Y0" '{"profiles":{"defaults":{"font":{"face":"MesloLGS NF"}}}}'
check "wsl font: Windows fonts already there not recorded" bash -c "! grep -q 'Fonts/MesloLGS' '$Y0/.claude/.claudzilla-installed.json' 2>/dev/null"
check "wsl font: Windows Terminal already ours not recorded" bash -c "! grep -q settings.json '$Y0/.claude/.claudzilla-installed.json' 2>/dev/null"
Y=$(new_home); wsl_font "$Y" '{"profiles":{"defaults":{"font":{"face":"Fira Code"}}}}'
check_eq "wsl font: user's own face kept" '"Fira Code"' "$(q "$Y/win/$WTREL" .profiles.defaults.font.face)"
check "wsl font: own face gets a hint" grep -q 'MesloLGS NF' "$Y/install.log"
Z=$(new_home); wsl_font "$Z" $'{\n  // comment\n  "profiles": {}\n}'
check "wsl font: JSONC left untouched" grep -q '// comment' "$Z/win/$WTREL"
check "wsl font: JSONC gets a hint" grep -q 'set .*MesloLGS NF' "$Z/install.log"

printf '#!/bin/sh\nexit 1\n' > "$WB/cmd.exe"
V=$(new_home); wsl_font "$V" ''; rc=$?
check "wsl font: Windows unreachable exits 0" [ "$rc" -eq 0 ]
check "wsl font: Windows unreachable warned" grep -q 'Windows not reachable' "$V/install.log"

# declined: basic HUD symbols, never asked again
K=$(new_home); clean_env HOME="$K" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT=no bash "$REPO/install.sh" >"$K/install.log" 2>&1; rc=$?
check "font declined: exit 0" [ "$rc" -eq 0 ]
check "font declined: basic-glyph marker" [ -f "$K/.claude/.claudzilla-basic-glyphs" ]
check "font declined: no download" bash -c "! grep -q 'download failed' '$K/install.log'"
check "font declined: says how to undo" grep -q 'CLAUDZILLA_FONT=yes' "$K/install.log"
notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$K" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" >"$K/install.log" 2>&1 </dev/null
check "font declined: not asked again" bash -c "! grep -q 'font:' '$K/install.log'"
clean_env HOME="$K" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT=yes bash "$REPO/install.sh" >"$K/install.log" 2>&1
check "font declined: yes later clears marker" [ ! -e "$K/.claude/.claudzilla-basic-glyphs" ]

# no terminal (Claude's Bash tool): don't guess, hand the question to Claude
Q=$(new_home); seedbase "$Q"; notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$Q" CLAUDZILLA_OFFLINE=1 PATH="$TMP/nofc:$PATH" bash "$REPO/install.sh" >"$Q/install.log" 2>&1 </dev/null; rc=$?
check "font no tty: exit 0" [ "$rc" -eq 0 ]
check "font no tty: nothing downloaded" bash -c "! grep -q 'download failed' '$Q/install.log'"
check "font no tty: not recorded as declined" [ ! -e "$Q/.claude/.claudzilla-basic-glyphs" ]
check "font no tty: tells Claude to ask via AskUserQuestion" grep -q "AskUserQuestion.*CLAUDZILLA_FONT=yes $REPO/install.sh" "$Q/install.log"
# installed another way (Nerd Fonts release name): don't ask
N=$(new_home); seedbase "$N"; mkdir -p "$N/$FD"; echo x > "$N/$FD/MesloLGSNerdFont-Regular.ttf"
notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$N" CLAUDZILLA_OFFLINE=1 PATH="$TMP/nofc:$TMP/linux:$PATH" bash "$REPO/install.sh" >"$N/install.log" 2>&1 </dev/null
check "font: installed another way, not asked" bash -c "! grep -q 'font:' '$N/install.log'"
FC=$(new_home); seedbase "$FC"; notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$FC" CLAUDZILLA_OFFLINE=1 PATH="$TMP/fc:$TMP/linux:$PATH" bash "$REPO/install.sh" >"$FC/install.log" 2>&1 </dev/null
check "font: fontconfig has it, not asked" bash -c "! grep -q 'font:' '$FC/install.log'"
M=$(new_home); seedbase "$M"; mkdir -p "$M/$FD"; echo x > "$M/$FD/MesloLGS-Regular.ttf"
notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$M" CLAUDZILLA_OFFLINE=1 PATH="$TMP/nofc:$TMP/linux:$PATH" bash "$REPO/install.sh" >"$M/install.log" 2>&1 </dev/null
check "font: plain Meslo (no Nerd glyphs) still asked" grep -q 'AskUserQuestion' "$M/install.log"
W=$(new_home); seedbase "$W"; notty env -u CLAUDE_CONFIG_DIR -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$W" WSL_DISTRO_NAME=Ubuntu CLAUDZILLA_OFFLINE=1 PATH="$TMP/fc:$WB:$PATH" bash "$REPO/install.sh" >"$W/install.log" 2>&1 </dev/null
check "wsl font: Linux-side font still asked (Windows needs it)" grep -q 'AskUserQuestion' "$W/install.log"
O=$(new_home); clean_env HOME="$O" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT=off bash "$REPO/install.sh" >/dev/null 2>&1
check "font: CLAUDZILLA_FONT=off declines" [ -f "$O/.claude/.claudzilla-basic-glyphs" ]
G=$(new_home); clean_env HOME="$G" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT=no bash "$REPO/install.sh" --remove hud >/dev/null 2>&1
check "font: margin without hud still writes the basic marker" [ -f "$G/.claude/.claudzilla-basic-glyphs" ]
}

sec_menu() {
# symlinked keybindings.json on a removal: the warning says remove, not add
K=$(new_home); mkdir -p "$K/dots"; inst "$K"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+h":"command:margin-history","alt+k":"abovePrompt:focus","alt+i":"command:claudzilla","alt+w":"command:claudzilla-worlds","alt+s":"command:claudzilla-settings","alt+q":"command:folio-quote","alt+c":"command:folio-copy"}}]}' > "$K/dots/kb.json"
rm -f "$K/.claude/keybindings.json"; ln -s "$K/dots/kb.json" "$K/.claude/keybindings.json"; inst "$K" --remove margin
check "keys: symlink on removal says remove" grep -q 'symlink - remove' "$K/install.log"
check "keys: symlink warning lists alt+s" grep -q 'alt+s (/claudzilla-settings)' "$K/install.log"
check "keys: symlink warning lists alt+q" grep -q 'alt+q (/folio-quote)' "$K/install.log"
check "keys: symlink warning lists alt+c" grep -q 'alt+c (/folio-copy)' "$K/install.log"
check "keys: symlink warning lists alt+m" grep -q 'alt+o/h/e/g/u/n/m (margin tabs)' "$K/install.log"
# bad flag with no terminal: the flag error, not the ask-the-user stop
K=$(new_home); notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY HOME="$K" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --bogus >"$K/install.log" 2>&1 </dev/null; rc=$?
check "bad flag no tty: exit 1, flag error, no change" bash -c "[ $rc -eq 1 ] && grep -q \"unknown flag '--bogus'\" '$K/install.log' && ! grep -q AskUserQuestion '$K/install.log' && [ ! -e '$K/.claude' ]"
# unparseable settings.json: exit 1 with a claudzilla message, nothing unlinked, no temp left
for fl in "--remove hud" "--uninstall --yes"; do
  K=$(new_home); inst "$K"; echo '{bad' > "$K/.claude/settings.json"; inst "$K" $fl; rc=$?
  check "bad settings ($fl): exit 1" [ "$rc" -eq 1 ]
  check "bad settings ($fl): links kept" bash -c "[ -L '$K/.claude/hud' ] && [ -L '$K/.claude/rules' ]"
  check "bad settings ($fl): claudzilla message, no node stack" bash -c "grep -q '^claudzilla: .*settings.json' '$K/install.log' && ! grep -qE 'SyntaxError|    at ' '$K/install.log'"
  check "bad settings ($fl): no temp base left" bash -c "! ls -a '$K/.claude' | grep -q 'claudzilla\$'"
done
# --- menu / Claude run ---
M=$(new_home); printf '2\n8 7\n' > "$M/ans"; clean_env HOME="$M" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_TTY="$M/ans" bash "$REPO/install.sh" >"$M/install.log" 2>&1
check_eq "menu: custom skip saved" '["rtk","folio"]' "$(q "$M/.claude/claudzilla.json" .install.skip)"
C=$(new_home); notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY HOME="$C" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" >"$C/install.log" 2>&1 </dev/null; rc=$?
check "claude run: exit 2" [ "$rc" -eq 2 ]
check "claude run: nothing written" [ ! -e "$C/.claude" ]
check "claude run: tells Claude to ask" grep -q 'AskUserQuestion.*multiSelect' "$C/install.log"
check "claude run: names --full and --remove" bash -c "grep -q -e '--full' '$C/install.log' && grep -q -e '--full --remove <unticked' '$C/install.log'"
F=$(new_home); notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$F" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT_URL="file://$TMP/badfont" bash "$REPO/install.sh" --full >"$F/install.log" 2>&1 </dev/null
check "full no tty: font step runs without asking (hud chosen this run)" bash -c "grep -q 'checksum mismatch' '$F/install.log' && ! grep -q AskUserQuestion '$F/install.log'"
PARTS=$(node -p 'Object.keys(require(process.argv[1])).filter(p=>p!="primer").join(" ")' "$REPO/parts.json")
stop_lists() { local p; grep -q 'Full (recommended)' "$1" && grep -q Custom "$1" && grep -q -e '--full' "$1" && grep -q -e '--remove' "$1" || return 1; for p in $PARTS; do grep -qw "$p" "$1" || return 1; done; }
check "claude run: asks Full or Custom, lists every part" stop_lists "$C/install.log"
# --full --remove x = Full minus x, whatever was saved before
L=$(new_home); inst "$L" --full --remove rtk
check_eq "full+remove fresh: skip only x" '{"skip":["rtk"]}' "$(q "$L/.claude/claudzilla.json" .install)"
inst "$L" --full --remove margin
check_eq "full+remove over saved skip: replaces, not stacks" '{"skip":["margin"]}' "$(q "$L/.claude/claudzilla.json" .install)"
check "full+remove over saved skip: rtk linked back" bash -c "grep -q 'rtk hook' '$L/.claude/settings.json'"
L=$(new_home); inst "$L" --add hud; inst "$L" --full --remove margin
check_eq "full+remove over saved only: skip only x" '{"skip":["margin"]}' "$(q "$L/.claude/claudzilla.json" .install)"
check "full+remove over saved only: rules back" [ -L "$L/.claude/rules" ]
Y=$(new_home); seedbase "$Y"; cp -a "$Y/.claude" "$Y/copy"; notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY HOME="$Y" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --custom >"$Y/install.log" 2>&1 </dev/null; rc=$?
check "custom no tty: exit 2" [ "$rc" -eq 2 ]
check "custom no tty: DEST unchanged" diff -r "$Y/copy" "$Y/.claude"
R=$(new_home); seedbase "$R"; notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$R" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT_URL="file://$TMP/badfont" PATH="$TMP/nofc:$PATH" bash "$REPO/install.sh" --remove rtk >"$R/install.log" 2>&1 </dev/null
check "remove on existing: no font download" bash -c "! grep -q 'checksum mismatch' '$R/install.log'"
check "remove on existing: font hint kept" grep -q AskUserQuestion "$R/install.log"
G=$(new_home); seedbase "$G"; notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY -u CLAUDZILLA_FONT HOME="$G" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_FONT_URL="file://$TMP/badfont" PATH="$TMP/fc:$TMP/linux:$PATH" bash "$REPO/install.sh" --full >"$G/install.log" 2>&1 </dev/null
check "full with font installed another way: no download" bash -c "! grep -q 'checksum mismatch' '$G/install.log'"
}

sec_plugins() {
# --- plugins per part + ownership record ---
S=$(new_stub); H=$(new_home); seedbase "$H"; echo '[{"id":"margin@claudzilla"}]' > "$S/list"; pinst "$H" "$S" --remove margin
check "plugins: remove panel uninstalls it" grep -q 'plugin uninstall margin@claudzilla' "$S/log"
S=$(new_stub); H=$(new_home); seedbase "$H"; pinst "$H" "$S" --remove margin
check "plugins: setup listed the installed plugins (no uninstall)" grep -q '^plugin list' "$S/log"
check "plugins: unpicked but not installed: no uninstall call" bash -c "! grep -q 'plugin uninstall' '$S/log'"
S=$(new_stub); H=$(new_home); seedbase "$H"; pinst "$H" "$S"
check "plugins: setup listed the installed plugins (all picked)" grep -q '^plugin list' "$S/log"
check "plugins: re-run with all picked: no uninstall call" bash -c "! grep -q 'plugin uninstall' '$S/log'"
S=$(new_stub); H=$(new_home); seedbase "$H"; pinst "$H" "$S" --remove margin
check "plugins: kept part still installed" grep -q 'plugin install ballot@claudzilla' "$S/log"
check "plugins: removed panel not installed" bash -c "! grep -q 'plugin install margin@claudzilla' '$S/log'"
S=$(new_stub); H=$(new_home); pinst "$H" "$S" --remove rtk,caveman,ponytail,folio,margin,ballot,chamberlain,herald,byline,ledger
check "plugins: only core+hud installs just superpowers and primer" [ "$(grep 'plugin install' "$S/log")" = $'plugin install superpowers@claude-plugins-official\nplugin install primer@claudzilla' ]
check "plugins: unpicked third-party not recorded-uninstalled" bash -c "! grep -q 'plugin uninstall caveman' '$S/log'"
check "plugins: primer keeps the claudzilla marketplace added" grep -q "marketplace add $REPO" "$S/log"
S=$(new_stub); H=$(new_home); echo '[{"id":"caveman@caveman"}]' > "$S/list"; echo '[{"name":"caveman"}]' > "$S/mlist"; pinst "$H" "$S"
R="$H/.claude/.claudzilla-installed.json"
check_eq "record: new superpowers+ponytail recorded, pre-existing caveman not" '["superpowers@claude-plugins-official","ponytail@ponytail"]' "$(q "$R" .plugins)"
check "record: pre-existing caveman marketplace not recorded" bash -c "[ \"\$(node -p 'require(process.argv[1]).marketplaces.includes(\"caveman\")' '$R')\" = false ] && node -p 'require(process.argv[1]).marketplaces.includes(\"ponytail\")' '$R' | grep -q true"
check "record: claudzilla plugins never recorded" bash -c "! grep -q claudzilla '$R'"
check_eq "record: shape has every key" 'files,rcLines,plugins,marketplaces,winFonts,wtFont,seeds' "$(node -p 'Object.keys(require(process.argv[1])).join()' "$R")"
check "plugins: claudzilla marketplace added" grep -q "marketplace add $REPO" "$S/log"
pinst "$H" "$S"
check_eq "record: re-run adds no duplicates" 2 "$(q "$R" .plugins.length)"
: > "$S/log"; pinst "$H" "$S" --remove caveman,ponytail
check "plugins: unpicked recorded third-party uninstalled" grep -q 'plugin uninstall ponytail@ponytail' "$S/log"
check "plugins: unpicked pre-existing third-party kept" bash -c "! grep -q 'plugin uninstall caveman@caveman' '$S/log'"

# unreadable list: install as usual, record nothing
S=$(new_stub); H=$(new_home); printf '#!/bin/sh\necho "$*" >> "$(dirname "$0")/log"\ncase "$1 $2" in "plugin list") exit 1 ;; esac\n' > "$S/claude"; pinst "$H" "$S"
check "record: failing list still installs" grep -q 'plugin install ponytail@ponytail' "$S/log"
check_eq "record: failing list records nothing" 0 "$(node -p 'const r=require(process.argv[1]);r.plugins.length+r.files.length+r.marketplaces.length' "$H/.claude/.claudzilla-installed.json")"
check "record: failing list warns" grep -q 'cannot read claude' "$H/install.log"
S=$(new_stub); H=$(new_home); echo 'not json' > "$S/list"; pinst "$H" "$S"
check_eq "record: unparseable list records nothing" 0 "$(node -p 'const r=require(process.argv[1]);r.plugins.length+r.files.length+r.marketplaces.length' "$H/.claude/.claudzilla-installed.json")"
# removing a recorded plugin drops its record entry
check_eq "record: removed plugin's entry gone, others kept" '["superpowers@claude-plugins-official"]' "$(q "$R" .plugins)"
}

sec_uninstall() {
# --- uninstall ---
U=$(new_home); inst "$U" --remove rtk; mkdir -p "$U/.claude/skills/mine"; echo x > "$U/.claude/skills/mine/SKILL.md"; echo mine > "$U/.claude/CLAUDE.local.md"
mkdir -p "$U/.claude/.claudzilla-backup/x"
node -e 'const f=process.argv[1]+"/.claude/",fs=require("fs"),s=require(f+"settings.json"),c=require(f+"claudzilla.json");s.model="mine";c.keep=1;fs.writeFileSync(f+"settings.json",JSON.stringify(s));fs.writeFileSync(f+"claudzilla.json",JSON.stringify(c))' "$U"
inst "$U" --uninstall --yes; rc=$?
check "uninstall: exit 0" [ "$rc" -eq 0 ]
check "uninstall: no links into repo" bash -c "! find '$U/.claude' -lname '$REPO/*' | grep -q ."
check_eq "uninstall: edited key kept" '"mine"' "$(q "$U/.claude/settings.json" .model)"
check_eq "uninstall: hooks gone" undefined "$(q "$U/.claude/settings.json" .hooks)"
check "uninstall: state gone" bash -c "! ls -a '$U/.claude' | grep -E '^\.claudzilla-(base|rules|installed|basic)'"
check_eq "uninstall: own skill kept" x "$(cat "$U/.claude/skills/mine/SKILL.md")"
check_eq "uninstall: non-empty CLAUDE.local.md kept" mine "$(cat "$U/.claude/CLAUDE.local.md")"
check_eq "uninstall: install key gone, other keys kept" '{"keep":1}' "$(cat "$U/.claude/claudzilla.json" | node -p 'JSON.stringify(JSON.parse(require("fs").readFileSync(0,"utf8")))')"
check "uninstall: backup kept" [ -d "$U/.claude/.claudzilla-backup/x" ]
check "uninstall: prints clone rm" grep -q "rm -rf $REPO" "$U/install.log"
check "uninstall: prints backup rm" grep -q "rm -rf $U/.claude/.claudzilla-backup" "$U/install.log"
V=$(new_home); inst "$V"
check "uninstall: setup installed CLAUDE.local.md and keybindings" bash -c "[ -e '$V/.claude/CLAUDE.local.md' ] && [ -s '$V/.claude/keybindings.json' ]"
inst "$V" --uninstall --yes
check "uninstall: empty CLAUDE.local.md removed" [ ! -e "$V/.claude/CLAUDE.local.md" ]
check "uninstall: keybindings gone" bash -c "! grep -qE 'alt\+[ohlgkq]' '$V/.claude/keybindings.json' 2>/dev/null"
V3=$(new_home); mkdir -p "$V3/.claude"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+i":null,"alt+g":"command:claudzilla"}}]}' > "$V3/.claude/keybindings.json"; inst "$V3"
check "uninstall: setup left the guide key in V3 keybindings" grep -q 'command:claudzilla' "$V3/.claude/keybindings.json"
inst "$V3" --uninstall --yes
check "uninstall: tabkeys own alt+i leaves no dead guide key" bash -c "! grep -q 'command:claudzilla' '$V3/.claude/keybindings.json' 2>/dev/null"
V2=$(new_home); inst "$V2" --remove rtk
check "uninstall: setup wrote claudzilla.json" [ -e "$V2/.claude/claudzilla.json" ]
inst "$V2" --uninstall --yes
check "uninstall: claudzilla.json removed when only install key" [ ! -e "$V2/.claude/claudzilla.json" ]
N=$(new_home); inst "$N"; notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY HOME="$N" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall >"$N/u.log" 2>&1 </dev/null; rc=$?
check "uninstall no tty: exit 2, kept" bash -c "[ $rc -eq 2 ] && [ -L '$N/.claude/rules' ]"
check "uninstall no tty: says run with --yes" grep -q 'install.sh --uninstall --yes' "$N/u.log"
echo n > "$TMP/ans"; C=$(new_home); inst "$C"; cp -a "$C/.claude" "$C/before"
clean_env HOME="$C" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_TTY="$TMP/ans" bash "$REPO/install.sh" --uninstall >"$C/u.log" 2>&1; rc=$?
check "uninstall: n cancels, exit 0, no change" bash -c "[ $rc -eq 0 ] && grep -q 'uninstall cancelled' '$C/u.log' && diff -r '$C/before' '$C/.claude'"
check "uninstall: setup left rules linked" [ -e "$C/.claude/rules" ]
echo y > "$TMP/ans"; clean_env HOME="$C" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_TTY="$TMP/ans" bash "$REPO/install.sh" --uninstall >"$C/u.log" 2>&1
check "uninstall: y at the prompt proceeds" [ ! -e "$C/.claude/rules" ]
for fl in "--add hud" "--remove rtk" --full --custom; do
  C=$(new_home); inst "$C"; cp -a "$C/.claude" "$C/before"; clean_env HOME="$C" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall $fl >"$C/u.log" 2>&1; rc=$?
  check "uninstall + $fl: exit 1, no change" bash -c "[ $rc -eq 1 ] && diff -r '$C/before' '$C/.claude'"
done

# recorded items: removed; unrecorded and outside-HOME ones kept
W=$(new_home); inst "$W"; D="$W/.local/share/fonts"; WF="$W/win/Microsoft/Windows/Fonts"
mkdir -p "$W/.local/share/node-v9" "$W/.local/bin" "$D" "$WF" "$W/win/a" "$W/win/b"
echo n > "$W/.local/share/node-v9/x"; ln -s "$W/.local/share/node-v9/x" "$W/.local/bin/node"
echo x > "$D/MesloLGS NF Regular.ttf"; echo x > "$D/MesloLGS NF Bold.ttf"; echo x > "$WF/MesloLGS NF Regular.ttf"
OUT="$TMP/outside.$$"; echo x > "$OUT"
printf 'alias a=b\nexport COLORTERM=truecolor\nalias c=d\n' > "$W/.bashrc"; printf 'alias z=y\n' > "$W/.zshrc"
echo '{"profiles":{"defaults":{"font":{"face":"MesloLGS NF"},"opacity":90}}}' > "$W/win/a/settings.json"
echo '{"profiles":{"defaults":{"font":{"face":"Fira Code"}}}}' > "$W/win/b/settings.json"
node -e 'const [h,out]=process.argv.slice(1);require("fs").writeFileSync(h+"/.claude/.claudzilla-installed.json",JSON.stringify({files:[h+"/.local/share/node-v9",h+"/.local/bin/node",h+"/.local/share/fonts/MesloLGS NF Regular.ttf",out,h+"/gone"],
 rcLines:[{file:h+"/.bashrc",line:"export COLORTERM=truecolor"},{file:h+"/.zshrc",line:"export COLORTERM=truecolor"}],plugins:[],marketplaces:[],
 winFonts:[{file:h+"/win/Microsoft/Windows/Fonts/MesloLGS NF Regular.ttf",reg:"MesloLGS NF Regular (TrueType)"}],wtFont:[h+"/win/a/settings.json",h+"/win/b/settings.json"]}))' "$W" "$OUT"
check "uninstall rec: setup planted the record and its targets" bash -c "[ -s '$W/.claude/.claudzilla-installed.json' ] && [ -e '$W/.local/share/node-v9/x' ] && [ -L '$W/.local/bin/node' ] && [ -e '$D/MesloLGS NF Regular.ttf' ] && [ -e '$WF/MesloLGS NF Regular.ttf' ]"
clean_env HOME="$W" REGLOG="$W/reg.log" PATH="$WB:$PATH" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall --yes >"$W/install.log" 2>&1
check "uninstall rec: node dir and link gone" bash -c "[ ! -e '$W/.local/share/node-v9' ] && [ ! -L '$W/.local/bin/node' ]"
check "uninstall rec: recorded font gone, unrecorded kept" bash -c "[ ! -e '$D/MesloLGS NF Regular.ttf' ] && [ -f '$D/MesloLGS NF Bold.ttf' ]"
check "uninstall rec: unrecorded font listed" grep -q "rm .*MesloLGS.*Bold.ttf" "$W/install.log"
check "uninstall rec: outside-HOME path kept, refused, listed without a command" bash -c "[ -f '$OUT' ] && grep -q 'refused.*outside' '$W/install.log' && grep -q 'Not touched' '$W/install.log' && grep -q '$(basename "$OUT")' '$W/install.log' && ! grep -q 'rm .*$(basename "$OUT")' '$W/install.log'"
check "uninstall rec: rc line removed, rest intact" [ "$(cat "$W/.bashrc")" = $'alias a=b\nalias c=d' ]
check_eq "uninstall rec: rc without the line untouched" 'alias z=y' "$(cat "$W/.zshrc")"
check "uninstall rec: Windows font file gone" [ ! -e "$WF/MesloLGS NF Regular.ttf" ]
check "uninstall rec: registry value deleted" grep -q 'delete HKCU.*Fonts /v MesloLGS NF Regular (TrueType) /f' "$W/reg.log"
check "uninstall rec: WT face removed, rest kept" bash -c "[ \"\$(node -p 'JSON.stringify(require(process.argv[1]).profiles.defaults)' '$W/win/a/settings.json')\" = '{\"opacity\":90}' ]"
check_eq "uninstall rec: WT other face kept" '"Fira Code"' "$(q "$W/win/b/settings.json" .profiles.defaults.font.face)"
check "uninstall rec: gone record" [ ! -e "$W/.claude/.claudzilla-installed.json" ]

# plugins: claudzilla's always, recorded third-party only; unrecorded node/rtk listed, not deleted
S=$(new_stub); H=$(new_home); inst "$H"; mkdir -p "$H/.local/bin"; echo x > "$H/.local/bin/node"
echo '{"files":[],"rcLines":[],"plugins":["ponytail@ponytail"],"marketplaces":["ponytail"],"winFonts":[],"wtFont":[]}' > "$H/.claude/.claudzilla-installed.json"
clean_env HOME="$H" CLAUDZILLA_OFFLINE=0 PATH="$S:$PATH" bash "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1; rc=$?
check "uninstall plugins: exit 0" [ "$rc" -eq 0 ]
check "uninstall plugins: claudzilla plugins removed" bash -c "for p in margin ballot chamberlain herald byline folio ledger; do grep -q \"plugin uninstall \$p@claudzilla\" '$S/log' || exit 1; done"
check "uninstall plugins: claudzilla marketplace removed" grep -q 'plugin marketplace remove claudzilla' "$S/log"
check "uninstall plugins: recorded third-party removed" bash -c "grep -q 'plugin uninstall ponytail@ponytail' '$S/log' && grep -q 'plugin marketplace remove ponytail' '$S/log'"
check "uninstall plugins: unrecorded third-party kept" bash -c "! grep -qE 'uninstall (caveman|superpowers)|remove (caveman|claude-plugins-official)' '$S/log'"
check "uninstall plugins: unrecorded node kept and listed" bash -c "[ -f '$H/.local/bin/node' ] && grep -q 'rm .*$H/.local/bin/node' '$H/install.log'"
check "uninstall plugins: rtk on PATH kept and listed" bash -c "[ -f '$S/rtk' ] && grep -q 'rm .*$S/rtk' '$H/install.log'"
H=$(new_home); inst "$H"; SB=$(mktemp -d "$TMP/nocl.XXXX"); for t in node bash env sh cat rm mkdir dirname readlink date uname perl find sed grep cmp mv tail cp ls; do ln -s "$(command -v $t)" "$SB/$t" 2>/dev/null; done
clean_env HOME="$H" CLAUDZILLA_OFFLINE=0 PATH="$SB" "$SB/bash" "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1; rc=$?
check "uninstall no claude: leftovers with commands" bash -c "[ $rc -eq 0 ] && grep -q 'claude plugin marketplace remove claudzilla' '$H/install.log'"

# claude-plugins-official is the user's: never recorded, never removed
S=$(new_stub); H=$(new_home); pinst "$H" "$S"
check "official marketplace: added but not recorded" bash -c "grep -q 'marketplace add anthropics/claude-plugins-official' '$S/log' && [ \"\$(node -p 'require(process.argv[1]).marketplaces.includes(\"claude-plugins-official\")' '$H/.claude/.claudzilla-installed.json')\" = false ]"
S=$(new_stub); H=$(new_home); inst "$H"
echo '{"files":[],"rcLines":[],"plugins":[],"marketplaces":["claude-plugins-official","ponytail"],"winFonts":[],"wtFont":[]}' > "$H/.claude/.claudzilla-installed.json"
clean_env HOME="$H" CLAUDZILLA_OFFLINE=0 PATH="$S:$PATH" bash "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1
check "official marketplace: seeded record, uninstall never removes it" bash -c "! grep -q 'marketplace remove claude-plugins-official' '$S/log' && grep -q 'marketplace remove ponytail' '$S/log'"
# unrecorded part plugins/marketplaces and the rc line are listed, never removed
S=$(new_stub); H=$(new_home); inst "$H"; echo '[{"id":"caveman@caveman"},{"id":"ponytail@ponytail"},{"id":"mine@other"}]' > "$S/list"; echo '[{"name":"caveman"},{"name":"claude-plugins-official"},{"name":"ponytail"}]' > "$S/mlist"
echo '{"files":[],"rcLines":[],"plugins":["ponytail@ponytail"],"marketplaces":["ponytail"],"winFonts":[],"wtFont":[]}' > "$H/.claude/.claudzilla-installed.json"
printf 'alias a=b\nexport COLORTERM=truecolor\n' > "$H/.bashrc"
clean_env HOME="$H" CLAUDZILLA_OFFLINE=0 PATH="$S:$PATH" bash "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1
check "uninstall leftovers: unrecorded part plugin listed, not removed" bash -c "grep -q 'claude plugin uninstall caveman@caveman' '$H/install.log' && ! grep -q 'plugin uninstall caveman' '$S/log'"
check "uninstall leftovers: unrecorded marketplace listed, not removed" bash -c "grep -q 'claude plugin marketplace remove caveman' '$H/install.log' && ! grep -q 'marketplace remove caveman' '$S/log'"
check "uninstall leftovers: recorded and foreign ones not listed" bash -c "! grep -E '^  claude plugin (uninstall (ponytail|mine)|marketplace remove (ponytail|claude-plugins-official))' '$H/install.log'"
check "uninstall leftovers: unrecorded rc line listed, kept" bash -c "grep -q \"remove the line 'export COLORTERM=truecolor' from $H/.bashrc\" '$H/install.log' && grep -q '^export COLORTERM=truecolor\$' '$H/.bashrc'"
# WSL: unrecorded MesloLGS NF in the Windows fonts dir is listed
WX="$TMP/winlist"; mkdir -p "$WX"; cp "$TMP/linux/uname" "$WX/"; printf '#!/bin/sh\necho C:\\\\u\n' > "$WX/cmd.exe"; printf '#!/bin/sh\necho "$WINLA"\n' > "$WX/wslpath"; chmod +x "$WX"/*
H=$(new_home); inst "$H"; mkdir -p "$H/win/Microsoft/Windows/Fonts"; echo x > "$H/win/Microsoft/Windows/Fonts/MesloLGS NF Bold.ttf"
clean_env HOME="$H" WSL_DISTRO_NAME=Ubuntu WINLA="$H/win" PATH="$WX:$PATH" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1
check "uninstall leftovers: unrecorded Windows font listed, kept" bash -c "grep -q 'rm .*Windows/Fonts/MesloLGS.*Bold.ttf' '$H/install.log' && [ -f '$H/win/Microsoft/Windows/Fonts/MesloLGS NF Bold.ttf' ]"
}

sec_review() {
# --- uninstall: review fixes ---
minpath() { local d t; d=$(mktemp -d "$TMP/min.XXXX"); for t in bash env sh cat rm mkdir dirname readlink date uname perl find sed grep cmp mv tail cp ls tr basename; do ln -s "$(command -v $t)" "$d/$t" 2>/dev/null; done; echo "$d"; }
# I1: only node is claudzilla's own, under ~/.local/bin; I4: online run never downloads
H=$(new_home); inst "$H"; SB=$(minpath); mkdir -p "$H/.local/bin" "$TMP/cs.$$"; ln -s "$(command -v node)" "$H/.local/bin/node"
printf '#!/bin/sh\necho "$@" >> "%s/curl.log"\nexit 1\n' "$TMP/cs.$$" > "$SB/curl"; chmod +x "$SB/curl"
clean_env HOME="$H" CLAUDZILLA_OFFLINE=0 PATH="$SB" "$SB/bash" "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1; rc=$?
check "uninstall: only claudzilla's own node on PATH: exit 0" bash -c "[ $rc -eq 0 ] && [ ! -e '$H/.claude/.claudzilla-base.json' ]"
# curl check needs NO node on PATH: deps would run and reach curl (exit 1, node is required) if uninstall did not skip it
H=$(new_home); inst "$H"; SB=$(minpath); ln -s "$(command -v tar)" "$SB/tar"; CS="$TMP/cs2.$$"; mkdir -p "$CS"
printf '#!/bin/sh\necho "$@" >> "%s/curl.log"\nexit 1\n' "$CS" > "$SB/curl"; chmod +x "$SB/curl"
clean_env HOME="$H" CLAUDZILLA_OFFLINE=0 PATH="$SB" "$SB/bash" "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1; rc=$?
check "uninstall: no node anywhere: exit 1, node is required, curl never called" bash -c "[ $rc -eq 1 ] && grep -q 'node is required' '$H/install.log' && [ ! -e '$CS/curl.log' ]"
# wtFont entry that cannot be edited: not a record error
H=$(new_home); inst "$H"; mkdir -p "$H/w"; echo '{bad' > "$H/w/settings.json"
echo '{"files":[],"rcLines":[],"plugins":[],"marketplaces":[],"winFonts":[],"wtFont":["'"$H"'/w/settings.json","'"$H"'/w/gone/settings.json"]}' > "$H/.claude/.claudzilla-installed.json"
inst "$H" --uninstall --yes; rc=$?
check "uninstall wtFont unparseable/missing: exit 0, record deleted, hints" bash -c "[ $rc -eq 0 ] && [ ! -e '$H/.claude/.claudzilla-installed.json' ] && grep -q 'set the terminal font yourself in $H/w/settings.json' '$H/install.log' && grep -q 'yourself in $H/w/gone/settings.json' '$H/install.log'"
# S1 + M3: rc line outside HOME refused and listed as a manual step; empty HOME refuses everything
H=$(new_home); inst "$H"; RCO="$TMP/rcout.$$"; printf 'a\nexport FOO=1\n' > "$RCO"; echo x > "$TMP/keep.$$"
node -e 'require("fs").writeFileSync(process.argv[1]+"/.claude/.claudzilla-installed.json",JSON.stringify({files:[],rcLines:[{file:process.argv[2],line:"export FOO=1"}],plugins:[],marketplaces:[],winFonts:[],wtFont:[]}))' "$H" "$RCO"
inst "$H" --uninstall --yes
check "uninstall rc outside HOME: refused, untouched" bash -c "[ \"\$(cat '$RCO')\" = \$'a\nexport FOO=1' ] && grep -q 'refused to edit' '$H/install.log'"
check "uninstall rc outside HOME: listed as manual step, no rm" bash -c "grep -q \"remove the line 'export FOO=1' from $RCO\" '$H/install.log' && ! grep -q 'rm .*rcout' '$H/install.log'"
H=$(new_home); inst "$H"
node -e 'require("fs").writeFileSync(process.argv[1]+"/.claude/.claudzilla-installed.json",JSON.stringify({files:[process.argv[2]],rcLines:[],plugins:[],marketplaces:[],winFonts:[],wtFont:[]}))' "$H" "$TMP/keep.$$"
clean_env HOME="" DEST="$H/.claude" CLAUDE_CONFIG_DIR="$H/.claude" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1
check "uninstall: empty HOME deletes nothing from record" bash -c "[ -f '$TMP/keep.$$' ] && grep -q 'refusing every deletion' '$H/install.log'"
# I2: malformed entry; valid ones still handled; record kept; non-zero
H=$(new_home); inst "$H"; WF="$H/win/Microsoft/Windows/Fonts"; mkdir -p "$WF"; echo x > "$WF/MesloLGS NF Regular.ttf"; echo x > "$WF/MesloLGS NF Bold.ttf"; printf 'k\nexport A=1\n' > "$H/.bashrc"
node -e 'const h=process.argv[1];require("fs").writeFileSync(h+"/.claude/.claudzilla-installed.json",JSON.stringify({files:[],rcLines:[null,{file:h+"/.bashrc",line:"export A=1"}],plugins:[],marketplaces:[],
 winFonts:[{file:h+"/win/Microsoft/Windows/Fonts/MesloLGS NF Regular.ttf",reg:"R1"},{file:h+"/win/Microsoft/Windows/Fonts/MesloLGS NF Bold.ttf",reg:"R2"}],wtFont:[]}))' "$H"
RB="$TMP/regin"; mkdir -p "$RB"; cp "$WB/uname" "$RB/"; printf '#!/bin/sh\ncat >/dev/null\nprintf "%%s\\n" "$*" >> "$REGLOG"\n' > "$RB/reg.exe"; chmod +x "$RB/reg.exe"
clean_env HOME="$H" REGLOG="$H/reg.log" PATH="$RB:$PATH" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1; rc=$?
check "uninstall bad entry: non-zero, record kept" bash -c "[ $rc -ne 0 ] && [ -f '$H/.claude/.claudzilla-installed.json' ]"
check "uninstall bad entry: valid entries still handled" bash -c "[ \"\$(cat '$H/.bashrc')\" = k ] && [ ! -e '$WF/MesloLGS NF Bold.ttf' ]"
check "uninstall: every font's registry value deleted despite stdin-reading reg.exe" bash -c "grep -q '/v R1 ' '$H/reg.log' && grep -q '/v R2 ' '$H/reg.log'"
# M1: Windows font entry must be absolute, in a Fonts dir
H=$(new_home); inst "$H"; mkdir -p "$H/other"; echo x > "$H/other/MesloLGS NF Regular.ttf"
node -e 'const h=process.argv[1];require("fs").writeFileSync(h+"/.claude/.claudzilla-installed.json",JSON.stringify({files:[],rcLines:[],plugins:[],marketplaces:[],winFonts:[{file:h+"/other/MesloLGS NF Regular.ttf",reg:"X"},{file:"MesloLGS NF Bold.ttf",reg:"Y"}],wtFont:[]}))' "$H"
(cd "$H" && echo x > "MesloLGS NF Bold.ttf"; clean_env HOME="$H" PATH="$RB:$PATH" REGLOG="$H/reg.log" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall --yes >"$H/install.log" 2>&1)
check "uninstall: win font outside a Fonts dir / relative kept" bash -c "[ -f '$H/other/MesloLGS NF Regular.ttf' ] && [ -f '$H/MesloLGS NF Bold.ttf' ]"
# I3: listing before the prompt and in the no-terminal message
H=$(new_home); inst "$H"; echo '{"files":["'"$H"'/.local/share/node-v9"],"rcLines":[{"file":"'"$H"'/.bashrc","line":"export COLORTERM=truecolor"}],"plugins":["ponytail@ponytail"],"marketplaces":["ponytail"],"winFonts":[{"file":"'"$H"'/w/Fonts/MesloLGS NF Regular.ttf","reg":"r"}],"wtFont":["'"$H"'/w/settings.json"]}' > "$H/.claude/.claudzilla-installed.json"
echo n > "$TMP/ans"; clean_env HOME="$H" CLAUDZILLA_OFFLINE=1 CLAUDZILLA_TTY="$TMP/ans" bash "$REPO/install.sh" --uninstall >"$H/u.log" 2>&1
check "uninstall prompt: lists what goes outside the config dir" bash -c "grep -q 'npm packages' '$H/u.log' && grep -q 'export COLORTERM=truecolor' '$H/u.log' && grep -q 'Windows font' '$H/u.log' && grep -q 'Windows Terminal font' '$H/u.log' && grep -q 'plugin ponytail@ponytail' '$H/u.log' && grep -q 'marketplace ponytail' '$H/u.log'"
notty env -u CLAUDE_CONFIG_DIR -u WSL_DISTRO_NAME -u CLAUDZILLA_TTY HOME="$H" CLAUDZILLA_OFFLINE=1 bash "$REPO/install.sh" --uninstall >"$H/u.log" 2>&1 </dev/null; rc=$?
check "uninstall no tty: message lists them too" bash -c "[ $rc -eq 2 ] && grep -q 'npm packages' '$H/u.log' && grep -q 'plugin ponytail@ponytail' '$H/u.log'"

# --- rename migration ---
H=$(new_home); seedbase "$H"; echo '{"install":{"skip":["panel","toast"]},"rulesGuard":{"releaseSync":true}}' > "$H/.claude/claudzilla.json"; inst "$H"
check "rename: saved skip mapped" bash -c "[ '$(q "$H/.claude/claudzilla.json" .install.skip)' = '[\"margin\",\"herald\"]' ] && [ '$(q "$H/.claude/claudzilla.json" .rulesGuard)' = '{\"releaseSync\":true}' ]"
H=$(new_home); seedbase "$H"; echo '{"install":{"only":["core","panel"]}}' > "$H/.claude/claudzilla.json"; inst "$H"; rc=$?
check "rename: saved only mapped" bash -c "[ $rc -eq 0 ] && [ '$(q "$H/.claude/claudzilla.json" .install.only)' = '[\"core\",\"margin\"]' ]"
H=$(new_home); inst "$H" --remove panel
check_eq "rename: --remove old part name" '{"skip":["margin"]}' "$(q "$H/.claude/claudzilla.json" .install)"
H=$(new_home); seedbase "$H"; echo '{"hud":{"compact":true}}' > "$H/.claude/claudzilla.json"; inst "$H"
check_eq "migrate: hud.compact true -> layout compact" '{"layout":"compact"}' "$(q "$H/.claude/claudzilla.json" .hud)"
H=$(new_home); seedbase "$H"; echo '{"hud":{"compact":false}}' > "$H/.claude/claudzilla.json"; inst "$H"
check_eq "migrate: hud.compact false dropped" '{}' "$(q "$H/.claude/claudzilla.json" .hud)"
H=$(new_home); seedbase "$H"; echo '{"experimental":{"agentRouting":false}}' > "$H/.claude/claudzilla.json"; inst "$H"
check_eq "migrate: agentRouting false -> steward false" '{"steward":false}' "$(q "$H/.claude/claudzilla.json" .experimental)"
H=$(new_home); seedbase "$H"; echo '{"experimental":{"agentRouting":true}}' > "$H/.claude/claudzilla.json"; inst "$H"
check_eq "migrate: agentRouting true dropped" '{}' "$(q "$H/.claude/claudzilla.json" .experimental)"
H=$(new_home); seedbase "$H"; echo '{"experimental":{"agentRouting":false,"steward":true}}' > "$H/.claude/claudzilla.json"; inst "$H"
check_eq "migrate: steward kept over agentRouting" '{"steward":true}' "$(q "$H/.claude/claudzilla.json" .experimental)"
H=$(new_home); seedbase "$H"; echo '{bad' | tee "$H/c0" > "$H/.claude/claudzilla.json"; inst "$H"; rc=$?
check "rename: bad claudzilla.json untouched" bash -c "[ $rc -eq 0 ] && cmp -s '$H/c0' '$H/.claude/claudzilla.json'"
H=$(new_home); seedbase "$H"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+h":"command:panel"}}]}' > "$H/.claude/keybindings.json"; inst "$H"
check "rename: alt+h command:panel moved" bash -c "[ '$(key "$H" Chat alt+h)' = '\"command:margin-history\"' ] && [ \"\$(grep -c '\"alt+h\"' '$H/.claude/keybindings.json')\" -eq 1 ]"
S=$(new_stub); H=$(new_home); seedbase "$H"; echo '[{"id":"panel@claudzilla"}]' > "$S/list"; pinst "$H" "$S"
check "rename: old plugin id uninstalled after new install" bash -c "i=\$(grep -n -m1 -x 'plugin install margin@claudzilla' '$S/log' | cut -d: -f1); u=\$(grep -n -m1 -x 'plugin uninstall panel@claudzilla' '$S/log' | cut -d: -f1); [ -n \"\$i\" ] && [ -n \"\$u\" ] && [ \"\$i\" -lt \"\$u\" ]"
S=$(new_stub); H=$(new_home); seedbase "$H"; echo '[{"id":"margin@claudzilla"}]' > "$S/list"; pinst "$H" "$S"
check "rename: setup ran the claude stub (second run)" [ -s "$S/log" ]
check "rename: second run no old uninstall" bash -c "! grep -q 'plugin uninstall' '$S/log'"
S=$(new_stub); H=$(new_home); seedbase "$H"; echo '[{"id":"panel@claudzilla"}]' > "$S/list"; echo 'plugin install margin@claudzilla' > "$S/fail"; pinst "$H" "$S"
check "rename: setup tried the failing install" grep -qx 'plugin install margin@claudzilla' "$S/log"
check "rename: old plugin kept when new id install fails" bash -c "! grep -q 'plugin uninstall panel@claudzilla' '$S/log'"
}

sec_ponytail() {
# --- ponytail band + ledger: off once, then the user's choice stands ---
ledger() { q "$1/.claude/settings.json" '.pluginConfigs?.["ponytail@ponytail"]?.options?.ledger'; }
P=$(new_home); inst "$P" --remove rtk
check_eq "ponytail: band flag off" off "$(cat "$P/.claude/.ponytail-band" 2>/dev/null)"
check_eq "ponytail: ledger off" false "$(ledger "$P")"
rm "$P/.claude/.ponytail-band"
node -e 'const f=process.argv[1],j=require(f);j.pluginConfigs["ponytail@ponytail"].options.ledger=true;require("fs").writeFileSync(f,JSON.stringify(j))' "$P/.claude/settings.json"
inst "$P" --remove rtk
check "ponytail: band on survives a rerun" [ ! -e "$P/.claude/.ponytail-band" ]
check_eq "ponytail: ledger on survives a rerun" true "$(ledger "$P")"
P2=$(new_home); mkdir -p "$P2/.claude"; echo '{"pluginConfigs":{"ponytail@ponytail":{"options":{"ledger":true}}}}' > "$P2/.claude/settings.json"; inst "$P2" --remove rtk
check_eq "ponytail: ledger set before install kept" true "$(ledger "$P2")"
P3=$(new_home); inst "$P3" --remove ponytail
check "ponytail: unpicked, no band flag" [ ! -e "$P3/.claude/.ponytail-band" ]
check_eq "ponytail: unpicked, no ledger" undefined "$(ledger "$P3")"
P4=$(new_home); inst "$P4" --remove ponytail; inst "$P4" --add ponytail
check_eq "ponytail: --add later seeds band off" off "$(cat "$P4/.claude/.ponytail-band" 2>/dev/null)"
P5=$(new_home); seedbase "$P5"; echo '{"files":[],"plugins":["ponytail@ponytail"]}' > "$P5/.claude/.claudzilla-installed.json"; inst "$P5" --remove rtk
check "ponytail: update from a record with no seeds seeds once" [ "$(cat "$P5/.claude/.ponytail-band" 2>/dev/null)$(ledger "$P5")$(q "$P5/.claude/.claudzilla-installed.json" .seeds)" = 'offfalse["ponytail"]' ]
P6=$(new_home); inst "$P6" --remove rtk; rm "$P6/.claude/.ponytail-band"; echo '{bad' > "$P6/.claude/.claudzilla-installed.json"; inst "$P6" --remove rtk
check "ponytail: unreadable record never re-hides the band" [ ! -e "$P6/.claude/.ponytail-band" ]
P7=$(new_home); mkdir -p "$P7/.claude"; echo '{"pluginConfigs":{"ponytail@ponytail":{"options":1}}}' > "$P7/.claude/settings.json"; inst "$P7" --remove rtk
check "ponytail: odd pluginConfigs leaves the band alone" [ ! -e "$P7/.claude/.ponytail-band" ]

# --- v1.5 plugin ids in settings and on uninstall ---
O=$(new_home); seedbase "$O"; echo '{"enabledPlugins":{"picks@claudzilla":false},"pluginConfigs":{"panel@claudzilla":{"options":{"intent":false}}}}' > "$O/.claude/settings.json"; inst "$O"
check_eq "old ids: panel's options move to margin" '{"options":{"intent":false}}' "$(q "$O/.claude/settings.json" '.pluginConfigs["margin@claudzilla"]')"
check "old ids: no old key left in settings" bash -c "! grep -qE '\"(panel|picks)@claudzilla\"' '$O/.claude/settings.json'"
S=$(new_stub); H=$(new_home); seedbase "$H"; pinst "$H" "$S" --uninstall --yes
check "old ids: uninstall removes a leftover panel" grep -q 'plugin uninstall panel@claudzilla' "$S/log"
K=$(new_home); seedbase "$K"; echo '{"bindings":[{"context":"Chat","bindings":{"alt+g":"command:claudzilla"}}]}' > "$K/.claude/keybindings.json"; inst "$K" --uninstall --yes
check "old ids: uninstall says the guide key is removed, not moved" bash -c "grep -q 'alt+g removed' '$K/install.log' && ! grep -q 'alt+g -> alt+i' '$K/install.log'"
v15() { mkdir -p "$1/.claude"; local s='{"enabledPlugins":{"panel@claudzilla":true,"picks@claudzilla":true}}'; echo "$s" > "$1/.claude/.claudzilla-base.json"; echo "$s" > "$1/.claude/settings.json"; }   # a v1.5 install's record and settings
V5=$(new_home); v15 "$V5"; inst "$V5" --remove margin
check_eq "old ids: an unpicked renamed plugin is not left enabled" undefined "$(q "$V5/.claude/settings.json" '.enabledPlugins["margin@claudzilla"]')"
V6=$(new_home); v15 "$V6"; inst "$V6" --uninstall --yes
check "old ids: uninstall from v1.5 leaves no claudzilla plugin enabled" bash -c "! grep -q '@claudzilla' '$V6/.claude/settings.json'"
}

SECTIONS=$(declare -F | sed -n 's/^declare -f \(sec_\)/\1/p')   # every sec_* function, so a new one cannot be left out
for s in $SECTIONS; do   # own $TMP each; output and counters land beside it
  ( declare -F "$s" >/dev/null || exit 1; TMP="$TMP/$s"; mkdir "$TMP"; stubs; "$s"; echo "$pass $fail" > "$TMP.count" ) > "$TMP/$s.out" 2>&1 &
done
wait
for s in $SECTIONS; do
  cat "$TMP/$s.out"
  if [ -f "$TMP/$s.count" ]; then read -r p f < "$TMP/$s.count"; pass=$((pass+p)); fail=$((fail+f)); else fail=$((fail+1)); echo "FAIL: $s did not finish"; fi
done
summary install
