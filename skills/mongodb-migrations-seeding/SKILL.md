---
name: mongodb-migrations-seeding
description: "Use when adding MongoDB migrations, indexes, JSON Schema validators or seed data, baselining an existing database with migrate-mongo, or rolling back a MongoDB migration."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns database-migration-safety
  last-verified: "2026-11-29"
---

# MongoDB Migrations & Seeding

## Purpose & When to Use

Ordered `migrate-mongo` migrations, indexes, validators and seed profiles (`minimal`, `demo`, `e2e`). For the rules on changing live data, use `database-migration-safety`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Layered data lifecycle** (separation of concerns): migrations (schema) and seeds (fixtures) are separate and never call each other.
- **Command:** each migration exports `up` and `down`.
- **Strategy:** seed profiles.
- **Expand and contract** for live changes.
- **Idempotency**: `migrate-mongo` does not wrap a migration in a transaction, so each `up` must be safe to rerun (trade-off).

**Usually wrong here:** schema changes at startup (`autoIndex`, `syncIndexes` can drop indexes); trusting `down` to bring data back (only a backup does); editing an applied migration.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, and continue. Working rule 3, `agent-working-agreement` Approval and every stop named in this skill still need a yes first.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before any action that is destructive, costly, public, aimed at a shared or production system, moves money, weakens security, or cannot be undone, and at every stop this skill names. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` and `software-engineering-principles`, and look for existing code to reuse. About to write a third copy of the same logic: extract it and reuse it instead. The final reply of every task that changed something contains this line, with real names:
   `Why this path: <architecture or pattern> + <principle>, because <reason>; reuses <what>; assumes <what>`
   "No pattern needed, because ..." is valid. Order: correct and safe, then simplest (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Topology & Execution Mode

Standalone (default): `db/` in the service repository. Monorepo: `packages/db/`, when a workspace exists. Migrations run as one serialized release job, never from application start-up.

## Handoff Contract

- **Consumes:** `MONGODB_URI`, `MONGODB_DATABASE`, query patterns from the API.
- **Produces:** `db/migrate-mongo-config.mjs`, `db/migrations/`, `db/seed.mjs`, `db/seeds/`, `scripts/verify.d/31-mongodb.sh`.
- **Next Recommended Skills:** `database-migration-safety`, `nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `docker-compose-local-stack`, `backup-restore-disaster-recovery`.

## Prerequisites & Latest-Version Check

`npm view migrate-mongo version peerDependencies` and `npm view mongodb version`; pin both. Checked with migrate-mongo 14.0.7, mongodb 7.9.1, MongoDB 8.3 (`mongo:8`).

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Replica set or standalone? Transactions need a replica set. DocumentDB or other compatible service? Check its supported commands.
2. Collections, unique keys, TTL indexes and the queries they serve.
3. Seed profiles needed. Who approves production migrations, and where the backup goes.

**Stop and get a yes** before: any migration, seed or restore outside local or test; `down` anywhere shared (it removes indexes and validators); building an index on a large collection; creating database users.

## Step-by-Step Procedure

### Greenfield Path

1. Install the pinned `migrate-mongo` and `mongodb`. Copy [migrate-mongo-config.mjs](assets/migrate-mongo-config.mjs), [migrations](assets/migrations), [seed.mjs](assets/seed.mjs) and [seeds](assets/seeds) into `db/`; [check-migrations.mjs](scripts/check-migrations.mjs) and [verify-roundtrip.sh](scripts/verify-roundtrip.sh) into `scripts/`; and the guard from [`database-migration-safety`](../database-migration-safety/SKILL.md) into `scripts/`.
2. Create a `readWrite` application user for this database, and a separate migration user that also has `dbAdmin`. Show the statement and let a person set the password.
3. Adapt the example migration. New ones: `npx migrate-mongo create <slug> -f db/migrate-mongo-config.mjs`. Keep `down` limited to what `up` added, and never let it drop a collection that can hold data.
4. Record checksums and commit them: `node scripts/check-migrations.mjs --write`.
5. Add only the missing scripts to `package.json`:
   ```json
   {
     "db:migrate": "migrate-mongo up -f db/migrate-mongo-config.mjs",
     "db:status": "migrate-mongo status -f db/migrate-mongo-config.mjs",
     "db:seed": "node db/seed.mjs"
   }
   ```
