#!/usr/bin/env bash
# html-report scripts: scaffold, theme check, and the Playwright QA run.
#   bash tests/html-report.test.sh
# The live QA checks run only where Playwright is found: QA_PLAYWRIGHT_PROJECT (a folder with
# node_modules/playwright), else ~/.cache/claudzilla/taster/, the copy taster installs.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
. "$REPO/tests/lib.sh"
S="$REPO/claude/skills/html-report/scripts"
cd "$TMP"

# --- scaffold ---
check "scaffold: doc ivory" bash "$S/new-report.sh" doc ivory "$TMP/doc.html"
check "scaffold: deck ivory" bash "$S/new-report.sh" deck ivory "$TMP/deck.html"
check "scaffold: refuses overwrite" not bash "$S/new-report.sh" doc ivory "$TMP/doc.html" 2>/dev/null
check "scaffold: regex theme name rejected" not bash "$S/new-report.sh" doc '.*' "$TMP/x.html" 2>/dev/null
check "scaffold: ivory tokens inlined" grep -q '#FAF9F5' "$TMP/doc.html"

# --- qa: no Playwright ---
mkdir -p "$TMP/empty" "$TMP/home"
out=$(cd "$TMP/empty" && HOME="$TMP/home" node "$S/qa.mjs" "$TMP/doc.html" 2>&1); rc=$?
check_eq "qa: no Playwright exits 2" 2 "$rc"
check "qa: no Playwright says NEEDS_TOOL playwright" has "$out" "NEEDS_TOOL playwright"
out=$(node "$S/qa.mjs" "$TMP/missing.html" 2>&1); rc=$?
check_eq "qa: missing report exits 2" 2 "$rc"

# --- qa: live, where Playwright is found ---
PW="${QA_PLAYWRIGHT_PROJECT:-$HOME/.cache/claudzilla/taster}"
if [ -d "$PW/node_modules/playwright" ]; then
  out=$(cd "$PW" && PLAYWRIGHT_BROWSERS_PATH="$TMP/none" node "$S/qa.mjs" "$TMP/doc.html" 2>&1); rc=$?
  check_eq "qa: no browser exits 2" 2 "$rc"
  check "qa: no browser says NEEDS_TOOL browser" has "$out" "NEEDS_TOOL browser"
  out=$(cd "$PW" && node "$S/qa.mjs" "$TMP/doc.html" "$TMP/shots"); rc=$?
  check_eq "qa: doc scaffold fails on placeholders" 1 "$rc"
  check_eq "qa: doc layouts" "1280x800 light,390x844 light,1280x800 dark" "$(jq -rs 'map(.layout) | join(",")' <<<"$out")"
  check_eq "qa: doc finds only placeholders" "placeholder" "$(jq -rs 'map(.counts | keys[]) | unique | join(",")' <<<"$out")"
  check "qa: doc screenshots saved" [ "$(ls "$TMP/shots" | wc -l)" -eq 3 ]
  out=$(cd "$PW" && node "$S/qa.mjs" "$TMP/deck.html"); rc=$?
  check_eq "qa: deck layout" "1280x720 light" "$(jq -rs 'map(.layout) | join(",")' <<<"$out")"
  cp "$TMP/doc.html" "$TMP/a#b.html"
  out=$(cd "$PW" && node "$S/qa.mjs" "$TMP/a#b.html"); rc=$?
  check_eq "qa: '#' in path still loads the report" "placeholder" "$(jq -rs 'map(.counts | keys[]) | unique | join(",")' <<<"$out")"
else
  echo "skip: live qa checks (no Playwright in $PW)"
fi

summary html-report
