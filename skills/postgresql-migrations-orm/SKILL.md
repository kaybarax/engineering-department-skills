---
name: postgresql-migrations-orm
description: "Use when setting up PostgreSQL with Drizzle or Prisma, generating SQL migrations, baselining an existing database, adding PgBouncer or pooling, concurrent indexes, or seed scripts."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns database-migration-safety
  last-verified: "2026-11-29"
---

# PostgreSQL Migrations & ORM

## Purpose & When to Use

A PostgreSQL data layer with Drizzle (default, SQL-first) or Prisma: migrations, pooling, seeds and readiness. For changing live tables safely, use `database-migration-safety`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Repository** behind a **Hexagonal** port where rules need isolation: domain code does not import the ORM.
- **Unit of Work:** pass the transaction handle into repositories.
- **Object Pool**: one pool per process, size from the server's connection limit (the one place a process-wide instance is right).
- **Expand and contract** for live tables; constraints in the database (illegal states unrepresentable).
- Trade-off: Drizzle keeps you close to SQL; Prisma gives a generated client but its own migration engine and release cadence.

**Usually wrong here:** a Repository that only forwards to the ORM in a small module (query directly there); migrations at application startup; two migration tools on one database.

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

Standalone (default): `src/db/` plus `drizzle/` or `prisma/`. Monorepo: `packages/db/` when a workspace exists. Migrations run as one release job on the direct URL, never from the service's start command.

## Handoff Contract

- **Consumes:** `DATABASE_URL` (pooled), `DATABASE_DIRECT_URL` (direct), the domain model.
- **Produces:** schema, migrations, `src/db/client.ts` (not with NestJS), the `db:migrate` script (entry point of the migration image), `db/seed.mjs`, `db/concurrent/`, `scripts/run-concurrent.mjs`, `scripts/migration-timeouts.mjs`.
- **Next Recommended Skills:** `database-migration-safety`, `nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `async-queue-workflow-service`, `docker-compose-local-stack`.

## Prerequisites & Latest-Version Check

Run `npm view <package> dist-tags`, not just `version`: on 2026-11-29 the `latest` tag of `prisma` was `8.0.0-rc.36`, a release candidate. Choose a stable release and pin it exactly. Checked with drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1, prisma 7.10.1, PostgreSQL 17, PgBouncer 1.26.1.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Drizzle or Prisma, and the server version and provider.
2. Is there a pooler, and in which mode? Maximum server connections divided by application instances gives `DB_POOL_MAX`.
3. Extensions needed, and whether the provider allows them.

**Stop and get a yes** before: any migration, baseline, seed or index build outside local or test; `migrate resolve` (it changes history); dropping an invalid index; `ALTER ROLE`.

## Step-by-Step Procedure

### Greenfield Path

1. Install the pinned packages. Copy [client.ts](assets/client.ts) and [its test](assets/client.int.test.mjs) to `src/db/`, **except in NestJS**: there `DATABASE_POOL` of `nestjs-api-bootstrap` is the only pool, so skip both files and wrap it (`drizzle(pool)`). Copy [migration-timeouts.mjs](scripts/migration-timeouts.mjs) and [its test](scripts/migration-timeouts.test.mjs) to `scripts/`, [seed.mjs](assets/seed.mjs) to `db/`, [run-concurrent.mjs](scripts/run-concurrent.mjs) and `destructive-guard.mjs` from [database-migration-safety](../database-migration-safety/SKILL.md) to `scripts/`. `createDatabase({ url, poolMax })` takes values from the application's config module and reads no environment itself.
2. **Drizzle:** copy [drizzle.config.ts](assets/drizzle.config.ts). `npx drizzle-kit generate --name <slug>`, then **`node scripts/migration-timeouts.mjs` before anything runs or is committed**: generated SQL has no lock or statement timeout, and Squawk refuses it. Read the SQL, lint it (`npx --no-install squawk 'drizzle/*.sql'`), then `npx drizzle-kit migrate`. The config uses `DATABASE_DIRECT_URL`; do not point it at the pooled URL.
   **Prisma 7:** copy [prisma.config.ts](assets/prisma.config.ts) (the CLI reads its URL there) and use a driver adapter at run time. `npx prisma migrate dev --name <slug>` locally, `npx prisma migrate deploy` elsewhere. `migrate dev` and `migrate reset` can drop data: run them behind the guard.
3. Schema: `timestamptz`, explicit `NOT NULL`, an index on each foreign key used in joins or cascading deletes. Add other indexes for measured queries.
4. Set the statement limit on the role: `ALTER ROLE app SET statement_timeout = '15s'`. Passing `statement_timeout` to `pg` fails behind PgBouncer ("unsupported startup parameter").
5. Seeds: `db/seeds/<profile>.mjs` exports `seed(client)` and uses `ON CONFLICT`. Add to `package.json` if missing: `"db:seed": "node db/seed.mjs"`.
6. Return 503 from `/health/ready` when `ping()` rejects; call `close()` on shutdown (NestJS: the database module already does both).
7. **Migration image:** the service image has no migrations or migration tool, so the release job uses the `migrate` target of `node.Dockerfile` in `deployable-service-contract`, built from the same commit and deployed by digest. It runs `npm run db:migrate`, which this skill adds: `"db:migrate": "drizzle-kit migrate"` or `"db:migrate": "prisma migrate deploy"`. The image needs the dev dependencies, `drizzle.config.ts` (or `prisma.config.ts`, `prisma/`) and the migration folder. Run time: `DATABASE_DIRECT_URL` only, as the migration role, read-only root file system with `/tmp`, no port; a non-zero exit stops the release before the new service version starts. With `db/concurrent/`, run `node scripts/run-concurrent.mjs` as a second job from the same image. **Approval** outside local and test.

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -nE 'drizzle|prisma|knex|typeorm|node-pg-migrate|flyway' -- package.json '*/package.json'
   psql "$DATABASE_DIRECT_URL" -Xc "select schemaname, tablename from pg_tables where tablename in ('_prisma_migrations','__drizzle_migrations','knex_migrations','flyway_schema_history')"
   psql "$DATABASE_DIRECT_URL" -Xc "select conrelid::regclass, conname from pg_constraint c where contype='f' and not exists (select 1 from pg_index i where i.indrelid=c.conrelid and (i.indkey::int2[])[0:cardinality(c.conkey)-1] = c.conkey)"
   psql "$DATABASE_DIRECT_URL" -Xc "select indexrelid::regclass from pg_index where not indisvalid"
   ```
