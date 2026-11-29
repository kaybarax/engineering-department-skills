---
name: backup-restore-disaster-recovery
description: >-
  Automate encrypted, deduplicated off-host database and volume backups using
  restic with S3/R2/B2/MinIO storage, GFS retention policies, scheduled restore
  drills, backup freshness monitoring, and RPO/RTO disaster recovery runbooks.
---

# Backup, Restore & Disaster Recovery

## Purpose & When to Use

Use this skill to protect stateful databases (PostgreSQL, MongoDB, Redis snapshots) and persistent volumes against data loss, ransomware, or host failure using **automated, client-side encrypted off-host backups (`restic`)** to any S3-compatible object store (Cloudflare R2, AWS S3, Backblaze B2, MinIO, Hetzner Object Storage), paired with **automated restore drills** and **RPO/RTO incident runbooks**.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying backup pipelines or DR runbooks, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **3-2-1 Encrypted Off-Host Backup with Immutable Storage & Continuous Verification** — logical consistent dumps (`pg_dump --format=custom` / `mongodump --archive --gzip`) stream directly into `restic` (AES-256-CTR + Poly1305 client-side encryption + content-defined chunk deduplication) targeting an off-host S3-compatible bucket with Object Lock / immutability where supported.
- **Primary Design Patterns:**
  - **Template Method (Backup Pipeline)** — standardized lifecycle: `pre-flight check → consistent snapshot/dump → encrypted upload → prune (GFS retention) → integrity check → emit Prometheus metric / webhook alert`.
  - **Command / Idempotent Runbook Script** — backup (`backup.sh`) and restore (`restore.sh`) scripts are self-contained, parameterized, and testable against ephemeral scratch containers without touching production.
  - **Chaos / Scheduled Restore Drill** — an untested backup is not a backup; an automated weekly/monthly restore drill boots a temporary DB container, restores the latest snapshot, runs row-count/checksum queries, and reports RPO/RTO.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** `ops/backup/` containing `backup.sh`, `restore.sh`, `restore-drill.sh`, systemd timer or Compose backup sidecar, and `docs/runbooks/disaster-recovery.md`.
  - **Monorepo (optional):** Shared `ops/backup/` orchestrating per-database/per-service backup profiles via `restic` tags (`--tag postgres --tag prod`).
- **Execution Mode:**
  - **Greenfield:** Scaffolds `restic` init, DB dump + volume backup scripts, GFS retention (`--keep-daily 7 --keep-weekly 4 --keep-monthly 12`), automated restore drill, Prometheus push/textfile metric (`backup_last_success_timestamp_seconds`), and DR runbook.
  - **Brownfield:** Audits existing cron jobs, managed DB snapshots, and volume mounts; flags unencrypted dumps, same-host-only backups, or missing restore verification; adds off-host `restic` backups without disrupting existing snapshots.

## Handoff Contract

- **Consumes:** Database connection details (PostgreSQL/MongoDB/Redis), persistent volume paths, S3/R2/B2 bucket credentials, and target RPO/RTO.
- **Produces:**
  - `ops/backup/backup.sh` (consistent DB dump + volume backup + `restic forget --prune`)
  - `ops/backup/restore.sh` (explicit target confirmation + point-in-time/snapshot restore)
  - `ops/backup/restore-drill.sh` (automated ephemeral restore verification)
  - `ops/backup/systemd/` (or Cron/K8s CronJob) schedule definitions
  - `docs/runbooks/disaster-recovery.md` (RPO/RTO targets, step-by-step recovery & escalation)
- **Next Recommended Skills:** `prometheus-metrics-alerting`, `env-secrets-management`, `vps-production-deploy`.

## Prerequisites & Latest-Version Check

- `restic`, DB client tools (`pg_dump`/`pg_restore` or `mongodump`/`mongorestore`), and an off-host S3-compatible bucket (R2, S3, B2, MinIO, SFTP).
- Before scaffolding, **verify latest stable version** of `restic` on GitHub releases and confirm DB dump tool major version matches the target database server.

## Inputs to Confirm

1. **Databases & volumes:** PostgreSQL, MongoDB, Redis RDB/AOF, and/or local media/config volumes.
2. **Off-host storage backend:** Cloudflare R2, AWS S3, Backblaze B2, Hetzner Object Storage, MinIO, or SFTP.
3. **RPO / RTO & retention:** Default RPO `24h` (daily; or `1h` with WAL archiving), RTO `< 30m`, GFS retention (`7d / 4w / 12m`).

