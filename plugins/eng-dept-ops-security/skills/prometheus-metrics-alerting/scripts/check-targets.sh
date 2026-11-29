#!/usr/bin/env bash
# usage: check-targets.sh <prometheus-url> <job> [job...]
# Fails unless every named job has a target and every one of its targets is up.
set -euo pipefail
(($# >= 2)) || { echo "usage: $0 <prometheus-url> <job> [job...]" >&2; exit 2; }
url="${1%/}"; shift
json="$(curl -fsS --max-time 10 "$url/api/v1/targets?state=active")"
fail=0
for job in "$@"; do
  states="$(jq -r --arg j "$job" '.data.activeTargets[] | select(.labels.job == $j) | "\(.health) \(.labels.instance) \(.lastError)"' <<<"$json")"
  if [[ -z "$states" ]]; then echo "FAIL: no target for job $job" >&2; fail=1
  elif grep -qv '^up ' <<<"$states"; then echo "FAIL: $job: $(grep -v '^up ' <<<"$states")" >&2; fail=1
  else echo "up: $job ($(wc -l <<<"$states" | tr -d ' '))"; fi
done
exit "$fail"
