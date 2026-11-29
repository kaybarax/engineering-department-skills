#!/usr/bin/env bash
# Read-only: month-to-date DigitalOcean usage against a limit. Needs DIGITALOCEAN_TOKEN (or _FILE) with billing read scope.
# Run it on a schedule: DigitalOcean spend alerts can only be configured in the control panel.
#   digitalocean-spend-check.sh <monthly-limit-usd> [warn-percent, default 80]
set -euo pipefail
(($# > 0)) || { echo "usage: $0 <monthly-limit-usd> [warn-percent]" >&2; exit 2; }
limit=$1 warn=${2:-80}
token=${DIGITALOCEAN_TOKEN:-}
[[ -z "${DIGITALOCEAN_TOKEN_FILE:-}" ]] || token=$(<"$DIGITALOCEAN_TOKEN_FILE")
[[ -n "$token" ]] || { echo "set DIGITALOCEAN_TOKEN or DIGITALOCEAN_TOKEN_FILE" >&2; exit 2; }
# The token goes through a config on stdin, not the argument list, so "ps" does not show it.
body=$(printf 'header = "Authorization: Bearer %s"\n' "$token" |
  curl -fsS -m 20 --config - "${DO_API:-https://api.digitalocean.com}/v2/customers/my/balance")
used=$(jq -er '.month_to_date_usage | tonumber' <<<"$body") || { echo "unexpected response" >&2; exit 2; }
awk -v u="$used" -v l="$limit" -v w="$warn" 'BEGIN {
  if (l <= 0) { print "limit must be above zero"; exit 2 }
  p = u / l * 100; printf "month to date %.2f of %.2f USD (%.0f%%)\n", u, l, p; exit (p >= w) ? 1 : 0 }'