## Step-by-Step Procedure

### Path A: Greenfield

1. **Initialize Encrypted Off-Host Repository:**
   - Store `RESTIC_PASSWORD` and bucket credentials in your secret store (`env-secrets-management`) AND keep an offline break-glass copy (e.g., team password manager) — losing `RESTIC_PASSWORD` makes backups unrecoverable.
   - Run `restic init` once against `s3:<endpoint>/<bucket>/<env>`.
   - Prefer bucket credentials with append/read/prune scoped to the backup prefix, and enable Object Lock / versioning where supported for ransomware protection.
2. **Author `ops/backup/backup.sh` (Consistent Streaming Dumps):**
   - Use `set -euo pipefail` and a lockfile (`flock`) to prevent overlapping runs.
   - Stream consistent logical dumps directly to `restic backup --stdin --stdin-filename <db>.dump --tag <service>`:
     - PostgreSQL: `pg_dump --format=custom --no-owner "$DATABASE_URL" | restic backup --stdin --stdin-filename postgres.dump --tag postgres`
     - MongoDB: `mongodump --uri="$MONGODB_URI" --archive --gzip | restic backup --stdin --stdin-filename mongo.archive.gz --tag mongodb`
   - Back up any stateful local directories/volumes (`restic backup /data/uploads --tag uploads`).
   - Apply GFS retention & prune: `restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune`.
   - Emit `backup_last_success_timestamp_seconds` and `backup_duration_seconds` to Prometheus node-exporter textfile collector (or Dead Man's Snitch / Healthchecks.io ping).
3. **Author `ops/backup/restore.sh` & `ops/backup/restore-drill.sh`:**
   - `restore.sh` MUST require an explicit `--snapshot <id|latest>` and interactive/flag confirmation before writing to a non-ephemeral target (never silently overwrite production).
   - `restore-drill.sh` spins up an isolated ephemeral DB container, streams `restic dump latest <filename>` into `pg_restore`/`mongorestore`, runs sanity SQL/collection count checks, logs elapsed RTO, and tears down the container.
4. **Schedule & Document DR Runbook (`docs/runbooks/disaster-recovery.md`):**
   - Schedule `backup.sh` via systemd timer / K8s CronJob (e.g., `02:00 UTC` daily + optional hourly WAL/incremental) and `restore-drill.sh` weekly.
   - Add a Prometheus alert `BackupStale` firing if `time() - backup_last_success_timestamp_seconds > 93600` (26h).

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing cron jobs, managed DB snapshot policies, and disk space. Flag unencrypted dumps, missing off-host replication, or untested restore procedures.
2. **Additive Rollout:** Deploy `restic` backup scripts alongside existing snapshots, run a full `restore-drill.sh` against a scratch container to validate data integrity, then switch primary alerting to the verified pipeline.

## Owned Files & Environment Contract

- **Owned files:** `ops/backup/backup.sh`, `ops/backup/restore.sh`, `ops/backup/restore-drill.sh`, `ops/backup/systemd/*`, `docs/runbooks/disaster-recovery.md`.
- **Environment contract (`.env.example`):**
  ```env
  RESTIC_REPOSITORY=s3:https://<account>.r2.cloudflarestorage.com/<bucket>/prod
  RESTIC_PASSWORD=
  AWS_ACCESS_KEY_ID=
  AWS_SECRET_ACCESS_KEY=
  BACKUP_HEARTBEAT_URL=
  BACKUP_METRICS_FILE=/var/lib/node_exporter/textfile_collector/backup.prom
  ```

## Verification & Smoke Tests

```bash
# 1. Verify repository integrity and list snapshots
restic snapshots
restic check --read-data-subset=5%

# 2. Run automated ephemeral restore drill and verify exit code 0
./ops/backup/restore-drill.sh

# 3. Validate shell scripts with ShellCheck
shellcheck -x ops/backup/*.sh
```

## Common Failure Modes & Rollback

- **Failure Mode:** `restic` repo stays locked after an interrupted backup (`unable to create lock in backend`).
  - **Mitigation:** Verify no backup process is active, then run `restic unlock` and ensure `backup.sh` uses `flock` + `trap` cleanup.
- **Failure Mode:** `pg_dump` version mismatch with PostgreSQL server causes silent or failed dumps.
  - **Mitigation:** Pin the backup runner image to the same major PostgreSQL/MongoDB client version as the database server.
- **Rollback:** Disable the systemd timer / CronJob without deleting the off-host `restic` repository so historical snapshots remain intact.
