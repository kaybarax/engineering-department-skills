---
name: database-migration-safety
description: "Use when changing a live schema: adding a required column, renaming or dropping one, backfilling, indexing a big table, rolling back a migration, or stopping resets and seeds from reaching production."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Database Migration Safety

## Purpose & When to Use

Rules and tools for changing a database that has data in it. Use it with `postgresql-migrations-orm` or `mongodb-migrations-seeding`, which set up the tooling. It owns the one destructive-operation guard the other data skills copy.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Expand and contract:** old and new code both work at every step. Cost: several releases per change.
- **Proxy as guard wrapper (default deny):** one script in front of any destructive command, whatever the tool or language. Cost: needs Node on the machine that runs it.
- **Plug-in external linter:** [Squawk](https://squawkhq.com) checks SQL through `scripts/verify.d/`; no home-made SQL parser.
- **Batch processing with Checkpoint** for backfills: small, resumable, idempotent steps.

**Usually wrong here:** rename or type change in one step (old code breaks during deploy); a force flag on the guard; an **Interpreter** of your own for SQL.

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

Standalone or monorepo: copy the files into the directory that owns the database. Greenfield: install the guard and linter before the first migration. Brownfield: add them without changing applied migrations.

## Handoff Contract

- **Consumes:** `APP_ENV`, `DATABASE_DIRECT_URL` or `MONGODB_URI`, the migration tool already in use.
- **Produces:** `scripts/destructive-guard.mjs`, `scripts/backup-checkpoint.sh`, `.squawk.toml`, `scripts/verify.d/30-migrations.sh`.
- **Next Recommended Skills:** `postgresql-migrations-orm`, `mongodb-migrations-seeding`, `backup-restore-disaster-recovery`, `everyday-change-workflow`.

## Prerequisites & Latest-Version Check

Node 22+, bash, and client tools at least as new as the server (`pg_dump`, `pg_restore`, `psql`, or MongoDB Database Tools). Check `npm view squawk-cli version` and pin it. Checked with squawk-cli 2.74.0, PostgreSQL 17, MongoDB 8.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Engine and version, table sizes, and how many application versions run at once during a deploy.
2. Longest acceptable write pause, and whether a replica lag limit applies.
3. Where backups go, who may read them, and which throwaway server may receive a trial restore.

**Stop and get a yes** (show the command, target host and database, effect, backup path) before: any migration, backfill, seed or restore outside local or test; every contract step; dropping an invalid index; terminating a blocking session.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [destructive-guard.mjs](scripts/destructive-guard.mjs), [its test](scripts/destructive-guard.test.mjs) and [backup-checkpoint.sh](scripts/backup-checkpoint.sh) to `scripts/`, and [squawk.toml](assets/squawk.toml) to `.squawk.toml`. Set `pg_version` to the oldest server in use.
2. Put every reset, wipe, down-migration and demo or e2e seed behind the guard. Name the variable the command really reads:
   ```bash
   node scripts/destructive-guard.mjs --url-env DATABASE_DIRECT_URL -- npx prisma migrate reset --force
   ```
   Compose services are allowed by exact name: `DESTRUCTIVE_ALLOWED_HOSTS=postgres`. There is no force flag. Never add one, and never set that variable in a deployed environment.
3. Create `scripts/verify.d/30-migrations.sh` (adjust the glob; Squawk fails when nothing matches):
   ```bash
   #!/usr/bin/env bash
   set -euo pipefail
   node --test scripts/destructive-guard.test.mjs
   npx --no-install squawk 'drizzle/*.sql'
   ```

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -nE 'DROP (TABLE|DATABASE|COLUMN)|TRUNCATE|migrate reset|db push|deleteMany\(\{\}\)|dropDatabase|FLUSHALL|FLUSHDB' -- ':!*.lock'
   git grep -nE 'NODE_ENV *[!=]==? *.production' -- '*seed*' '*reset*' '*migrat*'
   psql "$DATABASE_DIRECT_URL" -Xc "select relname, n_live_tup, pg_size_pretty(pg_total_relation_size(relid)) from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 20"
   psql "$DATABASE_DIRECT_URL" -Xc "select indexrelid::regclass from pg_index where not indisvalid"
   ```
2. Report which destructive commands are reachable without the guard, then wrap them one at a time.
3. Lint new migrations only: pass their paths to Squawk. Do not edit applied ones.

### Everyday change

| Change | Safe sequence |
|---|---|
| Required column, or rename | Copy [postgres-required-column](assets/postgres-required-column): add nullable → deploy dual-write → backfill in batches → `NOT VALID` check → validate → `NOT NULL` → switch reads → stop old writes → drop in a later release |
| Index on a live table | `CREATE INDEX CONCURRENTLY`, outside a transaction (see `postgresql-migrations-orm`) |
| Type change | New column plus the sequence above. `ALTER COLUMN TYPE` usually rewrites the table |
| Foreign key | Add `NOT VALID`, then `VALIDATE CONSTRAINT` in a later migration |
| MongoDB field | Write both shapes → bounded batch backfill → tighten the validator → `$unset` later |

The `NOT VALID` check rejects new rows immediately, so it goes in only when every running version writes the column. Set `lock_timeout` in every DDL migration: waiting for a lock queues all other traffic behind it.

### Before running anywhere shared

1. Take a checkpoint and restore it into an empty throwaway server. The script refuses a non-empty PostgreSQL target, and the guard refuses a remote one:
   ```bash
   APP_ENV=test RESTORE_URL=postgres://postgres:…@localhost:55432/trial \
     node scripts/destructive-guard.mjs --url-env RESTORE_URL -- scripts/backup-checkpoint.sh postgres ./backups
   ```
   For large databases use the provider's snapshot or PITR instead and record its ID and a tested restore; see `backup-restore-disaster-recovery`.
2. Rehearse on a copy of production size and record duration and locks.
3. Get approval, run one migration, check error rate and replication lag, then continue.

## Owned Files & Environment Contract

`scripts/destructive-guard.mjs`, `scripts/destructive-guard.test.mjs`, `scripts/backup-checkpoint.sh`, `.squawk.toml`, `scripts/verify.d/30-migrations.sh`. Variables: `APP_ENV`, `DESTRUCTIVE_ALLOWED_HOSTS` (local only), `RESTORE_URL` (per run). Keep backups out of Git; they hold production data.

## Verification & Smoke Tests

```bash
( set -euo pipefail                                                 # the block stops at the first failing line
exits() { local want=$1 code=0; shift; "$@" || code=$?; test "$code" -eq "$want"; }
node --test scripts/destructive-guard.test.mjs                      # 71 tests, exit 0
exits 78 env -u APP_ENV node scripts/destructive-guard.mjs --url-env DATABASE_DIRECT_URL -- true
exits 78 env APP_ENV=production node scripts/destructive-guard.mjs --url-env DATABASE_DIRECT_URL -- true
bad="$(mktemp -d)/bad.sql"; echo 'ALTER TABLE t DROP COLUMN c;' > "$bad"
exits 1 npx --no-install squawk "$bad"
); echo "exit $?"
```

## Common Failure Modes & Rollback

- **The guard passes but the target is remote:** an SSH tunnel or `kubectl port-forward` makes production look like localhost, and a local replica-set seed can name other members. The guard reads text only. Never hold a tunnel to a shared database open while running destructive commands, and give local users credentials that do not exist elsewhere.
- **Backfill too slow or too heavy:** lower the batch size or raise the pause. It is resumable.
- **`VALIDATE` fails:** rows were missed; rerun the backfill, do not drop the check.
- **Rollback:** before the contract step, deploy the previous code; the old column is still correct because of dual-write. After it, only a restore brings the data back, and that loses writes made since the backup. Prefer a forward fix. Remove this skill by deleting the owned files above.
