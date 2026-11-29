---
name: postgresql-migrations-orm
description: >-
  Set up PostgreSQL with Drizzle or Prisma ORM, ordered SQL migrations, connection pooling
  (PgBouncer or pool), indexing, seeding, and readiness health checks for standalone services or monorepos.
---

# PostgreSQL Migrations & ORM

## Purpose & When to Use

Use this skill to design, scaffold, or modernize a PostgreSQL persistence layer using **Drizzle ORM** (default for SQL-first control and edge/serverless speed) or **Prisma ORM** (schema-first DX and generated client). Covers ordered SQL migrations, connection pooling (`pg.Pool` + optional PgBouncer), indexing strategy, deterministic seeding, and `/health/ready` checks.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Hexagonal / Ports & Adapters (Data Access Layer)** — isolate ORM schemas, SQL migrations, and repository implementations behind domain-facing repository interfaces so business logic stays decoupled from ORM internals.
- **Recommended Design Patterns:**
  - **Repository Pattern:** Encapsulate queries, pagination, and projections behind typed repositories.
  - **Unit of Work (Transaction Boundary):** Pass transaction handles (`tx`) explicitly into repository methods for atomic multi-table writes.
  - **Expand-and-Contract Migrations:** Never drop/rename live columns in one step; add nullable column → backfill → dual-write → switch reads → drop old column.
  - **Connection Pool / Proxy Pattern:** Application pool (`pg.Pool`) paired with PgBouncer (`transaction` pooling mode) in high-concurrency or serverless deployments.

## Topology & Execution Mode

- **Standalone (Default):** Lives inside the service repo (`src/db/` + `drizzle/` or `prisma/`) with its own `package.json`, `.env.example`, migration job `Dockerfile`, and scripts.
- **Monorepo (Optional):** Lives in `packages/db/` when shared across API + workers in an existing workspace; exports schema, client factory, and migration CLI without hardcoding org prefixes.
- **Greenfield Mode:** Scaffolds ORM config, initial schema, first SQL migration, connection pool wrapper, seed scripts, and health check helper.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing ORM/SQL migrations, `pg_indexes`, `pg_stat_user_tables`, and pooling config). Report schema drift, missing foreign-key indexes, or conflicting migration tables (`_prisma_migrations` vs. `__drizzle_migrations`). Adopt incrementally via introspection (`drizzle-kit pull` or `prisma db pull`) and baseline migration without mutating live tables.

## Handoff Contract

- **Consumes:**
  - `DATABASE_URL` (pooled) and `DIRECT_URL` (direct non-pooled connection for DDL migrations).
  - Domain data model and access patterns from backend services.
- **Produces:**
  - ORM schema (`src/db/schema.ts` or `prisma/schema.prisma`), ordered SQL migrations (`migrations/`), pooled DB client (`src/db/client.ts`), seed scripts (`src/db/seeds/`), and `checkDatabaseHealth()` helper.
- **Next Recommended Skills:** `nestjs-backend-service`, `bun-elysia-api-service`, `redis-caching-layer`, `async-queue-workflow-service`, `docker-compose-local-infra`.

## Prerequisites & Latest-Version Check

Before installing dependencies or pinning images, **verify the latest stable versions on the web** (npm / PostgreSQL / Docker Hub):
- **Drizzle path:** `drizzle-orm`, `drizzle-kit`, `pg`, `@types/pg` (or `postgres`)
- **Prisma path:** `prisma`, `@prisma/client`
- **Database & Proxy images:** `postgres:16-alpine` or `postgres:17-alpine`, `edoburu/pgbouncer` (or cloud-managed pooler)

## Inputs to Confirm

