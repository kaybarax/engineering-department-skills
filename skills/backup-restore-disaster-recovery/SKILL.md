---
name: backup-restore-disaster-recovery
description: "Use when setting up or checking database or volume backups, testing a restore, pruning old backups, defining RPO/RTO, writing a disaster-recovery runbook, or recovering lost data."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Backup, Restore & Disaster Recovery

## Purpose & When to Use

Encrypted off-host backups with restic, proven by scheduled restores. Covers PostgreSQL with shipped scripts; MongoDB and volumes by the same method. Run the restore steps too when data is already lost.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first provider snapshots, PITR and existing backup jobs.

**Usually fits here:**

- **Template Method:** preflight, dump, encrypt and upload, sanity check, metric.
- **Separation of duties (least privilege):** the backed-up host can add snapshots but cannot delete them; retention runs elsewhere with other credentials. Trade-off: one more credential and machine.
- **Verification by restore:** a backup counts only after a drill with data checks passes.
- **Dead-man alert:** a missing success metric is an alarm.

**Usually wrong here:**

- Replication as backup (it copies the deletion); daily dumps against a one-hour RPO (needs WAL archiving or PITR).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under STOP.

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

- **Standalone (default):** `ops/backup/` in the service repository.
- **Monorepo:** one `ops/backup/`, one `BACKUP_SERVICE` per database.
- **Managed database:** keep the provider's point-in-time recovery for low RPO and add these dumps as the copy outside that account.

## Handoff Contract

- **Consumes:** database host, dump role, volume paths, off-host repository, RPO and RTO.
- **Produces:** `ops/backup/**`, `infra/prometheus/rules/backup-restore-disaster-recovery.yml`, `docs/runbooks/disaster-recovery.md`.
- **Next Recommended Skills:** `prometheus-metrics-alerting`, `env-secrets-management`, `incident-response-postmortem`.

## Prerequisites & Latest-Version Check

restic 0.17 or newer (`--stdin-from-command`; scripts tested with 0.20.0), `jq`, `flock`, and database client tools of the **server's major version**. Look up current versions and image digests.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. What must be restorable, and what can be rebuilt (caches normally can).
2. RPO, RTO and retention. Daily dumps give an RPO of 24 hours. Anything under about an hour needs WAL archiving or managed PITR (pgBackRest, WAL-G, provider): logical dumps are not point-in-time recovery.
3. Repository provider and its immutability feature. Providers differ: AWS S3 and some others have Object Lock with versioning; Cloudflare R2 has bucket locks and no S3 Object Lock or versioning API. Check the provider's page.
4. Who holds the repository password offline, and who may prune.
5. Personal data: how long may a deleted person stay in backups?

## Step-by-Step Procedure

### Greenfield Path

1. **Credentials.** The user creates two: *backup* (read, add, delete only under `locks/`) and *admin* (delete, kept off the host). If storage enforces a lock, exempt the `locks/` prefix (restic deletes its own lock files) and prune only data older than the lock period; a lock of 30 days with `prune` after 14 will fail. `rest-server --append-only` is a simple alternative.
2. **Repository password:** create it as a file secret **and** an offline copy. Without it the backups are unreadable. The agent must not see it.
3. **Copy** [backup.sh](scripts/backup.sh), [restore.sh](scripts/restore.sh), [restore-drill.sh](scripts/restore-drill.sh), [prune.sh](scripts/prune.sh), [Dockerfile](assets/Dockerfile) into `ops/backup/`. Database access uses libpq variables plus `PGPASSFILE`, so no password appears in `ps`. Use a read-only dump role.
4. **How a dump is taken:** `restic backup --stdin-from-command -- pg_dump ...`. Never `pg_dump | restic backup --stdin`: if the dump dies midway restic saves a truncated snapshot. MongoDB: same form with `mongodump --config=<file with uri> --archive --gzip` and its own filename; its drill needs a throwaway `mongod`.
5. **Set `BACKUP_HOST` to a fixed logical name.** Container hostnames change every run; `forget` then puts each snapshot in its own group and never removes anything.
6. **Drill checks:** write `ops/backup/drill-checks.sql` from [the sample](assets/drill-checks.sql): row-count floors, freshness, one integrity query. The drill fails on an old snapshot, a failed restore, a false check, zero checks, or a missed RTO.
7. **Schedule:** [systemd units](assets/systemd/backup.timer) or a CronJob (`concurrencyPolicy: Forbid`): backup daily, drill weekly, prune weekly from the admin machine.
8. **Alerts:** copy [rules](assets/rules/backup-restore-disaster-recovery.yml) to `infra/prometheus/rules/` and [tests](assets/tests/backup_test.yml) to `infra/prometheus/tests/`.
9. **Runbook:** RPO/RTO, where credentials are, the exact restore commands, who decides, and headings `BackupStale` and `RestoreDrillStale`. Include rebuilding from nothing: DNS, host, secrets, image digest, data.

