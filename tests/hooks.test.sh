#!/usr/bin/env bash
# Hook tests: pipe one event JSON into a hook script and check its reply.
#   bash tests/hooks.test.sh
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
# Repos sit outside TMPDIR: the hook does not hold discards in scratch repos under it.
# Real paths: macOS mktemp gives /var/..., a symlink to /private/var/..., and vigil keys use real paths.
TMP="$(cd "$(mktemp -d)" && pwd -P)"; REPOS="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$TMP" "$REPOS"' EXIT
export TMPDIR="$TMP" SID= CLAUDE_CONFIG_DIR="$TMP/cfg"
unset COLUMNS   # width tests set it per call
mkdir -p "$CLAUDE_CONFIG_DIR"
. "$REPO/tests/lib.sh"
# A stand-in for gh, so no test reaches GitHub: prints $GH_CHECKS and logs its arguments.
mkdir "$TMP/ghbin"; printf '#!/bin/sh\necho "$*" >> "%s"\nprintf "%%s" "$GH_CHECKS"\nexit "${GH_RC:-0}"\n' "$TMP/gh.log" > "$TMP/ghbin/gh"; chmod +x "$TMP/ghbin/gh"
export PATH="$TMP/ghbin:$PATH" GH_CHECKS='[{"name":"ci","bucket":"pass"}]'
n=0
RG="$REPO/claude/hooks/rules-guard.mjs"
STATE="$TMP/claudzilla-rules-$(id -u)"
# node builder: handles every value; hook falls back to it for the rare ones bash cannot escape
hook_node() {
  node -e '
const [event, ...kv] = process.argv.slice(1);
const o = { session_id: process.env.SID, hook_event_name: event, cwd: process.cwd() };
for (const p of kv) {
  const i = p.indexOf("="), ks = p.slice(0, i).split(".");
  let t = o; while (ks.length > 1) { const k = ks.shift(); t = t[k] ??= {}; }
  t[ks[0]] = p.slice(i + 1);
}
console.log(JSON.stringify(o));' "$@" | node "$RG"
}
# jesc <value>: JSON-escape into J; fails on a backslash or control char, which hook_node handles
jesc() {
  local q='"' nl=$'\n' cr=$'\r' tb=$'\t' rq='\"' rn='\n' rr='\r' rt='\t'
  [[ $1 == *\\* ]] && return 1
  J=${1//"$q"/$rq}; J=${J//"$nl"/$rn}; J=${J//"$cr"/$rr}; J=${J//"$tb"/$rt}
  [[ $J != *[[:cntrl:]]* ]]
}
# hook <event> [key=value ...]: build the event JSON (dotted keys nest, one level) and run rules-guard in $PWD
hook_raw() {
  local ev=$1 p k v g= sep= seen= o J; shift
  jesc "$SID" && o='{"session_id":"'$J'"' && jesc "$ev" && o=$o',"hook_event_name":"'$J'"' && jesc "$(pwd -P)" && o=$o',"cwd":"'$J'"' || { hook_node "$ev" "$@"; return; }
  for p in "$@"; do
    k=${p%%=*}; v=${p#*=}
    case $k in ""|*[!A-Za-z0-9_.]*|.*|*.|*.*.*) hook_node "$ev" "$@"; return;; esac
    jesc "$v" || { hook_node "$ev" "$@"; return; }
    case $k in
      *.*)
        if [ "${k%%.*}" != "$g" ]; then
          [ -n "$g" ] && o=$o'}'
          case " $seen " in *" ${k%%.*} "*) hook_node "$ev" "$@"; return;; esac
          g=${k%%.*}; seen="$seen $g"; o=$o',"'$g'":{'; sep=
        fi
        o=$o$sep'"'${k#*.}'":"'$J'"'; sep=,;;
      *) [ -n "$g" ] && { o=$o'}'; g=; }; o=$o',"'$k'":"'$J'"';;
    esac
  done
  [ -n "$g" ] && o=$o'}'
  printf '%s}\n' "$o" | node "$RG"
}
# hook: hook_raw without the Usage line, so checks on other lines and on silence ignore it
hook() {
  [ "$1" = UserPromptSubmit ] || { hook_raw "$@"; return; }
  hook_raw "$@" | node -e '
const s = require("fs").readFileSync(0, "utf8");
if (!s.trim()) process.exit();
const o = JSON.parse(s), h = o.hookSpecificOutput, a = h.additionalContext.split("\n");
const k = a.filter((l) => !l.startsWith("Usage: "));
if (k.length === a.length) { process.stdout.write(s); process.exit(); }
if (!k.length) process.exit();
h.additionalContext = k.join("\n");
console.log(JSON.stringify(o));'
}
new_session() { SID="s$((++n))"; }
denied() { has "$1" '"permissionDecision":"deny"'; }
asked() { has "$1" '"permissionDecision":"ask"'; }
state() { node -p "JSON.stringify(require('$STATE/$SID.json')$1)"; }

# --- UserPromptSubmit ---
new_session; out=$(hook UserPromptSubmit prompt="login is broken")
check "prompt: bug word -> systematic-debugging" has "$out" "systematic-debugging"
check_eq "prompt: bug word sets debug" true "$(state .debug)"
check "prompt: debug nudge is conditional" has "$out" "If the prompt reports a bug"
check "prompt: debug nudge names what to ignore" has "$out" "Otherwise ignore this reminder."
new_session; out=$(hook UserPromptSubmit prompt="review all rules")
check "prompt: plain review is silent" [ -z "$out" ]
new_session; out=$(hook UserPromptSubmit prompt='peer said "login bug" earlier')
check "prompt: quoted bug word is silent" [ -z "$out" ]
new_session; out=$(hook UserPromptSubmit prompt='rename `error` field')
check "prompt: code-span bug word is silent" [ -z "$out" ]
for p in "how far can we customize without broken every update" "make sure it never crashes" "this is not a bug"; do
  new_session; check "prompt: negated bug word is silent (${p:0:14})" silent hook UserPromptSubmit "prompt=$p"
done
for p in "no it crashes" "no error message, just a blank page" $'it does not compile\n\nerror[E0308]: mismatched types'; do
  new_session; check "prompt: report after no/not still triggers (${p:0:14})" has "$(hook UserPromptSubmit "prompt=$p")" "systematic-debugging"
done
new_session; out=$(hook UserPromptSubmit prompt="it is not working after the update")
check "prompt: 'not working' still triggers" has "$out" "systematic-debugging"
new_session; out=$(hook UserPromptSubmit prompt="reviewer said the loop is slow")
check "prompt: review feedback -> receiving-code-review" has "$out" "receiving-code-review"
new_session; out=$(hook UserPromptSubmit prompt="/superpowers:verification-before-completion the build is broken")
check_eq "prompt: typed skill recorded" '"superpowers:verification-before-completion"' "$(state '.skills[0]')"
check "prompt: typed skill skips triggers" [ -z "$out" ]
new_session; out=$(hook UserPromptSubmit prompt="/home/me/shot.png login is broken")
check "prompt: leading file path still triggers" has "$out" "systematic-debugging"
check_eq "prompt: leading file path is no skill" '[]' "$(state .skills)"
new_session; out=$(hook UserPromptSubmit prompt="/apps/web:deploy the login is broken")
check_eq "prompt: typed nested skill recorded" '["apps/web:deploy"]' "$(state .skills)"
check "prompt: typed nested skill skips triggers" [ -z "$out" ]
new_session; hook UserPromptSubmit prompt="/pr" >/dev/null
check_eq "prompt: bare typed skill recorded" '["pr"]' "$(state .skills)"
for p in $'<task-notification>\n<status>failed</status> build broken' \
  $'Another Claude session sent a message:\n<cross-session-message from="x">login is broken</cross-session-message>' \
  $'<cross-session-message from="x" from-name="peer">\nlogin is broken</cross-session-message>' \
  '[Cross-session idle notice] peer hit an error' \
  $'<agent-message from="kestrel">login is broken</agent-message>' \
  $'<agent-message from="kestrel" kind="result">\nthe build is broken: bug in parser</agent-message>'; do
  new_session; check "prompt: machine-sent skips triggers (${p:0:30})" silent hook UserPromptSubmit "prompt=$p"
done

# herald's title file: sent as sessionTitle once, even with no context lines
title_of() { printf '%s' "$1" | node -e 'const s=require("fs").readFileSync(0,"utf8");console.log(s.trim()?(JSON.parse(s).hookSpecificOutput.sessionTitle??"none"):"silent")'; }
new_session; mkdir -p "$STATE"; printf 'claudzilla-juliet\n' > "$STATE/title-$SID"
out=$(hook_raw UserPromptSubmit prompt="login is broken")
check_eq "title file: sessionTitle sent with context" claudzilla-juliet "$(title_of "$out")"
check "title file: context kept" has "$out" "systematic-debugging"
check "title file: deleted after send" [ ! -e "$STATE/title-$SID" ]
out=$(hook_raw UserPromptSubmit prompt="hello")
check "title file: second prompt sends none" bash -c '! printf %s "$1" | grep -q sessionTitle' _ "$out"
new_session; printf 'claudzilla-murphy' > "$STATE/title-$SID"
out=$(hook_raw UserPromptSubmit prompt=$'<task-notification>\n<status>done</status>')
check_eq "title file: sent on a machine prompt too" claudzilla-murphy "$(title_of "$out")"
new_session; : > "$STATE/title-$SID"
check "title file: empty sends none" bash -c '! printf %s "$1" | grep -q sessionTitle' _ "$(hook_raw UserPromptSubmit prompt="hello")"

# --- compact nudge ---
mkdir -p "$TMP/cn"; git -C "$TMP/cn" init -q; cd "$TMP/cn" || exit 1
TX="$TMP/tx.jsonl"
usage() { printf '{"type":"assistant","message":{"usage":{"input_tokens":2,"cache_creation_input_tokens":%s,"cache_read_input_tokens":%s}}}\n' "$2" "$3" >> "$1"; }
cn() { new_session; hook UserPromptSubmit prompt=next "transcript_path=$1"; }
: > "$TX"; usage "$TX" 50000 49000
check "compact: below threshold silent" silent cn "$TX"
: > "$TX"; usage "$TX" 60000 100000; out=$(cn "$TX")
check "compact: tier 1 optional line" has "$out" 'It starts with **Compact — optional:** and ends with Run and the command in backticks'
check "compact: own line, no bullet" has "$out" 'on its own line, not in a bullet, quote or code span'
check "compact: own words, size given" has "$out" 'in your own words: the `~160k` tokens re-sent every turn'
check_eq "compact: one line, no heading" 0 "$(grep -c '## Compact' <<<"$out")"
check_eq "compact: no draft" 0 "$(grep -c 'Keep:' <<<"$out")"
check "compact: compact when decisions carry over" has "$out" '- `/claudzilla compact`: the next step needs decisions settled earlier.'
check "compact: clear for unrelated work" has "$out" '- `/clear`: a big piece of work finished and the next step is unrelated.'
check_eq "compact: no fixed template" 0 "$(grep -c '<what finished' <<<"$out")"
check_eq "compact: no why clause on screen" 0 "$(grep -c "why the next step" <<<"$out")"
check "compact: before Next or at end" has "$out" "right before **Next:**, or at the end when there is no **Next:**"
check "compact: even on a short reply" has "$out" "even on a short reply"
check "compact: never mid-task" has "$out" "mid-task"
check "compact: tier 1 no Q&A" has "$out" "not on a Q&A"
check_eq "compact: tier 1 no any-reply clause" 0 "$(grep -c "any reply that is not mid-task" <<<"$out")"
check_eq "compact: no fenced block" 0 "$(grep -c '```' <<<"$out")"
: > "$TX"; usage "$TX" 20000 300000
check "compact: tier 2 suggest" has "$(cn "$TX")" '**Compact — suggest:**'
: > "$TX"; usage "$TX" 50000 600000; out=$(cn "$TX")
check "compact: tier 3 recommend" has "$out" '**Compact — recommend:**'
check "compact: tier 3 any reply not mid-task" has "$out" "any reply that is not mid-task"
: > "$TX"; usage "$TX" 60000 100000; printf '{"type":"system","subtype":"compact_boundary"}\n' >> "$TX"
check "compact: after compact boundary silent" silent cn "$TX"
: > "$TX"; usage "$TX" 50000 49000; printf '{"type":"assistant","isSidechain":true,"message":{"usage":{"input_tokens":900000}}}\n' >> "$TX"
check "compact: sidechain usage ignored" silent cn "$TX"
: > "$TX"; usage "$TX" 60000 100000; printf '{"type":"assistant","message":{"model":"<synthetic>","usage":{"input_tokens":0,"cache_read_input_tokens":0}}}\n' >> "$TX"
check "compact: synthetic zero-usage reply skipped" has "$(cn "$TX")" "**Compact — optional:**"
: > "$TX"; usage "$TX" 60000 100000; new_session
check "compact: machine prompt silent" silent hook UserPromptSubmit 'prompt=<task-notification>x</task-notification>' "transcript_path=$TX"
said() { printf '{"type":"assistant","message":{"content":[{"type":"text","text":"**Compact — %s:** x"}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$2" "$3" >> "$1"; }
: > "$TX"; said "$TX" optional 160000; usage "$TX" 10000 170000
check "compact: right after a reply with the line, silent" silent cn "$TX"
prompted() { printf '{"type":"user","message":{"role":"user","content":"next"}}\n' >> "$1"; }
: > "$TX"; said "$TX" optional 160000; prompted "$TX"; usage "$TX" 10000 170000
check "compact: a reply later, shown again" has "$(cn "$TX")" '**Compact — optional:**'
: > "$TX"; said "$TX" optional 160000; printf '{"type":"user","message":{"content":[{"type":"tool_result","content":"x"}]}}\n' >> "$TX"; usage "$TX" 10000 170000
check "compact: tool result is not a new prompt" silent cn "$TX"
: > "$TX"; said "$TX" optional 160000; printf '{"type":"system","subtype":"compact_boundary"}\n' >> "$TX"; usage "$TX" 60000 100000
check "compact: line before a compact boundary forgotten" has "$(cn "$TX")" '**Compact — optional:**'
: > "$TX"; said "$TX" optional 160000; prompted "$TX"
check "compact: current prompt already written, still silent" silent cn "$TX"
: > "$TX"; said "$TX" optional 160000; printf '{"type":"user","isMeta":true,"message":{"content":"<local-command-caveat>x</local-command-caveat>"}}\n' >> "$TX"; usage "$TX" 10000 170000
check "compact: meta user line keeps the block" silent cn "$TX"
: > "$TX"; usage "$TX" 60000 100000; printf '{"type":"assistant","isSidechain":true,"message":{"content":[{"type":"text","text":"**Compact — optional:** x"}],"usage":{"input_tokens":5}}}\n' >> "$TX"
check "compact: sidechain line does not block" has "$(cn "$TX")" '**Compact — optional:**'
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"new_string":"x **Compact — optional:** y"}}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"
check "compact: phrase inside a tool input does not block" has "$(cn "$TX")" '**Compact — optional:**'
check "compact: compact case named" has "$(cn "$TX")" 'needs decisions settled earlier'
check "compact: subtask ends count" has "$(cn "$TX")" "subtask"
check "compact: no transcript_path silent" [ -z "$(new_session; hook UserPromptSubmit prompt=next)" ]
check "compact: missing transcript silent" silent cn "$TMP/nope.jsonl"
: > "$TX"; usage "$TX" 60000 100000; mkdir -p .claude; printf '{"rulesGuard":{"compactNudge":0}}' > .claude/claudzilla.local.json
check "compact: 0 turns it off" silent cn "$TX"
rm -rf .claude
: > "$TX"; usage "$TX" 60000 100000; out=$(cn "$TX")
check "baton: on by default, Run in text" has "$out" '**Run in:**'
printf '{"experimental":{"baton":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
out=$(cn "$TX")
check_eq "baton: off, no Run in text" 0 "$(grep -cF '**Run in:**' <<<"$out")"
check "baton: off, Compact lists handoff" has "$out" '- `/claudzilla handoff`: the same work continues and the next step needs only the last few turns'
printf '{"experimental":{"baton":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
out=$(cn "$TX")
check "baton: Run in fresh form" has "$out" '**Run in:** fresh session after /claudzilla handoff, context ~160k → ~55k; loses:'
check "baton: Run in this-session form" has "$out" '**Run in:** this session, because '
check_eq "baton: no row label" 0 "$(grep -cF 'same job, fresh session' <<<"$out")"
check "baton: Run in after a blank line" has "$out" 'after a blank line'
check "baton: no option combines" has "$out" 'no option combines a work choice with a fresh session'
check "baton: ask orders the recommended option" has "$out" 'Its ask orders the recommended option'
check "baton: another option picked, handoff Next" has "$out" 'When the user picks another work option, the next reply gives the handoff Next with an ask that orders that option'
check "baton: another option, only after the fresh form" has "$out" 'that orders that option, if the Run in line named a fresh session'
check "baton: this-session reason is about where" has "$out" 'Its reason names what the next step needs from this chat, never why the pick is the better option'
check "baton: fresh form ends with the handoff Next" has "$out" 'A reply with the fresh form ends with the handoff Next, never a say offer'
check "baton: loses line" has "$out" 'loses:'
check "baton: chained note clause" has "$out" 'built from an earlier note'
check "baton: recommend rule" has "$out" 'Use the fresh form when a plan, a ledger or commits hold what the next step needs'
check "baton: inline case" has "$out" 'With no Decision in the reply'
check "baton: Next form" has "$out" '**Next:** run `/claudzilla handoff <ask>`'
check "baton: handoff runs now" has "$out" 'nothing between **Next:** and run: the handoff happens now, and any wait (CI, the user'"'"'s word) goes inside the ask'
check "baton: ask length" has "$out" 'at most 500 characters'
check "baton: ask order" has "$out" 'one-line order'
check "baton: ask no backticks" has "$out" 'no backticks'
check "baton: ask never paths" has "$out" 'never branch, HEAD, worktree, paths'
check "baton: never both" has "$out" 'never both'
check "baton: Compact line kept" has "$out" '**Compact — optional:**'
check_eq "baton: Compact list drops handoff" 0 "$(grep -cF -- '- `/claudzilla handoff`: the same work continues' <<<"$out")"
check "baton: handoff only as the Next" has "$out" "never as the Compact line's command"
check "baton: not right after an offer" has "$out" 'never on the reply right after a Baton offer or a Compact line'
check "baton: weak basis" has "$out" 'An uncommitted diff, a memory file or a draft only in this chat is no basis'
check "baton: fresh when chat-only facts fit the ask" has "$out" 'fit in the handoff ask'
check "baton: this session otherwise" has "$out" 'Otherwise use the this-session form, such as when the next step needs an uncommitted diff'
check_eq "baton: stylus off, no note basis" 0 "$(grep -cF 'short-term note' <<<"$out")"
printf '{"experimental":{"baton":true,"stylus":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
out=$(cn "$TX")
check "baton: stylus on, a note is a basis" has "$out" 'Use the fresh form when a plan, a ledger, commits or a short-term note hold what the next step needs'
check "baton: stylus on, write the note first" has "$out" "write them to the task's note in this reply, before the Run in line or the handoff Next"
check "baton: stylus on, this session only when no file can hold it" has "$out" 'such as when the next step needs an uncommitted diff, a live screen or facts that fit no file'
check "baton: stylus on, inline case takes a note" has "$out" 'resting on a plan, a ledger, commits or a short-term note gets'
check "baton: stylus on, weak basis kept" has "$out" 'An uncommitted diff, a memory file or a draft only in this chat is no basis'
printf '{"experimental":{"baton":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"done\\n**Next:** run `/claudzilla handoff go`"}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: marker, handoff Next" silent cn "$TX"
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"done\\n**Next:** paste the brief, then run `/claudzilla handoff go`"}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: marker, step before run on the Next line" silent cn "$TX"
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"done\\n**Next:** no `/claudzilla handoff` needed"}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: marker ignores a handoff span with no ask" has "$(cn "$TX")" '**Compact — optional:**'
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"done\\n**Next:** say \"go\" and I'"'"'ll fix 1A; or run `/claudzilla handoff x`"}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: marker ignores a handoff span after a say offer" has "$(cn "$TX")" '**Compact — optional:**'
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"| fresh session | context ~160k → ~55k | x |"}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: marker, tradeoff cell only" silent cn "$TX"
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"new_string":"**Run in:** this session, because x"}}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: marker ignores a tool input holding a Run in line" has "$(cn "$TX")" '**Compact — optional:**'
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"new_string":"a\\n**Next:** run `/claudzilla handoff x`"}}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: marker ignores an escaped-newline Next in a tool input" has "$(cn "$TX")" '**Compact — optional:**'
: > "$TX"; usage "$TX" 60000 100000; mkdir -p .claude; printf '{"rulesGuard":{"compactNudge":0}}' > .claude/claudzilla.local.json
check "baton: 0 turns it off" silent cn "$TX"
rm -rf .claude
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"Decision\\n\\n**Run in:** this session, because the screens are live."}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: this-session Run in, next reply silent" silent cn "$TX"
check_eq "baton: Run in gap, no new offer" 0 "$(grep -cF '**Run in:** this session, because ' <<<"$(cn "$TX")")"
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"Decision\\n\\n**Run in:** fresh session after /claudzilla handoff, context ~160k → ~55k; loses: the chat."}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: fresh Run in, next reply silent" silent cn "$TX"
: > "$TX"; printf '{"type":"assistant","message":{"content":[{"type":"text","text":"done\\n> **Run in:** this session, because it is live."}],"usage":{"input_tokens":2,"cache_creation_input_tokens":0,"cache_read_input_tokens":160000}}}\n' >> "$TX"; usage "$TX" 10000 170000
check "baton: quoted Run in is no offer" has "$(cn "$TX")" '**Compact — optional:**'
# a turn a background agent starts gets the text too, once per session
note() { hook UserPromptSubmit 'prompt=<task-notification>done</task-notification>' "transcript_path=$TX"; }
stop() { hook Stop last_assistant_message=hi "transcript_path=$TX" > /dev/null; }
: > "$TX"; usage "$TX" 10000 40000; cn "$TX" > /dev/null; usage "$TX" 60000 100000
check "baton: mid-turn notification silent" not has "$(note)" '**Run in:**'
stop; check "baton: a turn started by a notification gets the text" has "$(note)" '**Run in:** fresh session'
stop; check "baton: the next notification turn does not repeat it" not has "$(note)" '**Run in:**'
: > "$TX"; usage "$TX" 60000 100000; cn "$TX" > /dev/null; stop
check "baton: a typed prompt had the text, notification turn silent" not has "$(note)" '**Run in:**'
: > "$TX"; usage "$TX" 10000 40000; stop; note > /dev/null; stop; usage "$TX" 60000 100000
check "baton: context fell under the level, the next pass sends it again" has "$(note)" '**Run in:** fresh session'
: > "$TX"; usage "$TX" 60000 100000; cn "$TX" > /dev/null; stop
printf '%s\n' '{"type":"system","subtype":"compact_boundary"}' >> "$TX"; hook UserPromptSubmit prompt=q "transcript_path=$TX" > /dev/null; stop; usage "$TX" 60000 100000
check "baton: a compact alone sends it again on the next pass" has "$(note)" '**Run in:** fresh session'
check "baton: no price rule with Bursar off" not has "$(cn "$TX")" 'Agreed: about'
printf '{"experimental":{"baton":true,"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
check "baton: the ask carries the agreed price" has "$(cn "$TX")" 'the ask ends with the agreed amount, such as Agreed: about $7.'
printf '{"experimental":{"baton":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session; hook UserPromptSubmit prompt=q "transcript_path=$TX" > /dev/null; stop
check "baton: off, notification turn silent" silent note
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- PostToolUse ---
new_session; hook UserPromptSubmit prompt=hi >/dev/null
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:brainstorming >/dev/null
check_eq "skill: recorded" '"superpowers:brainstorming"' "$(state '.skills[0]')"

# --- fail open ---
check "bad json: silent" bash -c "[ -z \"\$(echo nope | node '$RG')\" ]"
SID="../evil" hook UserPromptSubmit prompt=hi >/dev/null
check "session id cannot escape state dir" bash -c "[ ! -e '$TMP/evil.json' ] && [ -e '$STATE/evil.json' ]"
# guarded <cmd...>: run cmd twice with TMPDIR at a fresh dir, its state dir first a symlink to a victim dir, then a dir others can write; neither may get a file
guarded() {
  local t="$TMP/g$((++n))" d; d="$t/claudzilla-rules-$(id -u)"; mkdir -p "$t/victim" "$t/open"; chmod 777 "$t/open"
  ln -s "$t/victim" "$d"; TMPDIR="$t" "$@" >/dev/null
  rm "$d"; mv "$t/open" "$d"; TMPDIR="$t" "$@" >/dev/null
  [ -z "$(ls -A "$t/victim")" ] && [ -z "$(ls -A "$d")" ]
}
private() { new_session; hook UserPromptSubmit prompt=hi >/dev/null; [ -f "$STATE/$SID.json" ] && [ "$(ls -ld "$STATE" | cut -c1-10)" = drwx------ ]; }
check "state: lives in a private per-user dir" private
check "state: a planted or open state dir is never used" guarded hook UserPromptSubmit prompt=hi
open_state() { local d="$TMP/g$((++n))/claudzilla-rules-$(id -u)"; mkdir -p "$d"; chmod 777 "$d"; new_session; TMPDIR="${d%/*}" hook UserPromptSubmit prompt='login is broken'; }
check "state: reminder still shows with an open state dir" has "$(open_state)" "systematic-debugging"

# --- PreToolUse: git / gh ---
repo() { local r; r=$(mktemp -d "$REPOS/repo.XXXX"); git -C "$r" init -q -b main; git -C "$r" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init; echo "$r"; }
sh_() { hook PreToolUse tool_name=Bash "tool_input.command=$1"; }
R=$(repo); cd "$R"
# Something to lose, so discards are held: a stash entry, a changed tracked file, an untracked file.
printf 1 > a.txt; git add a.txt; git -c user.name=t -c user.email=t@t commit -qm a; printf 2 > a.txt
git -c user.name=t -c user.email=t@t stash -q; printf 3 > a.txt; printf u > u.txt
new_session; hook UserPromptSubmit prompt=ship >/dev/null
check "push: no verification -> deny" denied "$(sh_ 'git push')"
check "gh pr create: no verification -> deny" denied "$(sh_ 'gh pr create --fill')"
check "gh repo create --push: no verification -> deny" denied "$(sh_ 'gh repo create my-repo --public --push')"
check "gh repo new --push: no verification -> deny" denied "$(sh_ 'gh repo new my-repo --private --push')"
check "gh repo create --push=true: no verification -> deny" denied "$(sh_ 'gh repo create my-repo --public --push=true')"
for c in 'gh repo create my-repo --public' 'gh repo create my-repo --public --push=false' 'gh repo create my-repo -p owner/tmpl --public' 'gh repo create my-repo -d --push --public' 'gh repo create -- --push' 'gh repo create my-repo --push --help'; do
  check "gh repo create non-push allowed: $c" silent sh_ "$c"
done
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion >/dev/null
NOCHECK="only a command run after the skill counts"
out=$(sh_ 'git push -u origin feat/x')
check "push: verify skill, no check after -> deny" denied "$out"
check "gh repo create --push: verify skill, no check after -> deny" denied "$(sh_ 'gh repo create my-repo --public --push')"
check "push: deny asks for a check after the skill" has "$out" "$NOCHECK"
check "push: git command is not a check" has "$(sh_ 'git status && git push')" "$NOCHECK"
check "push: check after push in same command -> deny" denied "$(sh_ 'git push && npm test')"
check "push: denied command's check not counted" has "$(sh_ 'git push')" "$NOCHECK"
check "push: cd is not a check" has "$(sh_ 'cd && git push')" "$NOCHECK"
check "push: heredoc commit message is not a check" has "$(sh_ $'git commit -m "$(cat <<\'EOF\'\nfix: x\nEOF\n)" && git push')" "$NOCHECK"
check "gh pr create: heredoc body is not a check" has "$(sh_ $'gh pr create --title t --body "$(cat <<\'EOF\'\nbody\nEOF\n)"')" "$NOCHECK"
check "push: piped text is not a check" has "$(sh_ 'echo x | git push')" "$NOCHECK"
check "push: check before push in same command -> allowed" silent sh_ 'npm test && git push'
check "push: verified -> allowed" silent sh_ 'git push -u origin feat/x'
check "gh repo create --push: verified -> allowed" silent sh_ 'gh repo create my-repo --public --push'
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion >/dev/null
check "push: re-invoked verify needs a new check" denied "$(sh_ 'git push')"
hook UserPromptSubmit 'prompt=<task-notification>x</task-notification>' >/dev/null
check_eq "push: mid-turn notification keeps the verify skill" '"superpowers:verification-before-completion"' "$(state '.skills[0]')"
hook UserPromptSubmit $'prompt=<cross-session-message from="x">\nhi</cross-session-message>' >/dev/null
check_eq "push: mid-turn peer message keeps the verify skill" '"superpowers:verification-before-completion"' "$(state '.skills[0]')"
sh_ 'npm test' >/dev/null
hook UserPromptSubmit 'prompt=<task-notification>x</task-notification>' >/dev/null
check "push: mid-turn notification keeps the check" silent sh_ 'git push'
out=$(sh_ 'gh pr create --fill')
check "gh pr create: no pr skill -> deny" denied "$out"
# A state dir that fails its check can never record the skills, so the gates that need them remind instead of deny forever.
open_sh() { local d="$TMP/g$((++n))/claudzilla-rules-$(id -u)"; mkdir -p "$d"; chmod 777 "$d"; new_session; TMPDIR="${d%/*}" sh_ "$1"; }
out=$(open_sh 'git push')
check "push: open state dir -> reminds, never denies" bash -c '! grep -qF "\"permissionDecision\":\"deny\"" <<<"$1" && grep -qF verification-before-completion <<<"$1"' _ "$out"
out=$(open_sh 'gh pr create --fill')
check "gh pr create: open state dir -> reminds, never denies" bash -c '! grep -qF "\"permissionDecision\":\"deny\"" <<<"$1" && grep -qF "pr skill" <<<"$1"' _ "$out"
check "gh pr create: deny names pr skill" has "$out" "invoke the pr skill"
hook PostToolUse tool_name=Skill tool_input.skill=pr >/dev/null
check "gh pr create: pr + verified -> allowed" silent sh_ 'gh pr create --fill'
check "push: compound --force -> ask" asked "$(sh_ 'npm test && git push --force')"
check "push: -f -> ask" asked "$(sh_ 'git push -f')"
check "push: +refspec -> ask" asked "$(sh_ 'git push origin +main')"
check "push: --force-with-lease allowed" silent sh_ 'git push --force-with-lease'
hook Stop last_assistant_message=done >/dev/null
hook UserPromptSubmit 'prompt=<task-notification>x</task-notification>' >/dev/null
check_eq "push: notification after Stop starts a new turn" 0 "$(state '.skills.length')"
# The Bash hook only sees git/gh commands (settings `if`); a check between them is read from the transcript.
use() { printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"%s","name":"%s","input":%s}]}}\n' "$@"; }
res() { printf '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"%s","content":"%s"}]}}\n' "$@"; }
VS='{"skill":"superpowers:verification-before-completion"}'
txpush() { hook PreToolUse tool_name=Bash "tool_input.command=$2" "transcript_path=$1" tool_use_id=now; }
saved=$SID; new_session; hook UserPromptSubmit prompt=go >/dev/null
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion >/dev/null
TX="$TMP/tx.jsonl"
{ use t1 Bash '{"command":"npm test"}'; res t1 ok; use v Skill "$VS"; } > "$TX"
check "transcript: check before the skill -> deny" denied "$(txpush "$TX" 'git push')"
{ use v Skill "$VS"; use t1 Bash '{"command":"npm test"}'; res t1 'PreToolUse:Bash hook error: no'; } > "$TX"
check "transcript: denied check -> deny" denied "$(txpush "$TX" 'git push')"
{ use v Skill "$VS"; use now Bash '{"command":"git push && npm test"}'; } > "$TX"
check "transcript: the push command itself is not a check" denied "$(txpush "$TX" 'git push && npm test')"
{ use v Skill "$VS"; use t1 Bash '{"command":"npm test"}'; } > "$TX"
check "transcript: check with no result yet -> deny" denied "$(txpush "$TX" 'git push')"
{ use v Skill "$VS"; use t1 Bash '{"command":"npm test"}'; res t1 "The user doesn't want to proceed with this tool use."; } > "$TX"
check "transcript: rejected check -> deny" denied "$(txpush "$TX" 'git push')"
ask() { printf '{"type":"user","message":{"role":"user","content":"%s"}}\n' "$1"; }
{ ask hi; use t1 Bash '{"command":"npm test"}'; res t1 ok; ask /superpowers:verification-before-completion; } > "$TX"
check "transcript: check in an earlier turn -> deny" denied "$(txpush "$TX" 'git push')"
{ use v Skill "$VS"; use t1 Bash '{"command":"npm test"}'; res t1 ok; } > "$TX"
check "transcript: check after the skill -> allowed" silent txpush "$TX" 'git push'
SID=$saved
for c in 'git reset --hard' 'git clean -fd' 'git checkout -- .' 'git checkout .' 'git checkout -f main' 'git switch --discard-changes main' 'git switch -f main' 'git restore a.txt' 'git stash drop' 'git stash clear'; do
  check "discard: $c -> ask" asked "$(sh_ "$c")"
done
check "discard: checkout branch allowed" silent sh_ 'git checkout main'
check "discard: restore --staged allowed" silent sh_ 'git restore --staged a.txt'
# The ask shows what the held command throws away.
B=$(repo); cd "$B"; BG="git -c user.name=t -c user.email=t@t"
printf 1 > a.txt; printf 1 > b.txt; git add .; $BG commit -qm files
printf 2 > a.txt; printf 2 > b.txt; printf u > u.txt
out=$(sh_ 'git reset --hard')
check "hold: reset lists changed files" has "$out" 'M a.txt'
check "hold: reset leaves untracked out" not has "$out" 'u.txt'
out=$(sh_ 'git restore b.txt')
check "hold: restore lists its path" has "$out" 'M b.txt'
check "hold: restore lists only its path" not has "$out" 'a.txt'
out=$(sh_ 'git checkout -- b.txt')
check "hold: checkout -- lists its own path" has "$out" 'M b.txt'
check "hold: checkout -- lists its path" not has "$out" 'a.txt'
check "hold: clean lists what it removes" has "$(sh_ 'git clean -fd')" 'u.txt'
check "hold: quiet clean still lists" has "$(sh_ 'git clean -fdq')" 'u.txt'
check "hold: restore of a missing path lists only it" not has "$(sh_ 'git restore gone.txt')" 'a.txt'
check "hold: deny wins over ask" denied "$(sh_ 'git commit -m "update stuff"; git reset --hard')"
check "hold: reset to a ref counts commits" has "$(sh_ 'git reset --hard HEAD~1')" '1 commit leaves the branch'
$BG stash -q
check "quiet: nothing to lose -> no ask" silent sh_ 'git reset --hard'
check "quiet: reset to a ref still counts commits" has "$(sh_ 'git reset --hard HEAD~1')" '1 commit leaves the branch'
check "quiet: clean with nothing to remove -> no ask" silent sh_ 'git clean -fd -e u.txt'
check "quiet: drop of a missing stash entry -> no ask" silent sh_ 'git stash drop stash@{5}'
S=$(mktemp -d "$TMP/scratch.XXXX"); git -C "$S" init -q; printf 1 > "$S/a.txt"; git -C "$S" add .; $BG -C "$S" commit -qm a; printf 2 > "$S/a.txt"
check "quiet: scratch repo under TMPDIR -> no ask" [ -z "$(cd "$S" && sh_ 'git checkout -- a.txt')" ]
# Lossy forms the tracked-change list cannot see still ask.
back=$PWD; Q=$(repo); cd "$Q"
mkdir docs; printf 1 > a.txt; printf d > docs/x.txt; git add .; $BG commit -qm base; git branch docs
git switch -q -c other; printf t > n.txt; git add n.txt; $BG commit -qm n; git switch -q main
printf mine > n.txt
for c in 'git checkout other n.txt' 'git checkout other -- n.txt' 'git restore --source other n.txt' 'git restore --source=other n.txt' \
  'git restore -sother n.txt' 'git restore -Ws other n.txt' 'git restore --sou other n.txt' 'git restore --sourc=other n.txt' \
  'git switch -f other' 'git checkout -f other' 'git reset --hard other'; do
  check "lossy: $c over untracked -> ask" asked "$(sh_ "$c")"
done
check "lossy: ask says untracked files may be overwritten" has "$(sh_ 'git checkout other n.txt')" 'may overwrite untracked files'
rm n.txt; printf 2 > a.txt
check "lossy: switch -f to a branch named like a folder -> ask" asked "$(sh_ 'git switch -f docs')"
git checkout -q -- a.txt; mkdir sub; git -C sub init -q
check "lossy: clean -ffd over a nested repo -> ask" asked "$(sh_ 'git clean -ffd')"
check "lossy: clean -f -f -d over a nested repo -> ask" asked "$(sh_ 'git clean -f -f -d')"
rm -rf sub; printf 3 > a.txt; $BG stash -q
check "lossy: stash drop refs/stash@{0} -> ask" asked "$(sh_ "git stash drop 'refs/stash@{0}'")"
check "lossy: stash drop 00 -> ask" asked "$(sh_ 'git stash drop 00')"
W="$TMP/wt.$$"; git worktree add -q "$W" -b feat/wt
check "lossy: stash clear in a worktree under TMPDIR -> ask" asked "$(cd "$W" && sh_ 'git stash clear')"
printf 4 > a.txt
check "lossy: TMPDIR above HOME is no scratch dir" asked "$(HOME="$Q" TMPDIR="${Q%/*}" sh_ 'git checkout -- a.txt')"
check "quiet: checkout -- path still quiet when clean" [ -z "$(git checkout -q -- a.txt; sh_ 'git checkout -- a.txt')" ]
# A commit before `-- paths`, as a red-green check does: nothing to lose when every path is clean and tracked.
check "quiet: checkout <commit> -- clean path" silent sh_ 'git checkout other -- a.txt'
check "quiet: checkout HEAD -- clean path" silent sh_ 'git checkout HEAD -- a.txt'
printf 5 > a.txt
check "lossy: checkout <commit> -- changed path -> ask" asked "$(sh_ 'git checkout other -- a.txt')"
git update-index --assume-unchanged a.txt; printf 6 > a.txt
check "lossy: checkout <commit> -- assume-unchanged edit -> ask" asked "$(sh_ 'git checkout other -- a.txt')"
git update-index --no-assume-unchanged a.txt; git checkout -q -- a.txt
printf mine > n.txt; echo n.txt >> .git/info/exclude
check "lossy: checkout <commit> -- ignored file -> ask" asked "$(sh_ 'git checkout other -- n.txt')"
rm n.txt; mkdir sub; git -C sub init -q; printf w > sub/f.txt
check "lossy: checkout <commit> -- nested repo -> ask" asked "$(sh_ 'git checkout other -- sub')"
check "lossy: checkout <commit> -- file in nested repo -> ask" asked "$(sh_ 'git checkout other -- sub/f.txt')"
rm -rf sub
cd "$back"
check "hold: stash drop names the entry" has "$(sh_ 'git stash drop')" 'stash@{0}: WIP on main'
check "hold: cd ~/ resolves to home" has "$(cd "$TMP" && HOME="${B%/*}" sh_ "cd ~/${B##*/} && git stash drop")" 'stash@{0}: WIP on main'
check "hold: git -C ~/ resolves to home" has "$(cd "$TMP" && HOME="${B%/*}" sh_ "git -C ~/${B##*/} stash drop")" 'stash@{0}: WIP on main'
out=$(sh_ 'git stash && git stash drop')
check "hold: an earlier command in the line makes the list unknown" has "$out" 'could not check: an earlier command in this line changes it'
check "hold: an earlier command in the line lists no stale entry" not has "$out" 'stash@{0}'
check "hold: an earlier read-only git command keeps the list" has "$(sh_ 'git status && git stash drop')" 'stash@{0}: WIP on main'
check "hold: an earlier echo into a file makes the list unknown" has "$(sh_ 'echo b > a.txt && git checkout -- a.txt')" 'could not check: an earlier command'
check "hold: an earlier heredoc into a file makes the list unknown" has "$(sh_ "cat >> a.txt <<'EOF'
x
EOF
git checkout -- a.txt")" 'could not check: an earlier command'
check "hold: an earlier stash list keeps the list" has "$(sh_ 'git stash list && git stash drop')" 'stash@{0}: WIP on main'
check "hold: an earlier 2>&1 keeps the list" has "$(sh_ 'git status 2>&1 && git stash drop')" 'stash@{0}: WIP on main'
for i in 1 2 3 4 5 6 7; do printf 1 > "c$i"; done; git add c*; $BG commit -qm many; for i in 1 2 3 4 5 6 7; do printf 2 > "c$i"; done
check "hold: long list capped" has "$(sh_ 'git reset --hard')" '… 2 more'
git remote add origin "$TMP/nowhere"; side=$($BG commit-tree -p HEAD -m remote-only 'HEAD^{tree}')
git update-ref refs/remotes/origin/main "$side"; git branch -q -u origin/main
mkdir -p .claude; printf '{"rulesGuard":{"rules":{"pushVerify":"off"}}}' > .claude/claudzilla.local.json
out=$(sh_ 'git push -f origin main')
check "hold: force push -> ask" asked "$out"
check "hold: force push lists remote commits it drops" has "$out" 'remote-only'
check "hold: force push names the remote branch" has "$out" 'origin/main loses'
check "hold: a fetch earlier in the line makes the force push list unknown" has "$(sh_ 'git fetch && git push -f origin main')" 'could not check: an earlier command in this line changes it'
check "hold: force push to upstream lists its commits" has "$(sh_ 'git push --force')" 'remote-only'
check "hold: unfetched remote branch says so" has "$(sh_ 'git push -f origin nope')" 'no fetched copy of origin/nope'
check "hold: HEAD refspec is the current branch" has "$(sh_ 'git push -f origin HEAD')" 'origin/main loses'
check "hold: failed git look says so" has "$(sh_ 'git push -f origin nolocal:main')" 'could not check'
check "hold: extra refspecs named" has "$(sh_ 'git push -f origin main other')" '1 more refspec not checked'
check "hold: push option value is not the remote" has "$(sh_ 'git push -f -o ci.skip origin main')" 'origin/main loses'
printf '{"rulesGuard":{"rules":{"pushVerify":"remind"}}}' > .claude/claudzilla.local.json
saved=$SID; new_session; out=$(sh_ 'git push -f origin main'); SID=$saved
check "hold: reminder rides on the ask" bash -c 'grep -qF "\"permissionDecision\":\"ask\"" <<<"$1" && grep -qF "Reminder: " <<<"$1"' _ "$out"
printf '{"rulesGuard":{"rules":{"pushVerify":"off","discard":"deny","forcePush":"deny"}}}' > .claude/claudzilla.local.json
check "hold: discard deny level still denies" denied "$(sh_ 'git reset --hard')"
check "hold: forcePush deny level still denies" denied "$(sh_ 'git push -f')"
printf '{"rulesGuard":{"allowMain":true,"rules":{"pushVerify":"off","commitSubject":"off"}}}' > .claude/claudzilla.local.json
out=$(sh_ 'git push --no-verify')
check "hold: push --no-verify -> ask" asked "$out"
check "hold: hook bypass ask names what it skips" has "$out" 'Skips the git hooks'
check "hold: commit --no-verify -> ask" asked "$(sh_ 'git commit --no-verify -m "fix: x"')"
check "hold: commit -n -> ask" asked "$(sh_ 'git commit -n -m "fix: x"')"
check "hold: commit -n in a flag cluster -> ask" asked "$(sh_ 'git commit -anm "fix: x"')"
check "hold: n in an attached message is no bypass" not asked "$(sh_ 'git commit -mnote')"
check "hold: -n as the message word is no bypass" not asked "$(sh_ 'git commit -m -n')"
check "hold: push -n is a dry run" not asked "$(sh_ 'git push -n')"
check "hold: -n as a --message value is no bypass" not asked "$(sh_ 'git commit --message "-n is now handled"')"
check "hold: -n as an --author value is no bypass" not asked "$(sh_ 'git commit --author "-nobody <x@y>" -m x')"
check "hold: -n as a --trailer value is no bypass" not asked "$(sh_ 'git commit --trailer "-n: y" -m x')"
printf '{"rulesGuard":{"allowMain":true,"rules":{"pushVerify":"off","hookBypass":"deny"}}}' > .claude/claudzilla.local.json
check "hold: hookBypass deny level denies" denied "$(sh_ 'git commit -n -m "fix: x"')"
rm -rf .claude; cd "$R"
check "commit: on main -> deny" denied "$(sh_ 'git commit -m "fix: x"')"
# A reftable repo's HEAD file names `.invalid`, not the branch.
RT=$(mktemp -d "$REPOS/rt.XXXX"); git -C "$RT" init -q --ref-format=reftable -b main
check "commit: on main in a reftable repo -> deny" denied "$(cd "$RT" && sh_ 'git commit -m "fix: x"')"
mkdir -p .claude; printf '{"rulesGuard":{"allowMain":true}}' > .claude/claudzilla.local.json
check "commit: main with allowMain allowed" silent sh_ 'git commit -m "fix: x"'
rm -rf .claude; git switch -q -c feat/x
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "commit: on branch allowed" silent sh_ 'git commit -m "fix: x"'
check "commit: non-conventional -> deny" denied "$(sh_ 'git commit -m "update stuff"')"
check "commit: 51-char subject -> deny" denied "$(sh_ "git commit -m \"fix: $(printf 'a%.0s' {1..46})\"")"
check "commit: -F file skipped" silent sh_ 'git commit -F msg.txt'
check "commit: -m of other command ignored" silent sh_ 'python3 -m pytest -q && git commit -m "fix: x"'
check "commit: branch -m before -F ignored" silent sh_ 'git branch -m a b && git commit -F msg'
check "commit: -m \$VAR skipped" silent sh_ 'git commit -m "$MSG"'
check "commit: -m \$(cat file) skipped" silent sh_ 'git commit -m "$(cat /tmp/msg.txt)"'
check "commit: heredoc subject checked" denied "$(sh_ $'git commit -m "$(cat <<\'EOF\'\nupdate stuff\n\nbody\nEOF\n)"')"
check "commit: heredoc body not a push" silent sh_ $'git commit -m "$(cat <<\'EOF\'\nfix: ok\n\ngit push later\nEOF\n)"'
# Only the commit's own -m counts: not a later command, a heredoc body, or a fixup whose subject git writes.
check "commit: -m of a later command ignored" not denied "$(sh_ 'git commit -q --amend --no-edit && python3 -m pytest -q')"
check "commit: -m in a later heredoc ignored" not denied "$(sh_ $'git commit -q -F - <<\'EOF\'\nfix: x\nEOF\ncat > r.md <<\'EOF\'\nran python -m pytest\nEOF')"
check "commit: -m in the message body ignored" not denied "$(sh_ $'git commit -q -F - <<\'EOF\'\nfix: x\n\nevery -m to the end\nEOF')"
check "commit: --fixup subject is git's" not denied "$(sh_ 'git commit -q --fixup=HEAD -m x')"
check "commit: multi-line -m subject checked" denied "$(sh_ $'git commit -m "update stuff\n\nbody"')"
check "commit: -m after a heredoc still checked" denied "$(sh_ $'cat > r.md <<\'EOF\'\nnote\nEOF\ngit commit -m "update stuff"')"
check "commit: git commit quoted earlier, subject still checked" has "$(sh_ 'echo "run git commit first"; git commit -m "update stuff"')" 'Got: update stuff'
check "commit: git commit in an earlier heredoc, subject still checked" has "$(sh_ $'cat > n <<\'X\'\nthen git commit\nX\ngit commit -m "update stuff"')" 'Got: update stuff'
check "commit: heredoc after a line continuation still checked" has "$(sh_ $'git commit -q \\\n  -m "$(cat <<\'X\'\nupdate stuff\nX\n)"')" 'Got: update stuff'
check "commit: session trailer -> deny" denied "$(sh_ $'git commit -m "fix: x\n\nClaude-Session: abc"')"
LONG=$(printf 'a%.0s' {1..73})
check "body: line over 72 -> remind" has "$(sh_ "git commit -m \"fix: x\" -m \"$LONG\"")" "over 72 columns"
check "body: long line is not a deny" not denied "$(sh_ "git commit -m \"fix: x\" -m \"$LONG\"")"
check "body: heredoc long line -> remind" has "$(sh_ $'git commit -F - <<\'EOF\'\nfix: x\n\n'"$LONG"$'\nEOF')" "over 72 columns"
check "body: long trailer skipped" silent sh_ "git commit -m \"fix: x\" -m \"Co-Authored-By: $LONG\""
# A throwaway repo under TMPDIR is never pushed: subject and body go unchecked, as discards there go unheld.
S2=$(mktemp -d "$TMP/scratch.XXXX"); git -C "$S2" init -q -b feat/x
check "commit: scratch repo subject skipped" not denied "$(cd "$S2" && sh_ 'git commit -q --allow-empty -m a')"
check "commit: scratch repo body skipped" not has "$(cd "$S2" && sh_ "git commit -m \"fix: x\" -m \"$LONG\"")" "over 72 columns"
check "commit: scratch repo still checks session links" denied "$(cd "$S2" && sh_ $'git commit -m "fix: x\n\nClaude-Session: abc"')"
check "body: Verify with no result -> remind" has "$(sh_ $'git commit -m "fix: x\n\nVerify: ran the tests"')" "Verify:"
check "body: Verify with pass count quiet" silent sh_ $'git commit -m "fix: x\n\nVerify: bash tests/hooks.test.sh, 12 pass"'
check "body: Verify not run quiet" silent sh_ $'git commit -m "fix: x\n\nVerify: not run"'
printf '%s\n' "fix: x" "" "$LONG" > msg.txt
check "body: -F file read" has "$(sh_ 'git commit -F msg.txt')" "over 72 columns"
check "body: file written in same command skipped" silent sh_ $'cat > msg.txt <<\'EOF\'\nfix: x\nEOF\ngit commit -F msg.txt'
check "body: -F of a later command ignored" silent sh_ 'git commit -q && grep -F msg.txt msg.txt'
printf '%s\n' "bad subject" "" "$LONG" > msg.txt
out=$(sh_ 'git commit -F msg.txt')
check "body: -F file subject is read" has "$out" "over 72 columns"
check "body: -F file subject not denied" not denied "$out"
rm msg.txt
mkfifo p.fifo; export RG; export -f hook hook_raw hook_node jesc sh_
check "body: fifo -F returns" perl -e 'alarm 5; exec @ARGV' bash -c 'sh_ "git commit -F p.fifo"'
rm p.fifo
touch b1 b2 b3; git add b1 b2
check "body: 2 staged files, no Why quiet" silent sh_ 'git commit -m "fix: x"'
git add b3
check "body: 3 staged files, no Why -> remind" has "$(sh_ 'git commit -m "fix: x"')" "Why:"
check "body: 3 staged files with Impact quiet" silent sh_ $'git commit -m "fix: x\n\nImpact: callers"'
mkdir -p .claude; printf '{"rulesGuard":{"rules":{"commitBody":"off"}}}' > .claude/claudzilla.local.json
check "body: off level quiet" silent sh_ 'git commit -m "fix: x"'
rm -rf .claude; git reset -q; rm b1 b2 b3
check "gh pr edit: session link -> deny" denied "$(sh_ 'gh pr edit 1 --body "see claude.ai/code/session_x"')"
check "gh pr edit: no pr skill -> deny" denied "$(sh_ 'gh pr edit 1 --title x')"
hook PostToolUse tool_name=Skill tool_input.skill=pr >/dev/null
check "gh pr edit: pr skill -> allowed" silent sh_ 'gh pr edit 1 --title x'
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "gh pr edit: label only, no pr skill -> allowed" silent sh_ 'gh pr edit 1 --add-label bug'
printf 'Fast — and safe.\n' > m.md
hook PostToolUse tool_name=Skill tool_input.skill=pr >/dev/null
mkdir -p .claude; printf '{"rulesGuard":{"rules":{"writing":"deny"}}}' > .claude/claudzilla.local.json
check "writing: deny level denies commit body" denied "$(sh_ $'git commit -m "fix: x\n\nFast — and safe."')"
check "writing: em dash in commit body -> deny" has "$(sh_ $'git commit -m "fix: x\n\nFast — and safe."')" "Writing rule (writing.md)"
check "writing: clean commit body quiet" silent sh_ $'git commit -m "fix: x\n\nWhy: the hook reads the file."'
check "writing: camelCase in commit body quiet" silent sh_ $'git commit -m "fix: x\n\nWhy: robustParse fails."'
check "writing: heredoc commit body denied" has "$(sh_ $'git commit -m "$(cat <<\'EOF\'\nfix: x\n\nFast — and safe.\nEOF\n)"')" "Writing rule (writing.md)"
check "writing: subagent commit body denied" has "$(hook PreToolUse tool_name=Bash 'tool_input.command=git commit -m "fix: x" -m "Fast — ok."' agent_id=a1)" "Writing rule (writing.md)"
check "writing: gh pr comment body denied" has "$(sh_ $'gh pr comment 1 --body "Fast — and safe."')" "Writing rule (writing.md)"
check "writing: gh issue create body denied" has "$(sh_ $'gh issue create --title t --body "Fast — and safe."')" "Writing rule (writing.md)"
check "writing: gh issue edit body denied" has "$(sh_ $'gh issue edit 5 --body "Fast — and safe."')" "Writing rule (writing.md)"
check "writing: link inside parentheses not nested" not has "$(sh_ $'gh issue comment 5 --body "Read it (see [the spec](docs/spec.md)) first."')" "Writing rule"
check "writing: nested parentheses beside a link denied" has "$(sh_ $'gh issue comment 5 --body "Read [it](a.md) (see (this) one)."')" "nested parentheses"
check "writing: gh issue comment body denied" has "$(sh_ $'gh issue comment 5 --body "Fast — and safe."')" "Writing rule (writing.md)"
check "writing: body-file slip denied" has "$(sh_ 'gh pr edit 1 --body-file m.md')" "Writing rule (writing.md)"
check "writing: -F file slip denied" has "$(sh_ 'gh pr edit 1 -F m.md')" "Writing rule (writing.md)"
check "writing: second gh segment checked" has "$(sh_ $'gh issue create --title t --body a && gh issue create --title t --body "b — c"')" "Writing rule (writing.md)"
check "writing: commit segment does not reach gh body" not has "$(sh_ 'git commit -m x && gh issue create --title t --body ok')" "Writing rule"
check "writing: MCP PR update body denied" has "$(hook PreToolUse tool_name=mcp__github__update_pull_request 'tool_input.body=Fast — and safe.')" "Writing rule (writing.md)"
out=$(sh_ $'gh pr create --title t --body "- [x] npm test: 12 pass"')
check "writing: template colon line not denied" not has "$out" "Writing rule"
check "writing: template arrow twin denied" has "$(sh_ $'gh pr create --title t --body "- [x] npm test → 12 pass"')" "Writing rule (writing.md)"
check "writing: gh heredoc body denied" has "$(sh_ $'gh issue create --title t --body "$(cat <<\'EOF\'\nFast — and safe.\nEOF\n)"')" "Writing rule (writing.md)"
check "writing: later heredoc not read as gh --body" not has "$(sh_ $'gh pr comment 1 --body "$(cat clean.md)"\ncat > /dev/null <<\'EOF\'\nrobust — x\nEOF')" "Writing rule"
check "writing: later heredoc not read as gh --body-file -" not has "$(sh_ $'gh pr comment 1 --body-file - < clean.md\ncat > /dev/null <<\'EOF\'\nrobust — x\nEOF')" "Writing rule"
printf 'Old body — stale.\n' > pr.md
check "writing: body file written first not read" not has "$(sh_ $'cat > pr.md <<\'EOF\'\nClean body text.\nEOF\ngh pr create --title t --body-file pr.md')" "Writing rule"
rm -f pr.md
check "writing: ASCII double hyphen in -m not denied" not has "$(sh_ $'git commit -m "fix: x\n\nVerify: npm test -- --run, 12 pass"')" "Writing rule"
check "writing: git checkout -- in -m not denied" not has "$(sh_ $'git commit -m "fix: x\n\nWhy: git checkout -- file lost edits."')" "Writing rule"
check "writing: ASCII double hyphen in gh body not denied" not has "$(sh_ $'gh pr create --title t --body "- [x] npm test -- --run: 12 pass"')" "Writing rule"
check "writing: script heredoc before gh body not read as body" not has "$(sh_ $'python3 - <<\'EOF\'\ndef f() -> int:\n    return 1\nEOF\ngh pr comment 1 --body "$(cat <<\'EOF\'\nAll clean here.\nEOF\n)"')" "Writing rule"
check "writing: commit heredoc before PR heredoc, PR slip denied" has "$(sh_ $'git commit -m "$(cat <<\'EOF\'\nfix: x\n\nClean.\nEOF\n)" && gh pr comment 1 --body "$(cat <<\'EOF\'\nFast — and safe.\nEOF\n)"')" "Writing rule (writing.md)"
printf 'Old body — stale.\n' > pr.md
check "writing: gh in echo text does not hide body file write" not has "$(sh_ $'echo "gh x" > pr.md && gh issue create --title t --body-file pr.md')" "Writing rule"
rm -f pr.md
check "writing: -m scan stops at && " not has "$(sh_ $'git commit -m "fix: x" && python -m seamless')" "Writing rule"
check "writing: && inside quoted -m reads whole" has "$(sh_ $'git commit -m "fix: a && b\n\nFast — and safe."')" "Writing rule (writing.md)"
check "writing: deny names skipped text" has "$(sh_ $'git commit -m "docs: drop seamless from README"')" "backticks"
check "writing: blockquote line not checked" not has "$(sh_ $'git commit -m "fix: x\n\n> user said — hi"')" "Writing rule"
new_session; hook UserPromptSubmit prompt=go >/dev/null
rm -f m.md
rm -rf .claude
out=$(sh_ $'git commit -m "fix: x\n\nFast — and safe."')
check "writing: default reminds" has "$out" "Reminder: Writing rule (writing.md)"
check "writing: default never denies" not denied "$out"
out=$(sh_ $'gh pr comment 1 --body "Fast — and safe."')
check "writing: default reminds on gh path" has "$out" "Reminder: Writing rule (writing.md)"
check "writing: default never denies on gh path" not denied "$out"
mkdir -p .claude; printf '{"rulesGuard":{"rules":{"writing":"off"}}}' > .claude/claudzilla.local.json
check "writing: off level quiet" silent sh_ $'git commit -m "fix: x\n\nFast — and safe."'
check "writing: off level quiet on gh path" silent sh_ $'gh pr comment 1 --body "Fast — and safe."'
rm -rf .claude
new_session; hook UserPromptSubmit prompt=go >/dev/null
hook PostToolUse tool_name=Skill tool_input.skill=caveman:caveman-compress >/dev/null
check "writing: caveman-compress exempts commit body" not has "$(sh_ $'git commit -m "fix: x\n\nFast — and safe."')" "Writing rule"
check "writing: caveman-compress exempts gh body" not has "$(sh_ $'gh pr comment 1 --body "Fast — and safe."')" "Writing rule"
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "gh pr edit: --body-file needs pr skill" denied "$(sh_ 'gh pr edit 1 --body-file m.md')"
check "gh pr edit: bash -c wrapped -> deny" denied "$(sh_ "bash -c 'gh pr edit 1 -t x'")"
check "gh pr view: allowed" silent sh_ 'gh pr view 1'
out=$(sh_ 'gh pr create --fill')
check "gh pr create: deny names verification" has "$out" "verification-before-completion"
check "gh pr create: deny names pr skill too" has "$out" "invoke the pr skill"
check "gh -R before pr: create -> deny" denied "$(sh_ 'gh -R o/r pr create --fill')"
check "gh --repo= before pr: edit -> deny" denied "$(sh_ 'gh --repo=o/r pr edit 1 -t x')"
check "gh api: POST pulls via fields -> deny" denied "$(sh_ 'gh api repos/o/r/pulls -f title=x -f head=a -f base=main')"
check "gh api: -X POST pulls --input -> deny" denied "$(sh_ 'gh api -X POST /repos/o/r/pulls --input b.json')"
check "gh api: GET pulls allowed" silent sh_ 'gh api repos/o/r/pulls'
check "gh api: PATCH pull title -> deny" denied "$(sh_ 'gh api --method PATCH repos/o/r/pulls/1 -f title=x')"
check "gh api: PATCH pull state only allowed" silent sh_ 'gh api repos/o/r/pulls/1 -X PATCH -f state=closed'
check "gh api: graphql createPullRequest -> deny" denied "$(sh_ "gh api graphql -f query='mutation { createPullRequest(input: {}) { clientMutationId } }'")"
check "gh pr -R after pr: create -> deny" denied "$(sh_ 'gh pr -R o/r create --fill')"
check "gh api: full URL POST pulls -> deny" denied "$(sh_ "gh api 'https://api.github.com/repos/o/r/pulls?x=1' -f title=x")"
check "gh api: graphql updatePullRequest -> deny" denied "$(sh_ "gh api graphql -f query='mutation { updatePullRequest(input: {body: \"x\"}) { clientMutationId } }'")"
check "gh api: full URL GET pulls allowed" silent sh_ "gh api 'https://api.github.com/repos/o/r/pulls?state=open'"
mcp() { hook PreToolUse "tool_name=mcp__github__$1" "${@:2}"; }
out=$(mcp create_pull_request tool_input.title=x tool_input.head=a tool_input.base=main)
check "mcp create PR: no verification -> deny" has "$out" "verification-before-completion"
check "mcp create PR: no pr skill -> deny" has "$out" "invoke the pr skill"
check "mcp update PR: session link -> deny" has "$(mcp update_pull_request tool_input.pullNumber=1 'tool_input.body=see claude.ai/code/session_x')" "No Claude session link"
check "mcp update PR: state only allowed" silent mcp update_pull_request tool_input.pullNumber=1 tool_input.state=closed
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion >/dev/null
sh_ 'npm test' >/dev/null
hook PostToolUse tool_name=Skill tool_input.skill=x:pr >/dev/null
check "gh pr create: plugin x:pr is not the pr skill" denied "$(sh_ 'gh pr create --fill')"
hook PostToolUse tool_name=Skill tool_input.skill=pr >/dev/null
check "mcp create PR: pr + verified -> allowed" silent mcp create_pull_request tool_input.title=x
touch .env .env.example; git add .env.example
check "commit: .env.example allowed" silent sh_ 'git commit -m "fix: x"'
git add .env
check "commit: .env staged -> deny" denied "$(sh_ 'git commit -m "fix: x"')"
# A git that hangs on the staged list, as on a slow /mnt/c repo: a timeout is not "nothing staged".
mkdir -p "$TMP/slowgit" "$TMP/countgit"
printf '#!/bin/sh\ncase " $* " in *" diff --cached "*) sleep 5;; esac\nexec %s "$@"\n' "$(command -v git)" > "$TMP/slowgit/git"
printf '#!/bin/sh\necho "$*" >> %s\nexec %s "$@"\n' "$TMP/gitcalls" "$(command -v git)" > "$TMP/countgit/git"
chmod +x "$TMP/slowgit/git" "$TMP/countgit/git"
check "commit: staged list timed out -> ask" asked "$(PATH="$TMP/slowgit:$PATH" sh_ 'git commit -m "fix: x"')"
mkdir -p "$TMP/slowergit"
printf '#!/bin/sh\ncase " $* " in *" diff --cached "*|*" rev-parse "*) sleep 5;; esac\nexec %s "$@"\n' "$(command -v git)" > "$TMP/slowergit/git"
chmod +x "$TMP/slowergit/git"
check "commit: top level and staged list both timed out -> ask" asked "$(PATH="$TMP/slowergit:$PATH" sh_ 'git commit -m "fix: x"')"
git reset -q
# Each git run costs 25-110 ms on a WSL /mnt/c repo: one rev-parse and the staged list cover a commit.
: > "$TMP/gitcalls"; PATH="$TMP/countgit:$PATH" sh_ 'git commit -m "fix: x"' >/dev/null
check "commit: at most 2 git runs" [ "$(wc -l < "$TMP/gitcalls")" -le 2 ]
check "worktree: inside repo -> deny" denied "$(sh_ 'git worktree add .worktrees/x -b feat/y')"
check "worktree: sibling allowed" silent sh_ "git worktree add ../$(basename "$R")-y -b feat/y"
check "worktree: ~/ sibling allowed" [ -z "$(HOME="${R%/*}" sh_ "git worktree add ~/$(basename "$R")-y -b feat/y")" ]
check "worktree: ~/ inside repo -> deny" denied "$(HOME="$R" sh_ 'git worktree add ~/x -b feat/y')"
ln -s "$R" "$TMP/rlink"
check "worktree: ~/ via a symlinked HOME inside repo -> deny" denied "$(HOME="$TMP/rlink" sh_ 'git worktree add ~/x -b feat/y')"
U=$(mktemp -d "$TMP/unborn.XXXX"); git -C "$U" init -q -b main
check "commit: unborn main -> deny" denied "$(cd "$U" && sh_ 'git commit -m "fix: x"')"
cd "$REPO"

# --- writing: .md writes ---
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "writing: md write with arrow reminded" has "$(hook PreToolUse tool_name=Write tool_input.file_path=/x/md/a.md 'tool_input.content=Save → reload.')" "Writing rule (writing.md)"
check "writing: same file same turn quiet" silent hook PreToolUse tool_name=Write tool_input.file_path=/x/md/a.md 'tool_input.content=Save → reload.'
check "writing: subagent md write reminded" has "$(hook PreToolUse tool_name=Write tool_input.file_path=/x/md/b.md 'tool_input.content=Save → reload.' agent_id=a1)" "Writing rule"
check "writing: /tmp md write quiet" silent hook PreToolUse tool_name=Write tool_input.file_path=/tmp/x/a.md 'tool_input.content=Save → reload.'
check "writing: SDD workspace exempt" silent hook PreToolUse tool_name=Write tool_input.file_path=/x/.superpowers/sdd/p/progress.md 'tool_input.content=Fast — and safe.'
check "writing: MEMORY index line quiet" silent hook PreToolUse tool_name=Write tool_input.file_path=/x/memory/MEMORY.md 'tool_input.content=- [Note](note.md) — hook text.'
check "writing: HTML comment quiet" silent hook PreToolUse tool_name=Write tool_input.file_path=/x/md/c.md 'tool_input.content=<!-- Fast — ok -->'
check "writing: Edit keeps old dash, quiet" silent hook PreToolUse tool_name=Edit tool_input.file_path=/x/md/e.md 'tool_input.old_string=Fast — ok.' 'tool_input.new_string=Fast — ok. More.'
check "writing: Edit adds arrow, reminded" has "$(hook PreToolUse tool_name=Edit tool_input.file_path=/x/md/e.md 'tool_input.old_string=Fast — ok.' 'tool_input.new_string=Fast — ok. Save → reload.')" "Writing rule (writing.md)"
hook PostToolUse tool_name=Skill tool_input.skill=caveman:caveman-compress >/dev/null
check "writing: caveman-compress turn quiet" silent hook PreToolUse tool_name=Write tool_input.file_path=/x/md/d.md 'tool_input.content=Fast — and safe.'

new_session; hook UserPromptSubmit prompt="tests fail on CI" >/dev/null
out=$(hook PreToolUse tool_name=Write tool_input.file_path=/x/md/f.md 'tool_input.content=Save → reload.')
check "writing: debug turn md write keeps writing reminder" has "$out" "Writing rule (writing.md)"
check "writing: debug turn md write keeps debug gate" has "$out" "Phase 3"

# --- PreToolUse: Edit / Write ---
new_session; hook UserPromptSubmit prompt="tests fail on CI" >/dev/null
out=$(hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js)
check "edit: first edit in debug turn nudged" has "$out" "Phase 3"
check "edit: debug gate is conditional" has "$out" "If this turn debugs a reported bug"
check "edit: second edit silent" silent hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js
check_eq "edit: marks turn edited" true "$(state .edited)"
# Subagent calls run beside the main chat's: still checked, but they leave its state alone.
new_session; hook UserPromptSubmit prompt="tests fail on CI" >/dev/null
check "subagent: debug edit not nudged" silent hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js agent_id=a1
check_eq "subagent: edit leaves turn unedited" false "$(state .edited)"
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion agent_id=a1 >/dev/null
check_eq "subagent: skill not recorded" 0 "$(state .skills.length)"
hook PreToolUse tool_name=Bash 'tool_input.command=sed -i s/a/b/ /x/a.js' agent_id=a1 >/dev/null
check_eq "subagent: Bash edit leaves turn unedited" false "$(state .edited)"
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion >/dev/null
hook PreToolUse tool_name=Bash 'tool_input.command=npm test' agent_id=a1 >/dev/null
check_eq "subagent: command is not the main chat's check" false "$(state .checked)"
check "subagent: push waits for its own verify" denied "$(cd "$R" && hook PreToolUse tool_name=Bash 'tool_input.command=git push' agent_id=a2)"
check_eq "subagent: push after its own verify and check" "" "$(cd "$R" && hook PreToolUse tool_name=Bash 'tool_input.command=git push' agent_id=a1)"
S=$(repo); spec="$S/docs/superpowers/specs/x.md"
hook PreToolUse tool_name=Write tool_input.file_path="$spec" >/dev/null
hook PreToolUse tool_name=Write tool_input.file_path="$spec" >/dev/null
check "spec: excluded once" [ "$(grep -cx 'docs/superpowers/' "$S/.git/info/exclude")" -eq 1 ]
check "spec: now ignored" git -C "$S" check-ignore -q "$spec"
T=$(repo); mkdir -p "$T/docs/superpowers"; touch "$T/docs/superpowers/a.md"; git -C "$T" add docs
hook PreToolUse tool_name=Write tool_input.file_path="$T/docs/superpowers/b.md" >/dev/null
check "spec: tracked repo untouched" [ "$(grep -c superpowers "$T/.git/info/exclude")" -eq 0 ]
J=$(repo); jspec="$J/docs/chancery/2026-11-27-rate-limit/spec.md"
hook PreToolUse tool_name=Write tool_input.file_path="$jspec" >/dev/null
hook PreToolUse tool_name=Write tool_input.file_path="$jspec" >/dev/null
check "chancery: excluded once" [ "$(grep -cx 'docs/chancery/' "$J/.git/info/exclude")" -eq 1 ]
check "chancery: now ignored" git -C "$J" check-ignore -q "$jspec"
K=$(repo); mkdir -p "$K/docs/chancery/2026-11-27-x"; touch "$K/docs/chancery/2026-11-27-x/a.md"; git -C "$K" add docs
hook PreToolUse tool_name=Write tool_input.file_path="$K/docs/chancery/2026-11-27-x/b.md" >/dev/null
check "chancery: tracked repo untouched" [ "$(grep -c chancery "$K/.git/info/exclude")" -eq 0 ]
L=$(repo); mkdir -p "$L/docs/superpowers"; touch "$L/docs/superpowers/a.md"; git -C "$L" add docs
hook PreToolUse tool_name=Write tool_input.file_path="$L/docs/chancery/2026-11-27-x/spec.md" >/dev/null
check "chancery: superpowers-tracked repo still excludes chancery" [ "$(grep -cx 'docs/chancery/' "$L/.git/info/exclude")" -eq 1 ]
check "chancery: no superpowers line added" [ "$(grep -c superpowers "$L/.git/info/exclude")" -eq 0 ]
N=$(mktemp -d "$REPOS/plain.XXXX")
check "chancery: outside a repo is silent" silent hook PreToolUse tool_name=Write tool_input.file_path="$N/docs/chancery/2026-11-27-talk/spec.md"
check "chancery: outside a repo makes no git dir" [ ! -e "$N/.git" ]
new_session
check "chancery: brainstorming denied" denied "$(hook PreToolUse tool_name=Skill tool_input.skill=superpowers:brainstorming)"
check "chancery: deny names blueprint" has "$(hook PreToolUse tool_name=Skill tool_input.skill=superpowers:brainstorming)" "blueprint"
check "chancery: other skill runs" silent hook PreToolUse tool_name=Skill tool_input.skill=superpowers:writing-plans
printf '{"experimental":{"chancery":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
check "chancery: old off key still denies brainstorming" denied "$(hook PreToolUse tool_name=Skill tool_input.skill=superpowers:brainstorming)"
check "chancery: old off key lets blueprint run" silent hook PreToolUse tool_name=Skill tool_input.skill=blueprint
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- Stop ---
stop() { hook Stop "last_assistant_message=$1"; }
new_session; hook UserPromptSubmit prompt=go >/dev/null
hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
out=$(stop "Fixed the parser.")
check "stop: done claim continues now" has "$out" '"hookEventName":"Stop","additionalContext":"If this reply claims'
check "stop: done claim says what to do otherwise" has "$out" "Otherwise reply only: no claim."
check_eq "stop: done claim fixed now, not flagged" 0 "$(state .flags.length)"
out=$(stop "Fixed the parser 🚀")
check "stop: other slips folded into continuation" has "$out" "decorative emoji"
check "stop: slips still fixed when no claim" has "$out" "Otherwise skip verification. Also fix:"
check_eq "stop: folded slips not flagged" 0 "$(state .flags.length)"
hook Stop "last_assistant_message=Fixed the parser 🚀" stop_hook_active=true >/dev/null
check_eq "stop: judged text not re-flagged" false "$(state '.flags.join().includes("verification")')"
hook Stop "last_assistant_message=Fixed the parser." stop_hook_active=true >/dev/null
check "stop: done claim on continuation flagged" has "$(state .flags)" "verification"
out=$(hook UserPromptSubmit prompt=$'<task-notification>\nbug')
check "flags: injected on next prompt" has "$out" "claimed done without verification"
check "flags: name the missing check" has "$out" "no check ran after the last edit"
check_eq "flags: cleared after inject" 0 "$(state .flags.length)"
hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
sh_ "npm test" >/dev/null
check "stop: claim after a check ok" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion >/dev/null
check "stop: skill without a check after the edit continues" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "npm test" >/dev/null
hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
check "stop: edit after the check continues" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "sed -i s/a/b/ /x/a.js" >/dev/null; sh_ "bash tests/a.sh" >/dev/null
check "stop: Bash edit then check ok" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ $'python3 - <<\'EOF\'\nopen("f", "w").write("x")\nEOF\nbash tests/a.sh' >/dev/null
check "stop: edit and check in one command ok" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ $'python3 - <<\'EOF\'\nopen("f", "w").write("x")\nEOF' >/dev/null
check "stop: heredoc edit alone continues" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
sh_ "bash tests/a.sh 2>&1 | tail -1; git status --short" >/dev/null
check "stop: check before a closing git command ok" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "sed -i s/a/b/ f 2>&1" >/dev/null
check "stop: 2>&1 after an edit is no check" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ $'mkdir -p d && cat > d/f <<\'EOF\'\nx\nEOF' >/dev/null
check "stop: heredoc file write after mkdir continues" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
sh_ "npm test && git push" >/dev/null
check "stop: denied command is no check" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "sed -i s/a/b/ f.js &>/dev/null" >/dev/null
check "stop: &>/dev/null after an edit is no check" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "sed -i s/a/b/ f.js; for t in a; do echo \$t; done" >/dev/null
check "stop: loop done is no check" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ $'sed -i s/a/b/ f.js && npm test && git commit -q -F - <<\'EOF\'\nfix: x\nEOF' >/dev/null
check "stop: commit heredoc after the check ok" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ $'cat > requirements.txt <<\'EOF\'\nrequests\nEOF' >/dev/null
check "stop: .txt build file is an edit" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ $'git commit -q -F - <<\'EOF\'\nfix: a > b\nEOF' >/dev/null
check "stop: commit message heredoc is no edit" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "npm test; sed -i s/a/b/ f" >/dev/null
check "stop: check then edit in one command continues" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; hook PreToolUse tool_name=Write tool_input.file_path=/tmp/s/a.mjs >/dev/null
check "stop: scratch /tmp edit is no edit" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; CLAUDE_CONFIG_DIR=/x/cfg hook PreToolUse tool_name=Edit tool_input.file_path=/x/cfg/projects/p/memory/a.md >/dev/null
check "stop: memory note edit is no edit" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/README.md >/dev/null
check "stop: docs edit is no edit" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ 'echo "Task 1: done" >> .sdd/progress.md' >/dev/null
check "stop: log append to docs is no edit" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ $'cat > src/a.py <<\'EOF\'\nx = 1\nEOF' >/dev/null
check "stop: heredoc to code still an edit" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "Done." >/dev/null
check_eq "stop: claim without edits ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "sed -i s/a/b/ /x/a.js" >/dev/null
check "stop: claim after Bash edit continues" has "$(stop "Fixed the parser.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "git status > /dev/null 2>&1; echo x > /tmp/n; sed -n 1p f; grep '<a>' f; awk '\$1 > 5' f; node -e 'a => a'" >/dev/null
check "stop: claim after read-only Bash ok" silent stop "Fixed the parser."
new_session; hook UserPromptSubmit prompt=go >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
check "stop: 'is in, N pass' is a claim" has "$(stop "Change A is in. Tests: 25 pass.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=go >/dev/null; sh_ "perl -pi -e 's/a/b/' f" >/dev/null
check "stop: perl -pi is an edit" has "$(stop "All 304 tests pass.")" "Claimed done"
long=$'## A\n'"$(printf 'x\n%.0s' {1..16})"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "$long" >/dev/null
check "stop: missing TL;DR flagged" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "#$long" >/dev/null
check "stop: missing TL;DR flagged under ### only" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'**TL;DR** — x\n'"$long" >/dev/null
check_eq "stop: TL;DR present ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'**TL;DR:** x\n'"$long" >/dev/null
check_eq "stop: TL;DR with colon inside bold ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'**TL;DR: fixed x.**\n'"$long" >/dev/null
check_eq "stop: whole bold TL;DR line ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'\n**Yes, it is a bug.** x\n'"$long" >/dev/null
check "stop: bold answer first line flagged" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'Plain answer.\n**Bold later.**\n'"$long" >/dev/null
check "stop: bold below a plain first line flagged" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'**Next:** go\n'"$long" >/dev/null
check "stop: bold label first line flagged" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'| a | b |\n|---|---|\n'"$(printf 'x\n%.0s' {1..9})" >/dev/null
check "stop: table and 11 lines flagged" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'x\n---\n'"$(printf 'x\n%.0s' {1..9})" >/dev/null
check "stop: divider and 11 lines flagged" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'## A\n'"$(printf 'x\n%.0s' {1..10})" >/dev/null
check "stop: heading and 11 lines flagged" has "$(state .flags)" "TL;DR"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'## A\n\n'"$(printf 'x\n\n%.0s' {1..9})" >/dev/null
check_eq "stop: heading and 10 non-blank lines ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'## A\nx\n```text\n'"$(printf 'c\n%.0s' {1..20})"$'```\n' >/dev/null
check_eq "stop: code block lines not counted" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "$(printf 'x\n%.0s' {1..20})" >/dev/null
check_eq "stop: long reply with no table, heading or divider ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'**TL;DR:** Fix done, not committed.\n\n- a\n- b\n\n**Next:** go\n' >/dev/null
check "stop: TL;DR on a short reply flagged" has "$(state .flags)" "TL;DR label on a reply that needs none"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'**TL;DR** x\n'"$(printf 'x\n%.0s' {1..12})" >/dev/null
check "stop: TL;DR on a long reply with no table or heading flagged" has "$(state .flags)" "TL;DR label on a reply that needs none"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'Answer.\n\n**TL;DR rule** changed.\n' >/dev/null
check_eq "stop: bold text starting with TL;DR is no label" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'Done.\n\nNext: say "go" and I\'ll push.' >/dev/null
check "stop: plain Next label flagged" has "$(state .flags)" "plain Next: or Picks: label"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'Done.\n\nPicks: 1B\n\n**Next:** say go.' >/dev/null
check "stop: plain Picks label flagged" has "$(state .flags)" "plain Next: or Picks: label"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'Done.\n\n**Picks:** 1B\n\n**Next:** say go.' >/dev/null
check_eq "stop: bold Next and Picks labels ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'```md\nNext: x\n```\nDone.' >/dev/null
check_eq "stop: plain Next inside a fence ok" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "Shipped 🚀" >/dev/null
check "stop: emoji flagged" has "$(state .flags)" "emoji"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop '| a | b<br>c |' >/dev/null
check "stop: <br> in table flagged" has "$(state .flags)" "<br>"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop '| a | `x<br>y` |' >/dev/null
check_eq "stop: <br> in code span ok" 0 "$(state .flags.length)"
stop '| a | "x<br>y" |' >/dev/null
check_eq "stop: quoted <br> ok" 0 "$(state .flags.length)"
# rendered width = widest cell per column + 3 per column + 1; budget = COLUMNS - 4
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop $'| aaaaaaaaaa | b |\n|---|---|\n| c | dddddddddd |' >/dev/null
check "stop: wide table flagged" has "$(state .flags)" "table wider than the chat (27 > 20 cols)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop $'| **aaaa** | `bbbb` |\n|---|---|' >/dev/null
check_eq "stop: table within terminal ok (markup not counted)" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop $'| aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa | b |\n|---|---|' >/dev/null
check_eq "stop: no COLUMNS, no width flag" 0 "$(state .flags.length)"
new_session; out=$(COLUMNS=100 hook UserPromptSubmit prompt=q)
check "prompt: chat width told" has "$out" "Chat 100 cols: keep each table within 96 cols"
check "prompt: width told every prompt (survives /compact)" has "$(COLUMNS=100 hook UserPromptSubmit prompt=q)" "Chat 100 cols"
check "prompt: no COLUMNS, no width line" silent hook UserPromptSubmit prompt=q
# folio's cols-<session> file holds the chat width, narrower than COLUMNS while the margin docks
new_session; hook UserPromptSubmit prompt=q >/dev/null; printf 60 > "$STATE/cols-$SID"
check "prompt: chat width from folio's file" has "$(COLUMNS=100 hook UserPromptSubmit prompt=q)" "Chat 60 cols: keep each table within 56 cols (widest cell per column + 3 per column + 1), so at most 4 columns; wider"
printf 22 > "$STATE/cols-$SID"; COLUMNS=100 stop $'| aaaaaaaaaa | b |\n|---|---|\n| c | dddddddddd |' >/dev/null
check "stop: table wider than the chat flagged" has "$(state .flags)" "table wider than the chat (27 > 18 cols)"
printf 200 > "$STATE/cols-$SID"
check "prompt: stale file wider than the terminal loses" has "$(COLUMNS=100 hook UserPromptSubmit prompt=q)" "Chat 100 cols"
check "prompt: chat width file without COLUMNS" has "$(hook UserPromptSubmit prompt=q)" "Chat 200 cols"
new_session; check "prompt: other session's file unused" has "$(COLUMNS=100 hook UserPromptSubmit prompt=q)" "Chat 100 cols"
# --- usage line ---
FUT=2000000000
ul() { hook_raw UserPromptSubmit "$@" | node -e 'const s=require("fs").readFileSync(0,"utf8");const o=s.trim()?JSON.parse(s):null;console.log(((o?.hookSpecificOutput.additionalContext??"").split("\n").find((l)=>l.startsWith("Usage: "))??"(none)"))'; }
# ust <acct|-> <hud-acct body, tab-separated lines>: fresh session, own hud-<sid>, account file
ust() {
  new_session; rm -f "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
  if [ "$1" = - ]; then printf 'branch\tx\n' > "$STATE/hud-$SID"; else printf 'acct\t%s\n' "$1" > "$STATE/hud-$SID"; printf "$2" > "$STATE/hud-acct-$1"; fi
}
PRO="tier\tdefault_claude_ai\n"
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
ust 1a2b3c4d "5h\t62\n5h_reset\t$FUT\nwk\t31\nwk_reset\t$FUT\n$PRO"; echo '{"1a2b3c4d":{"5h":0.35,"wk":2.2,"at":1}}' > "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
check_eq "usage: fit, both windows" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price) · week 31% used, 69% of plan quota left (not money; 1% ≈ $2.2 at list price) · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
ust 1a2b3c4d "5h\t62\n5h_reset\t$FUT\n$PRO"
check_eq "usage: pro plan est" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price, plan est) · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
ust 1a2b3c4d "5h\t62\n5h_reset\t$FUT\ntier\tdefault_claude_max_5x\n"
check_eq "usage: max 5x plan est" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $1.75 at list price, plan est) · notice ~$8.75, ask ~$26.25' "$(ul prompt=q)"
ust 1a2b3c4d "5h\t62\n5h_reset\t$FUT\ntier\tteam\n"
out=$(ul prompt=q)
check_eq "usage: team tier, no ratio" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left' "$out"
ust -; mkdir -p "$TMP/cfgacct"; printf '{"oauthAccount":{"accountUuid":"u"}}' > "$CLAUDE_CONFIG_DIR/.claude.json"
check_eq "usage: no acct, .claude.json unread" 'Usage: ctx ~0k · cache cold, new session' "$(ul prompt=q)"
rm -f "$CLAUDE_CONFIG_DIR/.claude.json"
ust -; printf 'key_left\t73.6\n' >> "$STATE/hud-$SID"
check_eq "usage: key budget, no acct" 'Usage: ctx ~0k · cache cold, new session · API key: ~$74 real money left' "$(ul prompt=q)"
ust -; printf 'key_left\t-3\n' >> "$STATE/hud-$SID"
check_eq "usage: overdrawn key reads ~\$0" 'Usage: ctx ~0k · cache cold, new session · API key: ~$0 real money left' "$(ul prompt=q)"
ust -
check_eq "usage: no key_left, line unchanged" 'Usage: ctx ~0k · cache cold, new session' "$(ul prompt=q)"
ust 1a2b3c4d "5h\t62\n5h_reset\t$FUT\n$PRO"; printf '5h\t90\n5h_reset\t%s\n' "$FUT" > "$STATE/hud-acct-deadbeef"
check "usage: idle session reads the account file" has "$(ul prompt=q)" '5h 62%'
check_eq "usage: other account not read" 0 "$(ul prompt=q | grep -c 90)"
ust 1a2b3c4d "5h\t62\n5h_reset\t1\nwk\t31\nwk_reset\t$FUT\n$PRO"
check_eq "usage: levels count a dropped window's ratio" 'Usage: ctx ~0k · cache cold, new session · week 31% used, 69% of plan quota left (not money; 1% ≈ $2.2 at list price, plan est) · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
ust 1a2b3c4d "5h\t62\n5h_reset\t1\n$PRO"
check_eq "usage: dropped window hidden, levels kept" 'Usage: ctx ~0k · cache cold, new session · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
ust 1a2b3c4d "5h\t0\ntier\tteam\n"
check_eq "usage: zero with no reset stays" 'Usage: ctx ~0k · cache cold, new session · 5h 0% used, 100% of plan quota left' "$(ul prompt=q)"
# Offsets sit 20 s under the minute, so the rounded-up minutes hold while the hook starts.
NOW=$(date +%s)
ust 1a2b3c4d "5h\t92\n5h_reset\t$((NOW + 38*60 - 20))\nwk\t85\nwk_reset\t$((NOW + 2*86400 + 3*3600 + 600))\n$PRO"
check_eq "usage: reset time at 80% or more" 'Usage: ctx ~0k · cache cold, new session · 5h 92% used, 8% of plan quota left (not money; 1% ≈ $0.35 at list price, plan est, resets in 38m) · week 85% used, 15% of plan quota left (not money; 1% ≈ $2.2 at list price, plan est, resets in 2d 3h) · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
ust 1a2b3c4d "5h\t80\n5h_reset\t$((NOW + 4*3600 + 40*60 - 20))\nwk\t79\nwk_reset\t$((NOW + 600))\ntier\tteam\n"
check_eq "usage: reset time with no ratio, none under 80%" 'Usage: ctx ~0k · cache cold, new session · 5h 80% used, 20% of plan quota left (resets in 4h 40m) · week 79% used, 21% of plan quota left' "$(ul prompt=q)"
printf '{"experimental":{"bursar":true},"rulesGuard":{"rules":{"nearLimit":"continue"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
ust 1a2b3c4d "5h\t62\n5h_reset\t$FUT\nwk\t31\nwk_reset\t$FUT\n$PRO"; echo '{"1a2b3c4d":{"5h":0.35,"wk":2.2,"at":1}}' > "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
check_eq "usage: near limit continue suffix" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price) · week 31% used, 69% of plan quota left (not money; 1% ≈ $2.2 at list price) · notice ~$1.75, ask ~$5.25 · near limit: continue' "$(ul prompt=q)"
printf '{"experimental":{"bursar":true},"rulesGuard":{"rules":{"nearLimit":"ask"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
check_eq "usage: near limit ask, no suffix" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price) · week 31% used, 69% of plan quota left (not money; 1% ≈ $2.2 at list price) · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
printf '{"experimental":{"bursar":true},"rulesGuard":{"rules":{"nearLimit":"stop"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
check "near limit: bad value warns" has "$(hook UserPromptSubmit prompt=q)" 'rulesGuard.rules.nearLimit ignored: expected ask or continue'
check_eq "near limit: bad value falls back to ask" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price) · week 31% used, 69% of plan quota left (not money; 1% ≈ $2.2 at list price) · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
ust 1a2b3c4d "5h\t62\n5h_reset\t$FUT\n$PRO"; echo '{"1a2b3c4d":{"5h":0}}' > "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
check_eq "usage: fit 0 uses the plan ratio" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price, plan est) · notice ~$1.75, ask ~$5.25' "$(ul prompt=q)"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
ust 1a2b3c4d '{not json'; printf '{not json' > "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
check_eq "usage: corrupt account and fit" 'Usage: ctx ~0k · cache cold, new session' "$(ul prompt=q)"
printf '{not json' > "$STATE/hud-$SID"
check_eq "usage: corrupt hud-sid" 'Usage: ctx ~0k · cache cold, new session' "$(ul prompt=q)"
check "usage: width line still arrives" has "$(COLUMNS=100 hook_raw UserPromptSubmit prompt=q)" "Chat 100 cols"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
: > "$TX"; usage "$TX" 40000 5000; new_session
check_eq "usage: ctx from transcript" 'Usage: ctx ~45k' "$(ul prompt=q "transcript_path=$TX")"
# reply <file> <minutes ago> <cache write> <cache read> <1h|5m>: an Opus main-chat reply
reply() { node -e 'const [f,m,w,r,t]=process.argv.slice(1);require("fs").appendFileSync(f,JSON.stringify({type:"assistant",timestamp:new Date(Date.now()-m*60000).toISOString(),message:{id:"m"+Math.random(),model:"claude-opus-5-5",usage:{input_tokens:0,cache_creation_input_tokens:+w,cache_read_input_tokens:+r,cache_creation:{ephemeral_1h_input_tokens:t==="1h"?+w:0,ephemeral_5m_input_tokens:t==="5m"?+w:0}}}})+"\n")' "$@"; }
: > "$TX"; reply "$TX" 4 1000 99000 1h; new_session
check_eq "usage: warm cache, idle of TTL" 'Usage: ctx ~100k · cache warm, 4m idle of 1h' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 72 150000 0 1h; new_session
check_eq "usage: cold 1h cache, first call priced" 'Usage: ctx ~150k · cache cold, 72m idle of 1h, first call ~$1.20' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 30 20000 0 5m; reply "$TX" 10 0 150000 5m; new_session
check_eq "usage: pure read keeps the 5m TTL" 'Usage: ctx ~150k · cache cold, 10m idle of 5m, first call ~$0.75' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 72 150000 0 1h; printf '{"type":"system","subtype":"compact_boundary"}\n' >> "$TX"; new_session
check_eq "usage: after a compact, cache cold" 'Usage: ctx ~0k · cache cold, after compact' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 59.6 1000 99000 1h; new_session
check_eq "usage: idle minutes floored, never 60m warm" 'Usage: ctx ~100k · cache warm, 59m idle of 1h' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 72 0 150000 1h; new_session
check_eq "usage: no cache write seen, no cache part" 'Usage: ctx ~150k' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 72 150000 0 1h; sed -i.bak 's/"timestamp":"[^"]*",//' "$TX"; new_session
check_eq "usage: reply without timestamp, no cache part" 'Usage: ctx ~150k' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 72 150000 0 1h; sed -i.bak 's/claude-opus-5-5/x-unknown/' "$TX"; new_session
check_eq "usage: unpriced model, no first call cost" 'Usage: ctx ~150k · cache cold, 72m idle of 1h' "$(ul prompt=q "transcript_path=$TX")"
: > "$TX"; reply "$TX" 72 150000 0 1h; node -e 'require("fs").appendFileSync(process.argv[1],(JSON.stringify({type:"user",message:{content:"x".repeat(1000)}})+"\n").repeat(1100))' "$TX"; new_session
check_eq "usage: reply past the read tail is no new session" 'Usage: ctx ~0k' "$(ul prompt=q "transcript_path=$TX")"
rm -f "$TX.bak"
# --- others rate ---
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
# ucase <hud-acct body> <mark ms, or empty> <5h $ per 1%>: fresh session, fit, optional mark, then one prompt
ucase() {
  ust 1a2b3c4d "$1"
  printf '{"1a2b3c4d":{"5h":%s,"wk":2.2,"at":1}}' "$3" > "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
  [ -n "$2" ] && printf '{"marks":[{"ms":%s,"bytes":0}]}' "$2" > "$STATE/$SID.json"
  ul prompt=q "transcript_path=$TX"
}
S52="5h\t62\n5h_reset\t$FUT\n5h_samples\t$((NOW-1500)):52,$((NOW-120)):62\n"
M50=$(((NOW-3000)*1000))
L1='Usage: ctx ~150k · cache warm, 10m idle of 1h · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price, others ~$0.09/min) · notice ~$1.75, ask ~$5.25'
L6='Usage: ctx ~150k · cache warm, 10m idle of 1h · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price) · notice ~$1.75, ask ~$5.25'
: > "$TX"; reply "$TX" 10 150000 0 1h
check_eq "usage: others rate when the account rose more than own spend" "$L1" "$(ucase "$S52" "$M50" 0.35)"
check_eq "usage: others under \$1 shows nothing" "$L6" "$(ucase "5h\t62\n5h_reset\t$FUT\n5h_samples\t$((NOW-1500)):58,$((NOW-120)):62\n" "$M50" 0.35)"
: > "$TX"
check_eq "usage: one week step shows nothing" 'Usage: ctx ~0k · cache cold, new session · week 31% used, 69% of plan quota left (not money; 1% ≈ $2.2 at list price) · notice ~$1.75, ask ~$5.25' "$(ucase "wk\t31\nwk_reset\t$FUT\nwk_samples\t$((NOW-1500)):30,$((NOW-120)):31\n" "$M50" 0.35)"
check_eq "usage: two week steps show" 'Usage: ctx ~0k · cache cold, new session · week 32% used, 68% of plan quota left (not money; 1% ≈ $2.2 at list price, others ~$0.18/min) · notice ~$1.75, ask ~$5.25' "$(ucase "wk\t32\nwk_reset\t$FUT\nwk_samples\t$((NOW-1500)):30,$((NOW-120)):32\n" "$M50" 0.35)"
: > "$TX"; reply "$TX" 10 150000 0 1h; reply "$TX" 1 150000 0 1h
check_eq "others: a reply after the newest sample is not own" 'Usage: ctx ~150k · cache warm, 1m idle of 1h · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price, others ~$0.09/min) · notice ~$1.75, ask ~$5.25' "$(ucase "$S52" "$M50" 0.35)"
: > "$TX"; reply "$TX" 10 150000 0 1h
check_eq "others: no base 20 minutes old, no rate" "$L6" "$(ucase "5h\t62\n5h_reset\t$FUT\n5h_samples\t$((NOW-600)):52,$((NOW-60)):62\n" "$M50" 0.35)"
check_eq "others: bad pairs dropped, good pairs kept" "$L1" "$(ucase "5h\t62\n5h_reset\t$FUT\n5h_samples\t$((NOW-1500)):52,junk,$((NOW-120)):62,9:x\n" "$M50" 0.35)"
check_eq "others: no mark at or before the base, no rate" "$L6" "$(ucase "$S52" "$(((NOW-600)*1000))" 0.35)"
check_eq "others: no stored mark, no rate" "$L6" "$(ucase "$S52" "" 0.35)"
sed -i.bak 's/claude-opus-5-5/x-unknown/' "$TX"; rm -f "$TX.bak"
check_eq "others: unpriced model in the span, no rate" "$L6" "$(ucase "$S52" "$M50" 0.35)"
: > "$TX"; reply "$TX" 10 150000 0 1h
check_eq "others: a newest sample in the future, no rate" "$L6" "$(ucase "5h\t62\n5h_reset\t$FUT\n5h_samples\t$((NOW-1500)):52,$((NOW+120)):62\n" "$M50" 0.35)"
ucase "$S52" "$M50" 0.35 >/dev/null
check_eq "marks: a prompt adds an offset when the newest is 5 minutes old" 2 "$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).marks.length' "$STATE/$SID.json")"
ucase "$S52" "$(((NOW-200)*1000))" 0.35 >/dev/null
check_eq "marks: no new offset inside 5 minutes" 1 "$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).marks.length' "$STATE/$SID.json")"
: > "$TX"; reply "$TX" 10 1250000 0 1h
check_eq "others: under 20% of own spend, no rate" 'Usage: ctx ~1250k · cache warm, 10m idle of 1h · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.5 at list price) · notice ~$2.5, ask ~$7.5' "$(ucase "5h\t62\n5h_reset\t$FUT\n5h_samples\t$((NOW-1500)):39,$((NOW-120)):62\n" "$M50" 0.5)"
: > "$TX"; mkdir -p "${TX%.jsonl}/subagents"; reply "${TX%.jsonl}/subagents/agent-a.jsonl" 10 150000 0 1h
check_eq "others: subagent spend is own spend" 'Usage: ctx ~0k · cache cold, new session · 5h 62% used, 38% of plan quota left (not money; 1% ≈ $0.35 at list price, others ~$0.09/min) · notice ~$1.75, ask ~$5.25' "$(ucase "$S52" "$M50" 0.35)"
rm -rf "${TX%.jsonl}"; rm -f "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"
printf '{"experimental":{"bursar":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
check_eq "usage: bursar off, no line" '(none)' "$(ul prompt=q "transcript_path=$TX")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session; check_eq "usage: machine prompt has none" '(none)' "$(ul 'prompt=[Cross-session idle notice] x')"
IX="$TMP/intent.jsonl"
new_session; printf '{"type":"user","message":{"content":"why is mcp__margin__intent stale"}}\n' > "$IX"
check "prompt: no intent call yet, no panel reminder" silent hook UserPromptSubmit prompt=q "transcript_path=$IX"
printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__margin__intent","input":{}}]}}\n' >> "$IX"
check "prompt: intent called, panel reminder" has "$(hook UserPromptSubmit prompt=q "transcript_path=$IX")" 'call `mcp__margin__intent`'
: > "$IX"
check "prompt: panel reminder kept once seen" has "$(hook UserPromptSubmit prompt=q "transcript_path=$IX")" 'call `mcp__margin__intent`'
out=$(hook UserPromptSubmit 'prompt=<task-notification>x</task-notification>' "transcript_path=$IX")
check "prompt: task notification, panel ping reminder" has "$out" 'n the 1-based step you are working on'
check "prompt: task notification, no full report reminder" [ "${out#*wants, take and steps}" = "$out" ]
out=$(hook UserPromptSubmit 'prompt=<agent-message from="x">done</agent-message>' "transcript_path=$IX")
check "prompt: agent hand-back, panel ping reminder" has "$out" 'n the 1-based step you are working on'
new_session; check "prompt: <agent-messages is a user prompt" has "$(hook UserPromptSubmit 'prompt=<agent-messages login is broken')" "systematic-debugging"
out=$(hook UserPromptSubmit 'prompt=[Cross-session idle notice] x' "transcript_path=$IX")
check "prompt: cross-session message, no panel reminder" [ "${out#*Side panel}" = "$out" ]
SETTINGS="$CLAUDE_CONFIG_DIR/settings.json"
printf '{"enabledPlugins":{"margin@claudzilla":true}}' > "$SETTINGS"; : > "$IX"
new_session; out=$(hook UserPromptSubmit prompt=q "transcript_path=$IX")
check "prompt: margin enabled, not installed, no panel reminder" [ "${out#*Side panel}" = "$out" ]
hook Stop last_assistant_message=hi "transcript_path=$IX" >/dev/null
check_eq "stop: margin not installed, no flag" 0 "$(state .flags.length)"
mkdir -p "$CLAUDE_CONFIG_DIR/plugins"; printf '{"version":2,"plugins":{"margin@claudzilla":[{"scope":"user"}]}}' > "$CLAUDE_CONFIG_DIR/plugins/installed_plugins.json"
new_session; out=$(hook UserPromptSubmit prompt=q "transcript_path=$IX")
check "prompt: margin enabled, panel reminder on first prompt" has "$out" 'call `mcp__margin__intent`'
printf '{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}\n' >> "$IX"; hook Stop last_assistant_message=hi "transcript_path=$IX" >/dev/null
check "stop: no intent report this turn, flagged" has "$(state .flags)" "skipped the side panel report"
check "prompt: missed report told next prompt" has "$(hook UserPromptSubmit prompt=q "transcript_path=$IX")" "Previous reply broke: skipped the side panel report"
printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__margin__intent","input":{}}]}}\n' >> "$IX"; hook Stop last_assistant_message=hi "transcript_path=$IX" >/dev/null
check_eq "stop: intent reported this turn, no flag" 0 "$(state .flags.length)"
hook UserPromptSubmit prompt=q "transcript_path=$IX" >/dev/null; hook Stop last_assistant_message=hi "transcript_path=$IX" >/dev/null
check "stop: last turn's report does not count" has "$(state .flags)" "skipped the side panel report"
hook UserPromptSubmit 'prompt=<task-notification>x</task-notification>' "transcript_path=$IX" >/dev/null; hook Stop last_assistant_message=hi "transcript_path=$IX" >/dev/null
check_eq "stop: task notification needs no report" 0 "$(state .flags.length)"
new_session; NX="$TMP/later.jsonl"; out=$(hook UserPromptSubmit prompt=q "transcript_path=$NX")
check "prompt: transcript not written yet, still reminded" has "$out" 'call `mcp__margin__intent`'
printf '{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}\n' > "$NX"; hook Stop last_assistant_message=hi "transcript_path=$NX" >/dev/null
check "stop: transcript written after the prompt, checked" has "$(state .flags)" "skipped the side panel report"
new_session; hook UserPromptSubmit prompt=go "transcript_path=$IX" >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
hook Stop "last_assistant_message=Fixed it." "transcript_path=$IX" >/dev/null
hook Stop "last_assistant_message=Fixed it." stop_hook_active=true "transcript_path=$IX" >/dev/null
check "stop: done-claim continuation still checks the report" has "$(state .flags)" "skipped the side panel report"
P="$TMP/proj"; mkdir -p "$P/.claude"; printf '{"enabledPlugins":{"margin@claudzilla":false}}' > "$P/.claude/settings.local.json"
new_session; out=$(cd "$P" && hook UserPromptSubmit prompt=q "transcript_path=$TMP/none.jsonl")
check "prompt: project turns margin off, no panel reminder" [ "${out#*Side panel}" = "$out" ]
printf '{"enabledPlugins":{"margin@claudzilla":true},"pluginConfigs":{"margin@claudzilla":{"options":{"intent":false}}}}' > "$SETTINGS"
new_session; : > "$IX"; out=$(hook UserPromptSubmit prompt=q "transcript_path=$IX")
check "prompt: intent option off, no panel reminder" [ "${out#*Side panel}" = "$out" ]
printf '{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}\n' >> "$IX"; hook Stop last_assistant_message=hi "transcript_path=$IX" >/dev/null
check_eq "stop: intent option off, no flag" 0 "$(state .flags.length)"
rm -f "$SETTINGS"
wide=$'| aaaaaaaaaa | b |\n|---|---|\n| c | dddddddddd |'
for f in '```' '~~~'; do
  new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop "$f"$'\n'"$wide"$'\n'"$f" >/dev/null
  check_eq "stop: table in $f fence not measured" 0 "$(state .flags.length)"
done
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop $'| just a long prose line that starts with a pipe |' >/dev/null
check_eq "stop: pipe line without separator row not a table" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=30 stop $'| a | b |\n|-----------------|---|\n| c | d | extra extra extra extra |' >/dev/null
check_eq "stop: separator and extra cells not measured" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop $'| [link](https://example.com/very/long/path) | b |\n|---|---|' >/dev/null
check_eq "stop: link URL not counted" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=28 stop $'| 一二三四五六七八九十 | b |\n|---|---|' >/dev/null
check "stop: wide chars count 2 cols" has "$(state .flags)" "(30 > 24 cols)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=28 stop $'| ひらがなひらがなひら | b |\n|---|---|' >/dev/null
check "stop: kana count 2 cols" has "$(state .flags)" "(30 > 24 cols)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=27 stop $'| काकाकाकाका\xe1\x84\x92\xe1\x85\xa1\xe1\x86\xab\xe1\x84\x92\xe1\x85\xa1\xe1\x86\xab | b |\n|---|---|' >/dev/null
check "stop: multi-cell clusters and decomposed Hangul count 2 cols each" has "$(state .flags)" "table wider than the chat (24 > 23 cols)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop $'| *unverified* | b |\n|---|---|' >/dev/null
check_eq "stop: *italic* markers not counted" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop $'| 👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧 | b |\n|---|---|' >/dev/null
check "stop: joined emoji count 2 cols each" bash -c "! grep -q 'table wider' <<<'$(state .flags)'"
new_session; hook UserPromptSubmit prompt=q >/dev/null; COLUMNS=24 stop '```'$'\n''```js'$'\n'"$wide"$'\n''```' >/dev/null
check_eq "stop: fence line with info string does not close" 0 "$(state .flags.length)"
new_session; hook UserPromptSubmit prompt=q >/dev/null
hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
stop 'Peer wrote "Fixed the probe." in its reply.' >/dev/null
check_eq "stop: quoted done claim ok" 0 "$(state .flags.length)"
check "stop: real claim beside code span still caught" has "$(stop 'Fixed the parser; see `fixed` flag.')" "Claimed done"
good=$'```text\n┌─ A ─┐  ┌──┐\n│ x   │  │y │\n└─────┘  └──┘\n```'
bad=$'```text\n┌───┐\n│ x  │\n└───┘\n```'
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "$good" >/dev/null
check_eq "stop: aligned boxes ok" 0 "$(state .flags.length)"
stop "$bad" >/dev/null
check "stop: misaligned box flagged" has "$(state .flags)" "line 3"

# --- config layers ---
mcfg() { printf '%s' "$1" > "$CLAUDE_CONFIG_DIR/claudzilla.json"; }
rcfg() { mkdir -p "$1/.claude"; printf '%s' "$3" > "$1/.claude/claudzilla$2.json"; }
reminded() { ! denied "$1" && has "$1" "Reminder: "; }
mcfg '{"rulesGuard":{"rules":{"tableWidth":"off"}}}'
new_session; check "config: tableWidth off, no width line" [ -z "$(COLUMNS=100 hook UserPromptSubmit prompt=q)" ]
COLUMNS=24 stop $'| aaaaaaaaaa | bbbbbbbbbbbbbbb |\n|---|---|' >/dev/null
check_eq "config: tableWidth off, no flag" 0 "$(state .flags.length)"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"
C=$(repo); git -C "$C" switch -q -c feat/c; cd "$C"
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "config: no files keeps push gate" denied "$(sh_ 'git push')"
mcfg '{"rulesGuard":{"rules":{"pushVerify":"off"}}}'
check "config: machine off disables push gate" silent sh_ 'git push'
rcfg "$C" "" '{"rulesGuard":{"rules":{"pushVerify":"deny"}}}'
check "config: repo deny beats machine off" denied "$(sh_ 'git push')"
rcfg "$C" ".local" '{"rulesGuard":{"rules":{"pushVerify":"remind"}}}'
check "config: local remind beats repo deny" reminded "$(sh_ 'git push')"
O=$(repo); rcfg "$O" "" '{"rulesGuard":{"rules":{"pushVerify":"off"}}}'
check "config: cd into other repo uses its config" silent sh_ "cd $O && git push"
rm -f "$C/.claude/"*.json "$CLAUDE_CONFIG_DIR/claudzilla.json"
git switch -q main
git config claudzilla.allowMain true
check "config: git config allowMain ignored" denied "$(sh_ 'git commit -m "fix: x"')"
git config --unset claudzilla.allowMain
rcfg "$C" ".local" '{"rulesGuard":{"allowMain":true}}'
check "config: allowMain in local file" silent sh_ 'git commit -m "fix: x"'
rcfg "$C" "" '{"rulesGuard":{"commitTypes":["feat","fix","refactor","chore","docs","test","ci"],"subjectMax":72}}'
check "config: extra commit type allowed" silent sh_ 'git commit -m "ci: x"'
check "config: subject under subjectMax allowed" silent sh_ "git commit -m \"fix: $(printf 'a%.0s' {1..55})\""
check "config: subject over subjectMax denied" denied "$(sh_ "git commit -m \"fix: $(printf 'a%.0s' {1..70})\"")"
rm -f "$C/.claude/"*.json
mcfg '{"rulesGuard":{"keywords":{"debug":["kaboom","c++"]}}}'
new_session; check "config: custom keyword with suffix" has "$(hook UserPromptSubmit prompt='login kaboomed')" "systematic-debugging"
new_session; check "config: regex chars in keyword escaped" has "$(hook UserPromptSubmit prompt='the c++ build')" "systematic-debugging"
# Node before 24 has no RegExp.escape; install.sh keeps an older node already on PATH.
new_session; check "config: keyword escaped without RegExp.escape" has "$(NODE_OPTIONS='--import=data:text/javascript,delete(RegExp.escape)' hook UserPromptSubmit prompt='the c++ build')" "systematic-debugging"
new_session; check "config: keyword list replaced" silent hook UserPromptSubmit prompt='login is broken'
mcfg '{"rulesGuard":{"rules":{"debugTrigger":"off"}}}'
new_session; check "config: debugTrigger off" silent hook UserPromptSubmit prompt='login is broken'
mcfg '{"rulesGuard":{"tldrMinLines":40,"rules":{"doneClaim":"off"}}}'
new_session; hook UserPromptSubmit prompt=q >/dev/null
hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
stop "$long" >/dev/null; stop "Fixed it." >/dev/null
check_eq "config: tldrMinLines and doneClaim off" 0 "$(state .flags.length)"
mcfg '{"rulesGuard":{"rules":{"doneClaim":"flag"}}}'
new_session; hook UserPromptSubmit prompt=q >/dev/null
hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
check "config: doneClaim flag stays silent" silent stop 'Fixed it.'
check "config: doneClaim flag saves flag" has "$(state .flags)" "verification"
mcfg '{"rulesGuard":{"rules":{"prSkill":"off"}}}'
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "config: prSkill off" silent sh_ 'gh pr edit 1 --title x'
mcfg '{"rulesGuard":{"rules":{"specExclude":"off"}}}'
X=$(repo); hook PreToolUse tool_name=Write tool_input.file_path="$X/docs/superpowers/s.md" >/dev/null
check "config: specExclude off" [ "$(grep -c superpowers "$X/.git/info/exclude")" -eq 0 ]
Y=$(repo); hook PreToolUse tool_name=Write tool_input.file_path="$Y/docs/chancery/2026-11-27-x/spec.md" >/dev/null
check "config: specExclude off covers chancery" [ "$(grep -c chancery "$Y/.git/info/exclude")" -eq 0 ]
Z=$(repo); znote="$Z/.claude/notes/upload-retry.txt"; new_session
hook PreToolUse tool_name=Write tool_input.file_path="$znote" >/dev/null
hook PreToolUse tool_name=Write tool_input.file_path="$znote" >/dev/null
check_eq "note: folder excluded once, also with specExclude off" 1 "$(grep -cx '\.claude/notes/' "$Z/.git/info/exclude")"
check "note: now ignored" git -C "$Z" check-ignore -q "$znote"
hook PreToolUse tool_name=Write tool_input.file_path="$Z/sub/.claude/notes/a.txt" >/dev/null
check_eq "note: a subfolder write adds no second line" 1 "$(grep -cx '\.claude/notes/' "$Z/.git/info/exclude")"
hook PreToolUse tool_name=Write tool_input.file_path=/x/.claude/notes/a.txt >/dev/null
check_eq "note: a write is not work to check" false "$(state .edited)"
new_session
check_eq "writing: a .md note in the notes folder gets no reminder" 0 "$(hook PreToolUse tool_name=Write tool_input.file_path=/x/.claude/notes/a.md 'tool_input.content=Fast — and safe.' | grep -c additionalContext)"
check "writing: the same content outside the notes folder is not quiet" not silent hook PreToolUse tool_name=Write tool_input.file_path=/x/memory/a.md 'tool_input.content=Fast — and safe.'
hook PreToolUse tool_name=Bash 'tool_input.command=echo x >> .claude/notes/todo.txt' >/dev/null
check_eq "note: a shell append is not work to check" false "$(state .edited)"
ZT=$(repo); mkdir -p "$ZT/.claude/notes"; touch "$ZT/.claude/notes/a.txt"; git -C "$ZT" add .claude
hook PreToolUse tool_name=Write tool_input.file_path="$ZT/.claude/notes/b.txt" >/dev/null
check "note: tracked folder untouched" [ "$(grep -c 'claude/notes' "$ZT/.git/info/exclude")" -eq 0 ]
P=$(repo); (cd "$P" && hook PreToolUse tool_name=Write tool_input.file_path="$P/.claude/notes/../x.txt" >/dev/null)
check_eq "stylus exclude: a Write to <notes>/../x.txt adds nothing" 0 "$(grep -cx '\.claude/notes/' "$P/.git/info/exclude")"
S=$(repo); mkdir -p "$S/.claude" "$S/real"; ln -s "$S/real" "$S/.claude/notes"
(cd "$S" && hook PreToolUse tool_name=Write tool_input.file_path="$S/.claude/notes/a.txt" >/dev/null)
check_eq "stylus exclude: through a symlinked notes folder adds nothing" 0 "$(grep -cx '\.claude/notes/' "$S/.git/info/exclude")"
T=$(repo); mkdir -p "$T/real"; ln -s "$T/real" "$T/.claude"
(cd "$T" && hook PreToolUse tool_name=Write tool_input.file_path="$T/.claude/notes/a.txt" >/dev/null)
check_eq "stylus exclude: through a symlinked .claude adds nothing" 0 "$(grep -cx '\.claude/notes/' "$T/.git/info/exclude")"
Q=$(repo); mkdir -p "$Q/.claude/notes" "$Q/other/deep"; ln -s "$Q/other/deep" "$Q/.claude/notes/x"
(cd "$Q" && hook PreToolUse tool_name=Write tool_input.file_path="$Q/.claude/notes/x/../a.txt" >/dev/null)
check_eq "stylus exclude: a dot segment through a symlinked subfolder adds nothing" 0 "$(grep -cx '\.claude/notes/' "$Q/.git/info/exclude")"
# The session line at the end of a note
mkdir -p "$CLAUDE_CONFIG_DIR/sessions"; new_session
FT=$(repo); FN="$FT/.claude/notes/plan.md"; mkdir -p "${FN%/*}"
printf '{"sessionId":"%s","name":"claudzilla-a"}' "$SID" > "$CLAUDE_CONFIG_DIR/sessions/1.json"
# field <name>: that field of the rewritten input, with the time and date as T
field() { node -e 'const v = JSON.parse(require("fs").readFileSync(0, "utf8") || "{}").hookSpecificOutput?.updatedInput?.[process.argv[1]]; process.stdout.write(String(v ?? "none").replace(/\d\d:\d\d \d\d-\d\d-\d{4}/g, "T"))' "$1"; }
line_of() { printf -- '---\n\n*Session: %s*\\\n*Updated: T*' "$1"; }
ntool() { hook PreToolUse tool_name="$1" tool_input.file_path="$FN" "${@:2}"; }
A=$(line_of "claudzilla-a · ${SID:0:8}")
check_eq "session line: a Write gets it after its text" "- fact"$'\n\n'"$A" "$(ntool Write 'tool_input.content=- fact' | field content)"
check_eq "session line: the path stays" "$FN" "$(ntool Write 'tool_input.content=- fact' | field file_path)"
OLD="- fact"$'\n\n---\n\n*Session: claudzilla-old · 01234567*\\\n*Updated: 01:28 27-12-2026*'
check_eq "session line: a Write replaces the older one" "- fact"$'\n\n'"$A" "$(ntool Write "tool_input.content=$OLD" | field content)"
printf '%s\n' "$OLD" > "$FN"
check_eq "session line: an Edit by another session updates it" "- new"$'\n\n'"$A" "$(ntool Edit 'tool_input.old_string=- fact' 'tool_input.new_string=- new' | field new_string)"
check_eq "session line: the Edit covers the whole note" "${OLD/01:28 27-12-2026/T}" "$(ntool Edit 'tool_input.old_string=- fact' 'tool_input.new_string=- new' | field old_string)"
check_eq "session line: an Edit keeps \$& in its text" '- $&'$'\n\n'"$A" "$(ntool Edit 'tool_input.old_string=- fact' 'tool_input.new_string=- $&' | field new_string)"
check_eq "session line: an Edit whose text is missing stays as sent" none "$(ntool Edit 'tool_input.old_string=nope' 'tool_input.new_string=x' | field new_string)"
check_eq "session line: an Edit whose text shows twice stays as sent" none "$(ntool Edit 'tool_input.old_string=a' 'tool_input.new_string=x' | field new_string)"
printf 'mine\n' > "$FN"
check_eq "session line: an Edit of a note without one adds none" none "$(ntool Edit 'tool_input.old_string=mine' 'tool_input.new_string=ours' | field new_string)"
check_eq "session line: an empty Write gets none" none "$(ntool Write 'tool_input.content= ' | field content)"
for f in "$FT/.claude/notes/a.txt" "$FT/.claude/notes/.trash/a.md" "$FT/docs/a.md"; do
  check_eq "session line: none in ${f#"$FT"/}" none "$(hook PreToolUse tool_name=Write tool_input.file_path="$f" tool_input.content=x | field content)"
done
three() { printf -- '- one\n- two\n- three\n\n---\n\n*Session: claudzilla-old · 01234567*\\\n*Updated: 01:28 27-12-2026*\n%s' "$1" > "$FN"; }
nedit() { ntool Edit tool_input.old_string="$1" tool_input.new_string="$2" "${@:3}" | field new_string; }
three ""
check_eq "session line: a deleted bullet leaves no blank line" "- one"$'\n'"- three"$'\n\n'"$A" "$(nedit '- two' '')"
check_eq "session line: replace_all changes the text, not the line" "+ one"$'\n'"+ two"$'\n'"+ three"$'\n\n'"$A" "$(nedit '- ' '+ ' tool_input.replace_all=true)"
check_eq "session line: an Edit of the line itself stays as sent" none "$(nedit '01:28 27-12-2026*' '01:28 27-12-2026* more')"
check_eq "session line: an Edit that empties the note stays as sent" none "$(nedit $'- one\n- two\n- three' '')"
check_eq "session line: a subagent's Edit updates it" "- 1"$'\n'"- two"$'\n'"- three"$'\n\n'"$A" "$(nedit '- one' '- 1' agent_id=a1)"
three $'\nmine\n'
check_eq "session line: an Edit above text typed below it stays as sent" none "$(nedit '- two' '- 2')"
check "session line: a Write keeps text typed below it" has "$(ntool Write "tool_input.content=$(cat "$FN")" | field content)" $'\nmine\n\n---'
three ""; printf '\xef\xbb\xbf%s' "$(cat "$FN")" > "$FN"
check_eq "session line: an Edit of a note with a BOM stays as sent" none "$(nedit '- two' '- 2')"
check_eq "session line: a Write with CRLF replaces the older one" 1 "$(ntool Write "tool_input.content=${OLD//$'\n'/$'\r\n'}" | field content | grep -c 'Session:')"
SAVED=$SID; new_session; printf '{"sessionId":"%s","name":"claudzilla-b"}' "$SID" > "$CLAUDE_CONFIG_DIR/sessions/2.json"; three ""
hook UserPromptSubmit prompt="login is broken" >/dev/null; out=$(ntool Edit 'tool_input.old_string=- two' 'tool_input.new_string=- 2')
check "session line: comes with the debug reminder" has "$out" additionalContext
check "session line: the debug reminder keeps it" has "$out" claudzilla-b
rm "$CLAUDE_CONFIG_DIR/sessions/2.json"; SID=$SAVED
rm "$CLAUDE_CONFIG_DIR/sessions/1.json"
check_eq "session line: the id alone when the name is unknown" "x"$'\n\n'"$(line_of "${SID:0:8}")" "$(ntool Write tool_input.content=x | field content)"
mcfg '{"statusline":{"x":1}}'
new_session; check "config: file without rulesGuard is silent" silent hook UserPromptSubmit prompt=hi
printf '{bad' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session; out=$(hook UserPromptSubmit prompt=hi)
check "config: bad JSON warned" has "$out" "claudzilla config: $CLAUDE_CONFIG_DIR/claudzilla.json ignored: invalid JSON"
check "config: bad JSON keeps defaults" denied "$(sh_ 'git push')"
printf 'null' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session; check "config: JSON null warned" has "$(hook UserPromptSubmit prompt=hi)" "not a JSON object"
mcfg '{"rulesGuard":{"rules":{"pushVerify":"maybe"},"subjectMax":"x","commitTypes":["c+"]}}'
new_session; out=$(hook UserPromptSubmit prompt=hi)
check "config: bad level warned" has "$out" "rulesGuard.rules.pushVerify ignored"
check "config: bad param warned" has "$out" "rulesGuard.subjectMax ignored"
check "config: bad commit type warned" has "$out" "rulesGuard.commitTypes ignored"
mcfg '{"rulesGuard":{"autoUpdate":"yes"}}'
new_session; check "config: bad autoUpdate warned" has "$(hook UserPromptSubmit prompt=hi)" "rulesGuard.autoUpdate ignored: expected true, false or \\\"preview\\\""
mcfg '{"rulesGuard":{"autoUpdate":"preview"}}'
new_session; check "config: autoUpdate preview accepted" test -z "$(grep -F rulesGuard.autoUpdate <<<"$(hook UserPromptSubmit prompt=hi)")"
mcfg '{"rulesGuard":{"coldCompact":"auto"}}'
new_session; check "config: bad coldCompact warned" has "$(hook UserPromptSubmit prompt=hi)" "rulesGuard.coldCompact ignored: expected"
mcfg '{"rulesGuard":{"coldCompact":-1}}'
new_session; check "config: negative coldCompact warned" has "$(hook UserPromptSubmit prompt=hi)" "rulesGuard.coldCompact ignored: expected"
mcfg '{"rulesGuard":{"coldCompact":4}}'
new_session; check "config: coldCompact 4 accepted" test -z "$(grep -F rulesGuard.coldCompact <<<"$(hook UserPromptSubmit prompt=hi)")"
check "config: bad level keeps deny" denied "$(sh_ 'git push')"
mcfg '{"rulesGuard":{"rules":{"toString":"off","__proto__":"off"},"constructor":1,"hasOwnProperty":2}}'
new_session; check "config: inherited key names ignored" has "$(hook UserPromptSubmit prompt='login is broken')" "systematic-debugging"
check "config: inherited key names keep gates" denied "$(sh_ 'git push --force')"
mcfg '{"rulesGuard":{"rules":{"forcePush":"remind"}}}'
check "config: remind does not hide later deny" denied "$(sh_ 'git push --force; git reset --hard')"
hook PostToolUse tool_name=Skill tool_input.skill=superpowers:verification-before-completion >/dev/null
sh_ 'npm test' >/dev/null
check "config: remind alone still reminds" reminded "$(sh_ 'git push -f')"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session; check "config: default keywords skip unrelated suffixes" silent hook UserPromptSubmit prompt='exceptional work, add failover, bugfix release'
new_session; check "config: default keywords keep plural and tense" has "$(hook UserPromptSubmit prompt='tests failed with errors')" "systematic-debugging"
new_session; check "prompt: TDD ask for failing tests is not a bug" silent hook UserPromptSubmit prompt='write the failing guard tests, then add a failing test for X'
new_session; check "prompt: TDD ask with hyphenated test name is not a bug" silent hook UserPromptSubmit prompt='write the failing rules-guard tests'
new_session; check "prompt: failing tests report still triggers" has "$(hook UserPromptSubmit prompt='CI has 2 failing tests')" "systematic-debugging"
mcfg '{"rulesGuard":{"rules":{"debugTrigger":"off"}}}'
N=$(mktemp -d "$TMP/nogit.XXXX"); new_session
check "config: machine layer outside repo" [ -z "$(cd "$N" && hook UserPromptSubmit prompt='login is broken')" ]
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"; cd "$REPO"

# --- minors: quote-aware split, branch tracking, checkout <file>, state, claims, diagrams, keywords ---
M=$(repo); git -C "$M" switch -q -c feat/m; cd "$M"
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "split: ; inside quoted message is not a command" silent sh_ 'git commit -m "docs: x; git push later"'
check "split: | inside quoted message is not a command" silent sh_ 'git commit -m "fix: a | git stash drop"'
check "branch: switch main then commit denied" denied "$(sh_ 'git switch main && git commit -m "fix: x"')"
git switch -q main
check "branch: switch -c then commit allowed" silent sh_ 'git switch -c feat/z && git commit -m "fix: x"'
echo a > a.txt; git add a.txt; git -c user.name=t -c user.email=t@t commit -qm "chore: a"
echo b > a.txt  # a change to lose, so the discards below are held
check "checkout: file path held" asked "$(sh_ 'git checkout a.txt')"
check "checkout: branch name allowed" silent sh_ 'git checkout feat/m'
SP="$TMP/sp ace"; mkdir -p "$SP"; git -C "$SP" init -q -b main
cd "$REPO"
check "split: -C quoted path with space" denied "$(sh_ "git -C \"$SP\" commit -m \"fix: x\"")"
check "split: subshell cd honoured" denied "$(sh_ "(cd \"$SP\" && git commit -m \"fix: x\")")"
new_session; out=$(TMPDIR=/dev/null/x hook UserPromptSubmit prompt='login is broken')
check "state: reminder survives unwritable state dir" has "$out" "systematic-debugging"
new_session; hook UserPromptSubmit prompt=q >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
check "claim: mention mid-sentence ignored" silent stop "Say so if you want it fixed."
check "claim: 'is fixed' caught" has "$(stop "The bug is fixed.")" "Claimed done"
new_session; hook UserPromptSubmit prompt=q >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
check "claim: bullet claim caught" has "$(stop $'Summary:\n- Fixed the parser')" "Claimed done"
loop=$'```text\n┌────┐\n▼    │\nA ──▶ B ─┘\n```'
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "$loop" >/dev/null
check_eq "diagram: loop-back arrow not a box" 0 "$(state .flags.length)"
mcfg '{"rulesGuard":{"keywords":{"debug":[".env","#bug"]}}}'
new_session; check "keyword: symbol-start keyword matches" has "$(hook UserPromptSubmit prompt='check my .env file')" "systematic-debugging"
new_session; check "keyword: symbol-start not inside word" silent hook UserPromptSubmit prompt='see foo.env there'
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"; cd "$REPO"

# --- minors review fixes ---
new_session; hook UserPromptSubmit prompt=q >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
for m in '**TL;DR** — token check fixed.' 'Tests: 120/120 passing.' 'I fixed the parser.' 'Everything works now.' '| 1 | x | fixed |' 'All 3 findings fixed.'; do
  check "claim: '$m' caught" has "$(stop "$m")" "Claimed done"
  hook UserPromptSubmit prompt=q >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
done
shift1=$'```text\n┌────┐\n │ A  │\n└────┘\n```'
new_session; hook UserPromptSubmit prompt=q >/dev/null; stop "$shift1" >/dev/null
check "diagram: shifted left edge still flagged" has "$(state .flags)" "misaligned"
side=$'```text\n┌──┐  ┌──┐\n│a │   │b │\n└──┘  └──┘\n```'
hook UserPromptSubmit prompt=q >/dev/null; stop "$side" >/dev/null
check "diagram: side-by-side misaligned second box flagged" has "$(state .flags)" "misaligned"
cd "$M"; git switch -q main
check "shell -c: inner reset --hard held" asked "$(sh_ 'bash -c "git status; git reset --hard"')"
check "shell -c: inner force push denied" denied "$(sh_ "sh -c 'cd /tmp && git push --force'")"
check "eval: inner reset held" asked "$(sh_ 'eval "git reset --hard"')"
check "branch: switch to missing branch keeps main" denied "$(sh_ 'git switch nope; git commit -m "fix: x"')"
git checkout -q -- a.txt; git switch -q feat/m; echo c > a.txt; git add a.txt
check "checkout: ref + path is a discard" asked "$(sh_ 'git checkout HEAD a.txt')"
check "checkout: branch + path is a discard, not a switch" has "$(sh_ 'git checkout main a.txt && git commit -m "fix: x"')" "Discards work"
check "split: line continuation joins words" denied "$(sh_ $'git switch \\\n  main && git commit -m "fix: x"')"
check "split: line continuation in worktree path" silent sh_ $'git worktree add \\\n  ../'"$(basename "$M")"'-x -b feat/q'
cd "$REPO"

# --- guard gaps: previous branch, --create=x, repo-wide tracking, hidden commands, graphql file ---
G=$(repo); git -C "$G" switch -q -c feat/g; mkdir -p "$G/sub"; cd "$G"
new_session; hook UserPromptSubmit prompt=go >/dev/null
check "branch: switch - to main then commit denied" denied "$(sh_ 'git switch - && git commit -m "fix: x"')"
check "branch: checkout - to main then commit denied" denied "$(sh_ 'git checkout - && git commit -m "fix: x"')"
check "branch: switch in subdir tracked repo-wide" denied "$(sh_ 'cd sub && git switch main && cd .. && git commit -m "fix: x"')"
git switch -q main
check "branch: --create=x then commit allowed" silent sh_ 'git switch --create=feat/y && git commit -m "fix: x"'
check "branch: -cx then commit allowed" silent sh_ 'git switch -cfeat/y && git commit -m "fix: x"'
check "branch: checkout -bx then commit allowed" silent sh_ 'git checkout -bfeat/y && git commit -m "fix: x"'
check "branch: checkout --orphan=x then commit allowed" silent sh_ 'git checkout --orphan=feat/y && git commit -m "fix: x"'
git switch -q feat/g
for c in 'echo `git push`' 'x="$(git push)"' 'if git push; then echo ok; fi' '{ git push; }' '! git push' \
  'timeout 60 git push' 'env A=1 git push' 'nohup git push' 'command git push' 'time git push' 'sudo git push' 'xargs git push' 'exec git push'; do
  check "hidden: $c denied" denied "$(sh_ "$c")"
done
for c in '/usr/bin/git push' 'sudo /usr/bin/git push' '/usr/bin/env git push' '/bin/bash -c "git push"' 'A=1 /opt/homebrew/bin/git push' 'env SHELL=/bin/bash git push' '/usr/bin/time git push'; do
  check "full path: $c denied" denied "$(sh_ "$c")"
done
check "full path: gh pr create gated" denied "$(sh_ '/usr/bin/gh pr create -t x')"
check "full path: commit on main denied" denied "$(sh_ 'git switch main && /usr/bin/git commit -m "fix: x"')"
check "full path: echo of one is silent" silent sh_ 'echo /usr/bin/git push'
check "full path: a test folder named git is no git call" silent sh_ 'timeout 60 pytest tests/git push'
check "hidden: single-quoted backticks inert" silent sh_ "git commit -m 'fix: use \`git push\` later'"
check "hidden: single-quoted \$() inert" silent sh_ "echo 'run \$(git push)'"
check "hidden: quoted heredoc body inert" silent sh_ $'git commit -F - <<\'EOF\'\nfix: x\n\nrun $(git push) later\nEOF'
echo 'mutation { createPullRequest(input: {}) { clientMutationId } }' > q.graphql
check "graphql: -F query=@file create gated" denied "$(sh_ 'gh api graphql -F query=@q.graphql')"
check "graphql: -f query=@file is a literal" silent sh_ 'gh api graphql -f query=@q.graphql'
check "graphql: -F query=@- heredoc gated" denied "$(sh_ $'gh api graphql -F query=@- <<\'EOF\'\nmutation { createPullRequest(input: {}) { clientMutationId } }\nEOF')"
check "branch: switch main then - returns to feature" silent sh_ 'git switch main && git switch - && git commit -m "fix: x"'
check "branch: switch -c then - returns to feature" silent sh_ 'git switch -c feat/t && git switch - && git commit -m "fix: x"'
check "branch: detach after main not main" silent sh_ 'git switch main && git switch --detach && git commit -m "fix: x"'
check "comment: backticks after # inert" silent sh_ $'# run `git push` later\ngit status'
check "comment: trailing # comment inert" silent sh_ 'git commit -m "fix: x" # `git push` next'
git switch -q main
check "branch: feature then - back to main denied" denied "$(sh_ 'git switch feat/g && git switch - && git commit -m "fix: x"')"
check "subst: cd into \$(...) dir fails open" silent sh_ 'cd "$(mktemp -d)" && git commit -m "fix: x"'
git switch -q feat/g
cd "$REPO"

# --- MessageDisplay: folio's stream hook ---
SH="$REPO/plugins/folio/hooks/stream.mjs"
NB=$(printf '\302\240')
bar() { printf '━%.0s' $(seq "$1"); }
# sdl <message_id> <index> <final 0|1> <delta> [session_id]: displayContent only; COLUMNS=44 → lines take 40 columns with their marks
sdl() {
  node -e 'const [id, i, f, d, sid] = process.argv.slice(1); console.log(JSON.stringify({ hook_event_name: "MessageDisplay", session_id: sid, message_id: id, index: +i, final: f === "1", delta: d }))' "$@" |
    COLUMNS=44 node "$SH" | node -e 'let s = ""; process.stdin.on("data", (c) => s += c).on("end", () => process.stdout.write(s ? JSON.parse(s).hookSpecificOutput.displayContent : ""))'
}
tldr() { printf '%s' "**TL;DR**$NB$(bar "$1")"$'\n'"$NB"$'\nx'; }
check "stream: plain batch silent" silent sdl a 0 0 $'hello\n'
check "stream: bad json silent" silent node "$SH" <<<'<br'
check "stream: no message_id silent" silent node "$SH" <<<'{"delta":"**TL;DR:** x\n"}'
check_eq "stream: TL;DR line shown in the finished form" "$(tldr 34)" "$(sdl b 0 0 $'**TL;DR:** x\n')"
check_eq "stream: state carries to the last batch" "$NB"$'\n'"$(printf '─%.0s' $(seq 38))$NB$NB"$'\n'"$NB"$'\n'"$NB"$'\n- y\n'"$NB"$'\n'"$(bar 38)$NB$NB" "$(sdl b 1 1 '- y')"
check "stream: state removed after final" bash -c "[ -e '$STATE/stream-a' ] && [ ! -e '$STATE/stream-b' ]"
sdl m 0 0 $'```\n' >/dev/null; rm "$STATE/stream-m"
check "stream: a later batch with no state stays raw" silent sdl m 1 1 $'## H\n**Next:** go\n'
sdl k 0 0 $'a\n' >/dev/null; printf '{' >"$STATE/stream-k"
check "stream: a later batch with broken state stays raw" silent sdl k 1 1 $'## H\n**Next:** go\n'
# Claude Code runs up to 3 batches of a reply at once, so a batch can start before the one it follows has saved.
overlap() {
  local out; out=$(mktemp); sdl "$1" 0 0 $'a\n' >/dev/null
  sdl "$1" 2 0 $'## H\n' >"$out" & sleep 0.3; sdl "$1" 1 0 "$2" >/dev/null; wait $!; cat "$out"
}
check_eq "stream: an early batch waits, so an open fence keeps its text" "" "$(overlap oa $'```\n')"
check_eq "stream: an early batch waits, then draws its heading" "$NB"$'\n'"**H**$NB" "$(overlap ob $'\n')"
sdl oc 0 0 $'a\n' >/dev/null
check "stream: a batch whose turn never comes stays raw" silent sdl oc 2 0 $'## H\n'
check "stream: every batch after it stays raw" silent sdl oc 3 0 $'## H\n'
check "stream: a raw last batch is silent" silent sdl oc 4 1 '## H'
check "stream: a raw last batch still removes the state" [ ! -e "$STATE/stream-oc" ]
sdl od 1 0 $'b\n' >/dev/null; sdl od 0 0 $'a\n' >/dev/null
check "stream: a late first batch does not end the raw state" grep -q '"off":true' "$STATE/stream-od"
printf 34 >"$STATE/cols-sw"
check_eq "stream: chat width file beats COLUMNS" "$(tldr 24)" "$(sdl w 0 0 $'**TL;DR:** x\n' sw)"
printf abc >"$STATE/cols-sg"
check_eq "stream: garbage width file falls back to COLUMNS" "$(tldr 34)" "$(sdl g 0 0 $'**TL;DR:** x\n' sg)"
printf '34 full' >"$STATE/cols-sf"
check "stream: no closing heavy line in fullscreen" not has "$(sdl f 0 1 $'**TL;DR:** x\n\ny' sf)" "$(bar 28)"
check "stream: a planted or open state dir is never used" guarded sdl gz 0 0 $'**TL;DR:** x\n'
check_eq "stream: state dir is private" drwx------ "$(ls -ld "$STATE" | cut -c1-10)"
# folio's state dir check, pulled from plugins/folio/hooks/register.tsx and run for real: same answer as rules-guard's 077 test
FOLIO_SH=$(perl -ne 'print $1 if /process\.run\(\[\x27sh\x27, \x27-c\x27, \x27([^\x27]+)\x27/' "$REPO/plugins/folio/hooks/register.tsx")
fcheck() { sh -c "$FOLIO_SH" sh "$1"; }
folio_dir() {
  local t="$TMP/f$((++n))" d; d="$t/claudzilla-rules-$(id -u)"; mkdir -p "$t/v"
  [ -n "$FOLIO_SH" ] && [ "$(fcheck "$t")" = "$d" ] || { echo "  fresh"; return 1; }
  rmdir "$d"; ln -s "$t/v" "$d"; [ -z "$(fcheck "$t")" ] || { echo "  symlink"; return 1; }
  rm "$d"; mkdir "$d"; chmod 777 "$d"; [ -z "$(fcheck "$t")" ] || { echo "  open"; return 1; }
  chmod 710 "$d"; [ -z "$(fcheck "$t")" ] || { echo "  group x"; return 1; }
  chmod 701 "$d"; [ -z "$(fcheck "$t")" ] || { echo "  other x"; return 1; }
  rmdir "$d"; touch "$d"; [ -z "$(fcheck "$t")" ] || { echo "  file"; return 1; }
  rm "$d"; mkdir "$d"; chmod 2700 "$d"
  # chmod drops setgid silently when the dir's group isn't ours; then this case tests nothing.
  case "$(ls -ld "$d")" in d???--S*) [ "$(fcheck "$t")" = "$d" ] || { echo "  setgid"; return 1; } ;; *) echo "  (setgid not settable here, skipped)" ;; esac
}
check "folio state dir: refuses symlink, open dir and file; takes a fresh or setgid private dir" folio_dir

# --- trace ---
TD="$CLAUDE_CONFIG_DIR/claudzilla-trace"
new_session; hook UserPromptSubmit prompt="login is broken" >/dev/null
check "trace: prompt with bug word logs guard.prompt with rule systematic-debugging" bash -c "grep '\"event\":\"guard.prompt\"' '$TD/$SID.rules-guard.jsonl' | grep -q 'debugTrigger'"
new_session; rp=$(repo); out=$(cd "$rp" && hook PreToolUse tool_name=Bash 'tool_input.command=git commit -m "update stuff"')
check "trace: denied commit logs guard.pretool deny" bash -c "grep '\"event\":\"guard.pretool\"' '$TD/$SID.rules-guard.jsonl' | grep -q '\"decision\":\"deny\"'"
printf x > "$rp/f"; git -C "$rp" add f
new_session; out=$(cd "$rp" && hook PreToolUse tool_name=Bash 'tool_input.command=git reset --hard')
check "trace: held reset logs guard.pretool ask" bash -c "grep '\"event\":\"guard.pretool\"' '$TD/$SID.rules-guard.jsonl' | grep '\"decision\":\"ask\"' | grep -q '\"discard\"'"
rm -rf "$TD"; out=$(echo nope | node "$RG"); code=$?
check "trace: bad JSON input logs guard.crash, stdout empty" bash -c "[ -z '$out' ] && [ $code -eq 0 ] && grep -q '\"event\":\"guard.crash\"' '$TD/nosession.rules-guard.jsonl' && grep -q '\"level\":\"error\"' '$TD/nosession.rules-guard.jsonl'"
new_session; a=$(hook UserPromptSubmit prompt="login is broken"); ac=$?
rm -rf "$TD"; : > "$TD"   # a file where the dir should be: unwritable
new_session; b=$(hook UserPromptSubmit prompt="login is broken"); bc=$?; rm -f "$TD"
check "rules-guard output unchanged with unwritable trace" [ "$a" = "$b" ]
check "rules-guard exit code unchanged with unwritable trace" [ "$ac" = "$bc" ]

# updater: origin one release ahead, auto-update off -> update.check + update.start in the trace
UC="$TMP/updcfg"; mkdir -p "$UC"; echo '{"rulesGuard":{"autoUpdate":false}}' > "$UC/claudzilla.json"
G="git -c user.name=t -c user.email=t@t"
git init -q -b main "$TMP/uorigin"; $G -C "$TMP/uorigin" commit -q --allow-empty -m one
git clone -q "$TMP/uorigin" "$TMP/uclone"; mkdir -p "$TMP/uclone/claude/hooks"
cp "$REPO"/claude/hooks/{claudzilla-update.sh,rules-guard.mjs,trace.mjs,trace.pl} "$TMP/uclone/claude/hooks/"
$G -C "$TMP/uorigin" commit -q --allow-empty -m two; git -C "$TMP/uorigin" tag v1.0.0; git -C "$TMP/uclone" fetch -q --tags
uout=$(CLAUDE_CONFIG_DIR="$UC" sh "$TMP/uclone/claude/hooks/claudzilla-update.sh")
UT="$UC/claudzilla-trace/nosession.update.jsonl"
check "trace: updater logs update.check and update.start" bash -c "grep -q '\"event\":\"update.check\"' '$UT' && grep -q '\"event\":\"update.start\"' '$UT'"
check "updater stdout still the notice" has "$uout" "update v1.0.0 available"
# updater fetch: an ssh remote must never prompt, so ssh gets BatchMode and GIT_ASKPASS is empty
git clone -q "$TMP/uorigin" "$TMP/uclone2"; mkdir -p "$TMP/uclone2/claude/hooks"
cp "$REPO"/claude/hooks/{claudzilla-update.sh,rules-guard.mjs,trace.mjs,trace.pl} "$TMP/uclone2/claude/hooks/"
printf '#!/bin/sh\nprintf "%%s askpass=[%%s]\\n" "$*" "${GIT_ASKPASS-unset}" >> "%s/ssh.rec"\nexit 1\n' "$TMP" > "$TMP/fakessh"; chmod +x "$TMP/fakessh"
git -C "$TMP/uclone2" remote set-url origin ssh://git@example.invalid/x/y.git; git -C "$TMP/uclone2" config core.sshCommand "$TMP/fakessh"
CLAUDE_CONFIG_DIR="$UC" sh "$TMP/uclone2/claude/hooks/claudzilla-update.sh" >/dev/null
wait_for "$TMP/ssh.rec"
check "updater fetch: ssh gets BatchMode, GIT_ASKPASS empty" bash -c "grep -q -- '-o BatchMode=yes' '$TMP/ssh.rec' && grep -q 'askpass=\[\]' '$TMP/ssh.rec'"
# GIT_SSH (plink) alone takes no ssh options, so the updater leaves it alone
git clone -q "$TMP/uorigin" "$TMP/uclone3"; mkdir -p "$TMP/uclone3/claude/hooks"
cp "$REPO"/claude/hooks/{claudzilla-update.sh,rules-guard.mjs,trace.mjs,trace.pl} "$TMP/uclone3/claude/hooks/"
sed 's/ssh.rec/plink.rec/' "$TMP/fakessh" > "$TMP/fakeplink"; chmod +x "$TMP/fakeplink"
git -C "$TMP/uclone3" remote set-url origin ssh://git@example.invalid/x/y.git
GIT_SSH="$TMP/fakeplink" CLAUDE_CONFIG_DIR="$UC" sh "$TMP/uclone3/claude/hooks/claudzilla-update.sh" >/dev/null
wait_for "$TMP/plink.rec"
check "updater fetch: GIT_SSH used as is, no BatchMode" bash -c "[ -s '$TMP/plink.rec' ] && ! grep -q BatchMode '$TMP/plink.rec'"
# core.sshCommand beats GIT_SSH in git, so it still gets BatchMode; a plink one gets none
git clone -q "$TMP/uorigin" "$TMP/uclone4"; mkdir -p "$TMP/uclone4/claude/hooks"
cp "$REPO"/claude/hooks/{claudzilla-update.sh,rules-guard.mjs,trace.mjs,trace.pl} "$TMP/uclone4/claude/hooks/"
sed 's/ssh.rec/ssh4.rec/' "$TMP/fakessh" > "$TMP/fakessh4"; chmod +x "$TMP/fakessh4"
git -C "$TMP/uclone4" remote set-url origin ssh://git@example.invalid/x/y.git; git -C "$TMP/uclone4" config core.sshCommand "$TMP/fakessh4"
GIT_SSH="$TMP/fakeplink" CLAUDE_CONFIG_DIR="$UC" sh "$TMP/uclone4/claude/hooks/claudzilla-update.sh" >/dev/null
wait_for "$TMP/ssh4.rec"
check "updater fetch: core.sshCommand beats GIT_SSH, gets BatchMode" bash -c "grep -q -- '-o BatchMode=yes' '$TMP/ssh4.rec'"
git clone -q "$TMP/uorigin" "$TMP/uclone5"; mkdir -p "$TMP/uclone5/claude/hooks"
cp "$REPO"/claude/hooks/{claudzilla-update.sh,rules-guard.mjs,trace.mjs,trace.pl} "$TMP/uclone5/claude/hooks/"
sed 's/ssh.rec/plink5.rec/' "$TMP/fakessh" > "$TMP/fakeplink5"; chmod +x "$TMP/fakeplink5"
git -C "$TMP/uclone5" remote set-url origin ssh://git@example.invalid/x/y.git; git -C "$TMP/uclone5" config core.sshCommand "$TMP/fakeplink5"
CLAUDE_CONFIG_DIR="$UC" sh "$TMP/uclone5/claude/hooks/claudzilla-update.sh" >/dev/null
wait_for "$TMP/plink5.rec"
check "updater fetch: plink core.sshCommand, no BatchMode" bash -c "[ -s '$TMP/plink5.rec' ] && ! grep -q BatchMode '$TMP/plink5.rec'"
# updater origin: only the repo's old address is rewritten; a fresh FETCH_HEAD keeps the run off the network
git clone -q "$TMP/uorigin" "$TMP/uclone6"; mkdir -p "$TMP/uclone6/claude/hooks"
cp "$REPO"/claude/hooks/{claudzilla-update.sh,rules-guard.mjs,trace.mjs,trace.pl} "$TMP/uclone6/claude/hooks/"
moved() { git -C "$TMP/uclone6" remote set-url origin "$1"; touch "$TMP/uclone6/.git/FETCH_HEAD"
  CLAUDE_CONFIG_DIR="$UC" sh "$TMP/uclone6/claude/hooks/claudzilla-update.sh" 2>&1; git -C "$TMP/uclone6" config remote.origin.url; }
check_eq "updater origin: old https address moves" https://github.com/zillanest/claudzilla "$(moved https://github.com/HT0710/claudzilla)"
check_eq "updater origin: old ssh address stays ssh" git@github.com:zillanest/claudzilla.git "$(moved git@github.com:HT0710/claudzilla.git)"
check_eq "updater origin: a fork is left alone" https://github.com/someone/claudzilla "$(moved https://github.com/someone/claudzilla)"
check_eq "updater origin: a mirror path that names the old address is left alone" /srv/github.com/HT0710/claudzilla "$(moved /srv/github.com/HT0710/claudzilla)"
check_eq "updater origin: another repo of the old owner is left alone" https://github.com/HT0710/claudzilla-x "$(moved https://github.com/HT0710/claudzilla-x)"
# margin's Git tab auto-fetch follows the same ssh order, run as the plugin runs it
qf=$(sed -n "s/^const QUIET_FETCH = '\(.*\)'$/\1/p" "$REPO/plugins/margin/hooks/tab-git.tsx")
git clone -q "$TMP/uorigin" "$TMP/mclone"; git -C "$TMP/mclone" remote set-url origin ssh://git@example.invalid/x/y.git
sed 's/ssh.rec/m.rec/' "$TMP/fakessh" > "$TMP/mssh"; sed 's/ssh.rec/m.rec/' "$TMP/fakessh" > "$TMP/mplink"; chmod +x "$TMP/mssh" "$TMP/mplink"
mfetch() { : > "$TMP/m.rec"; (cd "$TMP/mclone" && env "$@" sh -c "$qf" >/dev/null 2>&1); }
git -C "$TMP/mclone" config core.sshCommand "$TMP/mssh"; mfetch GIT_SSH="$TMP/mplink"
check "margin fetch: core.sshCommand beats GIT_SSH, gets BatchMode" grep -q -- '-o BatchMode=yes' "$TMP/m.rec"
git -C "$TMP/mclone" config core.sshCommand "$TMP/mplink"; mfetch
check "margin fetch: plink core.sshCommand, no BatchMode" bash -c "[ -s '$TMP/m.rec' ] && ! grep -q BatchMode '$TMP/m.rec'"
git -C "$TMP/mclone" config --unset core.sshCommand; mfetch GIT_SSH="$TMP/mplink"
check "margin fetch: GIT_SSH used as is, no BatchMode" bash -c "[ -s '$TMP/m.rec' ] && ! grep -q BatchMode '$TMP/m.rec'"

# preview: autoUpdate "preview" follows the newest release branch, only on clones it manages
PO="$TMP/porigin"; PC="$TMP/pcfg"; mkdir -p "$PC"; echo '{"rulesGuard":{"autoUpdate":"preview"}}' > "$PC/claudzilla.json"
HK=claude/hooks/claudzilla-update.sh
mkclone() { d=$1 o=$2; shift 2; git clone -q "$@" "$o" "$d"; mkdir -p "$d/claude/hooks"
  cp "$REPO"/claude/hooks/{claudzilla-update.sh,rules-guard.mjs,trace.mjs,trace.pl} "$d/claude/hooks/"; printf 'exit 0\n' > "$d/install.sh"; }
# the hook's background job outlives it, and a skipped job writes no result file: wait on the process
prun() { touch -t 200001010000 "$1/.git/FETCH_HEAD"; CLAUDE_CONFIG_DIR="$PC" sh "$1/$HK"
  for _ in $(seq 1 120); do pgrep -f "$1/$HK" >/dev/null || return 0; sleep 0.25; done; }
obr() { $G -C "$PO" switch -q -c "$1" "$2"; $G -C "$PO" commit -q --allow-empty -m "$1"; $G -C "$PO" switch -q main; }
git init -q -b main "$PO"; echo 1 > "$PO/e.txt"; git -C "$PO" add e.txt; $G -C "$PO" commit -q -m one
$G -C "$PO" commit -q --allow-empty -m two; git -C "$PO" tag v1.0.0; obr release/1.9 main
mkclone "$TMP/pc1" "$PO"; prun "$TMP/pc1"
check "preview: moves main to newest release branch" bash -c "[ \"\$(git -C '$TMP/pc1' branch --show-current)\" = release/1.9 ] && [ -f '$TMP/pc1/.git/claudzilla-update.preview' ]"
obr release/1.10 release/1.9; git -C "$PO" branch release/hotfix main; prun "$TMP/pc1"
check "preview: picks newest release by version" bash -c "[ \"\$(git -C '$TMP/pc1' branch --show-current)\" = release/1.10 ]"
obr release/1.11 release/1.10; prun "$TMP/pc1"
check "preview: moves on to a newer release branch" bash -c "[ \"\$(git -C '$TMP/pc1' branch --show-current)\" = release/1.11 ]"
mkclone "$TMP/pc2" "file://$PO" --depth 1; prun "$TMP/pc2"
check "preview: depth 1 clone moves to release branch" bash -c "[ \"\$(git -C '$TMP/pc2' branch --show-current)\" = release/1.11 ] && [ \"\$(git -C '$TMP/pc2' rev-parse --abbrev-ref @{u})\" = origin/release/1.11 ]"
check "preview: release notice names the branch" grep -q 'updated to release/1[.]11 [(][0-9a-f][0-9a-f]*[)]' "$TMP/pc1/.git/claudzilla-update.events"
mkclone "$TMP/pc3" "$PO"; echo edit > "$TMP/pc3/e.txt"; prun "$TMP/pc3"
check "preview: edits ride along the switch" bash -c "[ \"\$(git -C '$TMP/pc3' branch --show-current)\" = release/1.11 ] && [ \"\$(cat '$TMP/pc3/e.txt')\" = edit ] && grep -q 'your edits kept' '$TMP/pc3/.git/claudzilla-update.events'"
mkclone "$TMP/pc4" "$PO"; git -C "$TMP/pc4" switch -q release/1.9; prun "$TMP/pc4"
check "preview: unmarked release clone stays" bash -c "[ \"\$(git -C '$TMP/pc4' branch --show-current)\" = release/1.9 ] && [ ! -e '$TMP/pc4/.git/claudzilla-update.preview' ]"
mkclone "$TMP/pc5" "$PO"; $G -C "$TMP/pc5" commit -q --allow-empty -m local; pout=$(prun "$TMP/pc5")
check "preview: local commits block the switch" bash -c "[ \"\$(git -C '$TMP/pc5' branch --show-current)\" = main ] && printf '%s' '$pout' | grep -q 'skipped (local commits)'"
check "preview: blocked move names switch and marker" bash -c "printf '%s' '$pout' | grep -q 'switch release/' && printf '%s' '$pout' | grep -q 'claudzilla-update.preview'"
mkclone "$TMP/pc6" "$PO"; printf 'exit 1\n' > "$TMP/pc6/install.sh"; prun "$TMP/pc6"
check "preview: failed install keeps marker" bash -c "grep -q failed '$TMP/pc6/.git/claudzilla-update.result' && [ -f '$TMP/pc6/.git/claudzilla-update.preview' ] && [ \"\$(git -C '$TMP/pc6' branch --show-current)\" = release/1.11 ]"
P0="$TMP/porigin0"; git init -q -b main "$P0"; $G -C "$P0" commit -q --allow-empty -m one
mkclone "$TMP/pbehind" "$P0"; $G -C "$P0" commit -q --allow-empty -m two; git -C "$P0" tag v1.0.0; prun "$TMP/pbehind"
check "preview: no release branch falls back to newest tag" bash -c "[ \"\$(git -C '$TMP/pbehind' rev-parse HEAD)\" = \"\$(git -C '$TMP/pbehind' rev-parse 'v1.0.0^{commit}')\" ] && [ ! -e '$TMP/pbehind/.git/claudzilla-update.preview' ]"
$G -C "$P0" commit -q --allow-empty -m three; mkclone "$TMP/pahead" "$P0"; h0=$(git -C "$TMP/pahead" rev-parse HEAD); prun "$TMP/pahead"
check "preview: main ahead of tag stays" bash -c "[ \"\$(git -C '$TMP/pahead' rev-parse HEAD)\" = $h0 ] && [ \"\$(git -C '$TMP/pahead' branch --show-current)\" = main ]"
# a switch the job cannot make leaves the clone on main: the retry hint must re-mark it
$G -C "$PO" switch -q -c release/1.12 release/1.11; echo x > "$PO/x.txt"; git -C "$PO" add x.txt; $G -C "$PO" commit -q -m x; git -C "$PO" switch -q main
mkclone "$TMP/pc7" "$PO"; echo mine > "$TMP/pc7/x.txt"; prun "$TMP/pc7"; pout=$(prun "$TMP/pc7")
check "preview: manual command keeps marker" bash -c "printf '%s' '$pout' | grep -q 'touch [^ ]*claudzilla-update.preview && git -C'"

# the maintainer rebases the release branch onto main after a patch: old commits vanish from origin
PR="$TMP/porigin5"; git init -q -b main "$PR"; echo 1 > "$PR/e.txt"; git -C "$PR" add e.txt; $G -C "$PR" commit -q -m one; git -C "$PR" tag v1.0.0
$G -C "$PR" switch -q -c release/1.2; echo r > "$PR/r.txt"; git -C "$PR" add r.txt; $G -C "$PR" commit -q -m rel; $G -C "$PR" switch -q main
mkclone "$TMP/prb1" "$PR"; prun "$TMP/prb1"; mkclone "$TMP/prb2" "$PR"; prun "$TMP/prb2"
$G -C "$PR" commit -q --allow-empty -m patch; $G -C "$PR" switch -q release/1.2; $G -C "$PR" rebase -q main; $G -C "$PR" switch -q main
echo mine > "$TMP/prb1/e.txt"; echo own > "$TMP/prb2/own.txt"; git -C "$TMP/prb2" add own.txt; $G -C "$TMP/prb2" commit -q -m own
prun "$TMP/prb1"; prun "$TMP/prb2"; pout=$(prun "$TMP/prb2")
check "preview: rebased release branch moves to new tip" bash -c "[ \"\$(git -C '$TMP/prb1' rev-parse HEAD)\" = \"\$(git -C '$PR' rev-parse release/1.2)\" ] && [ -f '$TMP/prb1/.git/claudzilla-update.preview' ] && [ \"\$(cat '$TMP/prb1/e.txt')\" = mine ]"
check "preview: unique local commit on release clone still blocks" bash -c "printf '%s' '$pout' | grep -q 'skipped (local commits)' && [ \"\$(git -C '$TMP/prb2' log -1 --format=%s)\" = own ]"

# return: leaving preview. true goes back to main's newest tag in the job, false only notices
pcfg() { echo "{\"rulesGuard\":{\"autoUpdate\":$1}}" > "$PC/claudzilla.json"; }
rset() { mkclone "$TMP/$1" "$PO"; git -C "$TMP/$1" switch -q release/1.9; touch "$TMP/$1/.git/claudzilla-update.preview"; }
pcfg true; rset rclone; prun "$TMP/rclone"
check "return: true moves release clone to main tag" bash -c "[ \"\$(git -C '$TMP/rclone' branch --show-current)\" = main ] && [ \"\$(git -C '$TMP/rclone' rev-parse HEAD)\" = \"\$(git -C '$TMP/rclone' rev-parse 'v1.0.0^{commit}')\" ] && [ ! -e '$TMP/rclone/.git/claudzilla-update.preview' ]"
pcfg false; rset rfalse; pout=$(prun "$TMP/rfalse")
check "return: false only notices" bash -c "printf '%s' '$pout' | grep -qF 'git switch main && git merge --ff-only v1.0.0' && [ \"\$(git -C '$TMP/rfalse' branch --show-current)\" = release/1.9 ] && [ -f '$TMP/rfalse/.git/claudzilla-update.preview' ]"
pcfg true; rset rlocal; $G -C "$TMP/rlocal" commit -q --allow-empty -m local; pout=$(prun "$TMP/rlocal")
check "return: blocked switch keeps marker" bash -c "printf '%s' '$pout' | grep -q skipped && [ \"\$(git -C '$TMP/rlocal' branch --show-current)\" = release/1.9 ] && [ -f '$TMP/rlocal/.git/claudzilla-update.preview' ]"
git clone -q "$PO" "$TMP/porigin3"; git -C "$TMP/porigin3" branch release/1.9 origin/release/1.9; mkclone "$TMP/rbehind" "$TMP/porigin3"; git -C "$TMP/rbehind" switch -q release/1.9; touch "$TMP/rbehind/.git/claudzilla-update.preview"
$G -C "$TMP/porigin3" commit -q --allow-empty -m three; git -C "$TMP/porigin3" tag v1.1.0; prun "$TMP/rbehind"
check "return: local main behind newer tag" bash -c "[ \"\$(git -C '$TMP/rbehind' branch --show-current)\" = main ] && [ \"\$(git -C '$TMP/rbehind' rev-parse HEAD)\" = \"\$(git -C '$TMP/rbehind' rev-parse 'v1.1.0^{commit}')\" ]"
pcfg '"preview"'; mkclone "$TMP/rstale" "$PO"; prun "$TMP/rstale"
b0=$(git -C "$TMP/rstale" branch --show-current)
pcfg true; prun "$TMP/rstale"
mkclone "$TMP/pfeed" "$PO"; git -C "$TMP/pfeed" switch -q "$b0"; $G -C "$TMP/pfeed" commit -q --allow-empty -m r13; git -C "$TMP/pfeed" push -q origin "$b0"
pcfg '"preview"'; prun "$TMP/rstale"
check "stale local release branch reaches origin tip" bash -c "[ \"\$(git -C '$TMP/rstale' branch --show-current)\" = '$b0' ] && [ \"\$(git -C '$TMP/rstale' rev-parse HEAD)\" = \"\$(git -C '$TMP/rstale' rev-parse 'origin/$b0')\" ] && [ \"\$(git -C '$TMP/rstale' rev-parse HEAD)\" = \"\$(git -C '$TMP/pfeed' rev-parse HEAD)\" ]"
pcfg true; rset rdiv; $G -C "$TMP/rdiv" switch -q main; git -C "$TMP/rdiv" reset -q --hard HEAD~1; $G -C "$TMP/rdiv" commit -q --allow-empty -m div; git -C "$TMP/rdiv" switch -q release/1.9; prun "$TMP/rdiv"
check "return: failed merge stays on release branch" bash -c "[ \"\$(git -C '$TMP/rdiv' branch --show-current)\" = release/1.9 ] && [ -f '$TMP/rdiv/.git/claudzilla-update.preview' ] && grep -q failed '$TMP/rdiv/.git/claudzilla-update.result'"
PN="$TMP/porigin4"; git init -q -b main "$PN"; $G -C "$PN" commit -q --allow-empty -m one; $G -C "$PN" switch -q -c release/1.9; $G -C "$PN" commit -q --allow-empty -m r; $G -C "$PN" switch -q main
mkclone "$TMP/rnotag" "$PN"; git -C "$TMP/rnotag" switch -q release/1.9; touch "$TMP/rnotag/.git/claudzilla-update.preview"; prun "$TMP/rnotag"
check "return: no tag on main keeps release clone" bash -c "[ \"\$(git -C '$TMP/rnotag' branch --show-current)\" = release/1.9 ] && [ -f '$TMP/rnotag/.git/claudzilla-update.preview' ] && [ ! -e '$TMP/rnotag/.git/claudzilla-update.result' ]"

# --- release sync: opt-in; a PR merge reminds to rebase the open release branch onto main ---
W=$(repo); cd "$W"; new_session; hook UserPromptSubmit prompt=merge >/dev/null
git branch release/1.9; git branch release/1.10
check "release sync: off by default" silent sh_ 'gh pr merge 5 --rebase'
mcfg '{"rulesGuard":{"rules":{"releaseSync":"remind"}}}'
out=$(sh_ 'gh pr merge 5 --repo o/r --rebase')
check "release sync: merge reminds" reminded "$out"
check "release sync: names the newest release branch" has "$out" "release/1.10"
lacks() { ! grep -qF -- "$2" <<<"$1"; }
check "release sync: cites no local file" lacks "$out" "how-i-work"
check "release sync: other gh pr commands quiet" silent sh_ 'gh pr view 5'
check "release sync: words in a comment body quiet" silent sh_ 'gh issue comment 5 -b "pr merge done"'
git branch -D -q release/1.9 release/1.10
check "release sync: no release branch, no reminder" silent sh_ 'gh pr merge 5 --rebase'
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- mergeChecks: a PR merge waits until every check passed or was skipped ---
W=$(repo); cd "$W"; new_session; hook UserPromptSubmit prompt=merge >/dev/null
ghc() { GH_CHECKS=$1 sh_ "${2:-gh pr merge 5 --rebase}"; }
ck() { printf '[{"name":"linux","bucket":"pass"},{"name":"macos","bucket":"%s"}]' "$1"; }
check "merge checks: pass and skipping are quiet" silent ghc "$(ck skipping)"
for b in cancel fail pending; do
  out=$(ghc "$(ck $b)"); check "merge checks: $b is denied" denied "$out"
  check "merge checks: $b names the check" has "$out" "macos ($b)"
done
check "merge checks: a green check is not named" lacks "$out" "linux ("
check "merge checks: --auto may wait on a pending check" silent ghc "$(ck pending)" 'gh pr merge 5 --auto'
check "merge checks: --auto is denied on a cancelled one" denied "$(ghc "$(ck cancel)" 'gh pr merge 5 --auto')"
check "merge checks: --disable-auto merges nothing" silent ghc "$(ck fail)" 'gh pr merge 5 --disable-auto'
check "merge checks: watching in the same line is still denied" denied "$(ghc "$(ck pending)" 'gh pr checks 5 --watch && gh pr merge 5')"
check "merge checks: other gh pr commands are quiet" silent ghc "$(ck fail)" 'gh pr view 5'
: > "$TMP/gh.log"; ghc "$(ck pass)" 'gh pr merge -t "a b" --match-head-commit abc 5 --repo o/r -sd' >/dev/null
check_eq "merge checks: asks about that PR in that repo" 'pr checks 5 --repo o/r --json name,bucket' "$(cat "$TMP/gh.log")"
: > "$TMP/gh.log"; ghc "$(ck pass)" 'gh pr merge --squash' >/dev/null
check_eq "merge checks: no number asks about this branch" 'pr checks --json name,bucket' "$(cat "$TMP/gh.log")"
out=$(GH_RC=1 ghc ''); check "merge checks: no answer reminds, not denies" reminded "$out"
check "merge checks: a red answer with a failing exit code is denied" denied "$(GH_RC=1 ghc "$(ck fail)")"
# All green here: the hold is about which PR or commit those checks belong to.
mcfg '{"rulesGuard":{"rules":{"pushVerify":"off"}}}'
for c in 'gh pr merge 5 -sdR o/r' 'GH_REPO=o/r gh pr merge 5' 'export GH_HOST=h; gh pr merge 5' 'echo 5 | xargs gh pr merge' \
  'gh pr merge $PR' 'gh pr merge $(cat n)' 'gh pr merge 5 -R $R' 'git push && gh pr merge 5' 'gh repo create r --public --push && gh pr merge 5' 'git switch x && gh pr merge -s' 'gh pr checkout 7 && gh pr merge -s'; do
  out=$(ghc "$(ck pass)" "$c"); check "merge checks: unclear target is denied: $c" denied "$out"
  check "merge checks: asks for the plain command: $c" has "$out" "as its own command"
done
for c in 'git switch x && gh pr merge 5' 'git fetch && gh pr merge 5 --match-head-commit $(git rev-parse x)' 'gh pr merge 5 && git push' 'ls | xargs echo; gh pr merge 5'; do
  check "merge checks: clear target is quiet: $c" silent ghc "$(ck pass)" "$c"
done
for c in 'cd $REPO && gh pr merge 5' 'cd "$(cat d)" && gh pr merge 5' 'cd `cat d` && gh pr merge 5' 'cd - && gh pr merge 5' \
  '(cd $REPO && gh pr merge 5)' 'pushd $REPO && gh pr merge 5' 'pushd . && popd && gh pr merge 5' 'cd $REPO && cd sub && gh pr merge 5' 'cd -P "$REPO" && gh pr merge 5' 'cd su* && gh pr merge 5' 'cd nope && gh pr merge 5'; do
  check "merge checks: unreadable cd is denied: $c" denied "$(ghc "$(ck pass)" "$c")"
done
mkdir -p sub
for c in 'cd sub && gh pr merge 5' '(cd sub && gh pr merge 5)' 'pushd sub && gh pr merge 5' "cd \$REPO && cd $W && gh pr merge 5" \
  '(cd $REPO && make) && gh pr merge 5' '(cd nope; ls); gh pr merge 5' '(popd); gh pr merge 5'; do
  check "merge checks: readable cd is quiet: $c" silent ghc "$(ck pass)" "$c"
done
for c in 'rtk gh pr merge 5' 'rtk -v gh pr merge 5' 'rtk proxy gh pr merge 5' 'sudo rtk gh pr merge 5' \
  'gh api -X PUT repos/o/r/pulls/5/merge' 'gh api repos/o/r/pulls/5/merge --method=PUT -f merge_method=rebase' \
  "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'" \
  "gh api graphql -f query=\$'\\nmutation {\\nmergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'"; do
  check "merge checks: a reworded merge is denied: $c" denied "$(ghc "$(ck fail)" "$c")"
done
check "merge checks: a push through rtk counts" has "$(ghc "$(ck pass)" 'rtk git push && gh pr merge 5')" "can't tell"
: > "$TMP/gh.log"; ghc "$(ck pass)" 'gh api -XPUT /repos/o/r/pulls/5/merge' >/dev/null
check_eq "merge checks: the API path asks about that PR" 'pr checks 5 -R o/r --json name,bucket' "$(cat "$TMP/gh.log")"
: > "$TMP/gh.log"; ghc "$(ck pass)" 'gh api -X PUT repos/{owner}/{repo}/pulls/5/merge' >/dev/null
check_eq "merge checks: API placeholders mean this repo" 'pr checks 5 --json name,bucket' "$(cat "$TMP/gh.log")"
check "merge checks: an API merge after a push is unclear" has "$(ghc "$(ck pass)" 'git push && gh api -X PUT repos/o/r/pulls/5/merge')" "can't tell"
for c in 'gh api repos/o/r/pulls/5/merge' "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: \"x\"}) { clientMutationId } }'" 'rtk gain' 'rtk' 'rtk read gh pr merge 5' \
  "gh api graphql -f query='query { search(query: \"mergePullRequest\", type: ISSUE, first: 1) { issueCount } }'"; do
  check "merge checks: not a merge: $c" silent ghc "$(ck fail)" "$c"
done
mm() { GH_CHECKS=$1 hook PreToolUse tool_name=mcp__github__merge_pull_request "${@:2}"; }
: > "$TMP/gh.log"; check "merge checks: MCP merge with a failed check is denied" denied "$(mm "$(ck fail)" tool_input.owner=o tool_input.repo=r tool_input.pullNumber=5)"
check_eq "merge checks: MCP merge asks about that PR" 'pr checks 5 -R o/r --json name,bucket' "$(cat "$TMP/gh.log")"
check "merge checks: MCP pull_number counts too" denied "$(mm "$(ck fail)" tool_input.owner=o tool_input.repo=r tool_input.pull_number=5)"
check "merge checks: MCP green merge is quiet" silent mm "$(ck pass)" tool_input.owner=o tool_input.repo=r tool_input.pullNumber=5
check "merge checks: MCP merge with no number is unclear" has "$(mm "$(ck pass)" tool_input.owner=o tool_input.repo=r)" "can't tell"
check "merge checks: settings send the MCP merge tool to the guard" grep -q '"mcp__\.\*__(create|update|merge)_pull_request"' "$REPO/settings.base.json"
mcfg '{"rulesGuard":{"rules":{"mergeChecks":"remind"}}}'
out=$(ghc "$(ck fail)"); check "merge checks: remind level reminds" reminded "$out"
check "merge checks: remind level does not say held" lacks "$out" "held"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"
check "merge checks: an empty list reminds" reminded "$(ghc '[]')"
check "merge checks: --help is quiet" silent ghc "$(ck fail)" 'gh pr merge --help'
check "merge checks: --auto=true counts as --auto" silent ghc "$(ck pending)" 'gh pr merge 5 --auto=true'
mcfg '{"rulesGuard":{"rules":{"mergeChecks":"off","pushVerify":"off"}}}'
: > "$TMP/gh.log"; check "merge checks: off is quiet" silent ghc "$(ck fail)"
check_eq "merge checks: off asks GitHub nothing" '' "$(cat "$TMP/gh.log")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- quoteGlob: zsh stops on an unquoted glob in a grep flag ---
W=$(repo); cd "$W"; new_session; hook UserPromptSubmit prompt=grep >/dev/null
zs() { SHELL=/bin/zsh CLAUDE_CODE_SHELL= sh_ "$1"; }
check "quoteGlob: zsh --include=* denied" denied "$(zs 'grep -rn x --include=*.ts .')"
check "quoteGlob: zsh --exclude-dir=* denied" denied "$(zs 'grep -rn x --exclude-dir=node_* .')"
check "quoteGlob: reason escapes the glob" has "$(zs 'grep -rn x --include=*.js .')" '--include=\\*.js'
# grep never expands braces, so quoting *.{ts,js} would match no file.
check "quoteGlob: reason keeps braces unquoted" has "$(zs 'grep -rn x --include=*.{ts,js} .')" '--include=\\*.{ts,js}'
check "quoteGlob: single quotes allowed" silent zs "grep -rn x --include='*.ts' ."
check "quoteGlob: escaped allowed" silent zs 'grep -rn x --include=\*.ts .'
check "quoteGlob: double quotes allowed" silent zs 'grep -rn x --include="*.ts" .'
check "quoteGlob: heredoc body allowed" silent zs $'cat <<EOF\ngrep --include=*.ts\nEOF'
check "quoteGlob: quoted string allowed" silent zs 'echo "--include=*.ts"'
bs() { SHELL=/bin/bash CLAUDE_CODE_SHELL= sh_ "$1"; }
check "quoteGlob: bash passes the glob" silent bs 'grep -rn x --include=*.ts .'
mcfg '{"rulesGuard":{"rules":{"quoteGlob":"off"}}}'
check "quoteGlob: off allows" silent zs 'grep -rn x --include=*.ts .'
mcfg '{"rulesGuard":{"rules":{"quoteGlob":"remind"}}}'
check "quoteGlob: remind reminds" reminded "$(zs 'grep -rn x --include=*.ts .')"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- bursar estimate: capture and flags ---
rep() { printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__margin__intent","input":%s}]}}\n' "$1"; }
tool() { printf '%s\n' '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{}}]}}'; }
R='"wants":"w","take":{"stance":"fine","label":"ok","why":"y"},"steps":[]'
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
BT="$TMP/bt.jsonl"; rep "{$R}" > "$BT"
new_session; out=$(hook UserPromptSubmit prompt=q "transcript_path=$BT")
check "bursar: reminder asks for an estimate" has "$out" 'estimate {usd, min}'
bturn() { hook UserPromptSubmit prompt=q "transcript_path=$BT" > /dev/null; cat >> "$BT"; hook Stop last_assistant_message=hi "transcript_path=$BT" > /dev/null; }
new_session; rep "{$R}" > "$BT"; bturn < <(rep "{$R}")
check "bursar: report without estimate flagged" has "$(state .flags)" "side panel report without an estimate"
new_session; rep "{$R}" > "$BT"; bturn < <(rep '{"now":1}')
check "bursar: ping alone not flagged" lacks "$(state .flags)" "without an estimate"
new_session; rep "{$R}" > "$BT"; bturn < <(rep "{$R,\"estimate\":{\"usd\":0,\"min\":12}}")
check "bursar: zero estimate flagged" has "$(state .flags)" "side panel report without an estimate"
big() { rep "{$R,\"estimate\":{\"usd\":$1,\"min\":12}}"; }
new_session; rep "{$R}" > "$BT"; bturn < <(big 1); bturn < <(big 6; tool)
check "bursar: ask flag" has "$(state .flags)" "started a ~\$6.00 job above the ask level without asking"
out=$(hook UserPromptSubmit 'prompt=<task-notification>done</task-notification>' "transcript_path=$BT")
check_eq "bursar: machine prompt keeps turn" 6 "$(state .turn.first.usd)"
hook Stop last_assistant_message=done "transcript_path=$BT" > /dev/null
check_eq "bursar: continuation Stop does not re-flag" 0 "$(state .flags.length)"
check_eq "bursar: continuation keeps first estimate" 6 "$(state .turn.first.usd)"
check_eq "bursar: machine prompt keeps levels" 5 "$(state .levels.ask)"
new_session; rep "{$R}" > "$BT"; bturn < <(big 1); bturn < <(rep "{$R,\"now\":1,\"estimate\":{\"usd\":6,\"min\":12}}"; tool)
check "bursar: report carrying now still counts" has "$(state .flags)" "without asking"
new_session; rep "{$R}" > "$BT"; bturn < <(big 1); bturn < <(big 6)
check "bursar: no tool after report, no ask flag" lacks "$(state .flags)" "without asking"
new_session; rep "{$R}" > "$BT"; bturn < <(big 5); bturn < <(big 6; tool)
check "bursar: covered by earlier estimate, no ask flag" lacks "$(state .flags)" "without asking"
# bprice <prompt> <reply>: one $6 turn with a tool call after its report
bprice() { new_session; rep "{$R}" > "$BT"; hook UserPromptSubmit "prompt=$1" "transcript_path=$BT" > /dev/null; { big 6; tool; } >> "$BT"; hook Stop "last_assistant_message=$2" "transcript_path=$BT" > /dev/null; }
bprice q $'## Decision — go on\n\nThe build costs about $6.'
check "bursar: turn that ended in a priced Decision, no ask flag" lacks "$(state .flags)" "without asking"
bprice q $'## Decision — go on\n\n```sh\n# build it\nmake\n```\n\nThe build costs about $6.'
check "bursar: a code example in the priced Decision, no ask flag" lacks "$(state .flags)" "without asking"
bprice q 'Done, it cost $6.'
check "bursar: a price with no Decision is still flagged" has "$(state .flags)" "without asking"
bprice q $'Done, it cost $6.\n\n### Decision — file name\n\nPick a name.\n\n*bursar: $6 spent.*'
check "bursar: a price outside the Decision is still flagged" has "$(state .flags)" "without asking"
bprice q $'## Decision — go on\n\nThe build costs about $6.'
hook UserPromptSubmit 'prompt=<task-notification>done</task-notification>' "transcript_path=$BT" > /dev/null
hook Stop last_assistant_message=noted "transcript_path=$BT" > /dev/null
check "bursar: a priced Decision still counts after an agent-started reply" lacks "$(state .flags)" "without asking"
bprice 'fix the $2 coupon bug' hi
check "bursar: an estimate past twice the price in the prompt is flagged" has "$(state .flags)" "without asking"
bprice 'run the 32 runs (≈$19, ~25 min)' hi
check "bursar: price in the prompt, no ask flag" lacks "$(state .flags)" "without asking"
bprice 'fix `echo $1`' hi
check "bursar: a shell variable in the prompt is no price" has "$(state .flags)" "without asking"
bprice $'# Handoff from x\n\nThe review cost $19.\n\n## User\'s ask\n\nBuild it.' hi
check "bursar: a price in a handoff note outside the ask is no go-ahead" has "$(state .flags)" "without asking"
bprice $'# Handoff from x\n\n## User\'s ask\n\nBuild it. Agreed: about $6.' hi
check "bursar: a price in a handoff ask, no ask flag" lacks "$(state .flags)" "without asking"
printf '{"experimental":{"bursar":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session; T="$TMP/bo.jsonl"; rep "{$R}" > "$T"
hook UserPromptSubmit prompt=q "transcript_path=$T" > /dev/null
printf '%s\n' '{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}' >> "$T"
hook Stop last_assistant_message=hi "transcript_path=$T" > /dev/null
hook UserPromptSubmit 'prompt=<task-notification>done</task-notification>' "transcript_path=$T" > /dev/null
hook Stop last_assistant_message=done "transcript_path=$T" > /dev/null
check_eq "bursar off: machine prompt carries no flags" 0 "$(state .flags.length)"
check "bursar off: no estimate in reminder" lacks "$(hook UserPromptSubmit prompt=q "transcript_path=$T")" 'estimate {usd, min}'
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- bursar estimate: close, feedback line, log ---
ELOG="$CLAUDE_CONFIG_DIR/claudzilla-estimate.jsonl"
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
# closeout <first usd> <first min> <spent input tokens> <minutes taken> [model]: seed a finished turn, send the next human prompt
closeout() {
  local X="$TMP/cl.jsonl"
  [ -n "${KEEP:-}" ] || rm -f "$ELOG"; new_session; rep "{$R}" > "$X"
  hook UserPromptSubmit prompt=q "transcript_path=$X" > /dev/null
  printf '{"type":"assistant","timestamp":"%s","message":{"id":"m1","model":"%s","stop_reason":"end_turn","usage":{"input_tokens":%s}}}\n' "$(node -e 'console.log(new Date(Date.now() - 1200000).toISOString())')" "${5:-claude-opus-5-5}" "$3" >> "$X"
  node -e "
const f='$STATE/$SID.json', s=JSON.parse(require('fs').readFileSync(f)), now=Date.now();
s.turn={...s.turn, ms: now-31*60000, stopMs: now-31*60000+$4*60000, first:{usd:$1,min:$2}, last:{usd:$1,min:$2}};
require('fs').writeFileSync(f, JSON.stringify(s));"
  OUT=$(hook UserPromptSubmit prompt=q2 "transcript_path=${6-$X}")
}
closeout 2.5 12 1525000 31; out=$OUT
check "close: off-estimate line" has "$out" 'Previous estimate off: said ~$2.50, ~12 min; spent $6.10, 31 min (2.4x, 2.6x).'
check "close: row has session" has "$(head -1 "$ELOG")" "\"session\":\"$SID\""
check "close: row has first" has "$(head -1 "$ELOG")" '"first":{"usd":2.5,"min":12}'
printf '{"map":{"12":{"min":3.1,"notice":true}}}' > "$CLAUDE_CONFIG_DIR/claudzilla-estimate-map.json"
closeout 2.5 12 1525000 31; out=$OUT
check "close: mapped off-estimate line" has "$out" 'Previous estimate off: said ~$2.50, ~3.1 min mapped; spent $6.10, 31 min (2.4x, 10.0x).'
check "close: row keeps raw first" has "$(head -1 "$ELOG")" '"first":{"usd":2.5,"min":12}'
closeout 2.5 12 1000000 13; out=$OUT
check "close: near estimate, no line" lacks "$out" "Previous estimate off"
check_eq "close: near estimate, one row" 1 "$(wc -l < "$ELOG" | tr -d " ")"
closeout 0.3 3 100000 7.2; out=$OUT
check "close: under notice, no line" lacks "$out" "Previous estimate off"
check_eq "close: under notice, row logged" 1 "$(wc -l < "$ELOG" | tr -d " ")"
closeout 2.5 12 1525000 31 claude-foo-1; out=$OUT
check "close: unpriced model" has "$out" 'spent cost —, 31 min (—, 2.6x).'
closeout 2.5 12 1525000 31 claude-opus-5-5 "$TMP/nope.jsonl"; out=$OUT
check "close: missing transcript, no line" lacks "$out" "Previous estimate off"
check "close: missing transcript, no row" [ ! -s "$ELOG" ]
closeout 6 12 100000 13; out=$OUT
check "close: asking turn, no line" lacks "$out" "Previous estimate off"
check "close: asking turn, no row" [ ! -s "$ELOG" ]
new_session; rm -f "$ELOG"; rep "{$R}" > "$BT"; bturn < <(big 2.5)
hook UserPromptSubmit 'prompt=<task-notification>done</task-notification>' "transcript_path=$BT" > /dev/null
hook Stop last_assistant_message=done "transcript_path=$BT" > /dev/null
hook UserPromptSubmit prompt=q "transcript_path=$BT" > /dev/null
check "close: machine prompt between, row logged" has "$(head -1 "$ELOG")" '"first":{"usd":2.5,'
map_entry() { node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).map;console.log(JSON.stringify(m[process.argv[2]]))' "$CLAUDE_CONFIG_DIR/claudzilla-estimate-map.json" "$1"; }
seed() { printf '{"session":"s","at":"2026-12-10T00:00:00.000Z","first":{"usd":1,"min":%s},"last":{"usd":1,"min":%s},"actual":{"usd":1,"min":%s},"rule":1}\n' "$1" "$1" "$2" >> "$ELOG"; }
rm -f "$ELOG"; for i in $(seq 10); do seed 6 2; done; for i in $(seq 5); do seed 6 4; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: 15 turns give an entry with notice" '{"min":2,"notice":true}' "$(map_entry 6)"
check "map: row carries rule" has "$(tail -1 "$ELOG")" '"rule":1'
rm -f "$ELOG"; for i in $(seq 10); do seed 6 2; done; for i in $(seq 5); do seed 6 3.5; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: 3.5 min counts toward the share" '{"min":2,"notice":true}' "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 11); do seed 6 2; done; for i in $(seq 4); do seed 6 4; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: share under 0.30 gives no notice" '{"min":2,"notice":false}' "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 8); do seed 6 2; done; for i in $(seq 8); do seed 6 4; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: even count takes the mean of the middle two" '{"min":3,"notice":true}' "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 14); do seed 6 2; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: 14 turns give no entry" undefined "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 15); do printf '{"session":"s","at":"2026-12-10T00:00:00.000Z","first":{"usd":1,"min":6},"last":{"usd":1,"min":6},"actual":{"usd":1,"min":2},"rule":0}\n' >> "$ELOG"; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: rule 0 rows are not counted" undefined "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 15); do printf '{"session":"s","at":"2026-12-08T00:00:00.000Z","first":{"usd":1,"min":6},"last":{"usd":1,"min":6},"actual":{"usd":1,"min":2}}\n' >> "$ELOG"; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: unversioned row before the cutoff is not counted" undefined "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 15); do printf '{"session":"s","at":"2026-12-10T00:00:00.000Z","first":{"usd":1,"min":6},"last":{"usd":1,"min":6},"actual":{"usd":1,"min":2}}\n' >> "$ELOG"; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: unversioned row after the cutoff is counted" '{"min":2,"notice":false}' "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 15); do seed 6 2; done; echo 'not json' >> "$ELOG"; KEEP=1 closeout 0.3 3 100000 7.2
check "map: malformed log line is skipped" has "$(map_entry 6)" '{"min":2'
rm -f "$ELOG"; for i in $(seq 15); do seed 3.5 2; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: fractional guess keeps its own key" '{"min":2,"notice":false}' "$(map_entry 3.5)"
check_eq "map: fractional guess does not merge into the rounded key" undefined "$(map_entry 4)"
rm -f "$ELOG"; for i in $(seq 8); do seed 6 2; done; for i in $(seq 8); do seed 6 2.25; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: median rounds to one decimal" '{"min":2.1,"notice":false}' "$(map_entry 6)"
rm -f "$ELOG"; for i in $(seq 15); do printf '{"session":"s","at":"2026-12-08T18:12:43.000Z","first":{"usd":1,"min":6},"last":{"usd":1,"min":6},"actual":{"usd":1,"min":2}}\n' >> "$ELOG"; done; KEEP=1 closeout 0.3 3 100000 7.2
check_eq "map: row at the cutoff is not counted" undefined "$(map_entry 6)"
printf '{"experimental":{"bursar":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json" "$ELOG" "$CLAUDE_CONFIG_DIR/claudzilla-estimate-map.json"

D=$(node "$RG" --describe </dev/null)
q() { node -e 'const a=JSON.parse(process.argv[1]).find(r=>r.path===process.argv[2]);process.stdout.write(String(a?.[process.argv[3]]))' "$D" "$1" "$2"; }
check "describe: 38 rows" eq "$(node -e 'process.stdout.write(String(JSON.parse(process.argv[1]).length))' "$D")" 38
check_eq "describe: nearLimit choices" 'ask,continue' "$(q rulesGuard.rules.nearLimit choices)"
check "describe: discard default" eq "$(q rulesGuard.rules.discard default)" ask
check "describe: autoUpdate machine only" eq "$(q rulesGuard.autoUpdate machineOnly)" true
check "describe: autoUpdate applies" eq "$(q rulesGuard.autoUpdate applies)" "next session"
check "describe: every DEFAULTS key has a row" eq "$(node --input-type=module -e "import { DEFAULTS, describeSettings } from '$RG'; const p = new Set(describeSettings().map(r => r.path)); const want = [...Object.keys(DEFAULTS.rules).map(k => 'rulesGuard.rules.' + k), ...Object.keys(DEFAULTS).filter(k => k !== 'rules' && k !== 'keywords').map(k => 'rulesGuard.' + k), 'rulesGuard.keywords.debug', 'rulesGuard.keywords.review']; process.stdout.write(String(want.every(w => p.has(w))))")" true

FX="$REPO/plugins/chamberlain/tests/fixtures.ts"
fx() { node --input-type=module -e "import { DESCRIBE, EXPERIMENTAL } from '$FX'; process.stdout.write(JSON.stringify(process.argv[1] === 'd' ? DESCRIBE : EXPERIMENTAL.map(({ id, description, default: d, since, defaultSince }) => ({ id, description, default: d, since, defaultSince }))))" "$1"; }
check "chamberlain fixtures: describe snapshot matches rules-guard --describe" eq "$(fx d)" "$(node "$RG" --describe)"
check "chamberlain fixtures: experimental snapshot matches experimental.mjs --list" eq "$(fx e)" "$(node "$REPO/claude/hooks/experimental.mjs" --list | node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(0)).map(({ id, description, default: d, since, defaultSince }) => ({ id, description, default: d, since, defaultSince }))))')"
# --- vigil: flag-gated module, matchers, state file ---
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"; rm -rf "$TD"
new_session; silent hook PostToolUse tool_name=Bash tool_input.command='git status'
check "vigil flag off: Bash PostToolUse writes no trace line" [ ! -s "$TD/$SID.rules-guard.jsonl" ]
new_session; silent hook PreToolUse tool_name=SendMessage tool_input.to=peer
check "vigil flag off: SendMessage PreToolUse writes no trace line" [ ! -s "$TD/$SID.rules-guard.jsonl" ]
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session
check "vigil flag on: a hook call exits 0 with no output (no import cycle)" silent hook UserPromptSubmit prompt=hello
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"
VD="$TMP/vigil-state"; mkdir -p "$VD"
vrace=$(node --input-type=module -e '
import { update, read } from "'"$REPO"'/claude/hooks/vigil.mjs";
import { spawn } from "node:child_process";
const [dir, sid] = ["'"$VD"'", "v1"];
let bad = 0;
const run = (k) => new Promise((r) => spawn(process.execPath, ["--input-type=module", "-e",
  `import { update } from "'"$REPO"'/claude/hooks/vigil.mjs"; process.exit(update(${JSON.stringify(dir)}, ${JSON.stringify(sid)}, (s) => ({ ...s, ${JSON.stringify(k)}: 1 })) ? 0 : 3)`]).on("exit", r));
for (let i = 0; i < 20; i++) {
  update(dir, sid, () => ({}));
  const [a, b] = await Promise.all([run("a" + i), run("b" + i)]);
  const s = read(dir, sid);
  if (a || b || !s["a" + i] || !s["b" + i]) bad++;
}
process.stdout.write(String(bad));')
check_eq "vigil: 20 rounds of two parallel writers keep both keys" 0 "$vrace"

# --- vigil: stop time and gap line ---
vstop() { node -e 'const f=process.argv[1],j=JSON.parse(require("fs").readFileSync(f));j.stopMs=Date.now()-process.argv[2]*60000;require("fs").writeFileSync(f,JSON.stringify(j))' "$STATE/vigil-$SID.json" "$1"; }
rm -f "$STATE"/vigil-*.json
new_session; hook Stop last_assistant_message=hi >/dev/null
check "vigil flag off: Stop writes no vigil-<sid>.json" [ ! -e "$STATE/vigil-$SID.json" ]
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
new_session; hook Stop last_assistant_message=hi >/dev/null
check "vigil flag on: Stop writes stopMs to vigil-<sid>.json" [ -n "$(node -p "require('$STATE/vigil-$SID.json').stopMs||''" 2>/dev/null)" ]
vstop 180; out=$(hook UserPromptSubmit prompt=hello)
check "vigil gap: 3 h away gives the Gap line" has "$out" "Gap: 3h since your last reply."
check "vigil name: a prompt line starts with vigil:" has "$out" "vigil: Gap: 3h since your last reply."
new_session; hook Stop last_assistant_message=hi >/dev/null; vstop 59; out=$(hook UserPromptSubmit prompt=hello)
check_eq "vigil gap: 59 min gives no Gap text" 0 "$(grep -c 'Gap:' <<<"$out")"
new_session; hook Stop last_assistant_message=hi >/dev/null; vstop 180; out=$(hook UserPromptSubmit prompt="<task-notification>x")
check_eq "vigil gap: task-notification prompt gives no Gap text" 0 "$(grep -c 'Gap:' <<<"$out")"
new_session; out=$(hook UserPromptSubmit prompt=hello)
check_eq "vigil gap: no state file gives no Gap text" 0 "$(grep -c 'Gap:' <<<"$out")"
VT="$TMP/vigil-tx.jsonl"
vtx() { printf '{"type":"assistant","timestamp":"%s","message":{"usage":{"input_tokens":10,"output_tokens":5},"content":[{"type":"text","text":"hi"}]}}\n' "$(node -p "new Date(Date.now() - $1 * 60000).toISOString()")" > "$VT"; }
new_session; hook Stop last_assistant_message=hi >/dev/null; vstop 180; vtx 5; out=$(hook UserPromptSubmit prompt=hello "transcript_path=$VT")
check_eq "vigil gap: recent reply after old stopMs gives no Gap text" 0 "$(grep -c 'Gap:' <<<"$out")"
new_session; hook Stop last_assistant_message=hi >/dev/null; vstop 180; vtx 180; out=$(hook UserPromptSubmit prompt=hello "transcript_path=$VT")
check "vigil gap: old reply and old stopMs still give the Gap line" has "$out" "Gap: 3h since your last reply."
new_session; hook UserPromptSubmit prompt=hello >/dev/null; hook PreToolUse tool_name=Edit tool_input.file_path=/x/a.js >/dev/null
out=$(hook Stop "last_assistant_message=Fixed the parser.")
check "vigil stop: done-claim nudge returns early" has "$out" "additionalContext"
check "vigil stop: stopMs written despite early return" [ -n "$(node -p "require('$STATE/vigil-$SID.json').stopMs||''" 2>/dev/null)" ]
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: fingerprints, repo detection, first snapshot ---
VIG="$REPO/claude/hooks/vigil.mjs"
vfp() { node --input-type=module -e 'import * as v from "'"$VIG"'"; const [m, ...a] = process.argv.slice(1); const j = (x) => x && JSON.parse(x); process.stdout.write(JSON.stringify(m === "repo" ? v.repoOf(a[0]) : m === "mem" ? v.memoryDir(a[0]) : v.fingerprints([v.repoOf(a[0])].filter(Boolean), { cfgDir: a[1], memDir: a[2], transcript: a[3] })))' "$@"; }
vk() { node -e 'const o=JSON.parse(process.argv[1]);process.stdout.write(String(o[process.argv[2]]))' "$1" "$2"; }
vgit() { git -C "$1" -c user.name=t -c user.email=t@t "${@:2}"; }
VR=$(repo); VC="$TMP/vcfg"; mkdir -p "$VC"
fp0=$(vfp fp "$VR" "$VC" "$TMP/none/memory" "$TMP/none.jsonl")
sha=$(git -C "$VR" rev-parse HEAD)
check_eq "fp: head on a branch is <branch>|<sha>" "main|$sha" "$(vk "$fp0" "head:$VR")"
vgit "$VR" switch -qc x
check "fp: git switch -c x changes head:<top>" [ "$(vk "$(vfp fp "$VR" "$VC")" "head:$VR")" = "x|$sha" ]
vgit "$VR" switch -q main
a1=$(git -C "$VR" rev-parse HEAD)
vgit "$VR" branch b1; vgit "$VR" branch b2; git -C "$VR" pack-refs --all
check_eq "fp: a branch only in packed-refs gives its sha" "$a1" "$(vk "$(vfp fp "$VR" "$VC")" "ref:$VR:b1")"
vgit "$VR" commit -q --allow-empty -m two
s2=$(git -C "$VR" rev-parse HEAD)
printf '# pack-refs with: peeled fully-peeled sorted\n%s refs/heads/b1\n' "$a1" > "$VR/.git/packed-refs"; k1=$(vk "$(vfp fp "$VR" "$VC")" "ref:$VR:b1")
printf '# pack-refs with: peeled fully-peeled sorted\n%s refs/heads/b1\n' "$s2" > "$VR/.git/packed-refs"; k2=$(vk "$(vfp fp "$VR" "$VC")" "ref:$VR:b1")
check "fp: same second: two equal-size packed-refs writes give different values" [ "$k1" != "$k2" ]
vgit "$VR" checkout -q --detach
check_eq "fp: detached HEAD gives detached|<sha>" "detached|$s2" "$(vk "$(vfp fp "$VR" "$VC")" "head:$VR")"
vgit "$VR" switch -q main
fpn=$(vfp fp "$VR" "$VC" "$TMP/none/memory" "$TMP/none.jsonl")
check_eq "fp: no FETCH_HEAD gives absent|absent" "absent|absent" "$(vk "$fpn" "fetch:$VR")"
check_eq "fp: no .credentials.json gives absent" absent "$(vk "$fpn" creds)"
check_eq "fp: no memory folder gives no memory: keys" 0 "$(node -p 'Object.keys(JSON.parse(process.argv[1])).filter(k=>k.startsWith("memory:")).length' "$fpn")"
check_eq "fp: no worktrees folder gives absent" absent "$(vk "$fpn" "worktrees:$VR")"
check_eq "fp: no transcript gives engine absent" absent "$(vk "$fpn" engine)"
check_eq "fp: cwd outside any repo gives no head: or ref: keys" 0 "$(node -p 'Object.keys(JSON.parse(process.argv[1])).filter(k=>/^(head|ref):/.test(k)).length' "$(vfp fp "$TMP/vcfg" "$VC")")"
vgit "$VR" worktree add -q -b wt "$REPOS/wt-$$"
wsha=$(git -C "$REPOS/wt-$$" rev-parse HEAD)
vgit "$VR" switch -q main
check_eq "fp: a worktree's head comes from its own gitdir" "wt|$wsha" "$(vk "$(vfp fp "$REPOS/wt-$$" "$VC")" "head:$REPOS/wt-$$")"
RT=$(repo); mkdir "$RT/.git/reftable"
check_eq "fp: a reftable repo gives no git keys" 0 "$(node -p 'Object.keys(JSON.parse(process.argv[1])).filter(k=>/^(head|ref|remote|fetch|worktrees):/.test(k)).length' "$(vfp fp "$RT" "$VC")")"
check_eq "branchName: absent and detached values keep their meaning" "absent|null|main" "$(node --input-type=module -e 'import {branchName} from "'"$VIG"'"; process.stdout.write([branchName("absent"), branchName("detached|abc"), branchName("main|abc")].map(String).join("|"))')"
check_eq "memory: memoryDir(transcript) is the transcript's folder plus /memory" "/a/b/memory" "$(node --input-type=module -e 'import {memoryDir} from "'"$VIG"'"; process.stdout.write(memoryDir("/a/b/t.jsonl"))')"
check_eq "memory: no transcript gives empty" "" "$(node --input-type=module -e 'import {memoryDir} from "'"$VIG"'"; process.stdout.write(memoryDir(""))')"
mkdir -p "$TMP/vm/memory"; echo x > "$TMP/vm/memory/n.md"; printf '{"version":"1.0.0"}\n{"type":"x","version":"2.1.337"}\n{"type":"y"}\n' > "$TMP/vm/t.jsonl"
fpm=$(vfp fp "$VR" "$VC" "$TMP/vm/memory" "$TMP/vm/t.jsonl")
check "fp: memory:<file> and engine read" [ "$(vk "$fpm" engine)" = 2.1.337 ] && [ "$(vk "$fpm" memory:n.md)" != undefined ]
mkdir -p "$TMP/outside"; ln -sfn "$TMP/outside" "$VC/sessions"; ln -sfn "$VR" "$VC/clonelink"; printf 'secret' > "$VC/.credentials.json"
fpl=$(vfp fp "$VR" "$VC")
check "fp: link into a repo is a key, link outside any repo is skipped" [ "$(vk "$fpl" link:clonelink)" != undefined ] && [ "$(vk "$fpl" link:sessions)" = undefined ]
check "fp: creds is a sha256 digest, never the contents" [ "$(vk "$fpl" creds)" = "$(printf secret | sha256sum | cut -d' ' -f1)" ]
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
rm -f "$STATE"/vigil-*.json; new_session; out=$(hook UserPromptSubmit prompt=hello)
check "first prompt: no snap gives snap written and no vigil line" [ -n "$(node -p "Object.keys(require('$STATE/vigil-$SID.json').snap||{}).length||''" 2>/dev/null)" ] && ! grep -q 'Gap:' <<<"$out"
new_session; : > "$TMP/vigil-eng.jsonl"; hook UserPromptSubmit prompt=hello "transcript_path=$TMP/vigil-eng.jsonl" >/dev/null
check_eq "first prompt: empty transcript stores engine absent" absent "$(node -p "require('$STATE/vigil-$SID.json').snap.engine.v" 2>/dev/null)"
printf '{"type":"user","version":"2.1.337"}\n' > "$TMP/vigil-eng.jsonl"; out=$(hook UserPromptSubmit prompt=again "transcript_path=$TMP/vigil-eng.jsonl")
check_eq "second prompt: engine first sight sets snap.engine.v silently" 2.1.337 "$(node -p "require('$STATE/vigil-$SID.json').snap.engine.v" 2>/dev/null)"
check_eq "second prompt: engine first sight adds no vigil line" 0 "$(grep -ci 'vigil\|engine' <<<"$out")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: compact stamp ---
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VK=$(repo); VKsha=$(git -C "$VK" rev-parse HEAD); VKT="$TMP/vigil-compact.jsonl"
: > "$VKT"; new_session; (cd "$VK" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null)
(cd "$VK" && hook Stop last_assistant_message=hi "transcript_path=$VKT" >/dev/null)
printf '{"type":"system","subtype":"compact_boundary","timestamp":"2026-11-06T03:09:17.471Z"}\n' >> "$VKT"
out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check_eq "compact: after a Stop, exactly one stamp line" 1 "$(grep -o 'After /compact' <<<"$out" | wc -l | tr -d ' ')"
check "compact: snap gives sha7 and branch" has "$out" "After /compact: HEAD at your last reply was ${VKsha:0:7} on main."
check "compact: timestamp adds the summary time" has "$out" "The summary was written at $(node -p 'const t = new Date("2026-11-06T03:09:17.471Z"); `${t.toLocaleDateString("en", { month: "short", day: "numeric" })} ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`')."
: > "$VKT"; new_session; (cd "$VK" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null)
printf '{"type":"system","subtype":"compact_boundary","timestamp":"2026-11-06T03:09:17.471Z"}\n' >> "$VKT"
printf '{"type":"attachment","x":"%s"}\n' "$(head -c 200000 /dev/zero | tr '\0' x)" >> "$VKT"
out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check "compact: summary time found past 200 KB of later rows" has "$out" "The summary was written at $(node -p 'const t = new Date("2026-11-06T03:09:17.471Z"); `${t.toLocaleDateString("en", { month: "short", day: "numeric" })} ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`')."
: > "$VKT"; new_session; (cd "$VK" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null)
printf '{"type":"system","subtype":"compact_boundary"}\n' >> "$VKT"
out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check "compact: no timestamp still gives the HEAD line" has "$out" "on main."
check_eq "compact: no timestamp gives no summary sentence" 0 "$(grep -c 'summary was written' <<<"$out")"
git -C "$VK" checkout -q --detach; : > "$VKT"; new_session; (cd "$VK" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null)
printf '{"type":"system","subtype":"compact_boundary"}\n' >> "$VKT"
out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check "compact: detached head says detached" has "$out" "was ${VKsha:0:7}, detached."
git -C "$VK" checkout -q main
new_session; out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check_eq "compact: no snap gives no line" 0 "$(grep -c 'After /compact' <<<"$out")"
: > "$VKT"; new_session; (cd "$VK" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null)
printf '{"type":"assistant","timestamp":"2026-11-06T03:09:17.471Z","message":{"usage":{"input_tokens":1,"output_tokens":1},"content":[{"type":"text","text":"hi"}]}}\n' >> "$VKT"
out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check_eq "compact: a normal reply gives no line" 0 "$(grep -c 'After /compact' <<<"$out")"
# branch name with a pipe; cap covers Gap and stamp
git -C "$VK" checkout -q -b 'a|b'; VKpsha=$(git -C "$VK" rev-parse HEAD)
: > "$VKT"; new_session; (cd "$VK" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null)
printf '{"type":"system","subtype":"compact_boundary"}\n' >> "$VKT"
out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check "compact: branch with a pipe keeps the whole name and sha" has "$out" "was ${VKpsha:0:7} on a|b."
git -C "$VK" checkout -q main
: > "$VKT"; new_session; (cd "$VK" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null)
(cd "$VK" && hook Stop last_assistant_message=hi "transcript_path=$VKT" >/dev/null); vstop 180
for i in 1 2 3 4 5 6; do echo a > "$VKT.c$i"; done
(cd "$VK" && hook PostToolUse tool_name=Bash "tool_input.command=cat $VKT.c1 $VKT.c2 $VKT.c3 $VKT.c4 $VKT.c5 $VKT.c6" "transcript_path=$VKT" >/dev/null)
for i in 1 2 3 4 5 6; do echo bb >> "$VKT.c$i"; done
printf '{"type":"system","subtype":"compact_boundary"}\n' >> "$VKT"
out=$(cd "$VK" && hook UserPromptSubmit prompt=next "transcript_path=$VKT")
check_eq "cap: Gap + stamp + notes give 5 vigil lines" 5 "$(grep -o 'Gap:\|After /compact\|Changed since' <<<"$out" | wc -l | tr -d ' ')"
check "cap: Gap + stamp + 6 notes give \"…and 3 more\"" has "$out" "…and 3 more"
check "vigil name: the overflow line starts with vigil:" has "$out" "vigil: …and 3 more"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: own changes, pending own writes, Stop rule ---
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
vs() { node -p "const x=require('$STATE/vigil-$SID.json'); const o=$1; typeof o==='object'?JSON.stringify(o):String(o)" 2>/dev/null; }
vcur() { vk "$(vfp fp "$1" "$CLAUDE_CONFIG_DIR" "${2:-}" "${3:-}")" "$4"; }
V2=$(repo); V2sha=$(git -C "$V2" rev-parse HEAD)
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi >/dev/null)
vgit "$V2" commit -q --allow-empty -m own; V2new=$(git -C "$V2" rev-parse HEAD)
check_eq "own commit: before the PostToolUse snap still holds the old head" "main|$V2sha" "$(vs "x.snap['head:$V2'].v")"
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=git commit -m own" >/dev/null)
check_eq "own commit: head:R refreshed" "main|$V2new" "$(vs "x.snap['head:$V2'].v")"
check_eq "own commit: ref:R:<branch> refreshed" "$V2new" "$(vs "x.snap['$(printf 'ref:%s:main' "$V2")'].v")"
vgit "$V2" switch -qc topic
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=git switch -c topic" >/dev/null)
check_eq "own switch: head:R names the new branch" "topic|$V2new" "$(vs "x.snap['head:$V2'].v")"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi >/dev/null)
vgit "$V2" branch other; vgit "$V2" commit -q --allow-empty -m ext
(cd "$V2" && hook PostToolUseFailure tool_name=Bash "tool_input.command=git status" "error=Exit code 1" >/dev/null)
check_eq "failed Bash call: PostToolUseFailure refreshes head" "topic|$(git -C "$V2" rev-parse HEAD)" "$(vs "x.snap['head:$V2'].v")"
vgit "$V2" commit -q --allow-empty -m ext2
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=git status" >/dev/null)
check_eq "read-only: git status refreshes head" "topic|$(git -C "$V2" rev-parse HEAD)" "$(vs "x.snap['head:$V2'].v")"
check_eq "read-only: git status refreshes ref keys" "$(git -C "$V2" rev-parse other)" "$(vs "x.snap['ref:$V2:other'].v")"
check_eq "read-only: git status refreshes worktrees key" "$(vcur "$V2" "" "" "worktrees:$V2")" "$(vs "x.snap['worktrees:$V2'].v")"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi >/dev/null)
vgit "$V2" commit -q --allow-empty -m sub
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=git commit -m sub" agent_id=a1 >/dev/null)
check_eq "subagent: PostToolUse with agent_id refreshes head" "topic|$(git -C "$V2" rev-parse HEAD)" "$(vs "x.snap['head:$V2'].v")"
VM="$TMP/vm4"; mkdir -p "$VM/memory"; echo a > "$VM/memory/n.md"; : > "$VM/t.jsonl"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi "transcript_path=$VM/t.jsonl" >/dev/null)
(cd "$V2" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VM/memory/n.md" "transcript_path=$VM/t.jsonl" >/dev/null)
check_eq "memory: Edit records a pending write" true "$(vs "x.pending['$VM/memory/n.md']")"
echo bb >> "$VM/memory/n.md"
(cd "$V2" && hook Stop last_assistant_message=hi "transcript_path=$VM/t.jsonl" >/dev/null)
(cd "$V2" && hook UserPromptSubmit prompt=again "transcript_path=$VM/t.jsonl" >/dev/null)
check_eq "memory: the next prompt accepts the new mtime" "$(vcur "$V2" "$VM/memory" "" memory:n.md)" "$(vs "x.snap['memory:n.md'].v")"
check_eq "memory: accepted write clears pending" undefined "$(vs "x.pending&&x.pending['$VM/memory/n.md']")"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi "transcript_path=$VM/t.jsonl" >/dev/null)
(cd "$V2" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VM/memory/n.md" "transcript_path=$VM/t.jsonl" >/dev/null)
(cd "$V2" && hook Stop last_assistant_message=hi "transcript_path=$VM/t.jsonl" >/dev/null)
check_eq "memory: an Edit that never wrote is cleared at Stop" "{}" "$(vs "x.pending||{}")"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi "transcript_path=$VM/t.jsonl" >/dev/null)
sed -i.bak 's/a/zzz/' "$VM/memory/n.md" && rm "$VM/memory/n.md.bak"
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=sed -i s/a/zzz/ $VM/memory/n.md" "transcript_path=$VM/t.jsonl" >/dev/null)
check_eq "memory: Bash sed -i refreshes memory:<file>" "$(vcur "$V2" "$VM/memory" "" memory:n.md)" "$(vs "x.snap['memory:n.md'].v")"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi >/dev/null)
oldv=$(vs "x.snap['head:$V2'].v"); vgit "$V2" commit -q --allow-empty -m late
(cd "$V2" && hook Stop last_assistant_message=hi >/dev/null)
check_eq "stop: a change after the last tool call keeps the old snap value" "$oldv" "$(vs "x.snap['head:$V2'].v")"
check_eq "stop: keys equal at Stop get seen = stopMs" "$(vs x.stopMs)" "$(vs "x.snap['creds'].seen")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# fix round 1: path-aware memory keys, created branches, symlinked memory folder
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VM2="$TMP/vm5"; mkdir -p "$VM2/real/memory" "$TMP/vm5other"; ln -sfn "$VM2/real" "$VM2/link"; echo a > "$VM2/real/memory/MEMORY.md"; echo a > "$TMP/vm5other/MEMORY.md"; : > "$VM2/real/t.jsonl"
vmem() { new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi "transcript_path=$VM2/real/t.jsonl" >/dev/null); echo bb >> "$VM2/real/memory/MEMORY.md"; }
vmem; (cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=cat $TMP/vm5other/MEMORY.md" "transcript_path=$VM2/real/t.jsonl" >/dev/null)
check "memory: same-named MEMORY.md in another dir does not refresh" [ "$(vs "x.snap['memory:MEMORY.md'].v")" != "$(vcur "$V2" "$VM2/real/memory" "" memory:MEMORY.md)" ]
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=git commit -m 'update MEMORY.md'" "transcript_path=$VM2/real/t.jsonl" >/dev/null)
check "memory: a commit message naming MEMORY.md does not refresh" [ "$(vs "x.snap['memory:MEMORY.md'].v")" != "$(vcur "$V2" "$VM2/real/memory" "" memory:MEMORY.md)" ]
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=cat $VM2/link/memory/MEMORY.md" "transcript_path=$VM2/real/t.jsonl" >/dev/null)
check_eq "memory: cat <memDir>/MEMORY.md (via symlink) refreshes" "$(vcur "$V2" "$VM2/real/memory" "" memory:MEMORY.md)" "$(vs "x.snap['memory:MEMORY.md'].v")"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi "transcript_path=$VM2/real/t.jsonl" >/dev/null)
(cd "$V2" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VM2/link/memory/MEMORY.md" "transcript_path=$VM2/real/t.jsonl" >/dev/null)
echo cc >> "$VM2/real/memory/MEMORY.md"
(cd "$V2" && hook Stop last_assistant_message=hi "transcript_path=$VM2/real/t.jsonl" >/dev/null)
(cd "$V2" && hook UserPromptSubmit prompt=again "transcript_path=$VM2/real/t.jsonl" >/dev/null)
check_eq "memory: Edit via symlinked prefix is pending, then accepted" "$(vcur "$V2" "$VM2/real/memory" "" memory:MEMORY.md)" "$(vs "x.snap['memory:MEMORY.md'].v")"
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi >/dev/null)
vgit "$V2" switch -qc newb
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=git switch -c newb" >/dev/null)
check_eq "switch -c refreshes ref:R:newb" "$(git -C "$V2" rev-parse newb)" "$(vs "x.snap['ref:$V2:newb'].v")"
vgit "$V2" branch newc
(cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=git branch newc" >/dev/null)
check_eq "branch <b> refreshes ref:R:newc" "$(git -C "$V2" rev-parse newc)" "$(vs "x.snap['ref:$V2:newc'].v")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: read record, repos, FETCH_HEAD age ---
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VRD="$TMP/vrd"; mkdir -p "$VRD/memory"; echo hi > "$VRD/f.txt"; echo m > "$VRD/memory/n.md"; : > "$VRD/t.jsonl"
vr() { vs "(x.reads||[]).filter(r=>r.key==='$1').length"; }
vrun() { (cd "$V2" && hook PostToolUse tool_name=Bash "tool_input.command=$1" "transcript_path=$VRD/t.jsonl" "${@:2}" >/dev/null); }
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi "transcript_path=$VRD/t.jsonl" >/dev/null)
vrun "cat $VRD/f.txt"
check_eq "read: cat of a file records file:<path> with its mtime" "$(node -p "Math.floor(require('fs').statSync('$VRD/f.txt').mtimeMs / 1000)")" "$(vs "String(x.reads.find(r=>r.key==='file:$VRD/f.txt').v).slice(0,10)")"
echo r > "$VRD/r1.txt"; echo r > "$VRD/r2.txt"
vrun "rtk read $VRD/r1.txt"
check_eq "read: rtk read of a file records it like cat" 1 "$(vr "file:$VRD/r1.txt")"
vrun "rtk read $VRD/r2.txt --max-lines 5"
check_eq "read: rtk read with --max-lines records the file" 1 "$(vr "file:$VRD/r2.txt")"
echo r > "$VRD/rl"
vrun "cd $VRD && while read -r rl; do :; done < /dev/null"
check_eq "read: the shell builtin read records no file" 0 "$(vr "file:$VRD/rl")"
vrun "cat $VRD/gone.txt"
check_eq "read: cat of a missing path records nothing" 0 "$(vr "file:$VRD/gone.txt")"
vrun "cat $VRD/memory/n.md"
check_eq "read: cat of a memory file records no file: key" 0 "$(vs "(x.reads||[]).filter(r=>r.key.startsWith('file:')&&r.key.endsWith('n.md')).length")"
echo c > "$VRD/c.txt"
vrun "cd $VRD && cat c.txt"
check_eq "read: a relative path resolves after cd (file never read by absolute path)" 1 "$(vr "file:$VRD/c.txt")"
vrun "cat $VRD/f.txt"
check_eq "read: a repeat read keeps one entry per key" 1 "$(vr "file:$VRD/f.txt")"
git -C "$V2" remote add origin https://github.com/Ht0710/Itsm.git
vrun "gh pr view 60"
check_eq "read: gh pr view 60 records pr:ht0710/itsm#60" 1 "$(vr 'pr:ht0710/itsm#60')"
check_eq "read: gh records tool:gh" 1 "$(vr tool:gh)"
vrun "curl -s https://x.example/rest/api/issue/ABC-123"
check_eq "read: a curl GET naming a ticket key records ticket:<KEY>" 1 "$(vr ticket:ABC-123)"
vrun "curl -X POST -d x https://x.example/issue/WRT-9"
check_eq "read: a curl POST records no ticket" 0 "$(vr ticket:WRT-9)"
for m in "-XPOST" "--request=POST" "-d@f" "-X POST"; do vrun "curl $m https://x.example/issue/ABC-1"; done
check_eq "read: curl -XPOST, --request=POST, -d@file, -X POST record no ticket" 0 "$(vr ticket:ABC-1)"
vrun "curl -X GET https://x.example/issue/ABC-2"
check_eq "read: curl -X GET records ticket:ABC-2" 1 "$(vr ticket:ABC-2)"
vrun "aws ec2 describe-instances --instance-ids i-0123456789abcdef0"
check_eq "read: aws ec2 describe-instances naming an instance id records cloud:<id>" 1 "$(vr cloud:i-0123456789abcdef0)"
V3=$(repo); vrun "git -C $V3 status"
check_eq "repos: git -C <other repo> status adds that repo to repos" "$V3" "$(vs "x.repos.map(r=>r.top).filter(t=>t==='$V3')[0]")"
vrun "git -C $V3 log origin/main"
check_eq "read: git read naming origin/ records origin:<top>" 1 "$(vr "origin:$V3")"
vrun "cat /tmp/vrd-nonexistent-$$"
check_eq "read: a missing /tmp path records no tmp:" 0 "$(vr "tmp:/tmp/vrd-nonexistent-$$")"
echo x > "/tmp/vrd-$$"; vrun "cat /tmp/vrd-$$"
check_eq "read: an existing /tmp path records tmp:<path> as exists" exists "$(vs "x.reads.find(r=>r.key==='tmp:/tmp/vrd-$$').v")"; rm -f "/tmp/vrd-$$"
sleep 30 & vp=$!; vrun "ps -p $vp"
check_eq "read: ps <pid> records pid:<n> as alive" alive "$(vs "x.reads.find(r=>r.key==='pid:$vp').v")"; kill $vp 2>/dev/null
new_session; (cd "$V2" && hook UserPromptSubmit prompt=hi >/dev/null)
(cd "$V2" && hook PostToolUseFailure tool_name=Bash "tool_input.command=cat $VRD/f.txt" "error=Exit code 1" "transcript_path=$VRD/t.jsonl" >/dev/null)
check_eq "read: a failed call records nothing" 0 "$(vr "file:$VRD/f.txt")"
mkdir -p "$CLAUDE_CONFIG_DIR/sessions"
printf '{"pid":4242,"sessionId":"other-sid","cwd":"/p","name":"vpeer-one"}' > "$CLAUDE_CONFIG_DIR/sessions/4242.json"
printf '{"pid":4243,"sessionId":"other-sid2","name":"vpeer-two"}' > "$CLAUDE_CONFIG_DIR/sessions/4243.json"
(cd "$V2" && hook PostToolUse tool_name=ListAgents "tool_response.listing=Peer sessions (1):
  vpeer-one [b19363]  ·  interactive  ·  idle" >/dev/null)
check_eq "read: a ListAgents result naming a peer records peer:<name>" 1 "$(vr peer:vpeer-one)"
check_eq "read: a peer not in the result records nothing" 0 "$(vr peer:vpeer-two)"
check_eq "read: peer v is <sessionId>|<cwd>" "other-sid|/p" "$(vs "x.reads.find(r=>r.key==='peer:vpeer-one').v")"
printf '{"pid":4242,"sessionId":"other-sid","cwd":"/p","name":"vpeer-one","status":"busy","updatedAt":2}' > "$CLAUDE_CONFIG_DIR/sessions/4242.json"
(cd "$V2" && hook PostToolUse tool_name=ListAgents "tool_response.listing=vpeer-one [b19363]" >/dev/null)
check_eq "read: busy/updatedAt churn keeps the peer value" "other-sid|/p" "$(vs "x.reads.find(r=>r.key==='peer:vpeer-one').v")"
printf '{"pid":4242,"sessionId":"new-sid","cwd":"/p","name":"vpeer-one"}' > "$CLAUDE_CONFIG_DIR/sessions/4242.json"
(cd "$V2" && hook PostToolUse tool_name=ListAgents "tool_response.listing=vpeer-one [b19363]" >/dev/null)
check_eq "read: a new sessionId changes the peer value" "new-sid|/p" "$(vs "x.reads.find(r=>r.key==='peer:vpeer-one').v")"
rm -f "$CLAUDE_CONFIG_DIR/sessions/4242.json" "$CLAUDE_CONFIG_DIR/sessions/4243.json"
vage() { node --input-type=module -e 'import * as v from "'"$VIG"'"; const r = v.repoOf(process.argv[1]); const a = v.fetchAgeMs(r); process.stdout.write(a === null ? "null" : a > 0 && a < 60000 ? "fresh" : a > 3600000 ? "old" : String(a))' "$1"; }
VF=$(repo); vgit "$VF" worktree add -q -b fw "$REPOS/fw-$$"
check_eq "fetch age: no FETCH_HEAD gives null" null "$(vage "$VF")"
# touch -d is GNU only: create the file if missing, then set its mtime to 3 hours ago.
ago3h() { node -e 'const f = require("fs"), p = process.argv[1], t = Date.now() / 1e3 - 3 * 3600; f.closeSync(f.openSync(p, "a")); f.utimesSync(p, t, t)' "$1"; }
ago3h "$VF/.git/FETCH_HEAD"
check_eq "fetch age: the clone's FETCH_HEAD gives its age" old "$(vage "$VF")"
touch "$VF/.git/worktrees/fw-$$/FETCH_HEAD"
check_eq "fetch age: the worktree's FETCH_HEAD, when newer, gives the age" fresh "$(vage "$REPOS/fw-$$")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: notes at prompt and before tool calls ---
printf '{"experimental":{"vigil":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VN=$(repo); VNM="$TMP/vn"; mkdir -p "$VNM/memory"; echo a > "$VNM/memory/a.md"; echo a > "$VNM/memory/b.md"; echo a > "$VNM/f.txt"; : > "$VNM/t.jsonl"
vnp() { (cd "$VN" && hook UserPromptSubmit prompt="${1:-hi}" "transcript_path=$VNM/t.jsonl"); }
vnb() { (cd "$VN" && hook PreToolUse tool_name=Bash "tool_input.command=${1:-echo hi}" "transcript_path=$VNM/t.jsonl"); }
new_session; vnp >/dev/null
out=$(vnp again)
check_eq "note: no change gives no vigil line" 0 "$(grep -c 'Changed since' <<<"$out")"
vgit "$VN" switch -qc topic; (cd "$VN" && hook Stop last_assistant_message=hi "transcript_path=$VNM/t.jsonl" >/dev/null)
out=$(vnp next)
check "note: git switch after Stop puts \"Changed since you last saw it at\" in the next prompt" has "$out" "Changed since you last saw it at"
check "note: the head note names the repo folder and both branches" has "$out" "$(basename "$VN"): branch changed from main to topic"
out=$(vnp third)
check_eq "note: a change is noted once: the second prompt stays silent" 0 "$(grep -c 'Changed since' <<<"$out")"
out=$(vnb)
check_eq "note: a change is noted once: a Bash call stays silent" 0 "$(grep -c 'Changed since' <<<"$out")"
new_session; vnp >/dev/null
vgit "$VN" branch zz9
out=$(vnp again)
check_eq "note: a ref change (row 4) gives no prompt note" 0 "$(grep -c 'Changed since' <<<"$out")"
new_session; vnp >/dev/null
echo bb >> "$VNM/memory/a.md"; echo bb >> "$VNM/memory/b.md"; echo bb >> "$VNM/f.txt"
out=$(vnp again)
check "note: a memory change gives one line with the count" has "$out" "2 memory files changed (a.md, b.md)"
check_eq "note: an unread file change gives none" 0 "$(grep -c 'f.txt' <<<"$out")"
new_session; vnp >/dev/null
(cd "$VN" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VNM/memory/a.md" "transcript_path=$VNM/t.jsonl" >/dev/null)
echo cc >> "$VNM/memory/a.md"
(cd "$VN" && hook Stop last_assistant_message=hi "transcript_path=$VNM/t.jsonl" >/dev/null)
out=$(vnp again)
check_eq "note: this session's own memory write gives no note" 0 "$(grep -c 'Changed since' <<<"$out")"
new_session; vnp >/dev/null
(cd "$VN" && hook PostToolUse tool_name=Bash "tool_input.command=cat $VNM/f.txt" "transcript_path=$VNM/t.jsonl" >/dev/null)
echo ee >> "$VNM/f.txt"
check "note: a file read via Bash then changed by someone else is noted" has "$(vnb)" "f.txt changed"
new_session; vnp >/dev/null
(cd "$VN" && hook PostToolUse tool_name=Bash "tool_input.command=cat $VNM/f.txt" "transcript_path=$VNM/t.jsonl" >/dev/null)
(cd "$VN" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VNM/f.txt" "transcript_path=$VNM/t.jsonl" >/dev/null)
echo ff >> "$VNM/f.txt"
check_eq "note: own Edit of a file read via Bash gives no note" 0 "$(grep -c 'f.txt' <<<"$(vnb)")"
mkdir -p "$CLAUDE_CONFIG_DIR/sessions"
printf '{"pid":4251,"sessionId":"psid-1","cwd":"/p","name":"vnpeer"}' > "$CLAUDE_CONFIG_DIR/sessions/4251.json"
new_session; vnp >/dev/null
(cd "$VN" && hook PostToolUse tool_name=ListAgents "tool_response.listing=vnpeer [b19363]" "transcript_path=$VNM/t.jsonl" >/dev/null)
printf '{"pid":4251,"sessionId":"psid-2","cwd":"/p","name":"vnpeer"}' > "$CLAUDE_CONFIG_DIR/sessions/4251.json"
out=$(cd "$VN" && hook PreToolUse tool_name=SendMessage tool_input.to=vnpeer "transcript_path=$VNM/t.jsonl")
check "note: a peer session file changed since read gives a PreToolUse SendMessage note" has "$out" "peer vnpeer"
rm -f "$CLAUDE_CONFIG_DIR/sessions/4251.json"
new_session; vnp >/dev/null
for i in 1 2 3 4 5 6 7; do echo a > "$VNM/c$i.txt"; done
(cd "$VN" && hook PostToolUse tool_name=Bash "tool_input.command=cat $VNM/c1.txt $VNM/c2.txt $VNM/c3.txt $VNM/c4.txt $VNM/c5.txt $VNM/c6.txt $VNM/c7.txt" "transcript_path=$VNM/t.jsonl" >/dev/null)
for i in 1 2 3 4 5 6 7; do echo bb >> "$VNM/c$i.txt"; done
out=$(vnp again)
check_eq "cap: 7 changes give 5 lines" 5 "$(grep -o 'Changed since' <<<"$out" | wc -l | tr -d ' ')"
check "cap: and \"…and 2 more\"" has "$out" "…and 2 more"
new_session; vnp >/dev/null
echo bb >> "$VNM/memory/b.md"
out=$(vnb "echo hi")
check "flush: a Bash call with no rule hit still carries the note" has "$out" "Changed since you last saw it at"
check "flush: the note rides additionalContext" has "$out" '"additionalContext"'
# fix round 1: calls from another directory
VA=$(repo); VB=$(repo); VAsha=$(git -C "$VA" rev-parse HEAD)
vcall() { (cd "$1" && hook PreToolUse tool_name=Bash "tool_input.command=echo hi" "transcript_path=$VNM/t.jsonl"); }
new_session; (cd "$VA" && hook UserPromptSubmit prompt=hi "transcript_path=$VNM/t.jsonl" >/dev/null)
out=$(vcall "$VB")
check_eq "cwd: a call from repo B gives no note" 0 "$(grep -c 'Changed since' <<<"$out")"
check_eq "cwd: repo A's snap stays untouched" "main|$VAsha" "$(vs "x.snap['head:$VA'].v")"
check_eq "cwd: first call in repo B adds B's head to snap" true "$(vs "x.snap['head:$VB']!==undefined")"
check_eq "cwd: first call in repo B adds B's ref to snap" true "$(vs "x.snap['ref:$VB:main']!==undefined")"
out=$(vcall "$VA")
check_eq "cwd: the next call from repo A gives no note" 0 "$(grep -c 'Changed since' <<<"$out")"
vgit "$VA" switch -qc elsewhere
out=$(vcall "$VB")
check "cwd: a real switch in A is noted from a call in B" has "$out" "branch changed from main to elsewhere"
check_eq "cwd: the note never says absent" 0 "$(grep -c 'absent' <<<"$out")"
out=$(vcall "$VA"); out2=$(vcall "$VB")
check_eq "cwd: the switch notes once across directories" 0 "$(grep -c 'Changed since' <<<"$out$out2")"
t0=$(date +%s%N); vnp again >/dev/null; t1=$(date +%s%N)

# --- vigil: block or remind before actions ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VKT="$TMP/vk"; mkdir -p "$VKT/memory"; echo a > "$VKT/memory/a.md"; : > "$VKT/t.jsonl"
vkmk() { VKO=$(mktemp -d "$REPOS/vko.XXXX"); git init -q --bare -b main "$VKO"; VK=$(repo); git -C "$VK" remote add origin "$VKO"; git -C "$VK" push -q origin main; git -C "$VK" fetch -q origin; VKX=$(mktemp -d "$REPOS/vkx.XXXX"); git clone -q "$VKO" "$VKX"; }
vkp() { (cd "$VK" && hook UserPromptSubmit prompt="${1:-hi}" "transcript_path=$VKT/t.jsonl"); }
vkb() { (cd "$VK" && hook PreToolUse tool_name=Bash "tool_input.command=$1" "transcript_path=$VKT/t.jsonl"); }
vkpost() { (cd "$VK" && hook PostToolUse tool_name=Bash "tool_input.command=$1" "transcript_path=$VKT/t.jsonl" >/dev/null); }
vkrun() { vkb "$1" >/dev/null; (cd "$VK" && bash -c "$1" >/dev/null 2>&1); vkpost "$1"; }
blocked() { grep -c 'Blocked:' <<<"$1"; }
vkmk
new_session; vkp >/dev/null
vgit "$VK" switch -qc topic
out=$(vkb "git merge --ff-only origin/main")
check "block: another session's branch switch denies git merge" denied "$out"
check "block: the reason names both branches" has "$out" "from main to topic"
check "block: the reason names git branch --show-current" has "$out" "Run git branch --show-current, then retry."
check "block: the reason says when it was last seen" has "$out" "changed since you last saw it at"
check "block: the reason asks for the italic line" has "$out" "Add one italic line at the end of the reply, right above **Next:**"
check "vigil name: the block reason starts with vigil:" has "$out" '"permissionDecisionReason":"vigil: Blocked: '
check_eq "block: no deny text names the Read tool" 0 "$(grep -c 'Read' <<<"$out")"
out=$(vkb "git merge --ff-only origin/main")
check "block: retry with no read stays denied" denied "$out"
vkrun "git status"
check_eq "block: git status then retry is allowed" 0 "$(blocked "$(vkb "git merge --ff-only origin/main")")"
vgit "$VK" switch -q main
new_session; vkp >/dev/null; vkb "echo hi" >/dev/null
vgit "$VK" switch -qc turn1
check "block: switch in turn 1 after a first call denies git merge" denied "$(vkb "git merge --ff-only origin/main")"
vgit "$VK" switch -q main
new_session; vkp >/dev/null
vkrun "git switch -qc own"
check_eq "block: own git switch then git merge is allowed" 0 "$(blocked "$(vkb "git merge --ff-only origin/main")")"
vgit "$VK" switch -q main
new_session; vkp >/dev/null
git -C "$VKX" -c user.name=t -c user.email=t@t commit -q --allow-empty -m up; git -C "$VKX" push -q origin main; git -C "$VK" fetch -q origin
check_eq "block: git commit after another session's fetch is allowed" 0 "$(blocked "$(vkb "git commit -qm x")")"
check "block: git push after another session's fetch is denied" denied "$(vkb "git push")"
out=$(vkb "git merge --ff-only origin/main")
check "block: git merge origin/main after another session's fetch is denied" denied "$out"
check "block: a remote change is read with git status" has "$out" "Run git status, then retry."
vkrun "git status"
check_eq "block: git status clears the remote block" 0 "$(blocked "$(vkb "git push")")"
git -C "$VK" merge -q --ff-only origin/main
new_session; vkp >/dev/null
vgit "$VK" commit -q --allow-empty -m other
check "block: git commit is denied when the current branch moved" denied "$(vkb "git commit -qm x")"
vkrun "git status"
vgit "$VK" branch zz
new_session; vkp >/dev/null
vgit "$VK" branch -f zz origin/main
check_eq "block: a commit on main is allowed when only zz moved" 0 "$(blocked "$(vkb "git commit -qm x")")"
check "block: git branch -D zz is denied when zz moved" denied "$(vkb "git branch -D zz")"
vkrun "git branch --show-current"
check_eq "block: git branch --show-current clears the per-branch block" 0 "$(blocked "$(vkb "git branch -D zz")")"
vgit "$VK" branch -f zz main
new_session; vkp >/dev/null
vgit "$VK" branch -f zz origin/main
check "block: rtk-wrapped branch is denied when zz moved" denied "$(vkb "git branch -D zz")"
vkrun "rtk git branch --show-current"
check_eq "block: rtk git branch --show-current clears the per-branch block" 0 "$(blocked "$(vkb "git branch -D zz")")"
new_session; vkp >/dev/null
vgit "$VK" branch -f zz "$(git -C "$VK" rev-list --max-parents=0 HEAD)"
check "block: rtk proxy git branch is denied when zz moved" denied "$(vkb "rtk proxy git branch -D zz")"
vkrun "rtk proxy git branch --show-current"
check_eq "block: rtk proxy git branch --show-current clears the per-branch block" 0 "$(blocked "$(vkb "git branch -D zz")")"
new_session; vkp >/dev/null
echo zz >> "$VKT/memory/a.md"
out=$(vkb "sed -i s/a/b/ $VKT/memory/a.md")
check "block: sed -i on a changed memory file is denied" denied "$out"
check "block: the memory reason says to cat the file with Bash" has "$out" "Run cat $VKT/memory/a.md with Bash, then retry."
check "block: the memory reason asks for the italic line" has "$out" "Add one italic line at the end of the reply"
check "block: a redirect into a changed memory file is denied" denied "$(vkb "echo q >> $VKT/memory/a.md")"
check_eq "block: an Edit of a changed memory file is allowed" 0 "$(blocked "$(cd "$VK" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VKT/memory/a.md" "transcript_path=$VKT/t.jsonl")")"
vkrun "cat $VKT/memory/a.md"
check_eq "block: deny, cat, retry is allowed" 0 "$(blocked "$(vkb "sed -i s/a/b/ $VKT/memory/a.md")")"
new_session; vkp >/dev/null
vkrun "sed -i s/a/b/ $VKT/memory/a.md"
out=$(vkb "sed -i s/b/c/ $VKT/memory/a.md")
check_eq "block: own sed -i twice: the second is allowed" 0 "$(blocked "$out")"
check_eq "block: own sed -i twice: no note" 0 "$(grep -c 'Changed since' <<<"$out")"
vkrun "echo more >> $VKT/memory/a.md"
check_eq "block: own redirect write refreshes the memory key" 0 "$(blocked "$(vkb "echo again >> $VKT/memory/a.md")")"
new_session; vkp >/dev/null
vgit "$VK" switch -qc stopped
vkb "echo hi" >/dev/null
(cd "$VK" && hook Stop last_assistant_message=hi "transcript_path=$VKT/t.jsonl" >/dev/null)
check "block: a change noted mid-turn keeps its block after Stop" denied "$(vkb "git merge --ff-only origin/main")"
vgit "$VK" switch -q main
VO=$(repo); vkmk
new_session; vkp >/dev/null
vkpost "git -C $VO status"
vgit "$VO" switch -qc oth
out=$(vkb "cd $VO && git merge --ff-only x")
check "block: cd other && git merge checks repo other" denied "$out"
check "block: the reason names the other repo's folder" has "$out" "$(basename "$VO")"
check "block: git -C a status && git -C b merge checks repo b" denied "$(vkb "git -C $VK status && git -C $VO merge x")"
vkrun "git -C $VO status"
vgit "$VK" switch -qc vkmoved
check_eq "block: changed repo only read, unchanged repo written: allowed" 0 "$(blocked "$(vkb "git -C $VK status && git -C $VO switch -q oth")")"
vgit "$VK" switch -q main
vkold() { node -e 'const f=process.argv[1],j=JSON.parse(require("fs").readFileSync(f));j.reads=(j.reads||[]).filter(r=>r.key!==process.argv[2]);j.reads.push({key:process.argv[2],at:Date.now()-7200000});require("fs").writeFileSync(f,JSON.stringify(j))' "$STATE/vigil-$SID.json" "$1"; }
new_session; vkp >/dev/null
git -C "$VK" remote set-url origin https://github.com/Ht0710/Itsm.git
vkold 'pr:ht0710/itsm#60'
out=$(vkb "gh pr merge 60")
check_eq "remind: gh pr merge 60 with a 2 h old read is allowed" 0 "$(blocked "$out")"
check "remind: gh pr merge 60 carries a Reminder line" has "$out" "Reminder: PR 60 in ht0710/itsm was last read 2h ago."
check "vigil name: a tool note starts with vigil:" has "$out" "vigil: Reminder: PR 60 in ht0710/itsm was last read 2h ago."
vkold cloud:i-0123456789abcdef0
out=$(vkb "aws ec2 terminate-instances --instance-ids i-0123456789abcdef0")
check "remind: aws terminate-instances carries a Reminder line" has "$out" "Reminder: cloud:i-0123456789abcdef0 was last read 2h ago."
check_eq "remind: aws terminate-instances is allowed" 0 "$(blocked "$out")"
check_eq "remind: aws describe-instances gives no Reminder" 0 "$(grep -c 'Reminder:' <<<"$(vkb "aws ec2 describe-instances --instance-ids i-0123456789abcdef0")")"
ago3h "$VK/.git/FETCH_HEAD"
out=$(vkb "git merge origin/main")
check "remind: git merge origin/main with a 3 h old FETCH_HEAD carries a Reminder line" has "$out" "was last fetched 3h ago."
check_eq "remind: git merge origin/main with an old FETCH_HEAD is allowed" 0 "$(blocked "$out")"
rm -f "$VK/.git/FETCH_HEAD"
check_eq "remind: no FETCH_HEAD gives no Reminder" 0 "$(grep -c 'Reminder:' <<<"$(vkb "git merge origin/main")")"
VM=$(repo); VK=$VM; : > "$TMP/vkn.jsonl"
new_session; (cd "$VM" && hook UserPromptSubmit prompt=hi "transcript_path=$TMP/vkn.jsonl" >/dev/null)
out=$(cd "$VM" && hook PreToolUse tool_name=Bash "tool_input.command=git push; git merge origin/x; echo q >> $TMP/nomem/memory/a.md" "transcript_path=$TMP/vkn.jsonl"); rc=$?
check_eq "missing paths: no FETCH_HEAD, no memory folder, no creds gives no block" 0 "$(blocked "$out")"
check_eq "missing paths: and no exception" 0 "$rc"
vkmk; new_session; vkp >/dev/null
vgit "$VK" switch -qc locked
mkdir "$STATE/vigil-$SID.lock"
check_eq "lock: a held state lock gives no deny" 0 "$(blocked "$(vkb "git merge --ff-only origin/main")")"
rmdir "$STATE/vigil-$SID.lock"
check "lock: with the lock free the same call is denied" denied "$(vkb "git merge --ff-only origin/main")"
# fix round 1
vkmk; new_session; vkp >/dev/null
echo zz >> "$VKT/memory/a.md"
check_eq "block: cat <mem> 2>/dev/null after a foreign change is allowed" 0 "$(blocked "$(vkb "cat $VKT/memory/a.md 2>/dev/null")")"
check_eq "block: a quoted > in grep on a memory file is allowed" 0 "$(blocked "$(vkb "grep -n 'a -> b' $VKT/memory/a.md")")"
check_eq "block: cat <mem> > /tmp/x is allowed" 0 "$(blocked "$(vkb "cat $VKT/memory/a.md > /tmp/vkx-$$")")"
check_eq "block: echo x >> <mem> is still denied" 1 "$(blocked "$(vkb "echo x >> $VKT/memory/a.md")")"
check_eq "block: sed -i on <mem> is still denied" 1 "$(blocked "$(vkb "sed -i s/a/b/ $VKT/memory/a.md")")"
check_eq "block: tee <mem> is denied" 1 "$(blocked "$(vkb "echo x | tee $VKT/memory/a.md")")"
vkrun "cat $VKT/memory/a.md"
git -C "$VKX" -c user.name=t -c user.email=t@t switch -qc feat; git -C "$VKX" -c user.name=t -c user.email=t@t commit -q --allow-empty -m f; git -C "$VKX" push -q origin feat; git -C "$VK" fetch -q origin
new_session; vkp >/dev/null
vkrun "git switch feat"
check_eq "block: own DWIM git switch feat then git commit is allowed" 0 "$(blocked "$(vkb "git commit -qm x")")"
vgit "$VK" switch -q main
new_session; vkp >/dev/null
VW="$REPOS/vkw-$$"; vgit "$VK" worktree add -q -b wtb "$VW"
(cd "$VW" && hook PostToolUse tool_name=Bash "tool_input.command=echo hi" "transcript_path=$VKT/t.jsonl" >/dev/null)
check_eq "block: a worktree our own call reached does not block a clone commit" 0 "$(blocked "$(vkb "git commit -qm x")")"
new_session; vkp >/dev/null
vgit "$VK" worktree add -q -b wtc "$REPOS/vkw2-$$"
check_eq "block: a worktree added by another session does not block a commit" 0 "$(blocked "$(vkb "git commit -qm x")")"
check_eq "block: a worktree added by another session blocks a branch delete" 1 "$(blocked "$(vkb "git branch -D wtb")")"
out=$(vkb "git worktree remove ../x")
check "block: a worktree added by another session blocks git worktree" denied "$out"
check "block: the worktree block names the read that shows worktrees" has "$out" "Run git worktree list, then retry."
# own writes in a linked worktree move refs the clone shares
new_session; vkp >/dev/null
OW="$REPOS/vkw3-$$"; vkrun "git worktree add -q -b own3 $OW"
vkrun "git -C $OW -c user.name=t -c user.email=t@t commit -q --allow-empty -m own"
check_eq "block: own commit in a worktree does not block the clone's branch delete" 0 "$(blocked "$(vkb "git branch -D own3")")"
vkrun "git -C $OW push -q origin own3"
check_eq "block: own push in a worktree does not block a push from the clone" 0 "$(blocked "$(vkb "git push origin own3")")"
(cd "$OW" && hook PostToolUse tool_name=Bash "tool_input.command=git worktree add -q -b own4 $OW-b" "transcript_path=$VKT/t.jsonl" >/dev/null)
vgit "$OW" commit -q --allow-empty -m foreign
check "block: a foreign commit in that worktree still blocks the branch delete" denied "$(vkb "git branch -D own3")"
new_session; vkp >/dev/null
vgit "$OW" commit -q --allow-empty -m foreign2
vkrun "git -C $OW -c user.name=t -c user.email=t@t commit -q --allow-empty -m own2"
check "block: own commit on top of a foreign one does not hide it from the clone" denied "$(vkb "git branch -D own3")"
new_session; vkp >/dev/null
vgit "$VKX" switch -q main; vgit "$VKX" commit -q --allow-empty -m up3; vgit "$VKX" push -q origin main; git -C "$VK" fetch -q origin
vkrun "git -C $OW push -q -f origin own3"
check "block: own push in a worktree does not hide a foreign origin/main" denied "$(vkb "git merge origin/main")"
SL="$REPOS/vksl-$$"; ln -s "$VK" "$SL"; new_session; vkp >/dev/null; vkrun "git -C $SL status"
vkrun "git -C $OW -c user.name=t -c user.email=t@t commit -q --allow-empty -m own5"
check_eq "block: own worktree commit counts in a clone reached by a symlink" 0 "$(blocked "$(vkb "git -C $SL branch -D own3")")"
new_session; vkp >/dev/null
vgit "$VK" switch -qc foreign2
check_eq "block: git worktree list after a foreign switch is allowed" 0 "$(blocked "$(vkb "git worktree list")")"
check_eq "block: git tag -l after a foreign switch is allowed" 0 "$(blocked "$(vkb "git tag -l")")"
check_eq "block: git tag with no args is allowed" 0 "$(blocked "$(vkb "git tag")")"
check_eq "block: git tag v1 after a foreign switch is denied" 1 "$(blocked "$(vkb "git tag v1")")"
check_eq "block: git worktree add after a foreign switch is denied" 1 "$(blocked "$(vkb "git worktree add ../x")")"
# fix round 2
vgit "$VK" branch -f feat main
new_session; vkp >/dev/null
vgit "$VKX" switch -q feat 2>/dev/null; git -C "$VK" -c user.name=t -c user.email=t@t update-ref refs/heads/feat "$(git -C "$VK" rev-parse origin/feat)"
vkrun "git switch feat"
check_eq "block: another session moved existing feat: own switch feat then commit is denied" 1 "$(blocked "$(vkb "git commit -qm x")")"
# final fix wave
vkmk
new_session; vkp >/dev/null
git -C "$VKX" -c user.name=t -c user.email=t@t switch -qc someone; git -C "$VKX" -c user.name=t -c user.email=t@t commit -q --allow-empty -m s; git -C "$VKX" push -q origin someone; git -C "$VK" fetch -q origin
check_eq "push: a foreign remote branch appearing does not block push of main" 0 "$(blocked "$(vkb "git push origin main")")"
check_eq "pull: a foreign remote branch appearing does not block pull" 0 "$(blocked "$(vkb "git pull origin main")")"
git -C "$VKX" -c user.name=t -c user.email=t@t switch -q main; git -C "$VKX" -c user.name=t -c user.email=t@t commit -q --allow-empty -m up2; git -C "$VKX" push -q origin main; git -C "$VK" fetch -q origin
check "push: a moved origin/main still denies push of main" denied "$(vkb "git push origin main")"
new_session; vkp >/dev/null
vgit "$VK" commit -q --allow-empty -m own
(cd "$VK" && hook PostToolUseFailure tool_name=Bash "tool_input.command=git commit -qm own && git push" "error=Exit code 1" "transcript_path=$VKT/t.jsonl" >/dev/null)
check_eq "failed push after an own commit: the next push is allowed" 0 "$(blocked "$(vkb "git push")")"
echo d > "$VKT/memory/del.md"
new_session; vkp >/dev/null
rm "$VKT/memory/del.md"
check "failed cat: a deleted memory file blocks a write" denied "$(vkb "echo q >> $VKT/memory/del.md")"
(cd "$VK" && hook PostToolUseFailure tool_name=Bash "tool_input.command=cat $VKT/memory/del.md" "error=Exit code 1" "transcript_path=$VKT/t.jsonl" >/dev/null)
check_eq "failed cat: the failure refresh clears the block" 0 "$(blocked "$(vkb "echo q >> $VKT/memory/del.md")")"

rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- bursar warn: warning line on watched PreToolUse calls ---
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
WARN_T="$TMP/warn.jsonl"
WARN_LINE='bursar: Over estimate: spent $1.70, 7 min of ~$0.80, 3 min. Send a full side-panel report with a new estimate for the whole turn. If that estimate passes the notice or ask level, give the `*bursar: …*` notice, or the Decision when no priced go-ahead covers it, before the next step.'
# warn_rep <est usd> <est min>: a full report with a fresh tool_use id, left in WARN_ID
warn_rep() { WARN_ID="t$RANDOM$RANDOM"; printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"%s","name":"mcp__margin__intent","input":{%s,"estimate":{"usd":%s,"min":%s}}}]}}\n' "$WARN_ID" "$R" "$1" "$2" >> "$WARN_T"; }
# warn_spent <input tokens> [model]: one finished main-chat request, a minute ago
warn_spent() { printf '{"type":"assistant","timestamp":"%s","message":{"id":"m%s","model":"%s","stop_reason":"end_turn","usage":{"input_tokens":%s}}}\n' "$(node -e 'console.log(new Date(Date.now() - 60000).toISOString())')" "$RANDOM" "${2:-claude-opus-5-5}" "$1" >> "$WARN_T"; }
# warn_seen: the delivered-line row the engine writes after a call that got the warning
warn_seen() { printf '{"type":"attachment","attachment":{"type":"hook_additional_context","content":["%s"],"hookName":"PreToolUse:Bash","hookEvent":"PreToolUse"}}\n' "$WARN_LINE" >> "$WARN_T"; }
# warn_success: the hook_success row the engine writes for any run, carrying the line in stdout
warn_success() { printf '{"type":"attachment","attachment":{"type":"hook_success","hookName":"PreToolUse:Bash","stdout":"{\\"additionalContext\\":\\"%s\\"}"}}\n' "$WARN_LINE" >> "$WARN_T"; }
# warn_age <min>: the turn started <min> minutes ago
warn_age() { node -e "const f='$STATE/$SID.json', s=JSON.parse(require('fs').readFileSync(f)); s.turn.ms=Date.now()-$1*60000; require('fs').writeFileSync(f, JSON.stringify(s));"; }
# warn_pad: 1.3 MiB after the newest report, past the 1 MiB read window
warn_pad() { head -c 1300000 /dev/zero | tr '\0' 'x' >> "$WARN_T"; echo >> "$WARN_T"; }
# warn_turn <est usd> <est min> <spent tokens> <age min> [model]: new turn, seeded, one estimated report, spend, age
warn_turn() { new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null; warn_rep "$1" "$2"; warn_spent "$3" "${5:-}"; warn_age "$4"; }

warn_turn 0.8 3 425000 7
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: spend over estimate" has "$out" "$WARN_LINE"
check "bursar warn: warned id stored" has "$(state .turn.warnedId)" "$WARN_ID"
warn_seen
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: once per estimate" lacks "$out" "Over estimate:"
warn_rep 0.9 3
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: new passed estimate fires again" has "$out" 'spent $1.70, 7 min of ~$0.90, 3 min.'
check "bursar warn: new id stored" has "$(state .turn.warnedId)" "$WARN_ID"

warn_turn 0.8 3 425000 7
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: no delivered row, the line fires again" has "$out" "$WARN_LINE"

warn_turn 0.8 3 425000 7
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
warn_success
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: hook_success row alone is not delivery" has "$out" "$WARN_LINE"

warn_turn 0.8 3 425000 7
hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T" > /dev/null
warn_seen
warn_rep 0.8 3
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: same numbers re-sent re-arm the line" has "$out" "$WARN_LINE"

warn_turn 0.8 3 425000 7
hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T" > /dev/null
warn_pad
warn_rep 0.9 3
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: new estimate past the read window re-arms" has "$out" 'spent $1.70, 7 min of ~$0.90, 3 min.'

warn_turn 0.8 3 425000 7 claude-foo-1
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: unpriced spend counts time only" has "$out" 'Over estimate: spent cost —, 7 min of ~$0.80, 3 min.'

warn_turn 0.8 3 100000 7
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: spend under, time over still fires" has "$out" 'Over estimate: spent $0.40, 7 min of ~$0.80, 3 min.'

warn_turn 0.8 3 100000 3.2
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: under 1.5x the estimate, no line" lacks "$out" "Over estimate:"

warn_turn 1.6 8 425000 7
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: spend over by less than half, no line" lacks "$out" "Over estimate:"

warn_turn 0.2 1 100000 3
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: past 1.5x but under both notice levels, no line" lacks "$out" "Over estimate:"

warn_turn 0.8 3 100000 4.6
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: minutes print with one decimal, floor elapsed" has "$out" '4.6 min of ~$0.80, 3 min.'

warn_turn 0.8 3 100000 2
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: under the estimate, no line" lacks "$out" "Over estimate:"

for bad in 0 -1 '"2"'; do
  warn_turn "$bad" 3 425000 7
  out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
  check "bursar warn: invalid estimate $bad is no estimate" lacks "$out" "Over estimate:"
done

new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_spent 425000; warn_age 7
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: no estimate, no line" lacks "$out" "Over estimate:"

warn_turn 0.8 3 425000 7
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" agent_id=ag1 "transcript_path=$WARN_T")
check "bursar warn: subagent call gets no line" lacks "$out" "Over estimate:"
check_eq "bursar warn: subagent leaves the main warned id" undefined "$(state .turn.warnedId)"

warn_turn 0.8 3 425000 7
out=$(hook PreToolUse tool_name=Agent "transcript_path=$WARN_T")
check "bursar warn: Agent call gets the line" has "$out" "$WARN_LINE"

warn_turn 0.8 3 425000 7
out=$(hook PreToolUse tool_name=Skill tool_input.skill=superpowers:brainstorming "transcript_path=$WARN_T")
check "bursar warn: denied call is a deny" has "$out" '"permissionDecision":"deny"'
check "bursar warn: denied call has no line" lacks "$out" "Over estimate:"
check_eq "bursar warn: denied call sets no warned id" undefined "$(state .turn.warnedId)"
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: next allowed call gets the pending line" has "$out" "$WARN_LINE"

warn_turn 0.8 3 425000 7
printf '{"experimental":{"bursar":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "bursar warn: Bursar off, no line" lacks "$out" "Over estimate:"
new_session
hook PreToolUse tool_name=Agent "transcript_path=$WARN_T" > /dev/null
check "bursar warn: Bursar off, Agent leaves no trace row" [ ! -e "$CLAUDE_CONFIG_DIR/claudzilla-trace/$SID.rules-guard.jsonl" ]
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- bursar near limit ---
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
NOW=$(date +%s)
nfit() { printf '%s' "$1" > "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"; }
nacct() { printf "$1" > "$STATE/hud-acct-1a2b3c4d"; }
nls() { hook PreToolUse tool_name=Bash "tool_input.command=ls"; }
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
out=$(nls)
check "near: 5h with a ratio" has "$out" 'bursar: Near limit: 5h 94% used, 6% of plan quota left, resets in'
out=$(nls)
check "near: once per reset" lacks "$out" "Near limit:"
nacct "5h\t94\n5h_reset\t$((NOW + 3600))\n"
check "near: a new reset warns again" has "$(nls)" "Near limit:"
nacct "5h\t94\n5h_reset\t$((NOW + 3600))\nwk\t99\nwk_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3,"wk":2.4}}'
out=$(nls)
check "near: a new window names both" has "$out" "5h 9"
check "near: a new window names both (week)" has "$out" "week 99%"
ust 1a2b3c4d "5h\t40\n5h_reset\t$FUT\nwk\t99\nwk_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"wk":2.4}}'
check "near: week window" has "$(nls)" 'Near limit: week 99% used, 1% of plan quota left'
ust 1a2b3c4d "5h\t95\n5h_reset\t$FUT\n"
out=$(nls)
check "near: no ratio" has "$out" "Near limit: 5h 95%"
check "near: no ratio, no dollars" lacks "$out" '~$'
ust 1a2b3c4d "5h\t93\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
check "near: not near at 93%" lacks "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t95\n"
check "near: no reset, first call" has "$(nls)" "Near limit: 5h 95%"
check "near: no reset, once per session" lacks "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t94\n5h_reset\t$((NOW + 38*60 - 20))\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
check "near: reset text" has "$(nls)" "resets in 38m"
ust 1a2b3c4d "5h\t97\n5h_reset\t1\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
check "near: past reset is not near" lacks "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t92\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.25}}'
check "near: two dollars left is near" has "$(nls)" 'Near limit: 5h 92% used, 8% of plan quota left'
ust 1a2b3c4d "5h\t40\n5h_reset\t$FUT\n$PRO"; nfit '{"1a2b3c4d":{"5h":0}}'
check "near: fit 0 at 40% is quiet" lacks "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t96\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0}}'
out=$(nls)
check "near: fit 0, no tier" has "$out" "Near limit: 5h 96%"
check "near: fit 0, no tier, no dollars" lacks "$out" '~$'
ust 1a2b3c4d "5h\t96\n5h_reset\t$FUT\n$PRO"; nfit '{"1a2b3c4d":{"5h":0}}'
check "near: fit 0 falls back to the plan" has "$(nls)" 'Near limit: 5h 96% used, 4% of plan quota left'
ust 1a2b3c4d "5h\t96\n5h_reset\t$FUT\n$PRO"; nfit '{not json'
check "near: bad fit file falls back to the plan" has "$(nls)" 'Near limit: 5h 96% used, 4% of plan quota left'
ust -
check_eq "near: no account, silent" "" "$(nls)"
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
printf '{"experimental":{"bursar":true},"rulesGuard":{"rules":{"nearLimit":"continue"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
check "near: continue still warns" has "$(nls)" "Near limit: 5h 94%"
printf '{"experimental":{"bursar":false}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
check "near: Bursar off, no line" lacks "$(nls)" "Near limit:"
printf '{"experimental":{"bursar":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
check "near: subagent call gets no line" lacks "$(hook PreToolUse tool_name=Bash "tool_input.command=ls" agent_id=ag1)" "Near limit:"
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
out=$(hook PreToolUse tool_name=Skill tool_input.skill=superpowers:brainstorming)
check "near: denied call is a deny" denied "$out"
check "near: denied call has no line" lacks "$out" "Near limit:"
check "near: next allowed call gets the line" has "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
check "near: Agent call gets the line" has "$(hook PreToolUse tool_name=Agent)" "Near limit:"
warn_turn 0.8 3 425000 7
printf 'acct\t1a2b3c4d\n' > "$STATE/hud-$SID"; nacct "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
out=$(hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T")
check "near: both lines present" has "$out" "$WARN_LINE"
check "near: Over estimate comes first" bash -c '[[ $1 == *"Over estimate:"*"Near limit:"* ]]' _ "$out"
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
check "near: before a prompt" has "$(nls)" "Near limit:"
hook UserPromptSubmit prompt=q >/dev/null
check "near: a typed prompt keeps the state" lacks "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t95\n"
check "near: no reset, before a prompt" has "$(nls)" "Near limit:"
hook UserPromptSubmit prompt=q >/dev/null
check "near: no reset, a typed prompt keeps the state" lacks "$(nls)" "Near limit:"
base=$(( (NOW/60 + 60) * 60 ))
ust 1a2b3c4d "5h\t94\n5h_reset\t$((base - 1))\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
check "near: minute edge, first call" has "$(nls)" "Near limit:"
nacct "5h\t94\n5h_reset\t$((base + 1))\n"
check "near: 2 s of drift is the same reset" lacks "$(nls)" "Near limit:"
nacct "5h\t94\n5h_reset\t$((base + 3600))\n"
check "near: an hour later is a new reset" has "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
NR=$(repo); printf 1 > "$NR/a.txt"; git -C "$NR" add a.txt; git -C "$NR" -c user.name=t -c user.email=t@t commit -qm a; printf 2 > "$NR/a.txt"
out=$(cd "$NR" && sh_ 'git reset --hard')
check "near: asked call is an ask" asked "$out"
check "near: asked call has no line" lacks "$out" "Near limit:"
check "near: next call gets the line" has "$(nls)" "Near limit:"
ust 1a2b3c4d "5h\t97\n5h_reset\t$FUT\n"; rm -f "$STATE/hud-acct-1a2b3c4d"
check_eq "near: missing account file, silent" "" "$(nls)"
ust 1a2b3c4d "5h\t94\n5h_reset\t$FUT\n"; nfit '{"1a2b3c4d":{"5h":0.3}}'
node -e 'const f=process.argv[1],fs=require("fs");let j={};try{j=JSON.parse(fs.readFileSync(f))}catch{}j.nearWarned=5;fs.writeFileSync(f,JSON.stringify(j))' "$STATE/$SID.json"
out=$(sh_ 'git push --force')
check "near: bad nearWarned, deny gates still run" denied "$out"
check "near: bad nearWarned, next call gets the line" has "$(nls)" "Near limit:"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla-fit.json"

# --- bursar end: flags at Stop ---
warn_turn 0.8 3 425000 7
hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T" > /dev/null
warn_seen
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: flag when the line fired and no new estimate came" has "$(state .flags)" "passed the estimate and sent no new one"

warn_turn 0.8 3 425000 7
hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T" > /dev/null
warn_seen
warn_rep 0.9 3
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: no flag with a new estimate after the line" lacks "$(state .flags)" "passed the estimate"

warn_turn 0.8 3 425000 7
hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T" > /dev/null
warn_pad
warn_rep 0.9 3
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: new estimate past the read window gets no false flag" lacks "$(state .flags)" "passed the estimate"

warn_turn 0.8 3 425000 7
hook PreToolUse tool_name=Bash "tool_input.command=ls" "transcript_path=$WARN_T" > /dev/null
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: no flag when the line was never delivered" lacks "$(state .flags)" "passed the estimate"

warn_turn 0.8 3 425000 7
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: no flag when the line never fired" lacks "$(state .flags)" "passed the estimate"

new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_rep 1 12; warn_rep 6 12; tool >> "$WARN_T"
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: last estimate above the ask level, tool after it" has "$(state .flags)" 'went on with a new ~$6.00 estimate above the ask level without asking'

new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_rep 1 12; warn_rep 6 12
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: no tool after the last estimate, no ask flag" lacks "$(state .flags)" "went on with"

new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_rep 6 12; tool >> "$WARN_T"; warn_rep 7 12; tool >> "$WARN_T"
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: first-estimate ask flag is kept" has "$(state .flags)" 'started a ~$6.00 job above the ask level without asking'
check "bursar end: no second ask flag for the same turn" lacks "$(state .flags)" "went on with"

# the previous turn's last estimate covers the new ask check (same session)
new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_rep 5 12; hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
hook UserPromptSubmit prompt=q2 "transcript_path=$WARN_T" > /dev/null
warn_rep 1 12; warn_rep 6 12; tool >> "$WARN_T"
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: previous last estimate covers the new ask check" lacks "$(state .flags)" "went on with"

# a priced go-ahead covers a total up to twice its price
new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_rep 6 12; hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
hook UserPromptSubmit prompt=go "transcript_path=$WARN_T" > /dev/null
warn_rep 6 12; warn_rep 11 12; tool >> "$WARN_T"
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: under twice the approved price, no ask flag" lacks "$(state .flags)" "went on with"
hook UserPromptSubmit prompt=go "transcript_path=$WARN_T" > /dev/null
warn_rep 11 12; warn_rep 23 12; tool >> "$WARN_T"
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: past twice the approved price, ask flag" has "$(state .flags)" "went on with"
new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_rep 4 12; hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
hook UserPromptSubmit prompt=q2 "transcript_path=$WARN_T" > /dev/null
warn_rep 1 12; warn_rep 7 12; tool >> "$WARN_T"
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: an estimate nobody had to approve does not double" has "$(state .flags)" "went on with"

# the previous turn's last estimate beyond the head window still covers
new_session; rep "{$R}" > "$WARN_T"; hook UserPromptSubmit prompt=q "transcript_path=$WARN_T" > /dev/null
warn_rep 5 12; warn_pad; warn_rep 20 12
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
hook UserPromptSubmit prompt=q2 "transcript_path=$WARN_T" > /dev/null
warn_rep 1 12; warn_rep 12 12; tool >> "$WARN_T"
hook Stop last_assistant_message=hi "transcript_path=$WARN_T" > /dev/null
check "bursar end: previous last estimate past the head window covers the ask check" lacks "$(state .flags)" "went on with"

# --- vigil: Claude's own git commands do not change links ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VL=$(repo); mkdir "$VL/sub"; ln -sfn "$VL" "$CLAUDE_CONFIG_DIR/vlink1"; ln -sfn "$VL/sub" "$CLAUDE_CONFIG_DIR/vlink2"
vlp() { (cd "$VL" && hook PreToolUse tool_name=Bash "tool_input.command=${1:-echo hi}"); }
new_session; (cd "$VL" && hook UserPromptSubmit prompt=hi >/dev/null)
vlp "git commit -m own" >/dev/null
vgit "$VL" commit -q --allow-empty -m own
(cd "$VL" && hook PostToolUse tool_name=Bash "tool_input.command=git commit -m own" >/dev/null)
out=$(vlp)
check_eq "link: own commit in the linked repo gives no link note" 0 "$(grep -c 'vlink' <<<"$out")"
vgit "$VL" commit -q --allow-empty -m foreign
out=$(vlp)
check "link: a commit by another actor still gives the link note" has "$out" "changed (vlink1, vlink2)"
rm -f "$CLAUDE_CONFIG_DIR/vlink1" "$CLAUDE_CONFIG_DIR/vlink2" "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: sign-in fingerprint ignores token refreshes ---
VCR=$(repo); VCD="$TMP/vcred"; mkdir -p "$VCD"
vcreds() { printf '{"claudeAiOauth":{"accessToken":"%s","accountUuid":"%s","organizationUuid":"o1"}}' "$1" "$2" > "$VCD/.credentials.json"; vk "$(vfp fp "$VCR" "$VCD")" creds; }
c1=$(vcreds tokA acct1); c2=$(vcreds tokB acct1); c3=$(vcreds tokA acct2)
check_eq "creds: same ids with a different token give the same fingerprint" "$c1" "$c2"
check "creds: a different accountUuid gives a different fingerprint" [ "$c1" != "$c3" ]
printf '{"claudeAiOauth":{"accessToken":"x"}}' > "$VCD/.credentials.json"
check "creds: a file with no ids still gives a stable digest" [ "$(vk "$(vfp fp "$VCR" "$VCD")" creds)" = "$(vk "$(vfp fp "$VCR" "$VCD")" creds)" ] && [ "$(vk "$(vfp fp "$VCR" "$VCD")" creds)" != absent ]

# --- vigil: Claude's own deletes give no note; another actor's delete gives one line ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VD2=$(repo); VDT="/tmp/vdel-$$"; mkdir -p "$VDT/sub"
vdp() { (cd "$VD2" && hook PreToolUse tool_name=Bash "tool_input.command=${1:-echo hi}"); }
vdpost() { (cd "$VD2" && hook PostToolUse tool_name=Bash "tool_input.command=$1" >/dev/null); }
vdlines() { grep -c 'Changed since' <<<"$1"; }
new_session; (cd "$VD2" && hook UserPromptSubmit prompt=hi >/dev/null)
echo x > "$VDT/x"; vdpost "cat $VDT/x"
rm -f "$VDT/x"; vdpost "rm $VDT/x"
check_eq "delete: read /tmp/x then own rm gives no note" 0 "$(vdlines "$(vdp)")"
echo y > "$VDT/sub/y"; vdpost "cat $VDT/sub/y"
rm -rf "$VDT/sub"; vdpost "rm -rf $VDT/sub"
check_eq "delete: read a file under a dir then own rm -rf of the dir gives no note" 0 "$(vdlines "$(vdp)")"
git -C "$VD2" worktree add -q -b vdw "$VDT/wt"; vdpost "ls $VDT/wt"
git -C "$VD2" worktree remove --force "$VDT/wt"; vdpost "git worktree remove --force $VDT/wt"
check_eq "delete: own git worktree remove gives no note about the path" 0 "$(grep -c "$VDT/wt" <<<"$(vdp)")"
mkdir -p "$VD2/sub"; echo q > "$VD2/sub/q"; vdpost "cat $VD2/sub/q"
vdpost "git -C $REPOS worktree remove sub"
check_eq "delete: git -C <other> worktree remove <rel> keeps reads under ./<rel>" 1 "$(vs "x.reads.filter(r=>r.key==='file:$VD2/sub/q').length")"
vdpost "git worktree remove sub"
check_eq "delete: git worktree remove <rel> from the cwd drops reads under it" 0 "$(vs "x.reads.filter(r=>r.key==='file:$VD2/sub/q').length")"
echo z > "$VDT/z"; vdpost "cat $VDT/z"
rm -f "$VDT/z"
out=$(vdp)
check_eq "delete: another actor's delete of a read /tmp file gives exactly one line" 1 "$(grep -o "$VDT/z" <<<"$out" | wc -l | tr -d " ")"
check "delete: that one line says the file no longer exists" has "$out" "$VDT/z no longer exists"
rm -rf "$VDT" "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: link refresh follows HEAD of the repo the link points into ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VL2=$(repo); ln -sfn "$VL2" "$CLAUDE_CONFIG_DIR/vlk1"
vlq() { (cd "$VL2" && hook PreToolUse tool_name=Bash "tool_input.command=echo hi"); }
new_session; (cd "$VL2" && hook UserPromptSubmit prompt=hi >/dev/null)
vgit "$VL2" commit -q --allow-empty -m foreign
(cd "$VL2" && hook PostToolUse tool_name=Bash "tool_input.command=git add x" >/dev/null)
check "link: own git add does not hide another actor's commit" has "$(vlq)" "link vlk1 changed"
VO=$(repo); VN2="$VO/vendor/x"; mkdir -p "$VN2"; git -C "$VN2" init -q -b main; vgit "$VN2" commit -q --allow-empty -m i
ln -sfn "$VO" "$CLAUDE_CONFIG_DIR/vlk2"; ln -sfn "$VN2" "$CLAUDE_CONFIG_DIR/vlk3"
vlo() { (cd "$VO" && hook PreToolUse tool_name=Bash "tool_input.command=echo hi"); }
new_session; (cd "$VO" && hook UserPromptSubmit prompt=hi >/dev/null)
vgit "$VN2" commit -q --allow-empty -m foreign
vgit "$VO" commit -q --allow-empty -m own
(cd "$VO" && hook PostToolUse tool_name=Bash "tool_input.command=git commit -m own" >/dev/null)
out=$(vlo)
check "link: own commit in the outer repo keeps a nested repo's link change" has "$out" "link vlk3 changed"
check_eq "link: own commit in the outer repo refreshes its own link" 0 "$(grep -c 'link vlk2' <<<"$out")"
rm -f "$CLAUDE_CONFIG_DIR/vlk1" "$CLAUDE_CONFIG_DIR/vlk2" "$CLAUDE_CONFIG_DIR/vlk3" "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: notes change line ---
printf '{"experimental":{"vigil":true,"stylus":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
NV=$(repo); NVT="$TMP/nv"; mkdir -p "$NV/.claude/notes" "$NVT"; : > "$NVT/t.jsonl"
printf 'a\n' > "$NV/.claude/notes/a.txt"; printf 'b\n' > "$NV/.claude/notes/b.txt"
nvp() { (cd "$NV" && hook UserPromptSubmit prompt=hi "transcript_path=$NVT/t.jsonl"); }
nvb() { (cd "$NV" && hook PreToolUse tool_name=Bash "tool_input.command=$1" "transcript_path=$NVT/t.jsonl" >/dev/null); }
nvpost() { (cd "$NV" && hook PostToolUse tool_name=Bash "tool_input.command=$1" "transcript_path=$NVT/t.jsonl" >/dev/null); }
new_session; NVS=$SID; nvp >/dev/null
printf 'x\n' > "$NV/.claude/notes/ext.txt"
check "stylus vigil: note changed outside the session is reported" has "$(nvp)" "1 note changed (ext.txt)."
printf 'm\n' > "$NV/.claude/notes/ext.md"
check "stylus vigil: a change to a .md note gives a note line" has "$(nvp)" "1 note changed (ext.md)."
(cd "$NV" && hook PreToolUse tool_name=Write "tool_input.file_path=$NV/.claude/notes/b.txt" "transcript_path=$NVT/t.jsonl" >/dev/null)
printf 'b2\n' > "$NV/.claude/notes/b.txt"; (cd "$NV" && hook Stop last_assistant_message=hi "transcript_path=$NVT/t.jsonl" >/dev/null); printf 'y\n' > "$NV/.claude/notes/y.txt"
out=$(nvp)
check "stylus vigil: a foreign note beside own Write is reported" has "$out" "1 note changed (y.txt)."
check_eq "stylus vigil: own Write not reported" 0 "$(grep -c 'b.txt' <<<"$out")"
nvb "rm $NV/.claude/notes/a.txt"; rm -f "$NV/.claude/notes/a.txt"; nvpost "rm $NV/.claude/notes/a.txt"
printf 'z\n' > "$NV/.claude/notes/z.txt"; out=$(nvp)
check "stylus vigil: a foreign note beside own rm is reported" has "$out" "1 note changed (z.txt)."
check_eq "stylus vigil: own rm not reported" 0 "$(grep -c 'a.txt' <<<"$out")"
printf 'c\n' > "$NV/.claude/notes/c.txt"; nvpost "cat $NV/.claude/notes/c.txt"
printf 'c2\n' > "$NV/.claude/notes/c.txt"; out=$(nvp)
check "stylus vigil: a note read with cat and changed is one note line" has "$out" "1 note changed (c.txt)."
check_eq "stylus vigil: that change gives no file line" 0 "$(grep -c '.claude/notes/c.txt changed' <<<"$out")"
printf 'd\n' > "$NV/.claude/notes/d.txt"; nvp >/dev/null; mkdir -p "$NV/.claude/notes/.trash"
DMV="mv $NV/.claude/notes/d.txt '$NV/.claude/notes/.trash/20261221-101010 d.txt'"
nvb "$DMV"; eval "$DMV"; nvpost "$DMV"
printf 'w\n' > "$NV/.claude/notes/w.txt"; out=$(nvp)
check "stylus vigil: a foreign note beside own mv to the trash is reported" has "$out" "1 note changed (w.txt)."
check_eq "stylus vigil: own mv to the trash not reported" 0 "$(grep -c 'd.txt' <<<"$out")"
NF=$(repo); NFT="$TMP/nf"; mkdir -p "$NFT"; : > "$NFT/t.jsonl"; new_session
(cd "$NF" && hook UserPromptSubmit prompt=hi "transcript_path=$NFT/t.jsonl" >/dev/null)
(cd "$NF" && hook PreToolUse tool_name=Write "tool_input.file_path=$NF/.claude/notes/first.txt" "transcript_path=$NFT/t.jsonl" >/dev/null)
mkdir -p "$NF/.claude/notes"; printf 'f\n' > "$NF/.claude/notes/first.txt"; (cd "$NF" && hook Stop last_assistant_message=hi "transcript_path=$NFT/t.jsonl" >/dev/null); printf 'o\n' > "$NF/.claude/notes/other.txt"
out=$(cd "$NF" && hook UserPromptSubmit prompt=hi "transcript_path=$NFT/t.jsonl")
check "stylus vigil: a foreign note in a new folder is reported" has "$out" "1 note changed (other.txt)."
check_eq "stylus vigil: own first note in a new folder not reported" 0 "$(grep -c 'first.txt' <<<"$out")"
SID=$NVS
(cd "$NV" && hook PreToolUse tool_name=Write "tool_input.file_path=$NV/.claude/notes/b.txt" "transcript_path=$NVT/t.jsonl" >/dev/null)
printf 'b3\n' > "$NV/.claude/notes/b.txt"
check "stylus vigil: an edit after an unlanded own Write is reported" has "$(nvp)" "1 note changed (b.txt)."
printf 'g\n' > "$NV/.claude/notes/g.txt"
mkdir -p "$NV/nested"; git -C "$NV/nested" init -q; printf '{"cwd":"%s"}\n' "$NV" > "$NVT/nested.jsonl"
check "stylus vigil: a cd into a nested repo keeps the start folder" has "$(cd "$NV/nested" && hook UserPromptSubmit prompt=hi "transcript_path=$NVT/nested.jsonl")" "1 note changed (g.txt)."
check_eq "stylus vigil: the home folder gives no repeat line" 0 "$(grep -c 'note.* changed' <<<"$(nvp)")"
printf 'h\n' > "$NV/.claude/notes/h.txt"
mcfg '{"experimental":{"vigil":true,"stylus":false}}'
check_eq "stylus vigil: stylus off gives no note line" 0 "$(grep -c 'note.* changed' <<<"$(nvp)")"
mcfg '{"experimental":{"vigil":false,"stylus":true}}'
check_eq "stylus vigil: vigil off gives no note line" 0 "$(grep -c 'note.* changed' <<<"$(nvp)")"
check "stylus: a typed prompt gets the note reminder" has "$(nvp)" "Stylus: this reply leaves a waiting ask"
check "stylus: the reminder keeps a note that waits on a person" has "$(nvp)" "a leftover waits on a person and is not optional or on hold → keep the note"
check_eq "stylus: a notification gets no note reminder" 0 "$(cd "$NV" && hook UserPromptSubmit 'prompt=<task-notification>x</task-notification>' "transcript_path=$NVT/t.jsonl" | grep -c 'Stylus:')"
mcfg '{"experimental":{"stylus":false}}'
check_eq "stylus: off gives no note reminder" 0 "$(grep -c 'Stylus:' <<<"$(nvp)")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

# --- vigil: full-path git and gh ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
vkmk; new_session; vkp >/dev/null
vgit "$VK" switch -qc topic
check "full path: /usr/bin/git merge is denied after a foreign switch" denied "$(vkb "/usr/bin/git merge --ff-only origin/main")"
vkmk; new_session; vkp >/dev/null
vkrun "/usr/bin/git switch -qc own"
check_eq "full path: own /usr/bin/git switch, then git merge is allowed" 0 "$(blocked "$(vkb "git merge --ff-only origin/main")")"
vkmk; new_session; vkp >/dev/null
vkrun "env /usr/bin/git switch -qc own"
check_eq "wrapper: own env /usr/bin/git switch, then git merge is allowed" 0 "$(blocked "$(vkb "git merge --ff-only origin/main")")"
check_eq "full path: echo /usr/bin/git merge is not a git call" 0 "$(blocked "$(vkb "echo /usr/bin/git merge x")")"

# --- vigil: log keys ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
vlk() { node --input-type=module -e 'import * as v from "'"$VIG"'"; const [m, k, d] = process.argv.slice(1); process.stdout.write(String(m === "log" ? v.logKeyOf(k, v.repoOf(d)) : m))' "$@"; }
VR=$(repo); VW="$REPOS/wtl-$$"; vgit "$VR" worktree add -q -b wt1 "$VW"
C=$(cd "$VR/.git" && pwd -P)
check_eq "logkey: branch ref uses the common dir" "ref:$C:main" "$(vlk log "ref:$VR:main" "$VR")"
check_eq "logkey: a worktree's branch ref equals the clone's" "ref:$C:main" "$(vlk log "ref:$VW:main" "$VW")"
check_eq "logkey: remote ref keeps a slashed branch" "remote:$C:origin/feat/x" "$(vlk log "remote:$VW:origin/feat/x" "$VW")"
check_eq "logkey: worktree list uses the common dir" "worktrees:$C" "$(vlk log "worktrees:$VW" "$VW")"
check_eq "logkey: a HEAD key is unchanged" "head:$VW" "$(vlk log "head:$VW" "$VW")"
check "logkey: HEAD keys stay per worktree" [ "$(vlk log "head:$VR" "$VR")" != "$(vlk log "head:$VW" "$VW")" ]
check_eq "logkey: a link key has no log form" null "$(vlk log "link:x" "$VR")"

# --- vigil: action log module ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
# va <js> [args]: run js with the module as `a`, node:fs as `fs`, a fresh log folder as `dir` and the args as `x`
va() { node --input-type=module -e 'import * as a from "'"$REPO"'/claude/hooks/actions.mjs"; import * as fs from "node:fs";
const [dir, ...x] = process.argv.slice(1), NOW = Date.UTC(2026, 0, 2, 12), DAY = 864e5, f = (t = NOW) => `${dir}/actions-${a.day(t)}.jsonl`;
const rec = (sid, k) => ({ sid, kind: k, keys: [k] }), kinds = (r) => r.recs.map((e) => e.kind).join();
const out = (...v) => process.stdout.write(v.join(" "));
'"$1" "$(mktemp -d "$TMP/act.XXXX")" "${@:2}"
}
check_eq "append: one line with t, sid, kind, keys" "{\"t\":$(node -p 'Date.UTC(2026,0,2,12)'),\"sid\":\"s\",\"kind\":\"git\",\"keys\":[\"git\"]}|600" "$(va 'a.append(dir, rec("s", "git"), NOW); out(fs.readFileSync(f(), "utf8").replace("\n", "|") + (fs.statSync(f()).mode & 0o777).toString(8))')"
check "append: a day file that is a directory is silent and does not throw" silent va 'fs.mkdirSync(f()); a.append(dir, rec("s", "git"), NOW)'
check_eq "readNew: an unfinished last line is held back" "0 0" "$(va 'fs.writeFileSync(f(), "{\"sid\":\"o\""); const r = a.readNew(dir, { day: a.day(NOW), pos: 0 }, "me", NOW); out(r.recs.length, r.cur.pos)')"
# Assigned first: bash 3.2 (macOS) brace-expands {a,b} inside an argument's "$(...)".
got="$(va 'a.append(dir, rec("o", "é漢🦖"), NOW); fs.appendFileSync(f(), "{\"sid\":\"o\",\"kind\":\"next\""); const one = a.readNew(dir, { day: a.day(NOW), pos: 0 }, "me", NOW); fs.appendFileSync(f(), "}\n"); const two = a.readNew(dir, one.cur, "me", NOW); out(kinds(one), kinds(two), two.cur.pos === fs.statSync(f()).size)')"
check_eq "readNew: once its newline is written the line is read" "é漢🦖 next true" "$got"
check_eq "readNew: a missing file gives no lines" "0 0" "$(va 'const r = a.readNew(dir, a.startCursor(dir, NOW), "me", NOW); out(r.recs.length, r.cur.pos)')"
check_eq "startCursor: points at the end of today's file" "b" "$(va 'a.append(dir, rec("o", "é"), NOW); const c = a.startCursor(dir, NOW); a.append(dir, rec("o", "b"), NOW); out(kinds(a.readNew(dir, c, "me", NOW)))')"
check_eq "readNew: own session lines are dropped" "theirs" "$(va 'a.append(dir, rec("me", "mine"), NOW); a.append(dir, rec("o", "theirs"), NOW); out(kinds(a.readNew(dir, { day: a.day(NOW), pos: 0 }, "me", NOW)))')"
check_eq "readNew: a day change reads the old file's rest, then the new day" "a,b true" "$(va 'const y = NOW - DAY; a.append(dir, rec("o", "seen"), y); const c = a.startCursor(dir, y); a.append(dir, rec("o", "a"), y); a.append(dir, rec("o", "b"), NOW); const r = a.readNew(dir, c, "me", NOW); out(kinds(r), r.cur.day === a.day(NOW) && r.cur.pos === fs.statSync(f()).size)')"
check_eq "readNew: every day since the cursor is read, the first from its position" "a,b,c,d" "$(va 'const y = NOW - 3 * DAY; a.append(dir, rec("o", "seen"), y); const c = a.startCursor(dir, y); a.append(dir, rec("o", "a"), y); a.append(dir, rec("o", "b"), NOW - 2 * DAY); a.append(dir, rec("o", "c"), NOW - DAY); a.append(dir, rec("o", "d"), NOW); out(kinds(a.readNew(dir, c, "me", NOW)))')"
check_eq "readNew: past 1 MiB it reads the last 1 MiB, whole lines only" "1048 52 1099 1100000" "$(va 'for (let i = 0; i < 1100; i++) { const s = JSON.stringify({ sid: "o", i: 1000 + i, p: "" }); fs.appendFileSync(f(), s.replace("\"p\":\"", "\"p\":\"" + "x".repeat(999 - s.length)) + "\n"); } const r = a.readNew(dir, { day: a.day(NOW), pos: 0 }, "me", NOW); out(r.recs.length, r.recs[0].i - 1000, r.recs.at(-1).i - 1000, r.cur.pos)')"
check_eq "findLines: every sid since the time, across days" "b,c" "$(va 'a.append(dir, rec("o", "a"), NOW - DAY - 1); a.append(dir, rec("o", "b"), NOW - DAY); a.append(dir, rec("me", "c"), NOW); out(a.findLines(dir, NOW - DAY, NOW).map((e) => e.kind).join())')"
check_eq "append: a line still 4096 bytes or more is not written" 0 "$(va 'a.append(dir, { ...rec("s", "git"), keys: ["é".repeat(2100)] }, NOW); out(fs.readdirSync(dir).length)')"
check_eq "sessionName: the matching session file's name" "itsm-c4" "$(va 'fs.mkdirSync(`${dir}/sessions`); fs.writeFileSync(`${dir}/sessions/1.json`, "{bad"); fs.writeFileSync(`${dir}/sessions/2.json`, JSON.stringify({ sessionId: "s7", name: "" })); fs.writeFileSync(`${dir}/sessions/3.json`, JSON.stringify({ sessionId: "s7", name: "itsm-c4" })); out(a.sessionName(dir, "s7"))')"
check_eq "sessionName: no file or bad JSON gives empty" "||" "$(va 'const none = a.sessionName(dir, "s7"); fs.mkdirSync(`${dir}/sessions`); fs.writeFileSync(`${dir}/sessions/1.json`, "{bad"); out(`${none}|${a.sessionName(dir, "s7")}|`)')"
check_eq "prune: a file 8 days old is removed, one 6 days old stays" "1 true" "$(va 'a.append(dir, rec("s", "old"), NOW - 8 * DAY); a.append(dir, rec("s", "new"), NOW - 6 * DAY); a.prune(dir, NOW); out(fs.readdirSync(dir).length, fs.existsSync(f(NOW - 6 * DAY)))')"
vkmk; new_session; mkdir -p "$STATE"; old="$STATE/actions-$(node -p "new Date(Date.now()-9*864e5).toISOString().slice(0,10)").jsonl"; : > "$old"; vkp >/dev/null
check "prune: the first prompt removes a 9-day-old action file" [ ! -e "$old" ]

# --- vigil: action log, git and messages ---
rm -f "$STATE"/actions-*
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
VKT="$TMP/vigil-log.jsonl"; : > "$VKT"
own() { cat "$STATE"/actions-*.jsonl 2>/dev/null | grep "\"sid\":\"$SID\"" || true; }
vkmk; new_session; vkp >/dev/null; vkrun "git commit -q --allow-empty -m own"
check_eq "git: an own commit writes one line" 1 "$(own | wc -l | tr -d ' ')"
check "git: the line has the HEAD key" has "$(own)" "head:$VK"
check "git: the line has the common-dir branch key" has "$(own)" "ref:$(cd "$VK/.git" && pwd -P):main"
vkmk; new_session; vkp >/dev/null; vgit "$VK" switch -qc foreignX; vkrun "git status"
check_eq "git status after a foreign switch writes no line" 0 "$(own | wc -l | tr -d ' ')"
vkmk; new_session; vkp >/dev/null; vkrun "git switch -q main"
check_eq "git switch to the current branch writes no line" 0 "$(own | wc -l | tr -d ' ')"
vkmk; new_session; vkp >/dev/null
vgit "$VKX" commit -q --allow-empty -m foreign; vgit "$VKX" push -q origin main; vgit "$VK" fetch -q origin
vkrun "git push origin main"
check_eq "push after a foreign fetch writes no remote line" 0 "$(own | wc -l | tr -d ' ')"
# a foreign ref the block check ignores, so the call runs and only the before value keeps it out
vkmk; new_session; vkp >/dev/null; vgit "$VKX" push -q origin main:other; vgit "$VK" fetch -q origin
vkrun "git push -q origin main"
check_eq "an allowed push claims no foreign remote ref" 0 "$(own | wc -l | tr -d ' ')"
vkmk; new_session; vkp >/dev/null; W=$(repo)
vkrun "git -C $W switch -q main"
check_eq "a no-op git -C W switch on a new repo writes no line" 0 "$(own | wc -l | tr -d ' ')"
vkmk; new_session; vkp >/dev/null
vkb "git commit -qm fail && false" >/dev/null
(cd "$VK" && git commit -q --allow-empty -m fail)
(cd "$VK" && hook PostToolUseFailure tool_name=Bash "tool_input.command=git commit -qm fail && false" "error=Exit code 1" "transcript_path=$VKT" >/dev/null)
check_eq "failed command still logs its commit" 1 "$(own | wc -l | tr -d ' ')"
vkid() { (cd "$VK" && hook "$1" tool_name=Bash "tool_use_id=$2" "tool_input.command=$3" "transcript_path=$VKT" >/dev/null); }
vkcalls() { node -p "Object.keys(require('$STATE/vigil-$SID.json').calls ?? {}).join()"; }
vkmk; new_session; vkp >/dev/null
vkid PreToolUse t1 "git commit -qm par"; vkid PreToolUse t2 "ls"
check_eq "only a git write stores a call entry" t1 "$(vkcalls)"
(cd "$VK" && git commit -q --allow-empty -m par)
vkid PostToolUse t2 "ls"; vkid PostToolUse t1 "git commit -qm par"
check_eq "a parallel ls keeps the commit's line" 1 "$(own | wc -l | tr -d ' ')"
check_eq "the post hook drops its call entry" "" "$(vkcalls)"
for i in $(seq 1 22); do vkid PreToolUse "c$i" "git commit -qm x"; done
check_eq "only the newest 20 call entries are kept" "$(seq -f 'c%g' 3 22 | paste -sd, -)" "$(vkcalls)"
vkmk; new_session; vkp >/dev/null; vgit "$VK" switch -qc away; vkid PreToolUse d1 "git commit -qm no"
check_eq "a denied call keeps no entry" "" "$(vkcalls)"
vkmk; new_session; vkp >/dev/null; vkid PreToolUse d2 "git commit -qm 'x https://claude.ai/code/session_1'"
check_eq "a call a guard rule denied keeps no entry" "" "$(vkcalls)"
vkmk; new_session; vkp >/dev/null
node -e 'const f=process.argv[1],fs=require("fs"),j=JSON.parse(fs.readFileSync(f));for(const v of Object.values(j.snap))v.seen-=2*864e5;fs.writeFileSync(f,JSON.stringify(j))' "$STATE/vigil-$SID.json"
vgit "$VK" switch -qc other-day
check "a change last seen on another day shows the date" has "$(vkp)" "last saw it at $(node -p 'new Date(Date.now()-2*864e5).toLocaleDateString("en",{month:"short",day:"numeric"})') "
# a background call returns before git moves anything, so its change lands after PostToolUse
vkbg() { vkid PreToolUse "$1" "$2"; (cd "$VK" && hook PostToolUse tool_name=Bash "tool_use_id=$1" "tool_input.command=$2" tool_input.run_in_background=true "transcript_path=$VKT" >/dev/null); }
vkstop() { (cd "$VK" && hook Stop last_assistant_message=hi "transcript_path=$VKT" >/dev/null); }
vkdone() { vkp "<task-notification>
<task-id>x</task-id>
<tool-use-id>$1</tool-use-id>" >/dev/null; }
vkahead() { vgit "$VKX" commit -q --allow-empty -m remote; vgit "$VKX" push -q origin main; }
BGP="git pull -q --ff-only origin main"
vkmk; vkahead; new_session; vkp >/dev/null; B=$SID; new_session; vkp >/dev/null
vkbg bg1 "$BGP"; git -C "$VK" pull -q --ff-only origin main
check_eq "background pull: its own session gets no warning" 0 "$(vkp | grep -c 'new commits')"
check_eq "background pull: nor a block" 0 "$(blocked "$(vkb "git commit -qm x")")"
check_eq "background pull: one line in the log" 1 "$(own | wc -l | tr -d ' ')"
check "background pull: with the branch key" has "$(own)" "ref:$(cd "$VK/.git" && pwd -P):main"
A=$SID; SID=$B; check "background pull: another session's warning names it" has "$(vkp)" "main has new commits, by session $A"; SID=$A
vkdone bg1; vgit "$VK" commit -q --allow-empty -m foreign
check "background pull: once finished, a later foreign commit warns" has "$(vkp)" "main has new commits"
vkmk; vkahead; new_session; vkp >/dev/null; vkbg bg2 "$BGP"; git -C "$VK" pull -q --ff-only origin main; vkstop
check_eq "background pull: the end of the turn logs it" 1 "$(own | wc -l | tr -d ' ')"
vkmk; vkahead; new_session; vkp >/dev/null; vkbg bg3 "$BGP"; git -C "$VK" pull -q --ff-only origin main; vkdone bg3
check_eq "background pull: its finish notice logs it" 1 "$(own | wc -l | tr -d ' ')"
vkmk; new_session; vkp >/dev/null; A=$SID; vkbg bg4 "$BGP"
new_session; vkp >/dev/null; vkrun "git commit -q --allow-empty -m theirs"; B=$SID; SID=$A
check "background pull: a commit another session logged still warns" has "$(vkp)" "main has new commits, by session $B"
check_eq "background pull: and is not claimed" 0 "$(own | wc -l | tr -d ' ')"
vkmk; new_session; vkp >/dev/null; vkbg bg6 "$BGP"; vgit "$VK" commit -q --allow-empty -m foreign
node -e 'const fs=require("fs"),f=process.argv[1],s=JSON.parse(fs.readFileSync(f));s.bg.bg6.at-=11*60e3;fs.writeFileSync(f,JSON.stringify(s))' "$STATE/vigil-$SID.json"
check "background pull: after 10 min with no finish notice, a commit warns" has "$(vkp)" "main has new commits"
vkmk; vkahead; new_session; vkp >/dev/null; vkbg bg5 "git fetch -q origin"; git -C "$VK" fetch -q origin
check_eq "background fetch: no block on the ref it moved" 0 "$(blocked "$(vkb "git push -q origin main")")"
check_eq "background fetch: no line, as in the foreground" 0 "$(own | wc -l | tr -d ' ')"
# another session logs its commit only once its call ends, so the log alone cannot tell whose move it is
vkmk; new_session; vkp >/dev/null; vkbg bg7 "$BGP"; vgit "$VK" commit -q --allow-empty -m unlogged
check_eq "background pull: a commit nobody logged yet still blocks" 1 "$(blocked "$(vkb "git commit -qm x")")"
check_eq "background pull: and gets no line" 0 "$(own | wc -l | tr -d ' ')"
BGR="git pull -q --rebase origin main"
vkmk; vkahead; new_session; vkp >/dev/null; vkbg bg8 "$BGR"; vkrun "git commit -q --allow-empty -m mine"
check_eq "background pull: an own commit meanwhile gets one line" 1 "$(own | wc -l | tr -d ' ')"
vgit "$VK" pull -q --rebase origin main
check_eq "background pull: landing after an own commit does not block" 0 "$(blocked "$(vkb "git commit -qm x")")"
check_eq "background pull: and gets its own line" 2 "$(own | wc -l | tr -d ' ')"
vkmk; vkahead; new_session; vkp >/dev/null; A=$SID; vkbg bg9 "$BGR"
new_session; vkp >/dev/null; vkrun "git commit -q --allow-empty -m theirs"; SID=$A; vkp >/dev/null
vgit "$VK" pull -q --rebase origin main
check_eq "background pull: landing after another session's commit does not block" 0 "$(blocked "$(vkb "git commit -qm x")")"
check_eq "background pull: and is logged" 1 "$(own | wc -l | tr -d ' ')"
vkmk; vkahead; new_session; vkp >/dev/null; vkbg bg10 "$BGP"; vkbg bg11 "$BGP"; git -C "$VK" pull -q --ff-only origin main; vkp >/dev/null
check_eq "two background pulls: one move, one line" 1 "$(own | wc -l | tr -d ' ')"
vkmk; new_session; vkp >/dev/null; vkbg bg12 "git switch -qc side"; git -C "$VK" switch -qc side
check_eq "background switch: no block on its new branch" 0 "$(blocked "$(vkb "git commit -qm x")")"
check_eq "background switch: one line" 1 "$(own | wc -l | tr -d ' ')"
vkmk; C=$VK; WA=$REPOS/wa.$RANDOM; WB=$REPOS/wb.$RANDOM; git -C "$C" worktree add -q -b fa "$WA"; git -C "$C" worktree add -q -b fb "$WB"
vgit "$WA" commit -q --allow-empty -m a; vgit "$WB" commit -q --allow-empty -m b
new_session; A=$SID; VK=$WA; vkp >/dev/null; vkbg bg13 "git push -q origin fa"
new_session; B=$SID; VK=$WB; vkp >/dev/null; vkbg bg14 "git push -q origin fb"
git -C "$WA" push -q origin fa; git -C "$WB" push -q origin fb
SID=$A; VK=$WA; vkp >/dev/null
check "background push: logs its own branch" has "$(own)" ":origin/fa"
check_eq "background push: not another worktree's" 0 "$(own | grep -c ':origin/fb')"
SID=$B; VK=$WB
check_eq "background push: the other worktree's session is not blocked" 0 "$(blocked "$(vkb "git push -q origin fb")")"
check "background push: and logs its own" has "$(own)" ":origin/fb"
SID=$A; VK=$WA; vkbg bg15 "$BGP"; git -C "$C" worktree remove --force "$WA"; VK=$C; vkp >/dev/null
check_eq "background pull: a removed worktree gets no line" 0 "$(own | grep -c "head:$WA")"
hook PostToolUse tool_name=SendMessage tool_input.to=peer >/dev/null
check "SendMessage writes a message line with no keys" has "$(own)" '"kind":"message","keys":[]'
vkmk; new_session; vkp >/dev/null; vkrun "git commit -q --allow-empty -m $(printf 'ab12%.0s' {1..12})"
check_eq "git: the commit message is not in the line" 0 "$(own | grep -c 'ab12ab12')"
vkmk; new_session; mkdir -p "$CLAUDE_CONFIG_DIR/sessions"; printf '{"name":"itsm-c4","sessionId":"%s"}' "$SID" > "$CLAUDE_CONFIG_DIR/sessions/vklog.json"
vkp >/dev/null; vkrun "git commit -q --allow-empty -m named"
check "git: the line has the session name" has "$(own)" '"name":"itsm-c4"'
rm -f "$CLAUDE_CONFIG_DIR/sessions/vklog.json" "$CLAUDE_CONFIG_DIR/claudzilla.json" "$STATE"/actions-*
vkmk; new_session; vkp >/dev/null; vkrun "git commit -q --allow-empty -m off"
check_eq "vigil off: no action file" 0 "$(ls "$STATE"/actions-* 2>/dev/null | wc -l | tr -d ' ')"

# --- vigil: names on git notes and blocks ---
rm -f "$STATE"/actions-*
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
VKT="$TMP/vigil-names.jsonl"; : > "$VKT"
# vkas <dir> <cmd>: a whole Bash call, hooks included, run from dir
vkas() { (cd "$1" && hook PreToolUse tool_name=Bash "tool_input.command=$2" "transcript_path=$VKT" >/dev/null && bash -c "$2" >/dev/null 2>&1 && hook PostToolUse tool_name=Bash "tool_input.command=$2" "transcript_path=$VKT" >/dev/null); }
vkab() { vkmk; new_session; A=$SID; vkp >/dev/null; new_session; B=$SID; vkp >/dev/null; }
vkab; vkrun "git commit -q --allow-empty -m b"; SID=$A; out=$(vkp)
check "note: another session's commit names it" has "$out" "main has new commits, by session ${B:0:8}."
vkmk; new_session; A=$SID; vkp >/dev/null
SID=b1234567-long; B=$SID; mkdir -p "$CLAUDE_CONFIG_DIR/sessions"; printf '{"name":"claudzilla-35","sessionId":"%s"}' "$B" > "$CLAUDE_CONFIG_DIR/sessions/b.json"
vkp >/dev/null; vkrun "git commit -q --allow-empty -m b"; SID=$A; out=$(vkp)
check "note: a named writer shows its name and id" has "$out" "by claudzilla-35 (b1234567)."
rm -f "$CLAUDE_CONFIG_DIR/sessions/b.json"
vkmk; new_session; vkp >/dev/null; vkrun "git commit -q --allow-empty -m own"; out=$(vkp)
check_eq "own commit gives no note" 0 "$(grep -c 'Changed since' <<<"$out")"
rm -f "$STATE"/actions-*; vkmk; new_session; vkp >/dev/null
vksub() { (cd "$VK" && hook "$1" agent_id=sub1 tool_name=Bash "tool_input.command=git commit -qm sub" "transcript_path=$VKT" >/dev/null); }
vksub PreToolUse; vgit "$VK" commit -q --allow-empty -m sub; vksub PostToolUse; out=$(vkp)
check_eq "subagent commit writes one line with the session's sid" 1 "$(cat "$STATE"/actions-*.jsonl | grep -c "\"sid\":\"$SID\"")"
check_eq "subagent line is silent" 0 "$(grep -c 'Changed since' <<<"$out")"
new_session; vkp >/dev/null
check_eq "first prompt stores a snapshot" true "$(vs '!!x.snap')"
vknamed() { node --input-type=module -e 'import {namedBy} from "'"$VIG"'"; const now = Date.now(), r = (ago, o) => ({ t: now - ago, sid: "other", keys: ["k"], ...o }); const recs = eval(process.argv[1]); process.stdout.write(String(namedBy(recs, "me", ["k"], now - Number(process.argv[2]))?.sid ?? null))' "$@"; }
check_eq "namedBy: a record older than sinceMs is not named" null "$(vknamed '[r(60000)]' 0)"
check_eq "namedBy: the newest other session's record wins" new "$(vknamed '[r(2000, {sid: "new"}), r(9000), r(0, {sid: "me"}), r(0, {keys: ["z"]})]' 60000)"
check_eq "namedBy: broken lines are skipped" null "$(vknamed '[r(0, {keys: undefined}), r(0, {keys: "k"}), r(0, {sid: undefined}), r(0, {t: undefined})]' 60000)"
vkab; vkrun "git commit -q --allow-empty -m b"; SID=$A; out=$(vkb "git merge --ff-only origin/main")
check "block: a merge after another session's commit names it" has "$out" "main has new commits, by session ${B:0:8}. Run git"
vkmk; W9="$REPOS/wt9-$$"; vgit "$VK" worktree add -q -b wt9 "$W9"; new_session; A=$SID; vkp >/dev/null
new_session; B=$SID; (cd "$W9" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null); vkas "$W9" "git commit -q --allow-empty -m wt"
SID=$A; out=$(vkb "git branch -D wt9")
check "block: a branch moved from another worktree names the writer" has "$out" "it moved, by session ${B:0:8}."
VL=$(repo); ln -sfn "$VL" "$CLAUDE_CONFIG_DIR/vlink9"; vkmk; new_session; A=$SID; vkp >/dev/null
new_session; B=$SID; (cd "$VL" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT" >/dev/null); vkas "$VL" "git commit -q --allow-empty -m link"
SID=$A; out=$(vkp)
check "note: a linked repo change names the writer" has "$out" "link vlink9 changed, by session ${B:0:8}."
rm -f "$CLAUDE_CONFIG_DIR/vlink9"
vkab; vkrun "git commit -q --allow-empty -m b"; mv "$VK/.git" "$VK/gone"; SID=$A; out=$(vkp)
check "note: a gone repo gets no name" has "$out" "repo is gone."
vkmk; new_session; vkp >/dev/null; had=$(ls "$CLAUDE_CONFIG_DIR/settings.json" 2>/dev/null); echo ' ' >> "$CLAUDE_CONFIG_DIR/settings.json"; out=$(vkp)
check "note: a settings.json change has no name" has "$out" "settings.json changed."
[ -n "$had" ] || rm -f "$CLAUDE_CONFIG_DIR/settings.json"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json" "$STATE"/actions-*

# --- vigil: action log, memory and notes ---
rm -f "$STATE"/actions-*
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
# the memory folder is a symlink, so log keys and lookups must both use the real path
VKT="$TMP/vkm"; mkdir -p "$VKT/real-memory"; ln -s real-memory "$VKT/memory"; echo a > "$VKT/memory/a.md"; echo b > "$VKT/memory/b.md"; : > "$VKT/t.jsonl"
vkmem() { own | grep -c '"kind":"memory"'; }
vked() { (cd "$VK" && hook PreToolUse tool_name="$1" "tool_input.file_path=$2" "transcript_path=$VKT/t.jsonl" >/dev/null); }
vkmk; new_session; vkp >/dev/null
before=$(vkmem); vked Edit "$VKT/memory/a.md"
check_eq "memory: an Edit adds one memory line" "$(expr "$before" + 1)" "$(vkmem)"
check "memory: the line has the real path" has "$(own)" "\"memory:$(cd "$VKT/memory" && pwd -P)/a.md\""
before=$(vkmem); vkb "echo more >> $VKT/memory/a.md" >/dev/null
check_eq "memory: a Bash write logs nothing at PreToolUse" "$before" "$(vkmem)"
echo more >> "$VKT/memory/a.md"; vkpost "echo more >> $VKT/memory/a.md"
check_eq "memory: a Bash write adds one memory line at PostToolUse" "$(expr "$before" + 1)" "$(vkmem)"
before=$(vkmem); vkb "echo q >> $VKT/memory/a.md && false" >/dev/null; echo q >> "$VKT/memory/a.md"
(cd "$VK" && hook PostToolUseFailure tool_name=Bash "tool_input.command=echo q >> $VKT/memory/a.md && false" "error=Exit code 1" "transcript_path=$VKT/t.jsonl" >/dev/null)
check_eq "memory: a failed Bash write adds a memory line" "$(expr "$before" + 1)" "$(vkmem)"
vkab; SID=$B; vked Edit "$VKT/memory/a.md"; echo zz >> "$VKT/memory/a.md"; SID=$A; out=$(vkp)
check "memory: the note names the writer" has "$out" "1 memory file changed (a.md), by session ${B:0:8}."
vkab; SID=$B; vked Edit "$VKT/memory/a.md"; echo zz >> "$VKT/memory/a.md"; SID=$A; out=$(vkb "sed -i s/a/b/ $VKT/memory/a.md")
check "memory: the block names the writer" has "$out" "by session ${B:0:8}. Run cat"
vkab; SID=$B; vked Edit "$VKT/memory/a.md"; echo zz >> "$VKT/memory/a.md"; sleep 0.01
new_session; C=$SID; vked Edit "$VKT/memory/b.md"; echo zz >> "$VKT/memory/b.md"; SID=$A; out=$(vkp)
check "memory: two files name the newest writer" has "$out" "2 memory files changed (a.md, b.md), by session ${C:0:8}."
printf '{"experimental":{"vigil":true,"stylus":true}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VK=$(repo); mkdir -p "$VK/.claude/notes"; echo x > "$VK/.claude/notes/x.txt"
vkab_here() { new_session; A=$SID; vkp >/dev/null; new_session; B=$SID; vkp >/dev/null; }
vkab_here; SID=$B; vked Write "$VK/.claude/notes/x.txt"; echo zz >> "$VK/.claude/notes/x.txt"
check "note file: the line has the note key" has "$(own)" "\"kind\":\"note\",\"keys\":[\"note:$(cd "$VK/.claude/notes" && pwd -P)/x.txt\"]"
SID=$A; out=$(vkp)
check "note file: the note names the writer" has "$out" "1 note changed (x.txt), by session ${B:0:8}."
before=$(own | wc -l); vkrun "echo more >> .claude/notes/x.txt"
check_eq "note file: a Bash write is not logged" "$before" "$(own | wc -l)"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json" "$STATE"/actions-*

# --- vigil: pull request keys ---
rm -f "$STATE"/actions-*
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VKT="$TMP/vkpr"; mkdir -p "$VKT/memory"; : > "$VKT/t.jsonl"
vprepo() { local r; r=$(repo); git -C "$r" remote add origin "${1:-https://github.com/Ht0710/Itsm.git}"; echo "$r"; }
prp() { (cd "$1" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT/t.jsonl"); }
prpre() { (cd "$1" && hook PreToolUse tool_name=Bash "tool_input.command=$2" "transcript_path=$VKT/t.jsonl" "${@:3}"); }
prpost() { (cd "$1" && hook PostToolUse tool_name=Bash "tool_input.command=$2" "transcript_path=$VKT/t.jsonl" "${@:3}" >/dev/null); }
prrun() { prpre "$1" "$2" "${@:3}" >/dev/null; prpost "$1" "$2" "${@:3}"; }
# two sessions on fresh repos: A in ht0710/itsm (RA), RB with another origin
prab() { RA=$(vprepo); RB=$(vprepo https://github.com/Other/Repo.git); new_session; A=$SID; prp "$RA" >/dev/null; new_session; B=$SID; prp "$RA" >/dev/null; SID=$A; }
pras() { local keep=$SID; SID=$B; prrun "$@"; SID=$keep; }
prab; prrun "$RB" "gh pr view https://github.com/Ht0710/Itsm/pull/60"
check_eq "pr keys: a PR URL names its repo" 1 "$(vr 'pr:ht0710/itsm#60')"
prrun "$RA" "gh pr view feat"
check_eq "pr keys: gh pr view <branch> records the branch key" 1 "$(vr 'pr:ht0710/itsm@feat')"
prrun "$RA" "gh pr view --json state"
check_eq "pr keys: gh pr view with no word records the current branch" 1 "$(vr "pr:ht0710/itsm@$(git -C "$RA" branch --show-current)")"
check_eq "pr keys: and no number key" 1 "$(vs "x.reads.filter(r=>r.key.startsWith('pr:')&&r.key.includes('#')).length")"
prab; prrun "$RA" "gh pr view 60"
pras "$RB" "gh pr merge 60"
check_eq "pr note: a merge of PR 60 in another repo is silent" 0 "$(grep -c 'PR 60' <<<"$(prp "$RA")")"
pras "$RA" "gh pr merge 60"
out=$(prp "$RA")
check "pr note: the merge is named" has "$out" "PR 60 in ht0710/itsm was merged, by session ${B:0:8} at "
check_eq "pr note: it notes once" 0 "$(grep -c 'PR 60' <<<"$(prp "$RA")")"
out=$(prpre "$RA" "gh pr merge 60")
check "pr block: gh pr merge 60 is denied" denied "$out"
check "pr block: names the writer" has "$out" "PR 60 in ht0710/itsm was merged by session ${B:0:8} at "
check "pr block: says when A read it" has "$out" "after you last read it at"
check "pr block: gives the read hint" has "$out" "Run gh pr view 60, then retry."
prrun "$RA" "gh pr view 60"
check_eq "pr block: a read clears it" 0 "$(blocked "$(prpre "$RA" "gh pr merge 60")")"
prab; prrun "$RA" "gh pr view feat"; pras "$RA" "gh pr merge feat"
check "pr block: a branch key blocks" has "$(prpre "$RA" "gh pr merge feat")" "PR for branch feat in ht0710/itsm was merged by session ${B:0:8} at "
prab; vgit "$RA" switch -qc feat
prrun "$RA" "gh pr create --fill" "tool_response.stdout=https://github.com/Ht0710/Itsm/pull/61"
check "pr create: writes a pr-create line with number and branch keys" has "$(own)" '"kind":"pr-create","keys":["pr:ht0710/itsm#61","pr:ht0710/itsm@feat"]'
prpost "$RA" "gh pr create --head=other --fill" "tool_response.stdout=https://github.com/Ht0710/Itsm/pull/62"
check "pr create: --head names the branch" has "$(own)" '"keys":["pr:ht0710/itsm#62","pr:ht0710/itsm@other"]'
new_session; prp "$TMP" >/dev/null; prrun "$TMP" "gh pr merge 60"
check_eq "pr keys: no repo writes no line" 0 "$(own | grep -c pr-merge)"
prab; (cd "$RA" && hook PostToolUseFailure tool_name=Bash "tool_input.command=gh pr merge 60" "error=Exit code 1" "transcript_path=$VKT/t.jsonl" >/dev/null)
check_eq "pr keys: a failed merge writes no line" 0 "$(own | grep -c pr-merge)"
prab; vgit "$RA" switch -qc feat
prpre "$RA" "gh pr merge --delete-branch" tool_use_id=t1 >/dev/null
check_eq "pr branch: PreToolUse stores the branch" feat "$(vs "x.calls.t1.branch")"
vgit "$RA" switch -q main; prrun "$RA" "gh pr view 5" tool_use_id=t2
prpost "$RA" "gh pr merge --delete-branch" tool_use_id=t1
check "pr branch: the line keeps the branch of the call's start" has "$(own)" '"kind":"pr-merge","keys":["pr:ht0710/itsm@feat"]'
prab; prrun "$RB" "gh pr view 60 -R ht0710/itsm"; pras "$RA" "gh pr merge 60"
check "pr block: the hint adds -R for another repo" has "$(prpre "$RB" "gh pr merge 60 -R ht0710/itsm")" "Run gh pr view 60 -R ht0710/itsm, then retry."
prrun "$RB" "gh pr view 60 -R ht0710/itsm"
check_eq "pr block: that read clears it" 0 "$(blocked "$(prpre "$RB" "gh pr merge 60 -R ht0710/itsm")")"
prab; prrun "$RA" "gh pr edit 60 --body https://github.com/Other/X/pull/9"
check "pr keys: a URL in --body is ignored" has "$(own)" '"kind":"pr-edit","keys":["pr:ht0710/itsm#60"]'
check_eq "pr keys: and names no other repo key" 0 "$(own | grep -c 'pr:other/x#9')"
prab; prrun "$RA" "gh run view 60"; pras "$RA" "gh run rerun 60"
check "run note: a rerun is named" has "$(prp "$RA")" "CI run 60 in ht0710/itsm was changed, by session ${B:0:8} at "
prab; prrun "$RA" "gh pr view 60"; pras "$RA" "gh pr edit 60 -t x"; pras "$RA" "gh pr close 60"; pras "$RA" "gh pr edit 60 -t y"
check "pr note: a close outranks a later edit" has "$(prp "$RA")" "PR 60 in ht0710/itsm was closed, by session ${B:0:8} at "
prab; prrun "$RA" "gh pr view 60"; pras "$RA" "gh pr merge 60"
crd="$CLAUDE_CONFIG_DIR/.credentials.json"; had=; [ -e "$crd" ] && had=1
for f in claudzilla.json settings.json settings.overrides.json; do echo ' ' >> "$CLAUDE_CONFIG_DIR/$f"; done
mkdir -p "$CLAUDE_CONFIG_DIR/plugins/cache/vkpr"; [ -n "$had" ] || echo x > "$crd"
out=$(prp "$RA")
check_eq "pr note: it counts toward the cap" "5 1 0" "$(grep -o 'Changed since' <<<"$out" | wc -l | tr -d ' ') $(grep -c '…and 1 more' <<<"$out") $(grep -c 'PR 60' <<<"$out")"
rmdir "$CLAUDE_CONFIG_DIR/plugins/cache/vkpr"; [ -n "$had" ] || rm -f "$crd"
prab; vgit "$RA" switch -qc feat; prrun "$RA" "gh pr merge 2>&1"
check "pr keys: a redirect is no word" has "$(own)" '"kind":"pr-merge","keys":["pr:ht0710/itsm@feat"]'
# prab runs outside $(...), so each case gets a fresh session and log lines of its own
vkey() { prab; prrun "$RA" "$1"; got=$(own | grep -o '"keys":\[[^]]*\]'); }
for c in "gh pr merge --squash 60" "gh pr merge --squash --delete-branch 60" "gh pr edit --body 9 60" "gh pr merge -sdt 9 60" "gh pr close -c 9 60" "gh pr edit -m 9 60" "gh pr merge 2>/dev/null > $TMP/o 60"; do
  vkey "$c"; check_eq "pr word: $c keys #60" '"keys":["pr:ht0710/itsm#60"]' "$got"
done
vkey "gh pr merge --squash feat"; check_eq "pr word: --squash feat keys the branch" '"keys":["pr:ht0710/itsm@feat"]' "$got"
vkey "gh pr merge --squash 2>&1"; check_eq "pr word: a redirect target is no word" '"keys":["pr:ht0710/itsm@main"]' "$got"
prab; prrun "$RA" "gh pr view --json state 60"
check_eq "pr word: a value flag's value is skipped on a read" 1 "$(vr 'pr:ht0710/itsm#60')"
prab; prrun "$RA" "cd $RB && gh pr merge"; prrun "$RA" "cd $RB && gh pr view"
check_eq "pr cd: another repo gets no line" 0 "$(own | grep -c pr-merge)"
check_eq "pr cd: and no read key" 0 "$(vs "(x.reads||[]).filter(r=>r.key.startsWith('pr:')).length")"
prrun "$RA" "cd $RB && gh pr create --fill" "tool_response.stdout=https://github.com/Other/Repo/pull/7"
check "pr cd: create elsewhere keeps only the number key" has "$(own)" '"kind":"pr-create","keys":["pr:other/repo#7"]'
prab; mkdir "$RA/sub"; prrun "$RA" "cd sub && gh pr merge"
check "pr cd: a subfolder keeps the branch" has "$(own)" '"kind":"pr-merge","keys":["pr:ht0710/itsm@main"]'
prab; prrun "$RA" 'PR=60; gh pr view $PR'; pras "$RA" 'PR=75; gh pr merge $PR'
check_eq "pr shell: a variable number gives no block" 0 "$(blocked "$(prpre "$RA" 'gh pr merge $PR')")"
prab; prrun "$RA" "gh pr view 60"; pras "$RA" "gh pr merge 60"
check "pr shell: the literal number beside it still blocks" denied "$(prpre "$RA" "gh pr merge 60")"
for c in 'gh pr merge `cat n`' 'gh pr merge "$(cat n)"' 'gh pr merge 5 -R $R' 'gh pr merge 5 --repo=$OWNER/x' 'gh pr merge 5 -R itsm' 'cd "$WT" && gh pr merge' 'cd $WT && cd sub && gh pr merge' 'gh pr merge https://github.com/$O/x/pull/5'; do
  vkey "$c"; check_eq "pr shell: $c gives no key" "" "$got"
done
prab; prrun "$RA" "cd \$WT && cd $RA && gh pr merge"; got=$(own | grep -o '"keys":\[[^]]*\]'); check_eq "pr shell: a later literal cd names the folder again" '"keys":["pr:ht0710/itsm@main"]' "$got"
prab; prrun "$RA" 'gh pr create --head "$B"' "tool_response.stdout=https://github.com/Ht0710/Itsm/pull/63"
check "pr shell: create with a variable head keeps the number key" has "$(own)" '"keys":["pr:ht0710/itsm#63"]'
prab; prrun "$RB" "gh pr view 60 -Rht0710/itsm"
check_eq "pr keys: -Rowner/repo is read like -R owner/repo" 1 "$(vr 'pr:ht0710/itsm#60')"
prab; prwt=$RA-wt; vgit "$RA" worktree add -q -b wt "$prwt"
prpre "$RA" "cd ../${prwt##*/} && gh pr merge --squash" tool_use_id=t1 >/dev/null
prpost "$prwt" "cd ../${prwt##*/} && gh pr merge --squash" tool_use_id=t1
check_eq "pr cwd: a moved cwd at PostToolUse writes no line" 0 "$(own | grep -c pr-merge)"
prpre "$RA" "cd ../${prwt##*/} && git commit -q --allow-empty -m x" tool_use_id=t2 >/dev/null
vgit "$prwt" commit -q --allow-empty -m x
prpost "$prwt" "cd ../${prwt##*/} && git commit -q --allow-empty -m x" tool_use_id=t2
check "pr cwd: the own git line names the worktree" has "$(own)" ':wt'
check_eq "pr cwd: and the snapshot holds its new head" "wt|$(git -C "$prwt" rev-parse HEAD)" "$(vs "x.snap['head:$prwt'].v")"
prab; prrun "$RA" "gh pr merge 60 --auto"; prrun "$RA" "gh pr merge 61 --disable-auto"
check_eq "pr auto: --auto and --disable-auto log pr-edit" "2 0" "$(own | grep -c pr-edit) $(own | grep -c pr-merge)"
prab; prrun "$RA" "gh pr create --fill --head x" "tool_response.stdout=see https://github.com/Ht0710/Itsm/pull/9 https://github.com/Ht0710/Itsm/pull/64"
check "pr create: the last URL is the new one" has "$(own)" '"keys":["pr:ht0710/itsm#64","pr:ht0710/itsm@x"]'
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json" "$STATE"/actions-*

# --- vigil: ticket and cloud writes ---
rm -f "$STATE"/actions-*
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VKT="$TMP/vktc"; mkdir -p "$VKT/memory"; : > "$VKT/t.jsonl"
own() { cat "$STATE"/actions-*.jsonl 2>/dev/null | grep "\"sid\":\"$SID\"" || true; }
TCR=$(repo)
tcp() { (cd "$TCR" && hook UserPromptSubmit prompt=hi "transcript_path=$VKT/t.jsonl"); }
tcpre() { (cd "$TCR" && hook PreToolUse tool_name=Bash "tool_input.command=$1" "transcript_path=$VKT/t.jsonl"); }
tcpost() { (cd "$TCR" && hook "${2:-PostToolUse}" tool_name=Bash "tool_input.command=$1" "transcript_path=$VKT/t.jsonl" "${@:3}" >/dev/null); }
tcrun() { tcpre "$1" >/dev/null; tcpost "$1"; }
tcab() { new_session; A=$SID; tcp >/dev/null; new_session; B=$SID; tcp >/dev/null; SID=$A; }
tcas() { local keep=$SID; SID=$B; tcrun "$1"; SID=$keep; }
EID=i-0123456789abcdef0
new_session; tcp >/dev/null
tcpost "curl -X POST https://x.example/issue/ABC-7"
check "ticket write: a POST writes a ticket line" has "$(own)" '"kind":"ticket","keys":["ticket:ABC-7"]'
tcpost "curl -X POST https://x.example/issue/ABC-9" PostToolUseFailure "error=Exit code 1"
check_eq "ticket write: a failed call writes no line" 0 "$(own | grep -c ABC-9)"
tcpost "aws ec2 terminate-instances --instance-ids $EID"
check "cloud write: a terminate writes a cloud line" has "$(own)" "\"kind\":\"cloud\",\"keys\":[\"cloud:$EID\"]"
new_session; tcp >/dev/null
tcpost "curl -X POST -H 'PRIVATE-TOKEN: hunter2' https://x.example/issue/ABC-11?api_key=hunter3"
check "ticket write: a curl with a token is logged by ticket" has "$(own)" '"keys":["ticket:ABC-11"]'
check_eq "ticket write: nothing of the command is in the log" 0 "$(own | grep -cE 'hunter|curl|TOKEN|example')"
new_session; tcp >/dev/null
tcpost "curl -X POST https://x.example/other"
check_eq "ticket write: no id, no line" "" "$(own)"
tcab; tcrun "curl -s https://x.example/rest/api/issue/ABC-8"; tcp >/dev/null
tcas "curl -X POST https://x.example/issue/ABC-8"
check "ticket note: the write is named" has "$(tcp)" "ticket ABC-8 was written, by session ${B:0:8} at "
check_eq "ticket note: it notes once" 0 "$(grep -c 'ABC-8' <<<"$(tcp)")"
out=$(tcpre "curl -X POST https://x.example/issue/ABC-8")
check "ticket block: the POST is denied" denied "$out"
check "ticket block: names the writer" has "$out" "Blocked: ticket ABC-8 was written by session ${B:0:8} at "
check "ticket block: gives the read hint" has "$out" "Run a read of ticket ABC-8, then retry."
tcrun "curl -s https://x.example/issue/ABC-8"
check_eq "ticket block: a read clears it" 0 "$(blocked "$(tcpre "curl -X POST https://x.example/issue/ABC-8")")"
tcab; tcrun "curl -s https://x.example/issue/ABC-1"; tcrun "curl -s https://x.example/issue/ABC-2"; tcas "curl -X POST https://x.example/issue/ABC-2"
check "ticket block: the changed id of two blocks" has "$(tcpre "curl -X POST https://x.example/issue/ABC-1 https://x.example/issue/ABC-2")" "Blocked: ticket ABC-2 was written by"
tcab; tcrun "curl -s https://x.example/other"
tcas "curl -X POST https://x.example/other"
check_eq "no id: no note" 0 "$(grep -c 'Changed since' <<<"$(tcp)")"
check_eq "no id: no block" 0 "$(blocked "$(tcpre "curl -X POST https://x.example/other")")"
tcab; tcrun "aws ec2 describe-instances --instance-ids $EID"
tcas "aws ec2 terminate-instances --instance-ids $EID"
out=$(tcpre "aws ec2 terminate-instances --instance-ids $EID")
check "cloud block: the terminate is denied" denied "$out"
check "cloud block: names the writer" has "$out" "cloud resource $EID was changed by session ${B:0:8} at "
CT="-H 'Content-Type: application/json; charset=UTF-8'"
new_session; tcp >/dev/null; tcpost "curl -X POST https://x.example/other $CT"
check_eq "ticket key: a charset is no key" "" "$(own)"
tcpost "curl -X POST https://x.example/other $CT -d '{\"ref\":\"ABC-12\",\"alg\":\"SHA-256\"}'"
check "ticket key: the body key alone is logged" has "$(own)" '"keys":["ticket:ABC-12"]'
DESC="aws --region us-east-1 ec2 describe-instances --instance-ids $EID"
new_session; tcp >/dev/null; tcpost "$DESC"; tcpost "aws --profile prod ec2 describe-instances --instance-ids $EID"
check_eq "cloud op: a describe behind a global flag writes no line" "" "$(own)"
tcpost "aws --region us-east-1 ec2 terminate-instances --instance-ids $EID"
check "cloud op: a terminate behind a global flag writes a line" has "$(own)" "\"kind\":\"cloud\",\"keys\":[\"cloud:$EID\"]"
tcab; tcrun "$DESC"; tcas "aws ec2 terminate-instances --instance-ids $EID"
check_eq "cloud op: that describe is not denied" 0 "$(blocked "$(tcpre "$DESC")")"
tcpost "$DESC"
check_eq "cloud op: and it lifts the block" 0 "$(blocked "$(tcpre "aws --region us-east-1 ec2 terminate-instances --instance-ids $EID")")"
U=https://x.example/issue
for c in "curl -G $U/ABC-2 -d q=1" "curl --get $U/ABC-2 --data-urlencode q=1" "curl -sG $U/ABC-2 -d q=1"; do
  tcab; tcrun "curl -s $U/ABC-2"; tcas "curl -X POST $U/ABC-2"
  tcrun "$c"; check_eq "curl get: $c is not blocked" 0 "$(blocked "$(tcpre "$c")")"
done
tcab; tcrun "curl -s $U/ABC-2"; tcas "curl -X POST $U/ABC-2"
check "curl get: -G with -X POST still blocks" denied "$(tcpre "curl -G -X POST $U/ABC-2 -d q=1")"
new_session; tcp >/dev/null
for c in "ec2 wait instance-running --instance-ids $EID" "sts assume-role --role-arn arn:aws:iam::1:role/r" "sts assume-role-with-saml --role-arn arn:aws:iam::1:role/r" "logs tail arn:aws:logs:x:1:log-group:g" "logs filter-log-events --log-group-name arn:aws:logs:x:1:log-group:g" "dynamodb query --table-name arn:aws:dynamodb:x:1:table/t" "dynamodb scan --table-name arn:aws:dynamodb:x:1:table/t" "dynamodb batch-get-item --request-items arn:aws:dynamodb:x:1:table/t" "ec2 run-instances --subnet-id subnet-0123456789abcdef0" "--cli-error-format json ec2 describe-instances --instance-ids $EID"; do
  tcpost "aws $c"
done
check_eq "cloud read: ops that change nothing write no line" "" "$(own)"
tcab; tcrun "aws ec2 describe-instances --instance-ids $EID"; tcas "aws ec2 terminate-instances --instance-ids $EID"
check_eq "cloud read: a wait is not blocked" 0 "$(blocked "$(tcpre "aws ec2 wait instance-terminated --instance-ids $EID")")"
check "cloud read: the terminate beside it still blocks" denied "$(tcpre "aws ec2 terminate-instances --instance-ids $EID")"
tcab; tcrun "curl -s $U/ABC-2"; tcas "curl -X POST $U/ABC-1 -d ref=ABC-2"
check_eq "ticket url: a ticket in the body is not written" 0 "$(grep -c 'ABC-2' <<<"$(tcp)")"
check_eq "ticket url: and gives no block" 0 "$(blocked "$(tcpre "curl -X POST $U/ABC-2")")"
tcab; tcrun "curl -s $U/ABC-1"; tcas "curl -X POST $U/ABC-1 -d ref=ABC-2"
check "ticket url: the ticket in the URL still blocks" denied "$(tcpre "curl -X POST $U/ABC-1")"
new_session; tcp >/dev/null; tcpost 'curl -X POST "$JIRA/issue/ABC-3" -d ref=ABC-4'; tcpost "curl -X POST x.example/issue/ABC-5 -d ref=ABC-6"
check_eq "ticket url: a variable or bare host is a URL" '"keys":["ticket:ABC-3"] "keys":["ticket:ABC-5"]' "$(own | grep -o '"keys":\[[^]]*\]' | paste -sd' ' -)"
new_session; tcp >/dev/null
for r in tool_input.run_in_background=true tool_response.backgroundTaskId=b1; do
  for c in "curl -X POST $U/ABC-3" "aws ec2 terminate-instances --instance-ids $EID" "gh pr merge https://github.com/o/r/pull/1"; do tcpost "$c" PostToolUse "$r"; done
  tcpost "gh pr create --fill" PostToolUse "$r" "tool_response.stdout=https://github.com/o/r/pull/2"
  for c in "curl -s $U/ABC-4" "aws ec2 describe-instances --instance-ids $EID" "gh pr view https://github.com/o/r/pull/1"; do tcpost "$c" PostToolUse "$r"; done
done
check_eq "background: an unfinished call writes no line" "" "$(own)"
check_eq "background: and records no read" 0 "$(vs "(x.reads||[]).filter(r=>/^(pr|ticket|cloud):/.test(r.key)).length")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json" "$STATE"/actions-*

# --- vigil: no repeat lines for logs and own files, link lines joined, hidden lines come back ---
printf '{"experimental":{"vigil":true},"rulesGuard":{"allowMain":true,"rules":{"commitSubject":"off","pushVerify":"off","prSkill":"off"}}}' > "$CLAUDE_CONFIG_DIR/claudzilla.json"
VQ=$(repo); VQD="$TMP/vq"; mkdir -p "$VQD"
vqpre() { (cd "$VQ" && hook PreToolUse tool_name=Bash "tool_input.command=${1:-echo hi}"); }
vqpost() { (cd "$VQ" && hook PostToolUse tool_name=Bash "tool_input.command=$1" >/dev/null); }
vqnew() { new_session; (cd "$VQ" && hook UserPromptSubmit prompt=hi >/dev/null); for f in "$@"; do echo a > "$VQD/$f"; vqpost "cat $VQD/$f"; done; }
vqlines() { grep -o 'Changed since' <<<"$1" | wc -l | tr -d ' '; }
vqnew 1.txt 2.txt 3.txt 4.txt 5.txt 6.txt 7.txt
for i in 1 2 3 4 5 6 7; do echo bb >> "$VQD/$i.txt"; done
vqpre >/dev/null; vqpost "cat $VQD/1.txt"; out=$(vqpre)
check_eq "hidden: the next call shows the 2 lines the cap hid" "2 0" "$(vqlines "$out") $(grep -c '… *and' <<<"$out")"
vqnew e1 e2 e3 e4 e5 e6 e7
for i in 1 2 3 4 5 6 7; do (cd "$VQ" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VQD/e$i" >/dev/null); vqpost "cat $VQD/e$i"; done
for i in 1 2 3 4 5 6 7; do echo bb >> "$VQD/e$i"; done
vqpre >/dev/null; vqpost "echo hi"
check_eq "hidden: a change to an edited file past the cap is not taken as our own" 2 "$(vqlines "$(vqpre)")"
check_eq "hidden: and the call after that is quiet" 0 "$(vqlines "$(vqpre)")"
vqnew run.log x.txt; echo bb >> "$VQD/run.log"
check_eq "log: a changed .log file gives no line" 0 "$(vqlines "$(vqpre)")"
vqnew own.txt; vqpre "sed -i s/a/b/ $VQD/own.txt" >/dev/null; echo bb >> "$VQD/own.txt"; vqpost "sort -o $VQD/own.txt $VQD/own.txt"
check_eq "own file: a command that names the file it changes gives no line" 0 "$(vqlines "$(vqpre)")"
echo cc >> "$VQD/own.txt"
check "own file: a later change by someone else still gives a line" has "$(vqpre)" "own.txt changed"
vqnew ed.txt; (cd "$VQ" && hook PreToolUse tool_name=Edit "tool_input.file_path=$VQD/ed.txt" >/dev/null); vqpost "cat $VQD/ed.txt"
vqpre "make fmt" >/dev/null; echo bb >> "$VQD/ed.txt"; vqpost "make fmt"
check_eq "own file: a formatter run on a file this chat edited gives no line" 0 "$(vqlines "$(vqpre)")"
vqnew mv.txt; vqpre "mv $VQD/mv.txt $VQD/mv2.txt" >/dev/null; mv "$VQD/mv.txt" "$VQD/mv2.txt"; vqpost "mv $VQD/mv.txt $VQD/mv2.txt"
check_eq "own file: an own mv gives no line" 0 "$(vqlines "$(vqpre)")"
vqnew other.txt; vqpre "make fmt" >/dev/null; echo bb >> "$VQD/other.txt"; vqpost "make fmt"
check "own file: a file the command does not name still gives a line" has "$(vqpre)" "other.txt changed"
ln -sfn "$VQ" "$CLAUDE_CONFIG_DIR/vqa"; ln -sfn "$VQ" "$CLAUDE_CONFIG_DIR/vqb"
vqnew; vgit "$VQ" commit -q --allow-empty -m foreign; out=$(vqpre)
check "link: links into one repository share a line" has "$out" "2 links into $(basename "$VQ") changed (vqa, vqb)"
check_eq "link: and get no line each" 0 "$(grep -c 'link vq' <<<"$out")"
rm -f "$CLAUDE_CONFIG_DIR/vqa" "$CLAUDE_CONFIG_DIR/vqb"

# --- vigil: a repository path in a variable gets no git check ---
vkmk; new_session; vkp >/dev/null; vgit "$VK" switch -qc hid
check_eq "hidden repo: git -C with a variable is not blocked" 0 "$(blocked "$(vkb 'git -C "$T" commit -m x')")"
vkpost 'git -C "$T" commit -m x'
check_eq "hidden repo: git after cd to a variable is not blocked" 0 "$(blocked "$(vkb 'cd "$T" && git commit -m x')")"
vkpost 'cd "$T" && git commit -m x'
check_eq "hidden repo: a plain commit is still blocked afterwards" 1 "$(blocked "$(vkb "git commit -m x")")"
check_eq "hidden repo: a full -C path after the cd is still blocked" 1 "$(blocked "$(vkb "cd \"\$T\" && git -C $VK commit -m x")")"
for c in 'git -C "$T" status' 'cd "$T" && git log' 'git -C "$T" fetch'; do
  vkpost "$c"
  check_eq "hidden repo: after $c a plain commit is still blocked" 1 "$(blocked "$(vkb "git commit -m x")")"
done
for c in '(cd "$T" && make); git commit -m x' 'D=$(cd "$T" && pwd); git commit -m x' 'cd "$T" && make; cd - && git commit -m x' "bash -c 'cd \"\$T\" && make'; git commit -m x"; do
  check_eq "hidden repo: still blocked: $c" 1 "$(blocked "$(vkb "$c")")"
done
check_eq "hidden repo: a commit inside the subshell is not blocked" 0 "$(blocked "$(vkb '(cd "$T" && git commit -m x)')")"
vkmk; new_session; vkp >/dev/null; VKW="$REPOS/vkw$$"; git -C "$VK" worktree add -q -b feat "$VKW"; vkpost "git worktree add -b feat $VKW"; vkb "git -C $VKW status" >/dev/null; vkpost "git -C $VKW status"
vkrun "V=$VKW; git -C \"\$V\" -c user.name=t -c user.email=t@t commit -q --allow-empty -m own"
check_eq "hidden repo: an own commit in a watched worktree does not block the next one there" 0 "$(blocked "$(vkb "git -C $VKW commit -m y")")"
vkmk; new_session; vkp >/dev/null; vkrun "V=$VK; git -C \"\$V\" -c user.name=t -c user.email=t@t commit -q --allow-empty -m own"
check_eq "hidden repo: an own commit through a variable does not block the next one" 0 "$(blocked "$(vkb "git commit -m y")")"
rm -f "$CLAUDE_CONFIG_DIR/claudzilla.json"

check "vigil.md: start text did not grow" [ "$(wc -c < "$REPO/claude/experimental/vigil.md")" -le 1121 ]

summary hooks
