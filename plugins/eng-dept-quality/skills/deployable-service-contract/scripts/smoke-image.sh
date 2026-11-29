#!/usr/bin/env bash
# Check a built image against the deployable contract. Runs it locally; pushes nothing.
#   smoke-image.sh <image> <container-port> [extra docker run args, e.g. --env-file .env.test --network mynet]
set -euo pipefail
if (($# < 2)); then echo "usage: $0 <image> <container-port> [docker run args...]" >&2; exit 2; fi
image=$1 port=$2
shift 2
name="smoke-$$-${RANDOM}"
failed=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; failed=1; }
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

user=$(docker image inspect --format '{{.Config.User}}' "$image")
case "${user%%:*}" in
  "" | root | 0) fail "image runs as root (USER='$user')" ;;
  *[!0-9]*) fail "USER must be numeric so Kubernetes runAsNonRoot can check it (USER='$user')" ;;
  *) pass "non-root numeric user $user" ;;
esac

if [[ "$(docker image inspect --format '{{if .Config.Healthcheck}}yes{{end}}' "$image")" == yes ]]; then
  pass "HEALTHCHECK present"
else
  fail "no HEALTHCHECK in the image"
fi

if docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$image" |
  grep -Eiq '^[A-Z0-9_]*(SECRET|PASSWORD|TOKEN|PRIVATE_KEY|API_KEY)[A-Z0-9_]*=.+'; then
  fail "image ENV contains a variable that looks like a secret"
else
  pass "no secret-looking ENV"
fi

docker run -d --name "$name" --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges -e PORT="$port" -p "127.0.0.1::${port}" "$@" "$image" >/dev/null
host_port=""
if mapping=$(docker port "$name" "${port}/tcp" 2>/dev/null); then host_port=${mapping##*:}; fi
base="http://127.0.0.1:${host_port}"

state=starting
for _ in $(seq 1 60); do
  state=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name")
  running=$(docker inspect --format '{{.State.Running}}' "$name")
  if [[ "$running" != true || "$state" == healthy || "$state" == none || "$state" == unhealthy ]]; then break; fi
  sleep 1
done
if [[ "$state" == healthy ]]; then pass "container healthy with a read-only root filesystem"; else
  fail "container state is '$state' (running=$running); last log lines:"
  docker logs --tail 20 "$name" >&2
fi

for path in /health/live /health/ready; do
  code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "${base}${path}" || true)
  if [[ "$code" == 200 ]]; then pass "GET $path 200"; else fail "GET $path returned $code"; fi
done

docker stop --timeout 15 "$name" >/dev/null
exit_code=$(docker inspect --format '{{.State.ExitCode}}' "$name")
case "$exit_code" in
  0 | 143) pass "stopped on SIGTERM (exit $exit_code)" ;;
  137) fail "killed after 15s: SIGTERM is not handled (PID 1 problem?)" ;;
  *) fail "exit code $exit_code on SIGTERM" ;;
esac
((failed == 0))