> **STOP - ask first:** before `restic init` on a billable bucket; before `prune.sh --apply` (show the dry run and the list to be removed); before `restic unlock`; before any restore whose target is not local or test. Object-lock compliance mode cannot be undone: state the period and cost.

### Brownfield Path

1. Discover:
   ```bash
   crontab -l; systemctl list-timers --all | grep -Ei 'backup|dump'
   git grep -nEi 'pg_dump|mongodump|restic|borg|wal-g|pgbackrest'
   restic snapshots --group-by host,paths      # many hosts with one snapshot each = grouping bug
   restic stats latest; df -h
   ```
2. Report: same-host or same-account copies only, unencrypted dumps, piped dumps, deletable by the host, never restored, credentials in crontab.
3. Run the new pipeline beside the old one until a drill passes. Removing the old backups is a separate approved step. Earlier piped snapshots are suspect until drilled.

### Restoring for real

1. Stop writers if corruption is spreading; keep the damaged database, do not overwrite it.
2. Choose the snapshot by time with the user: `restic snapshots --host "$BACKUP_HOST"`.
3. Restore to a **new empty** database: `restore.sh --snapshot <id> --confirm <PGHOST>/<PGDATABASE>`. It refuses `latest`, a wrong confirmation, or a non-empty target, and runs in one transaction.
4. Run the drill checks against it, report what is lost between snapshot and incident, and switch only after a yes.

## Owned Files & Environment Contract

- **Owns:** `ops/backup/**`, the rules and tests files above, `docs/runbooks/disaster-recovery.md`.
- **Environment:** `RESTIC_REPOSITORY`, `RESTIC_PASSWORD_FILE`, `BACKUP_HOST`, `BACKUP_SERVICE`, `PGHOST`, `PGUSER`, `PGDATABASE`, `PGPASSFILE`, `DRILL_CHECKS`; optional `BACKUP_PATHS`, `BACKUP_MIN_BYTES`, `BACKUP_METRICS_FILE`, `BACKUP_HEARTBEAT_URL`. For S3 repositories map `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` to `AWS_*` inside the job.

## Verification & Smoke Tests

```bash
shellcheck ops/backup/*.sh
restic check --read-data-subset=5%
ops/backup/restore-drill.sh                 # must print "OK: ... check(s)"
promtool test rules infra/prometheus/tests/backup_test.yml
systemd-analyze verify /etc/systemd/system/backup.service

# Failure proof against a scratch repository: a dying dump must leave no snapshot
before=$(restic snapshots --json | jq length)
if restic backup --stdin-filename /x.dump --stdin-from-command -- sh -c 'head -c 1000000 /dev/zero; exit 1'; then
  echo 'FAIL: failed dump accepted'; exit 1; fi
test "$(restic snapshots --json | jq length)" = "$before"
```

Once per setup, prove the permission split on a scratch snapshot: `restic forget <id>` with the backup credential must fail.

## Common Failure Modes & Rollback

- **Stale lock:** confirm no process is running, then `restic unlock` after a yes.
- **`server version mismatch`:** use the server's major version of `pg_dump`.
- **`--keep-daily` on an append-only repository:** an attacker can add fake recent snapshots so real ones expire. `prune.sh` uses `--keep-within-*`.
- **Missing roles after restore:** dumps exclude global objects; store `pg_dumpall --globals-only --no-role-passwords` too.
- **Rollback:** disable the timer or CronJob; keep the repository. Pruned snapshots cannot be recovered.
