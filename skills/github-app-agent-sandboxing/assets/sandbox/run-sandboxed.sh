#!/usr/bin/env bash
# Run one agent attempt in a container that can reach nothing but the model proxy.
# Required env: AGENT_IMAGE MODEL_API_KEY MODEL_ALLOWLIST WORK_DIR INPUT_DIR OUT_DIR
# Optional env: AGENT_TIMEOUT_SECONDS MAX_REQUESTS MAX_TOTAL_BYTES MAX_OUTPUT_TOKENS UPSTREAM_ORIGIN AUTH_HEADER ALLOWED_PATHS ALLOWED_FIELDS ALLOWED_BETAS AGENT_READONLY_WORK
set -euo pipefail
: "${AGENT_IMAGE:?}" "${MODEL_API_KEY:?}" "${MODEL_ALLOWLIST:?}" "${WORK_DIR:?}" "${INPUT_DIR:?}" "${OUT_DIR:?}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
id="agent-$$-${RANDOM}"
limit="${AGENT_TIMEOUT_SECONDS:-1200}"
work_mode=rw
[[ "${AGENT_READONLY_WORK:-0}" == 1 ]] && work_mode=ro
killer=''

cleanup() {
  [[ -n "$killer" ]] && kill "$killer" 2>/dev/null || true
  docker logs "$id-proxy" 2>&1 | tail -n 20 >&2 || true
  docker rm -f "$id" "$id-proxy" >/dev/null 2>&1 || true
  docker network rm "$id-int" "$id-ext" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# --internal: no route out. isolated gateway: no route to the host either.
docker network create --internal -o com.docker.network.bridge.gateway_mode_ipv4=isolated "$id-int" >/dev/null
docker network create "$id-ext" >/dev/null

harden=(--read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 512)

# Values are passed by name so the key never appears in a process list.
export MODEL_API_KEY MODEL_ALLOWLIST
docker run -d --name "$id-proxy" --network "$id-ext" "${harden[@]}" --memory 512m --user 65534:65534 \
  -e MODEL_API_KEY -e MODEL_ALLOWLIST -e MAX_REQUESTS -e MAX_TOTAL_BYTES -e MAX_OUTPUT_TOKENS \
  -e UPSTREAM_ORIGIN -e AUTH_HEADER -e ALLOWED_PATHS -e ALLOWED_FIELDS -e ALLOWED_BETAS -e TEST_ALLOW_HTTP_UPSTREAM \
  -v "$here/model-proxy.mjs:/model-proxy.mjs:ro" --entrypoint node "$AGENT_IMAGE" /model-proxy.mjs >/dev/null
docker network connect --alias model-proxy "$id-int" "$id-proxy"

docker create --name "$id" --network "$id-int" --dns 127.0.0.1 "${harden[@]}" \
  --memory "${AGENT_MEMORY:-4g}" --cpus "${AGENT_CPUS:-2}" --user "$(id -u):$(id -g)" \
  --tmpfs /tmp:rw,nosuid,nodev,size=1g --tmpfs /home/agent:rw,nosuid,nodev,size=512m,mode=1777 -e HOME=/home/agent \
  -e ANTHROPIC_BASE_URL=http://model-proxy:8080 -e ANTHROPIC_API_KEY=sandbox-placeholder \
  -e OPENAI_BASE_URL=http://model-proxy:8080/v1 -e OPENAI_API_KEY=sandbox-placeholder \
  -e "AGENT_MODEL=${MODEL_ALLOWLIST%%,*}" -e AGENT_MAX_TURNS -e AGENT_MAX_BUDGET_USD \
  -v "$WORK_DIR:/work:$work_mode" -v "$INPUT_DIR:/input:ro" -v "$OUT_DIR:/out:rw" -w /work "$AGENT_IMAGE" >/dev/null

unset MODEL_API_KEY
(sleep "$limit"; echo "agent timed out after ${limit}s" >&2; docker kill "$id" >/dev/null 2>&1) &
killer=$!
docker start -a "$id"
