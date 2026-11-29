#!/usr/bin/env bash
# Crash-injection, concurrency and fencing tests on a throwaway PostgreSQL container. Needs docker, node 22+, npm.
# Usage: test-durable.sh [assets-dir] [--mutants]     --mutants also proves that each protection is needed
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
src="$here/../assets"; mutants=0
for a in "$@"; do if [[ "$a" == --mutants ]]; then mutants=1; else src="$a"; fi; done
image="${POSTGRES_IMAGE:-postgres:18.7-alpine}"
c="durable-test-$$-$RANDOM"
work="$(mktemp -d)"
trap 'docker rm -fv "$c" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
cp -R "$src" "$work/assets"
test -s "$work/assets/src/idempotency.mjs"
(cd "$work" && printf '{"private":true,"type":"module"}' > package.json && npm i --silent --no-audit --no-fund "pg@${PG_CLIENT_VERSION:-8.23.1}")
docker run -d --name "$c" -p 127.0.0.1::5432 -e POSTGRES_HOST_AUTH_METHOD=trust "$image" -c max_connections=200 >/dev/null
for _ in $(seq 1 120); do
  # the image starts a temporary server first; the second "ready" line is the real one
  if [[ "$(docker logs "$c" 2>&1 | grep -c 'ready to accept connections')" -ge 2 ]]; then break; fi
  sleep 0.5
done
docker exec -i "$c" psql -X -q -v ON_ERROR_STOP=1 -U postgres < "$work/assets/sql/001_durable.sql"
port="$(docker port "$c" 5432/tcp | head -1 | sed 's/.*://')"
export APP_ENV=test TEST_DATABASE_URL="postgres://postgres@127.0.0.1:$port/postgres"
# Zero tests run must not pass.
node --test "$work/assets/test/durable.int.test.mjs" | tee "$work/out"
grep -qE '^(# |ℹ )pass [1-9]' "$work/out"
if [[ "$mutants" == 1 ]]; then node "$here/mutants.mjs" "$work"; fi
