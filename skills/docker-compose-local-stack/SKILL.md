---
name: docker-compose-local-stack
description: "Use when setting up or fixing local databases and tools with Docker Compose: Postgres, MongoDB, Redis, tracing, a test mailbox or a local chain for development and integration tests."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Docker Compose Local Stack

## Purpose & When to Use

Local and CI backing services: started by profile, bound to loopback, health-gated, with a guarded reset. Not for servers; use `self-managed-vps-cloud` there.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first an existing compose file, its volumes and ports.

**Usually fits here:**

- **Backing services as attached resources**: applications run on the host for fast reload and reach services through URLs, so a local service can be swapped for a managed one by changing a variable.
- **Profiles as feature toggles**: nothing starts unless asked for.
- **Gateway for telemetry**: only the collector publishes OTLP ports; the trace store stays inside the network.
- **Health-gated start**: ready means healthy, not started.
- **Dev/production parity**: same major versions as production.

**Usually wrong here:**

- Compose as the production platform without the hardening of `self-managed-vps-cloud`; ports on all interfaces (the database becomes reachable from the network).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: volume deletion, database major upgrades and volume renames.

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

- **standalone** (default): `docker-compose.dev.yml` at the service root. **monorepo**: one file at the root, shared by all apps.
- **greenfield**: copy the assets. **brownfield**: add what is missing; keep working file names, ports and volume names.

## Handoff Contract

- **Consumes**: needed services, port overrides, manifest ports.
- **Produces**: Compose file, collector config, `.env.example` block, connection URLs.
- **Next Recommended Skills**: `postgresql-migrations-orm`, `mongodb-migrations-seeding`, `redis-caching-layer`, `opentelemetry-jaeger-tracing`.

## Prerequisites & Latest-Version Check

Docker Engine with Compose v2 or later (`docker compose version`). Image tags in the asset were current on the date above. Match the major version used in production; check the image's own page before changing one. Two facts that break copied examples:

- `postgres:18` and later keep data under `/var/lib/postgresql` (not `.../data`). An old mount path loses the data when the container is recreated.
- Jaeger 2 takes OTLP; the old Jaeger gRPC port 14250 is no longer the ingestion path. MailHog is unmaintained; Mailpit replaces it on the same ports.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Which profiles: `postgres`, `mongo`, `redis`, `observability`, `mail`, `chain`?
2. Production major versions of each. 3. Ports already used on this machine (below).

## Step-by-Step Procedure

### Greenfield Path

1. Check for port conflicts: `docker ps --format '{{.Names}} {{.Ports}}'` and `lsof -nP -iTCP -sTCP:LISTEN` (Linux: `ss -ltn`).
2. Copy [docker-compose.dev.yml](assets/docker-compose.dev.yml), [otel/collector.yaml](assets/otel/collector.yaml) (keep the `otel/` folder) and [local-stack.sh](scripts/local-stack.sh) to `scripts/`. Delete services that are not needed.
3. Append [env.example.block](assets/env.example.block) to `.env.example`. Give the project a unique `COMPOSE_PROJECT_NAME`; volumes and containers are named after it. On a port conflict set the `*_PORT` variable in `.env` and record it in the manifest.
4. `bash scripts/local-stack.sh up postgres redis`, then `smoke` with the same profiles.
5. Print URLs with `local-stack.sh env` and put them in the ignored local env file. The default password only protects a loopback port; do not reuse it anywhere.

### Brownfield Path

1. Read only:
   ```bash
   git ls-files | grep -E 'compose.*\.ya?ml'
   docker compose ls --all
   docker compose config --quiet; echo "exit $?"
   grep -nE '^version:|:latest|mailhog|14250|"[0-9]+:[0-9]+"' $(git ls-files | grep -E 'compose.*\.ya?ml')
   docker volume ls
   ```
2. Report: ports published without `127.0.0.1` (reachable from the network; Docker bypasses most host firewalls), missing health checks, floating tags, `version:` (ignored), removed images.
3. Add missing services in a separate file through `include:` or a profile, so plain `docker compose up` behaves as before.
4. **Approval stop** before a database major upgrade or any change of volume name or mount path: existing data becomes invisible or the server refuses to start. Dump first and test the restore.

### Day to day

`up` / `smoke` / `status` / `down` (keeps data). `reset --delete-volumes` deletes data: **approval stop**, name the project and volumes; the script also requires `APP_ENV` local or test and a local Docker endpoint. In CI use the same file with fresh runners instead of reset.

## Owned Files & Environment Contract

`docker-compose.dev.yml`, `otel/collector.yaml`, `scripts/local-stack.sh`, the marked block in `.env.example`. Names follow `engineering-contract`; host ports default to each tool's usual port.

## Verification & Smoke Tests

```bash
docker compose -f docker-compose.dev.yml --profile '*' config --quiet
bash scripts/local-stack.sh up postgres redis observability
bash scripts/local-stack.sh smoke postgres redis observability
```

`smoke` runs a real query per service and sends a trace through the collector until Jaeger returns it. Use it, not only `up --wait`: the collector image has no shell for a health check, so a collector that exited can still be reported as ready.

## Common Failure Modes & Rollback

- **Mounted config "is a directory"**: the Docker VM cannot see that host path (for example `/private/tmp` under Colima). Keep the project under a shared path.
- **Password change has no effect**: volumes keep the first password. Change it with SQL, or reset after approval.
- **Port already allocated**: set the `*_PORT` variable; do not stop other projects' containers.
- **Rollback**: `local-stack.sh down`, then restore the owned files. Volumes stay until someone approves `reset`.
