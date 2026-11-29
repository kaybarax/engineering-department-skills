#!/usr/bin/env bash
# usage: check-threat-model.sh [threat-model.yaml] [repo-root]      Needs yq v4 and jq.
# Env: THREAT_MODEL_MAX_AGE_DAYS (180). Open high/high threats fail unless accepted by a named person.
set -euo pipefail
file="${1:-docs/security/threat-model.yaml}" root="${2:-.}"
json="$(yq -o=json '.' "$file")"
problems="$(jq -r --argjson now "$(date -u +%s)" --argjson max "${THREAT_MODEL_MAX_AGE_DAYS:-180}" '
  def s: ["spoofing","tampering","repudiation","information-disclosure","denial-of-service","elevation-of-privilege"];
  def lv: ["low","medium","high"];
  def blank: (. // "") | tostring | test("^\\s*(TODO.*|TBD|-)?$");
  ([.boundaries[]?.id]) as $b | ([.assets[]?.id]) as $a |
  (if (.threats // []) | length == 0 then "no threats" else empty end),
  (if (.assets // []) | length == 0 then "no assets" else empty end),
  (if (try (.reviewed + "T00:00:00Z" | fromdate) catch 0) < $now - $max * 86400 then "review is older than \($max) days" else empty end),
  ((.threats // []) | group_by(.id)[] | select(length > 1) | "duplicate id \(.[0].id)"),
  (.boundaries[]? | . as $x | (.data // [])[] | select(IN($a[]) | not) | "\($x.id): unknown asset \(.)"),
  (.boundaries[]?.id as $id | select([.threats[]? | select(.boundary == $id)] | length == 0) | "boundary \($id) has no threat"),
  (.threats[]? |
    (if (.stride | IN(s[])) then empty else "\(.id): stride" end),
    (if (.boundary | IN($b[])) then empty else "\(.id): unknown boundary" end),
    (if (.likelihood | IN(lv[])) and (.impact | IN(lv[])) then empty else "\(.id): likelihood/impact" end),
    (if (.response | IN("mitigate", "accept", "transfer", "avoid")) then empty else "\(.id): response" end),
    (if (.status | IN("open", "done")) then empty else "\(.id): status" end),
    (if (.scenario | blank) then "\(.id): scenario" else empty end),
    (if (.owner | blank) then "\(.id): owner" else empty end),
    (if .response == "mitigate" and (.mitigation | blank) then "\(.id): mitigation" else empty end),
    (if .response == "mitigate" and .status == "done" and (.evidence | blank) then "\(.id): done without evidence" else empty end),
    (if .response == "accept" and ((.accepted_by | blank) or (.reason | blank)) then "\(.id): acceptance needs accepted_by and reason" else empty end),
    (if .likelihood == "high" and .impact == "high" and .status == "open" and .response != "accept" then "\(.id): open high/high threat" else empty end))
' <<<"$json")"
while IFS= read -r e; do
  if [[ -n "$e" && ! -e "$root/$e" ]]; then problems+=$'\n'"evidence path missing: $e"; fi
done < <(jq -r '.threats[]? | select(.response == "mitigate" and .status == "done") | .evidence // empty' <<<"$json")
if [[ -n "${problems//[$'\n']/}" ]]; then printf 'FAIL:\n%s\n' "$problems" >&2; exit 1; fi
echo "OK: $(jq '.threats | length' <<<"$json") threats"
