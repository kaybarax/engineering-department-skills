---
name: mongodb-migrations-seeding
description: >-
  Set up MongoDB initialization, ordered idempotent migrations with rollbacks and dry-run checks,
  index management, and profile-based seeding (minimal, demo, e2e) for standalone services or monorepos.
---

# MongoDB Migrations & Seeding

## Purpose & When to Use

Use this skill to bootstrap or standardize MongoDB schema evolution, index lifecycle, and repeatable database seeding. It covers container init scripts, timestamped `migrate-mongo` migrations with file-hash tracking, rollback procedures, dry-run validation, and environment-safe seed profiles (`minimal`, `demo`, `e2e`).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Layered Data Lifecycle** — strict separation between bootstrap initialization (`init-mongo.js`), immutable forward/backward schema migrations (`migrations/`), and repeatable fixture seeding (`seeds/`).
- **Recommended Design Patterns:**
  - **Command Pattern:** Each migration exposes symmetric `up(db, client)` and `down(db, client)` operations recorded in `migrations_changelog` with `useFileHash: true`.
  - **Strategy Pattern:** Pluggable seed profiles (`minimal`, `demo`, `e2e`) selected via CLI flag or env var so production never loads demo fixtures.
  - **Idempotent Upsert Pattern:** All index creations, collection validators, and seed writes use `createIndex` / `updateOne(..., { upsert: true })` so re-runs are safe.
  - **Expand-and-Contract (Parallel Change):** For zero-downtime brownfield schema changes, add new fields/indexes first, backfill, switch reads, then drop legacy fields in a later migration.

## Topology & Execution Mode

- **Standalone (Default):** Lives in `db/` inside the service repo (or as its own `db-migrations` repo) with its own `package.json`, `Dockerfile` (one-shot migration job), `.env.example`, and npm scripts.
- **Monorepo (Optional):** Lives in root `db/` or `packages/db/` when a pnpm/Turborepo workspace is detected; exposes root scripts (`db:migrate`, `db:seed`, `db:reset`) without hardcoding workspace-specific package prefixes.
- **Greenfield Mode:** Scaffolds `init-mongo.js`, `migrate-mongo-config.js`, `migrate.js`, `migrations/`, `seeds/`, and `setup.js` from scratch.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing `migrations_changelog`, Mongoose/native schemas, indexes via `db.collection.getIndexes()`, and existing seed scripts). Report conflicts (e.g., unmanaged indexes, duplicate collection names, legacy migration tools) before writing. Adopt additively by baselining existing collections in an idempotent `0000-baseline` migration and never dropping existing data without explicit confirmation.

## Handoff Contract

- **Consumes:**
  - `MONGODB_URI` and `MONGODB_DATABASE` from local Docker Compose or cloud database provisioning.
  - Domain entity/collection contracts and query access patterns from backend API services.
- **Produces:**
  - `db/init-mongo.js`, `db/migrate-mongo-config.js`, `db/migrate.js`, `db/migrations/*.js`, `db/seeds/{minimal,demo,e2e}.js`, `db/setup.js`, `db/.env.example`.
  - Verified collections, JSON Schema validators, indexes, and changelog state.
- **Next Recommended Skills:** `nestjs-backend-service`, `bun-elysia-api-service`, `redis-caching-layer`, `docker-compose-local-infra`, `integration-testing-suite`.

## Prerequisites & Latest-Version Check

Before installing packages or pinning container images, **verify the latest stable versions on the web** (npm registry / Docker Hub / official docs):
- `mongodb` Node.js driver (avoid deprecated `useNewUrlParser`/`useUnifiedTopology` options on driver v6+)
- `migrate-mongo` CLI & library
- `mongo` Docker image tag (MongoDB 7.x / 8.x LTS)
- `dotenv` (or Node.js native `--env-file`)

## Inputs to Confirm

1. **Topology:** Standalone `db/` package/repo or existing monorepo?
2. **MongoDB target:** Local Docker, self-hosted VPS replica set, or managed Atlas/DocumentDB? (Transactions require a replica set.)
3. **Initial collections & indexes:** Which collections, unique keys, and TTL/compound indexes are needed?
4. **Seed profiles:** Confirm default profiles (`minimal`, `demo`, `e2e`) and confirm production guard (`ALLOW_DESTRUCTIVE_SEED=false`).