2. **Prisma baseline** (no data change; rehearse on a restored copy first):
   ```bash
   npx prisma db pull
   mkdir -p prisma/migrations/0_init
   npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script -o prisma/migrations/0_init/migration.sql
   npx prisma migrate resolve --applied 0_init      # approval
   npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code   # 0 = no drift, 2 = drift
   ```
   `db pull` does not capture everything (check constraints, triggers, partial indexes): compare `pg_dump --schema-only` of the live database with one built from the migrations.
3. **Drizzle baseline:** `npx drizzle-kit pull`, review, and make the first generated migration a no-op on the existing database. Verify the journal and `drizzle.__drizzle_migrations` on a restored copy before touching a shared one. This path was not run for this skill.
4. Keep an existing tool unless a requirement forces a switch; state it.

### Concurrent indexes

Drizzle runs pending migrations in one transaction, where `CREATE INDEX CONCURRENTLY` fails; drizzle-kit 0.31.11 then exits 1 without printing the error (read the server log). Put one statement per file in `db/concurrent/NNNN-name.sql` and run `node scripts/run-concurrent.mjs`. It locks against a second runner, rejects edited files and other SQL, and stops on invalid indexes.

Prisma 7.10.1 ran concurrent statements directly, but it does not wrap a migration in a transaction: in our test a failing second statement left the first applied. Keep one such statement per migration; after a failure inspect, repair, then `migrate resolve`.

### Pooling

- `pg` uses unnamed statements unless you pass `name`, so transaction pooling works. PgBouncer 1.21+ also supports named protocol-level statements in transaction mode when `max_prepared_statements` is above 0 (default 200 since 1.24). Older versions: do not name statements (`prepare: false` applies to postgres.js, not `pg`).
- Session features (advisory locks held across statements, `LISTEN`, `SET`) need the direct URL.

## Owned Files & Environment Contract

`drizzle.config.ts` or `prisma.config.ts` and `prisma/`, `drizzle/`, `src/db/*`, `db/seed.mjs`, `db/seeds/*`, `db/concurrent/*`, `scripts/run-concurrent.mjs`, `scripts/migration-timeouts.mjs`. Variables: `DATABASE_URL`, `DATABASE_DIRECT_URL`, `TEST_DATABASE_URL`, `DB_POOL_MAX` (10), `APP_ENV`.

## Verification & Smoke Tests

Use a throwaway database; check the name before each run. The parentheses matter: `set -e` stops the block at the first line that fails, and `fails` succeeds only when its command exits non-zero.

```bash
( set -euo pipefail
export APP_ENV=test DATABASE_DIRECT_URL="$TEST_DATABASE_URL" DATABASE_URL="$TEST_DATABASE_URL"
guard() { node scripts/destructive-guard.mjs --url-env DATABASE_DIRECT_URL -- "$@"; }
fails() { local code=0; "$@" || code=$?; test "$code" -ne 0; }
node --test scripts/migration-timeouts.test.mjs
if test -f src/db/client.ts; then node --test src/db/client.int.test.mjs; fi   # not with NestJS
npx --no-install squawk 'drizzle/*.sql'
guard npx drizzle-kit check; guard npx drizzle-kit migrate      # or: guard npx prisma migrate deploy
# The migration image must reach the connection step and fail there (port 1 refuses), not at a missing file or variable.
docker build --target migrate -t migrate:check .
log="$(mktemp)"
fails docker run --rm --network none -e DATABASE_DIRECT_URL=postgres://u:p@127.0.0.1:1/app_test migrate:check >"$log" 2>&1
grep -E 'applying migrations|P1001' "$log"
guard node db/seed.mjs demo; guard node db/seed.mjs demo        # row count must not change on the second run
if test -d db/concurrent; then node scripts/run-concurrent.mjs; fi
test "$(psql "$DATABASE_DIRECT_URL" -XAtc 'select count(*) from pg_index where not indisvalid')" = 0
fails env -u APP_ENV node db/seed.mjs demo         # must be refused
); echo "exit $?"
```

## Common Failure Modes & Rollback

- **Invalid index after a failed concurrent build:** confirm nothing is building (`pg_stat_progress_create_index`), then `DROP INDEX CONCURRENTLY` with approval.
- **Traffic stalls during DDL:** the statement is waiting for a lock. The migration has no `lock_timeout`: run `migration-timeouts.mjs` before committing.
- **P3005 on deploy:** the database is not empty and has no history; do the baseline above.
- **Rollback:** back up first with `backup-checkpoint.sh` from `database-migration-safety`. Prefer a forward fix; otherwise run reviewed compensating SQL, or restore. Remove the skill by deleting the owned files; applied schema stays.
