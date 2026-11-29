#!/usr/bin/env bash
# up, down one, up again, compare schema. Refused unless APP_ENV and the host pass the guard.
# Run from the project root. Uses TEST_MONGODB_URI (never MONGODB_URI) and a database named *_test.
set -euo pipefail
: "${TEST_MONGODB_URI:?set TEST_MONGODB_URI}" "${MONGODB_DATABASE:?set MONGODB_DATABASE}"
[[ $MONGODB_DATABASE == *_test ]] || { echo "FAIL: MONGODB_DATABASE must end in _test" >&2; exit 1; }
export MONGODB_URI=$TEST_MONGODB_URI

guarded() { node scripts/destructive-guard.mjs --url-env MONGODB_URI -- "$@"; }
migrate() { guarded npx --no-install migrate-mongo "$@" -f db/migrate-mongo-config.mjs; }
schema() {
  guarded node --input-type=module -e '
    import { MongoClient } from "mongodb";
    const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const db = client.db(process.env.MONGODB_DATABASE);
    const out = {};
    for (const c of await db.listCollections().toArray()) {
      if (c.name.startsWith("migrations_changelog")) continue;
      out[c.name] = { options: c.options, indexes: await db.collection(c.name).indexes() };
    }
    console.log(JSON.stringify(Object.fromEntries(Object.entries(out).sort())));
    await client.close();'
}
migrate up
before=$(schema)
[[ $before != '{}' ]] || { echo "FAIL: migrations created nothing" >&2; exit 1; }
migrate down
[[ $(schema) != "$before" ]] || { echo "FAIL: down changed nothing" >&2; exit 1; }
migrate up
[[ $(schema) == "$before" ]] || { echo "FAIL: schema differs after down and up" >&2; exit 1; }
echo "OK round trip"