6. Add `scripts/verify.d/31-mongodb.sh` containing `set -euo pipefail` and `node scripts/check-migrations.mjs`.

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -nE 'migrate-mongo|createIndex|ensureIndex|autoIndex|syncIndexes' -- ':!*.lock'
   mongosh "$MONGODB_URI" --quiet --eval 'db.getCollectionInfos().forEach(c => print(c.name, EJSON.stringify(c.options), EJSON.stringify(db[c.name].getIndexes())))'
   mongosh "$MONGODB_URI" --quiet --eval 'db.migrations_changelog.find().sort({appliedAt:1}).toArray()'
   ```
2. Report unmanaged indexes, Mongoose `autoIndex` or `syncIndexes` (which can drop indexes) and other migration tools.
3. Write a baseline migration that recreates the current state with the same names and options; `createIndex` is then a no-op. Run it against a restored copy first and compare the discovery output before and after.
4. Keep an existing tool unless a requirement forces a switch; state it.

### Everyday change

Backup → `up` → check. On a shared database, with approval:

```bash
scripts/backup-checkpoint.sh mongodb ./backups     # from database-migration-safety; add RESTORE_URL for a trial restore
npx migrate-mongo status -f db/migrate-mongo-config.mjs
npx migrate-mongo up -f db/migrate-mongo-config.mjs
```

Index builds: the `background` option has been ignored since MongoDB 4.2. Builds take short exclusive locks at start and end, and by default wait for all voting data-bearing members, so an unreachable member can make one hang. Check members and disk space first, build off-peak, and watch `db.currentOp()`.

## Owned Files & Environment Contract

`db/migrate-mongo-config.mjs`, `db/migrations/*`, `db/seed.mjs`, `db/seeds/*`, `scripts/check-migrations.mjs`, `scripts/verify-roundtrip.sh`, `scripts/verify.d/31-mongodb.sh`. Variables: `MONGODB_URI`, `MONGODB_DATABASE`, `TEST_MONGODB_URI`, `APP_ENV`. `minimal` may run anywhere because it only upserts; `demo` and `e2e` need the guard to pass.

## Verification & Smoke Tests

```bash
( set -euo pipefail
node scripts/check-migrations.mjs                   # offline: names, exports, edits to recorded files
# up, down, up on a throwaway server; exit 78 unless APP_ENV and host pass the guard, 1 unless the name ends in _test
APP_ENV=test TEST_MONGODB_URI='mongodb://127.0.0.1:27017/?directConnection=true' MONGODB_DATABASE=app_test scripts/verify-roundtrip.sh
code=0; env -u APP_ENV node db/seed.mjs demo || code=$?; test "$code" -ne 0  # must be refused
); echo "exit $?"
```

Never point the round trip at `MONGODB_URI`: `down` removes indexes and validators.

## Common Failure Modes & Rollback

- **Edited migration:** `useFileHash: true` would not reject it; it would run it again. Keep it `false`; `check-migrations.mjs` is the check.
- **"A lock is in place":** another run is active or crashed. Confirm nothing is running before removing the document, with approval. The lock is check-then-insert and does not replace a single release job.
- **Index exists with different options:** create the new index under a new name, switch, then drop the old one in a later migration.
- **Build cut off:** do not set `socketTimeoutMS`; the server continues after the client gives up.
- **Rollback:** prefer a forward fix. `down` through the guard locally; on shared systems only with approval. Lost data returns only from the backup taken above. Remove the skill by deleting the owned files; applied schema stays.
