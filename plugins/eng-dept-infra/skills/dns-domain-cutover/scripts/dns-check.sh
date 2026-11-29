#!/usr/bin/env bash
# Read-only DNS and TLS checks around a cutover. Needs dig, curl and openssl.
#   dns-check.sh before <host> <current-ip>          TTL low enough, CAA allows the CA, record as expected
#   dns-check.sh target <host> <new-ip> [path]       the new server answers for the name before DNS moves
#   dns-check.sh after  <host> <new-ip> [path]       every authoritative server and public resolver agrees; HTTPS works
# MAX_TTL (default 300), CA (default letsencrypt.org), RESOLVERS (default "1.1.1.1 8.8.8.8 9.9.9.9"), PATH default /health/ready.
set -uo pipefail
(($# >= 3)) || { sed -n '2,7p' "$0" >&2; exit 2; }
phase=$1 host=${2%.} ip=$3 path=${4:-/health/ready}
type=A
[[ "$ip" != *:* ]] || type=AAAA
failed=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; failed=1; }
for t in dig curl openssl; do command -v "$t" >/dev/null || { echo "missing $t" >&2; exit 2; }; done
zone_of() {
  local name=$1
  while [[ "$name" == *.* ]]; do
    # Match the owner name: for a CNAME, "+short" prints the target and would look like a zone.
    if dig +noall +answer +time=3 +tries=2 SOA "$name" | awk -v n="$name." 'tolower($1) == tolower(n) && $4 == "SOA" { f = 1 } END { exit !f }'; then echo "$name"; return; fi
    name=${name#*.}
  done
  return 1
}
zone=$(zone_of "$host") || { echo "no zone found for $host" >&2; exit 1; }
servers=()
while IFS= read -r ns; do [[ -z "$ns" ]] || servers+=("$ns"); done < <(dig +short +time=3 NS "$zone")
((${#servers[@]} > 0)) || { echo "no name servers for $zone" >&2; exit 1; }
echo "zone=$zone name servers=${servers[*]}"
answer() { dig +short +time=3 +tries=2 "$type" "$host" "@$1" | grep -Ei '^[0-9a-f.:]+$' | sort | xargs; }

tls() { # tls <connect-ip>: name match, trust and expiry in one handshake
  local target=$1 out
  [[ "$target" != *:* ]] || target="[$target]"
  if out=$(openssl s_client -connect "$target:443" -servername "$host" -verify_hostname "$host" -verify_return_error </dev/null 2>/dev/null) &&
    openssl x509 -noout -checkend 1209600 <<<"$out" >/dev/null 2>&1; then
    pass "certificate on $1 matches, is trusted and is valid for 14 more days"
  else
    fail "certificate on $1: wrong name, untrusted, or expiring within 14 days"
  fi
}
http() { # http <connect-ip>
  local target=$1 code
  [[ "$target" != *:* ]] || target="[$target]"
  code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' --resolve "$host:443:$target" "https://$host$path" || true)
  if [[ "$code" == 200 ]]; then pass "https://$host$path on $1 is 200"; else fail "https://$host$path on $1 is $code"; fi
}
case "$phase" in
  before)
    for ns in "${servers[@]}"; do
      got=$(answer "$ns")
      if [[ "$got" == "$ip" ]]; then pass "$ns $type $got"; else fail "$ns returns '$got', expected '$ip'"; fi
      ttl=$(dig +noall +answer +time=3 "$type" "$host" "@$ns" | awk -v t="$type" '$4 == t { print $2; exit }')
      if [[ -n "$ttl" ]] && ((ttl <= ${MAX_TTL:-300})); then pass "$ns TTL $ttl"; else fail "$ns TTL is ${ttl:-unknown}; lower it to ${MAX_TTL:-300} and wait for the OLD TTL to pass"; fi
    done
    caa="" name=$host
    while [[ "$name" == *.* ]]; do # CAA is inherited from the closest parent that has one
      caa=$(dig +short +time=3 CAA "$name" | grep -E '^[0-9]+ ' || true)
      [[ -z "$caa" ]] || break
      name=${name#*.}
    done
    if [[ -z "$caa" ]]; then pass "no CAA record (any CA may issue)"
    elif grep -E ' issue ' <<<"$caa" | grep -qF "${CA:-letsencrypt.org}"; then pass "CAA allows ${CA:-letsencrypt.org}"
    else fail "CAA blocks ${CA:-letsencrypt.org}: $caa"; fi
    other=AAAA
    [[ "$type" == A ]] || other=A
    if [[ -n "$(dig +short +time=3 "$other" "$host" "@${servers[0]}")" ]]; then fail "a $other record exists too: plan both, or some clients stay on the old server"; else pass "no $other record"; fi
    ;;
  target) tls "$ip"; http "$ip" ;;
  after)
    for ns in "${servers[@]}"; do
      got=$(answer "$ns")
      if [[ "$got" == "$ip" ]]; then pass "authoritative $ns $got"; else fail "authoritative $ns returns '$got'"; fi
    done
    for r in ${RESOLVERS:-1.1.1.1 8.8.8.8 9.9.9.9}; do
      got=$(answer "$r")
      if [[ "$got" == "$ip" ]]; then pass "resolver $r $got"; else fail "resolver $r still returns '$got'"; fi
    done
    tls "$ip"
    http "$ip"
    ;;
  *) echo "unknown phase '$phase'" >&2; exit 2 ;;
esac
exit "$failed"
