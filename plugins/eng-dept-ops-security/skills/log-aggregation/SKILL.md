---
name: log-aggregation
description: "Use when setting up central logs, Loki or Alloy, log collection and retention, checking that no secret reaches the log store, or finding one request across services by request or trace ID."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Log Aggregation

## Purpose & When to Use

Collect structured logs from every container, keep them searchable for a set time, and keep secrets out. What a service writes and how it redacts belongs in `structured-logging-pino-winston`, security evidence in `audit-logging-rbac-service`, exceptions in `error-monitoring`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first an existing log backend and collector.

**Usually fits here:**

- **Logs as a stream:** services write JSON lines to stdout; a collector ships them. Services know nothing about the store.
- **Opt-in discovery:** containers with the label `logs.collect=true`. Trade-off: a forgotten label means no logs, so verification names each service.
- **Defence in depth, redaction twice:** logger first, collector second.
- **Bounded labels:** identifiers stay in the line, not in labels.

**Usually wrong here:**

- Services writing to the store (an outage reaches them); request or user IDs as labels (index growth); logs as audit evidence (`audit-logging-rbac-service`).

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

- **Standalone (default):** Loki + Alloy on one host in `infra/logging/`. **Kubernetes:** Alloy DaemonSet, Loki with object storage. **Managed platform:** use its log drain; the log format and checks still apply.
- **Greenfield / brownfield:** see below.

## Handoff Contract

- **Consumes:** service list, `x-request-id`, log line of `engineering-contract` on stdout, `trace_id` from `opentelemetry-jaeger-tracing`.
- **Produces:** `infra/logging/loki.yml`, `infra/logging/config.alloy`, `scripts/check-logs.sh`.
- **Next Recommended Skills:** `prometheus-metrics-alerting`, `incident-response-postmortem`.

## Prerequisites & Latest-Version Check

Docker, `jq`. Look up Loki and Alloy versions and digests, and that the Loki schema version is current. Assets tested with Loki 3.7.11 and Alloy 1.22.0.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Retention (default 30 days), storage budget, personal data present, who may read.
2. Services to collect. 3. Existing log backend, if any.

## Step-by-Step Procedure

### Greenfield Path

1. **Log format:** the log line of `engineering-contract`. Check a sample of each service before shipping it: Node.js and Bun with `scripts/check-log-line.mjs` of `structured-logging-pino-winston`.
2. **Redaction in the service:** Node.js and Bun as in `structured-logging-pino-winston`; other languages allowlist the fields they log. What the collector removes is the second line only.
3. **Copy** [loki.yml](assets/loki.yml) and [config.alloy](assets/config.alloy) to `infra/logging/`; run Alloy with `DOCKER_HOST_URL`, `LOKI_URL`, `APP_ENV`.
4. **Docker socket:** access to it is root on the host; `:ro` does not change that. Give Alloy a socket proxy limited to listing containers and reading logs.
5. **Labels:** only `service`, `env`, `level`. Request and user IDs are structured metadata; as labels they multiply streams and break Loki.
6. **Bound Docker's own files:** `max-size` and `max-file` for the `json-file` driver.
7. **Network:** Loki has no authentication here. Bind privately.
8. **Alert** on collection itself: `rules/log-aggregation.yml` with a rule on `loki_write_dropped_entries_total` from Alloy's metrics (confirm the name in your version).

> **STOP - ask first:** changing retention or deleting streams (logs cannot be restored), mounting the Docker socket, sending logs to a third party, opening Loki beyond the private network, logging new personal data.

### Brownfield Path

1. Discover:
   ```bash
   git grep -nE 'console\.(log|error)|print\(|fmt\.Print' -- 'src/**' | wc -l
   git grep -nE 'pino|winston|structlog|slog|zap\.' -- ':!*.lock'
   docker ps -q | xargs docker inspect --format '{{.Name}} {{.HostConfig.LogConfig.Type}} {{json .HostConfig.LogConfig.Config}}'
   ```
2. Ship beside the current backend; compare counts for one service for a day; convert the format service by service (`structured-logging-pino-winston` for Node.js and Bun).
3. If secrets are already in logs: stop the source, rotate them, then discuss deletion.

### Finding a request

`{service=~".+"} | requestId="<id>"`, then follow `trace_id` in Jaeger.

## Owned Files & Environment Contract

- **Owns:** `infra/logging/**`, `infra/prometheus/rules/log-aggregation.yml`, `scripts/check-logs.sh`. **Environment:** `LOKI_URL`, `DOCKER_HOST_URL`, `APP_ENV`.

## Verification & Smoke Tests

```bash
# 1. Both configs parse
docker run --rm -v "$PWD/infra/logging/loki.yml:/l.yml:ro" grafana/loki:3.7.11 -config.file=/l.yml -verify-config
docker run --rm -e DOCKER_HOST_URL=tcp://x:1 -e LOKI_URL=http://x -e APP_ENV=test \
  -v "$PWD/infra/logging/config.alloy:/c.alloy:ro" grafana/alloy:v1.22.0 validate /c.alloy
# 2. A line arrives and a canary credential does not
m="marker-$(date +%s)"
docker run --name log-canary --label logs.collect=true alpine:3 sh -c \
  "for i in 1 2 3 4 5 6 7 8 9 10 11 12; do echo '{\"level\":\"info\",\"msg\":\"$m\",\"password\":\"CANARY-$m\"}'; sleep 5; done" >/dev/null &
bash scripts/check-logs.sh http://127.0.0.1:3100 log-canary "$m" "CANARY-$m"
docker rm -f log-canary
# 3. Every real service arrives: send a request with a known x-request-id, then for each service
bash scripts/check-logs.sh http://127.0.0.1:3100 <service> <that request id>
```

Show the canary check failing once by passing `redacted` as the forbidden text.

## Common Failure Modes & Rollback

- **"too many streams":** an identifier is a label. Move it to structured metadata.
- **Disk keeps growing:** `retention_enabled` is off, or Docker logs are unbounded.
- **Gaps after restart:** positions are stored in Alloy's data directory; give it a volume.
- **Rollback:** stop Alloy, then Loki; stdout logs stay in Docker. Restore the owned files. Expired or deleted logs do not come back.
