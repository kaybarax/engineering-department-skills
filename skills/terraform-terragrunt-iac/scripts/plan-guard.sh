#!/usr/bin/env bash
# Fail when a saved plan deletes or replaces anything that was not approved by exact unit and address.
#   plan-guard.sh <plan.json | dir with tfplan.json files>...
# The unit is the folder of the plan file below <dir> ("." for a single file); the same address exists in many units.
# ALLOW_DESTROY="unit:address,unit:address" lists what is approved. A person sets it, after reading the plan and checking a backup.
set -euo pipefail
(($# > 0)) || { echo "usage: $0 <plan.json|dir>..." >&2; exit 2; }
files=() units=()
for path in "$@"; do
  path=${path%/}
  if [[ -d "$path" ]]; then
    while IFS= read -r f; do
      unit=$(dirname "${f#"$path"/}")
      files+=("$f") units+=("$unit")
    done < <(find "$path" -name '*.json' -type f | sort)
  else
    files+=("$path") units+=(.)
  fi
done
((${#files[@]} > 0)) || { echo "FAIL: no plan JSON found" >&2; exit 1; }
bad=0
for i in "${!files[@]}"; do
  f=${files[$i]} unit=${units[$i]}
  jq -e '.format_version and (.resource_changes // [] | type == "array")' "$f" >/dev/null || { echo "FAIL: $f is not plan JSON" >&2; exit 1; }
  echo "$f: $(jq -r '[.resource_changes[]?.change.actions] | "create \(map(select(. == ["create"])) | length), update \(map(select(. == ["update"])) | length), replace \(map(select(length == 2)) | length), delete \(map(select(. == ["delete"])) | length)"' "$f")"
  while IFS= read -r address; do
    if [[ ",${ALLOW_DESTROY:-}," == *",${unit}:${address},"* ]]; then
      echo "approved destroy: ${unit}:${address}"
    else
      echo "BLOCKED: ${unit}:${address} would be deleted or replaced" >&2
      bad=1
    fi
  done < <(jq -r '.resource_changes[]? | select(.change.actions | index("delete")) | .address' "$f")
done
exit "$bad"
