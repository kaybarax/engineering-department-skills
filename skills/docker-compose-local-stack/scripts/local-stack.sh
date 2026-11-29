#!/usr/bin/env bash
# Local backing services. Run from the directory that holds docker-compose.dev.yml, or set COMPOSE_FILE.
#   local-stack.sh up <profile>...   start and wait until healthy
#   local-stack.sh smoke <profile>...  query each service; non-zero when one does not answer
#   local-stack.sh env               print connection URLs (redirect to an ignored .env.local yourself)
#   local-stack.sh status | down     down keeps the data volumes
#   local-stack.sh reset --delete-volumes   delete this project's volumes (APP_ENV=local or test, local Docker only)
# shellcheck disable=SC2016 # single-quoted variables expand inside the containers
set -euo pipefail
file=${COMPOSE_FILE:-docker-compose.dev.yml}
[[ -f "$file" ]] || { echo "no $file in $PWD" >&2; exit 2; }
all=(--profile postgres --profile mongo --profile redis --profile observability --profile mail --profile chain)
dc() { docker compose -f "$file" "$@"; }
usage() { sed -n '2,8p' "$0" >&2; exit 2; }
profile_args() {
  (($# > 0)) || usage
  args=()
  for p in "$@"; do
    case "$p" in postgres | mongo | redis | observability | mail | chain) args+=(--profile "$p") ;;
      *) echo "unknown profile '$p'" >&2; exit 2 ;; esac
  done
}
port() { dc "${all[@]}" port "$1" "$2"; }
get() { curl -fs -m 5 --retry 15 --retry-delay 1 --retry-all-errors -o /dev/null "$@"; }
smoke_one() {
  case "$1" in
    postgres) dc "${all[@]}" exec -T postgres sh -c 'psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select 1"' | grep -qx 1 ;;
    mongo) dc "${all[@]}" exec -T mongo sh -c 'mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "db.adminCommand(\"ping\").ok"' | grep -qx 1 ;;
    redis) dc "${all[@]}" exec -T redis redis-cli ping | grep -qx PONG ;;
    observability)
      local now trace
      now=$(date +%s) trace=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
      # The trace must reach Jaeger through the collector. Chained with && because errexit is off inside "if".
      get "http://$(port otel-collector 13133)/" &&
        get -H 'content-type: application/json' "http://$(port otel-collector 4318)/v1/traces" --data \
          "{\"resourceSpans\":[{\"resource\":{\"attributes\":[{\"key\":\"service.name\",\"value\":{\"stringValue\":\"smoke\"}}]},\"scopeSpans\":[{\"spans\":[{\"traceId\":\"${trace}\",\"spanId\":\"00f067aa0ba902b7\",\"name\":\"smoke\",\"kind\":1,\"startTimeUnixNano\":\"${now}000000000\",\"endTimeUnixNano\":\"${now}000001000\"}]}]}]}" &&
        get "http://$(port jaeger 16686)/api/traces/${trace}"
      ;;
    mail) get "http://$(port mailpit 8025)/api/v1/info" ;;
    chain) get -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' "http://$(port anvil 8545)" ;;
  esac
}
cmd=${1:-}
[[ -n "$cmd" ]] && shift
case "$cmd" in
  up) profile_args "$@"; dc "${args[@]}" up -d --wait --wait-timeout 180; dc "${args[@]}" ps ;;
  smoke)
    profile_args "$@"
    failed=0
    for p in "$@"; do
      if smoke_one "$p"; then echo "PASS $p"; else echo "FAIL $p" >&2; failed=1; fi
    done
    exit "$failed"
    ;;
  env)
    # shellcheck disable=SC1091
    if [[ -f .env ]]; then set -a; . ./.env; set +a; fi
    pg="${POSTGRES_USER:-app}:${POSTGRES_PASSWORD:-local_only}@127.0.0.1:${POSTGRES_PORT:-5432}"
    echo "DATABASE_URL=postgresql://${pg}/${POSTGRES_DB:-app_dev}"
    echo "DATABASE_DIRECT_URL=postgresql://${pg}/${POSTGRES_DB:-app_dev}"
    echo "MONGODB_URI=mongodb://${MONGO_ROOT_USER:-app}:${MONGO_ROOT_PASSWORD:-local_only}@127.0.0.1:${MONGO_PORT:-27017}/?authSource=admin"
    echo "MONGODB_DATABASE=${MONGODB_DATABASE:-app_dev}"
    echo "REDIS_URL=redis://127.0.0.1:${REDIS_PORT:-6379}"
    echo "OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:${OTLP_HTTP_PORT:-4318}"
    ;;
  status) dc "${all[@]}" ps -a ;;
  down) dc "${all[@]}" down ;;
  reset)
    [[ "${1:-}" == --delete-volumes ]] || { echo "refusing: pass --delete-volumes after the user agreed" >&2; exit 1; }
    case "${APP_ENV:-}" in local | test) ;; *) echo "refusing: APP_ENV must be local or test" >&2; exit 1 ;; esac
    endpoint=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
    [[ "$endpoint" == unix://* || "$endpoint" == npipe://* ]] || { echo "refusing: Docker endpoint '$endpoint' is not local" >&2; exit 1; }
    dc "${all[@]}" down --volumes
    ;;
  *) usage ;;
esac