1. **ORM choice:** Drizzle ORM (default, SQL-first) or Prisma ORM?
2. **Topology:** Standalone service (`src/db/`) or shared monorepo package (`packages/db/`)?
3. **Pooling mode:** Direct `pg.Pool` only, or `pg.Pool` + PgBouncer (`transaction` mode, requiring `DIRECT_URL` for migrations and `prepare: false` where applicable)?
4. **PostgreSQL extensions:** Needed extensions (e.g., `pgcrypto`, `citext`, `pg_trgm`, `pgvector`)?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install ORM & driver:** Install verified latest packages for Drizzle (`drizzle-orm`, `drizzle-kit`, `pg`) or Prisma (`prisma`, `@prisma/client`).
2. **Configure connection pooling (`src/db/client.ts`):**
   - Separate `DATABASE_URL` (runtime pooled) and `DIRECT_URL` (migrations/DDL).
   - Set explicit `max`, `idleTimeoutMillis`, `connectionTimeoutMillis`, and `statement_timeout` (e.g., `15000ms`) so runaway queries cannot exhaust the pool.
   - When using PgBouncer in `transaction` mode, disable unnamed prepared statements (`prepare: false` in `postgres.js` or `?pgbouncer=true` in Prisma).
3. **Author schema & indexing rules:**
   - Use `timestamptz` for all timestamps, `uuid` (or `bigint` identity / ULID) for PKs, and explicit `NOT NULL` constraints.
   - Index every foreign key, common filter/sort composite keys, and soft-delete partial indexes (`WHERE deleted_at IS NULL`).
4. **Generate & review ordered SQL migrations:**
   - Drizzle: `npx drizzle-kit generate` → inspect generated `.sql` → `npx drizzle-kit migrate`.
   - Prisma: `npx prisma migrate dev --name init` (dev) and `npx prisma migrate deploy` (CI/prod).
   - Enforce `CREATE INDEX CONCURRENTLY` for large production tables (outside transaction blocks).
5. **Implement idempotent seeding (`src/db/seeds/`):** Support `minimal`, `demo`, and `e2e` profiles using `ON CONFLICT DO NOTHING` / `ON CONFLICT DO UPDATE` and guard against destructive prod runs.
6. **Add health check (`checkDatabaseHealth()`):** Execute `SELECT 1` with a strict timeout (e.g., `2000ms`) and expose via the service's `/health/ready` endpoint.

### Path B: Brownfield

1. **Read-only audit:** Run introspection against a staging/read-replica DB and inspect existing migration history and slow queries.
2. **Report findings:** Document unmanaged tables, missing FK indexes, pool saturation risks, and drift.
3. **Baseline safely:** Generate an initial baseline schema (`drizzle-kit pull` or `prisma db pull` + `prisma migrate resolve --applied <baseline>`) without altering existing data.
4. **Incremental rollout:** Route all new DDL through ordered SQL migrations and verify existing tests pass.

## Owned Files & Environment Contract

- **Owned files:** `drizzle.config.ts` or `prisma/schema.prisma`, `drizzle/` or `prisma/migrations/`, `src/db/client.ts`, `src/db/schema.ts`, `src/db/health.ts`, `src/db/seeds/*`, `.env.example`, optional `pgbouncer/pgbouncer.ini`.
- **Environment variables:**
  - `DATABASE_URL` (required, runtime pooled connection)
  - `DIRECT_URL` (required when using PgBouncer/serverless poolers for migrations)
  - `DB_POOL_MAX` (default `10`), `DB_STATEMENT_TIMEOUT_MS` (default `15000`)

## Verification & Smoke Tests

```bash
# 1. Generate/check migration status & apply against local/test DB
# Drizzle:
npx drizzle-kit check && npx drizzle-kit migrate
# Prisma:
npx prisma validate && npx prisma migrate deploy

# 2. Verify seed idempotency
pnpm db:seed -- --profile=minimal
pnpm db:seed -- --profile=minimal

# 3. Verify connectivity, pool, and indexes
psql "$DIRECT_URL" -c "SELECT 1;" -c "\di"
```

## Common Failure Modes & Rollback

- **Prepared statement errors behind PgBouncer:** Caused by `transaction` pooling mode with server-side prepared statements; set `prepare: false` / `?pgbouncer=true` and use `DIRECT_URL` for migrations.
- **Lock timeout during DDL:** Set `SET lock_timeout = '5s';` at the top of risky migrations so deploys fail fast instead of queuing all app traffic.
- **Rollback:** Prefer forward-fix migrations in production. For emergency rollbacks, execute pre-written compensating SQL or restore from Point-in-Time Recovery (PITR) / pre-deploy `pg_dump`.
