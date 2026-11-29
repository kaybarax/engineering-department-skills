#!/usr/bin/env bash
# Check a hardened server. Run on the server with sudo. Non-zero when a check fails. Changes nothing.
#   verify-vps.sh [allowed public TCP ports, default "22 80 443"]
set -uo pipefail
allowed=" ${*:-22 80 443} "
failed=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; failed=1; }
[[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 2; }
install -d -m 0755 /run/sshd
if cfg=$(sshd -T 2>&1); then
  for want in 'permitrootlogin no' 'passwordauthentication no' 'kbdinteractiveauthentication no'; do
    if grep -qx "$want" <<<"$cfg"; then pass "sshd $want"; else fail "sshd: expected '$want'"; fi
  done
else
  fail "sshd -T: $cfg"
fi
ufw=$(ufw status verbose 2>/dev/null || true)
if grep -q '^Status: active' <<<"$ufw"; then pass "ufw active"; else fail "ufw is not active"; fi
if grep -q 'Default: deny (incoming)' <<<"$ufw"; then pass "ufw denies incoming"; else fail "ufw default is not deny incoming"; fi
# Docker publishes past UFW, so the sockets are what counts.
while read -r addr; do
  port=${addr##*:}
  [[ "$allowed" == *" $port "* ]] || fail "unexpected public listener $addr"
done < <(ss -Hltn | awk '{ print $4 }' | grep -Ev '^(127\.|\[::1\])' | sort -u)
pass "public TCP listeners compared with:$allowed"
if [[ -e /var/lib/vps-bootstrap/pending ]]; then fail "an unconfirmed access change is pending"; fi
if systemctl is-enabled --quiet unattended-upgrades 2>/dev/null; then pass "unattended upgrades"; else fail "unattended upgrades not enabled"; fi
if command -v docker >/dev/null; then
  if [[ "$(docker info --format '{{.LoggingDriver}}')" == json-file && "$(jq -r '."log-opts"."max-size" // empty' /etc/docker/daemon.json 2>/dev/null)" ]] ||
    [[ "$(docker info --format '{{.LoggingDriver}}')" == local ]]; then pass "Docker log rotation"; else fail "Docker logs can fill the disk"; fi
  bad=$(docker ps -q | xargs -r docker inspect --format '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' | grep -Ev 'running( healthy)? ?$' || true)
  if [[ -z "$bad" ]]; then pass "containers running"; else fail "containers: $bad"; fi
fi
use=$(df --output=pcent / | tr -dc '0-9\n' | tail -1)
if ((use < 85)); then pass "disk ${use}%"; else fail "disk ${use}% full"; fi
if systemctl is-active --quiet vps-backup.timer; then
  result=$(systemctl show vps-backup.service -p Result --value)
  last=$(systemctl show vps-backup.service -p ExecMainExitTimestamp --value)
  if [[ "$result" == success && -n "$last" ]]; then pass "last backup run $last"; else fail "backup result=$result last=${last:-never}"; fi
else
  fail "no backup timer"
fi
exit "$failed"
