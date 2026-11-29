#!/usr/bin/env bash
# The start command for end-to-end tests: builds the production image and serves it on 127.0.0.1:$PORT, so /health/*, the
# CSP and the runtime configuration are the real ones. Stays in the foreground. Needs Docker and curl.
#   e2e-server.sh [docker build arguments, default .] [-- command that starts the API]
# Reads PORT, APP_ENV (local or test, default test), API_BASE_URL (default http://127.0.0.1:4000), E2E_SERVER_NAME (container,
# default e2e-web-<PORT>).
# With an API command: it gets PORT from API_BASE_URL, and CORS_ALLOWED_ORIGINS and PUBLIC_BASE_URL for this app. The app
# starts when the API answers 200 on /health/ready. When one of the two ends, both end.
set -euo pipefail
: "${PORT:?PORT is required}"
case "${APP_ENV:=test}" in local | test) ;; *) echo "refusing: APP_ENV must be local or test" >&2; exit 78 ;; esac
api_base="${API_BASE_URL:-http://127.0.0.1:4000}"
name="${E2E_SERVER_NAME:-e2e-web-${PORT}}"
origin="http://127.0.0.1:${PORT}"
build=()
while (($# > 0)) && [[ "$1" != -- ]]; do build+=("$1"); shift; done
if (($# > 0)); then
  shift
  (($# > 0)) || { echo "no API command after --" >&2; exit 2; }
fi
((${#build[@]} > 0)) || build=(.)

dir="$(mktemp -d)"
jobs=()
# shellcheck disable=SC2329 # called by the trap
stop() {
  trap - EXIT
  local pid
  for pid in "${jobs[@]+"${jobs[@]}"}"; do kill "${pid}" 2>/dev/null || :; done
  wait
  rm -rf "${dir}"
}
trap stop EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
alive() {
  local pid
  for pid in "${jobs[@]}"; do kill -0 "${pid}" 2>/dev/null || return 1; done
}

docker build -q --iidfile "${dir}/image" "${build[@]}" >/dev/null
image="$(<"${dir}/image")"

if (($# > 0)); then
  case "${api_base}" in http://127.0.0.1:* | http://localhost:*) ;; *) echo "refusing: an API started here must have a local API_BASE_URL with a port, got ${api_base}" >&2; exit 78 ;; esac
  if curl -s -m 2 -o /dev/null "${api_base}/health/live"; then echo "${api_base} is already in use" >&2; exit 1; fi
  PORT="${api_base##*:}" CORS_ALLOWED_ORIGINS="${CORS_ALLOWED_ORIGINS:-${origin}}" PUBLIC_BASE_URL="${PUBLIC_BASE_URL:-${origin}}" "$@" &
  jobs+=("$!")
  echo "waiting for ${api_base}/health/ready" >&2
  until [[ "$(curl -s -m 2 -o /dev/null -w '%{http_code}' "${api_base}/health/ready")" == 200 ]]; do
    alive || { echo "the API exited before it was ready" >&2; exit 1; }
    sleep 0.5
  done
fi

# Test runners may kill this script and the Docker client without warning. The client's connection then closes the
# container's standard input, and NGINX is stopped from inside. Nothing writes to the pipe; opened both ways it never ends.
mkfifo "${dir}/open"
exec 3<>"${dir}/open"
rm -rf "${dir}" # a killed run leaves nothing behind
# The container of a run that was killed a moment ago ends by itself.
for _ in $(seq 1 20); do docker inspect "${name}" >/dev/null 2>&1 || break; sleep 0.5; done
# shellcheck disable=SC2016 # runs in the container
docker run --rm -i --name "${name}" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  -p "127.0.0.1:${PORT}:8080" -e PORT=8080 -e APP_ENV="${APP_ENV}" -e API_BASE_URL="${api_base}" --entrypoint /bin/sh "${image}" \
  -c 'exec 3<&0 </dev/null; (cat <&3 >/dev/null; while kill -TERM 1; do sleep 1; done) & exec /docker-entrypoint.sh nginx -g "daemon off;"' <&3 &
jobs+=("$!")
while alive; do sleep 0.5; done
echo "a process ended" >&2
exit 1
