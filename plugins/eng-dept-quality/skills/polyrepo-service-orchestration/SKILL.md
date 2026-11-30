---
name: polyrepo-service-orchestration
description: "Use when running several service repositories together with Docker Compose: private networks, one TLS edge, deploy by image digest, migrations, smoke test and safe rollback."
license: Apache-2.0
metadata:
  department: workspace-topologies
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Polyrepo Service Orchestration

## Purpose & When to Use

Assemble independently built services on one host (or locally from sibling checkouts) with Docker Compose. Use `kubernetes-deployment` for several hosts, `docker-compose-local-stack` for one repository's dependencies, `self-managed-vps-cloud` to prepare the host.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Gateway** as the single TLS edge in front of a private network: one public door to secure. Trade-off: one host is one failure domain.
- **Immutable infrastructure**: build once, promote by digest, so the tested image is the deployed one.
- **Expand and contract** migrations, because code rolls back and data does not.
- **Health Check, Liveness and Readiness**: `deploy.sh` waits for it before it calls a release good.
- **Least privilege**: only services that call outside join `egress_net`.

**Usually wrong here:** a service mesh or a cell-based layout on one host (more to run, no second host to protect); microservices split only to fill the Compose file; a second proxy on 80/443.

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

- **Standalone (default):** a deploy repository holding these files. **Monorepo:** the same files in `deploy/compose/`.
- **Greenfield:** copy the assets. **Brownfield:** move one service at a time behind the edge.

## Handoff Contract

- **Consumes:** images with a readiness `HEALTHCHECK` (`deployable-service-contract`), digests from CI, ports from the manifest.
- **Produces:** `compose.{base,dev,prod}.yml`, `edge/Caddyfile`, `env/*.env.example`, `releases/*.env`, `scripts/deploy.sh`, `scripts/smoke-test.sh`.
- **Next:** `self-managed-vps-cloud`, `backup-restore-disaster-recovery`, `prometheus-metrics-alerting`, `dns-domain-cutover`.

## Prerequisites & Latest-Version Check

- Docker Engine with Compose v2.24 or later (`env_file` with `required`), `jq`, `curl`.
- Pin third-party images by digest: `docker buildx imagetools inspect caddy:<verify: latest stable>`.
- `edge` in `engineering-manifest.json` must be empty or this stack. Never put a second proxy on 80/443.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Services, ports, readiness, and which call external APIs (those alone join `egress_net`).
2. Domains and who controls DNS. 3. Managed or self-hosted database, and where backups go.
4. Where secret files live on the host, and the user ID containers run as.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/](assets). Replace the example services. Append [env.example](assets/env.example) to `.env.example`; rename [release.env.example](assets/release.env.example) to `releases/example.env`. Add `.env`, `env/*.env` and `.deploy/` to `.gitignore`.
2. Networks: `edge_net` (edge and public services), `internal_net` (`internal: true`, no route out), `egress_net` (outbound only). A service on `internal_net` alone cannot call external APIs or chain RPCs.
3. Firewall: Docker publishes ports through its own rules, so **`ufw` does not protect a published port**. Publish nothing except 80/443 on the edge; bind debugging ports to `127.0.0.1`; use a cloud firewall in front, or the `DOCKER-USER` chain if a published port must be filtered.
4. Secrets: files in `SECRETS_DIR` (0700, outside the repository), read through `<NAME>_FILE`. Compose mounts them with host ownership, so they must be readable by the container user.
5. CI writes `releases/<name>.env` with digests and `MIGRATION_KIND`: `none`, `expand` (old code still works) or `breaking`.
6. Deploy. **Stop for a yes** with the target host, release file and migration kind, then the person sets the confirmation:
   ```bash
   CONFIRM_DEPLOY=<release-name> scripts/deploy.sh releases/<release-name>.env
   ```

`deploy.sh` refuses unpinned images, pulls, migrates, starts and waits for health, runs the smoke test, and records the release. On failure it returns to the previous release **only** when the schema still fits (`none`, `expand`). After a `breaking` migration, or a failed one, it stops with exit 3 for a person. Exit codes: 0 deployed, 1 refused, 2 rolled back, 3 needs a person.

### Brownfield Path

1. Read-only audit:
   ```bash
   docker compose ls; docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'
   ss -tulpn; sudo iptables -S DOCKER-USER; sudo ufw status verbose
   docker compose config --images | grep -v '@sha256:'
   ```
2. Report exposed database and internal ports first. Test from **another machine** (`nc -vz <host> 5432`).
3. Take a verified backup before touching any stateful container. Never run `docker compose down -v`.
4. Move one service per change: `docker compose config`, show the diff, **stop for a yes**, apply, smoke test. Expect a short restart; say so.

## Owned Files & Environment Contract

Files in Produces, plus `.deploy/` on the host. Variables: `APP_ENV`, `API_DOMAIN`, `ACME_EMAIL`, `SECRETS_DIR`, `IMAGE_REGISTRY`, `<SERVICE>_IMAGE_DIGEST`, `CADDY_IMAGE`, `MIGRATION_KIND`, `CONFIRM_DEPLOY`, `CONFIRM_BREAKING_MIGRATION`.

## Verification & Smoke Tests

```bash
dc() { docker compose --env-file .env --env-file releases/<name>.env -f compose.base.yml -f compose.prod.yml "$@"; }
dc config --quiet
# every image pinned: exits 1 and lists the unpinned ones, or if compose prints no image at all
images="$(dc --profile migrate config --images)" && [ -n "$images" ] && ! grep -v '@sha256:' <<<"$images"
docker run --rm -e API_DOMAIN=a.example.com -e ACME_EMAIL=o@example.com \
  -v "$PWD/edge/Caddyfile:/etc/caddy/Caddyfile:ro" "$CADDY_IMAGE" caddy validate --config /etc/caddy/Caddyfile
RELEASE_FILE=releases/<name>.env scripts/smoke-test.sh   # after deploy
```

Rehearse in staging: deploy a release whose service fails readiness and confirm exit 2 and the old release answering.

## Common Failure Modes & Rollback

- **`not healthy: svc=running/`:** the image has no `HEALTHCHECK`.
- **`another deploy holds .deploy/lock`:** confirm nothing is running, then remove that directory.
- **Certificate not issued:** DNS does not point here yet, or 80/443 is filtered.
- **Rollback:** redeploy an earlier file from `.deploy/history/` with `MIGRATION_KIND=none`, only if its code fits the current schema. Keep old images; do not prune before the next good release. Data changes are undone only by restoring a backup.
