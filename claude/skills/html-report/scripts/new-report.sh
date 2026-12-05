#!/usr/bin/env bash
# Assemble a self-contained report scaffold: one theme's tokens + shared components
# + the doc or deck shell, written as a single HTML file.
# Usage: new-report.sh <doc|deck> <theme> <out.html>
set -euo pipefail

usage='usage: new-report.sh <doc|deck> <theme> <out.html>'
skill_dir="$(cd "$(dirname "$0")/.." && pwd)"
mode="${1:?$usage}"
theme="${2:?$usage}"
out="${3:?$usage}"
themes="$skill_dir/assets/themes.css"
shell="$skill_dir/assets/$mode.html"

[ -f "$shell" ] || { echo "unknown mode '$mode' (use doc or deck)" >&2; exit 2; }
if ! awk -v t="$theme" '/^\/\* @theme / && $3 == t { found = 1 } END { exit !found }' "$themes"; then
  echo "unknown theme '$theme'; available: $(awk '/^\/\* @theme /{printf "%s ", $3}' "$themes")" >&2
  exit 2
fi
[ -e "$out" ] && { echo "refusing to overwrite $out" >&2; exit 2; }
mkdir -p "$(dirname "$out")"

awk -v theme="$theme" '
  FNR == 1 { file++ }
  file == 1 { if ($0 ~ /^\/\* @theme /) keep = ($3 == theme); if (keep) theme_css = theme_css $0 "\n"; next }
  file == 2 { base_css = base_css $0 "\n"; next }
  /^\/\* @THEME \*\/$/ { printf "%s", theme_css; next }
  /^\/\* @BASE \*\/$/ { printf "%s", base_css; next }
  { print }
' "$themes" "$skill_dir/assets/base.css" "$shell" > "$out"
echo "$out"
