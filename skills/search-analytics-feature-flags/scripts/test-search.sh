#!/usr/bin/env bash
# Exercise meili-reindex.mjs and tenant isolation against a throwaway Meilisearch. Needs docker, node, curl, openssl.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; c="meili-test-$$"; tmp="$(mktemp -d)"
image="${MEILI_IMAGE:-getmeili/meilisearch:v1.58.0@sha256:cee0d2e31191594ff8e1651eb144aabd95b389a0bc3532327ecfb9ed91dffe7e}"
trap 'docker rm -fv "$c" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
SEARCH_ADMIN_KEY="$(openssl rand -hex 24)"; export SEARCH_ADMIN_KEY
docker run -d --name "$c" -p 127.0.0.1::7700 -e MEILI_MASTER_KEY="$SEARCH_ADMIN_KEY" -e MEILI_NO_ANALYTICS=true "$image" >/dev/null
SEARCH_HOST="http://$(docker port "$c" 7700/tcp | head -1)"; export SEARCH_HOST
for _ in $(seq 1 60); do curl -sf "$SEARCH_HOST/health" >/dev/null && break; sleep 0.5; done
fail=0; check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1 (expected '$2', got '$3')"; fail=1; fi; }
re() { node "$here/meili-reindex.mjs" --index items --settings "$tmp/s.json" "$@"; }
count() { curl -sf -H "Authorization: Bearer $SEARCH_ADMIN_KEY" "$SEARCH_HOST/indexes/$1/stats" | node -p 'JSON.parse(require("fs").readFileSync(0)).numberOfDocuments'; }
echo '{"searchableAttributes":["title"],"filterableAttributes":["tenantId"]}' > "$tmp/s.json"
for i in $(seq 1 1500); do echo "{\"id\":$i,\"tenantId\":\"t$((i % 2))\",\"title\":\"widget $i\"}"; done > "$tmp/a.ndjson"
head -20 "$tmp/a.ndjson" > "$tmp/b.ndjson"; : > "$tmp/empty.ndjson"; echo '{"id":1,"title":"x"}' > "$tmp/notenant.ndjson"; cat "$tmp/b.ndjson" "$tmp/b.ndjson" > "$tmp/dup.ndjson"
re --input "$tmp/a.ndjson" --dry-run >/dev/null; check 'dry run creates nothing' 404 "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $SEARCH_ADMIN_KEY" "$SEARCH_HOST/indexes/items")"
re --input "$tmp/a.ndjson" --probe widget >/dev/null; check 'first build live' 1500 "$(count items)"
re --input "$tmp/b.ndjson" >/dev/null; check 'rebuild live' 20 "$(count items)"; check 'previous kept' 1500 "$(count items_next)"
node "$here/meili-reindex.mjs" --index items --swap-back >/dev/null; check 'swap back' 1500 "$(count items)"
for bad in empty notenant dup; do if re --input "$tmp/$bad.ndjson" >/dev/null 2>&1; then g=swapped; else g=refused; fi; check "refuses $bad input" refused "$g"; done
if re --input "$tmp/b.ndjson" --expect 21 >/dev/null 2>&1; then g=swapped; else g=refused; fi; check 'refuses wrong count' refused "$g"
if re --input "$tmp/b.ndjson" --probe zzzqqq >/dev/null 2>&1; then g=swapped; else g=refused; fi; check 'refuses failed probe' refused "$g"
check 'live index untouched by refusals' 1500 "$(count items)"
# Tenant isolation: a signed tenant token cannot be widened by the caller's own filter.
export KEYJSON; KEYJSON="$(curl -sf -H "Authorization: Bearer $SEARCH_ADMIN_KEY" -H 'content-type: application/json' "$SEARCH_HOST/keys" -d '{"actions":["search"],"indexes":["items"],"expiresAt":null}')"
TOKEN="$(node -e 'const c=require("crypto"),k=JSON.parse(process.env.KEYJSON),b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");const h=b({alg:"HS256",typ:"JWT"})+"."+b({searchRules:{items:{filter:"tenantId = \"t1\""}},apiKeyUid:k.uid,exp:Math.floor(Date.now()/1000)+300});console.log(h+"."+c.createHmac("sha256",k.key).update(h).digest("base64url"))')"
hits() { curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' "$SEARCH_HOST/indexes/items/search" -d "$1" | node -p 'const r=JSON.parse(require("fs").readFileSync(0));r.hits?[...new Set(r.hits.map(h=>h.tenantId))].join():r.code'; }
check 'token sees its tenant' t1 "$(hits '{"q":"widget","limit":50}')"
check 'hostile filter sees nothing more' t1 "$(hits '{"q":"widget","limit":50,"filter":"tenantId = t0 OR tenantId = t1"}')"
check 'other tenant by filter' '' "$(hits '{"q":"widget","filter":"tenantId = t0"}')"
exit "$fail"