## Step-by-Step Procedure

### Path A: Greenfield

1. **Scaffold directory & manifest:** Create `db/` with `package.json`, `.env.example`, `migrations/`, and `seeds/`. Install verified latest `migrate-mongo`, `mongodb`, and `dotenv`.
2. **Create `db/init-mongo.js`:** Provision the application least-privilege user (`readWrite` on target DB, never root in app runtime) and initialize base collections if absent.
3. **Configure `db/migrate-mongo-config.js`:**
   - Read `MONGODB_URI` and `MONGODB_DATABASE` from env (fail fast if missing).
   - Set `migrationsDir: 'migrations'`, `changelogCollectionName: 'migrations_changelog'`, `useFileHash: true`, and connection timeouts (`maxPoolSize: 10`, `serverSelectionTimeoutMS: 5000`, `socketTimeoutMS: 45000`).
4. **Create CLI wrapper `db/migrate.js`:** Support `status`, `up`, `down`, `create <name>`, and `--dry-run` (lists pending migrations and validates syntax/exports without mutating the DB).
5. **Author initial timestamped migrations (`YYYYMMDDHHMMSS-<slug>.js`):**
   - Create collections with `$jsonSchema` validation (`validationLevel: 'moderate'` for safer evolution).
   - Create named indexes (`{ name: 'idx_owner_createdAt' }`) and explicit `down()` logic that drops only the indexes/collections introduced by that migration.
6. **Author profile-based seeders (`db/seeds/`):**
   - `minimal.js`: Required reference data / system defaults (safe to run in staging/prod).
   - `demo.js`: Realistic sample users/entities for local dev and previews.
   - `e2e.js`: Deterministic IDs and credentials for automated E2E suites.
   - Guard destructive resets behind `NODE_ENV !== 'production'` and explicit `--force` flag.
7. **Create `db/setup.js`:** Orchestrates connection health check → `migrate up` → `seed --profile=<profile>`.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing collections, indexes, validators, and any existing migration/seed scripts.
2. **Report findings:** Share a conflict & gap report (unindexed hot queries, missing changelog, schema drift) and confirm whether to baseline existing state.
3. **Additive baseline:** Create an idempotent baseline migration that checks `listCollections()` and `indexes()` before creating anything, then mark or run it safely against staging first.
4. **Strangler migration for new changes:** Route all future schema/index changes through `db/migrations/` and verify existing application tests still pass.

## Owned Files & Environment Contract

- **Owned files:** `db/package.json`, `db/.env.example`, `db/init-mongo.js`, `db/migrate-mongo-config.js`, `db/migrate.js`, `db/setup.js`, `db/migrations/*`, `db/seeds/*`, optional `db/Dockerfile`.
- **Environment variables:**
  - `MONGODB_URI` (required, e.g., `mongodb://app_user:pass@localhost:27017/app?authSource=app`)
  - `MONGODB_DATABASE` (required)
  - `SEED_PROFILE` (`minimal` | `demo` | `e2e`, default `minimal`)
  - `NODE_ENV` (`development` | `test` | `staging` | `production`)

## Verification & Smoke Tests

```bash
# 1. Dry-run pending migrations
node db/migrate.js status
node db/migrate.js up --dry-run

# 2. Apply migrations, verify idempotency, test rollback, re-apply
node db/migrate.js up
node db/migrate.js status
node db/migrate.js down
node db/migrate.js up

# 3. Run seed profile twice to verify idempotency
node db/setup.js --profile=minimal
node db/setup.js --profile=minimal

# 4. Inspect indexes & changelog
mongosh "$MONGODB_URI" --eval 'db.migrations_changelog.find().toArray()'
```

## Common Failure Modes & Rollback

- **File hash mismatch (`useFileHash: true`):** Never edit an already-applied migration; create a new forward migration instead.
- **Index build lock / conflict:** If an index exists with different options, drop or rename via a dedicated migration; use background/rolling index builds on large production collections.
- **Accidental prod seed:** Enforce `if (process.env.NODE_ENV === 'production' && profile !== 'minimal') throw new Error(...)`.
- **Rollback:** Run `node db/migrate.js down` for single-step rollback, or restore from the pre-migration `mongodump` snapshot taken before destructive migrations.
