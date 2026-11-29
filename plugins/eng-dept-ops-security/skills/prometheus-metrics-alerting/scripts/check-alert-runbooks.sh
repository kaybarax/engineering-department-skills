#!/usr/bin/env bash
# usage: check-alert-runbooks.sh <rules-dir> [repo-root]
# Every alert needs severity, summary, and a runbook_url whose docs/runbooks/<file>#<anchor> heading exists. Needs yq v4.
set -euo pipefail
dir="${1:?rules dir}"; root="${2:-.}"
shopt -s nullglob
files=("$dir"/*.yml)
((${#files[@]} > 0)) || { echo "FAIL: no rule files in $dir" >&2; exit 1; }
fail=0 n=0
while IFS=$'\t' read -r name sev summary url; do
  [[ -n "$name" && "$name" != null ]] || continue
  n=$((n + 1))
  if [[ "$sev" == null || "$summary" == null || "$url" == null ]]; then
    echo "FAIL: $name lacks severity, summary or runbook_url" >&2; fail=1; continue
  fi
  if [[ "$url" == *example.com* ]]; then echo "FAIL: $name: runbook_url still a placeholder" >&2; fail=1; continue; fi
  path="docs/runbooks/${url##*docs/runbooks/}"; file="$root/${path%%#*}"; anchor="${path##*#}"
  if [[ ! -f "$file" ]] || ! grep -qiE "^#+ +${anchor}\$" "$file"; then
    echo "FAIL: $name: no heading '$anchor' in $file" >&2; fail=1
  fi
done < <(for f in "${files[@]}"; do yq -r '.groups[].rules[] | select(has("alert")) | [.alert, .labels.severity // "null", .annotations.summary // "null", .annotations.runbook_url // "null"] | @tsv' "$f"; done)
((n > 0)) || { echo "FAIL: no alerts found" >&2; exit 1; }
((fail == 0)) && echo "OK: $n alerts have runbooks"
exit "$fail"
