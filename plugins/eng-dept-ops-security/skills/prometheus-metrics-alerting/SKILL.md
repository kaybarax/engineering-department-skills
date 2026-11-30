---
name: prometheus-metrics-alerting
description: "Use when adding metrics, health probes, Prometheus scraping, Grafana dashboards, SLO or burn-rate alerts, Alertmanager routing or alert runbooks, or when alerts are noisy or missing."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Prometheus Metrics, Health Probes & Alerting

## Purpose & When to Use

Metrics, probes, SLO alerts and runbooks with Prometheus and Alertmanager. For request traces use `opentelemetry-jaeger-tracing`, for logs `log-aggregation`, for exceptions `error-monitoring`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing exporters, rules and receivers.

**Usually fits here:**

- **Pull-based monitoring:** services expose `/metrics`; Prometheus scrapes. Trade-off: short jobs need the textfile collector or Pushgateway.
- **Health check API:** liveness checks the process only; readiness checks dependencies with bounded timeouts.
- **Middleware instrumentation** with bounded labels (route templates, never raw URLs).
- **Multi-window multi-burn-rate alerts** (Google SRE Workbook, chapter 5): threshold = burn rate x (1 - SLO). At 99.9 %: 14.4 x 0.001 = **1.44 %** over 1h and 5m (page), 0.6 % over 6h and 30m (page), 0.1 % over 3d and 6h (ticket).
- **Plug-in rules (open/closed):** Prometheus loads `rules/*.yml`; each skill adds its own file.

**Usually wrong here:**

- Paging on causes such as CPU (noise without user impact); unbounded labels (memory growth); liveness that checks dependencies (restart loops).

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

- **Standalone (default):** `infra/prometheus/` and `infra/alertmanager/` beside the service.
- **Monorepo:** one central `infra/prometheus/` scraping every service.
- **Kubernetes:** same rules as a `PrometheusRule` and targets as `ServiceMonitor`.

## Handoff Contract

- **Consumes:** service names and ports from the manifest, SLO targets, notification channel.
- **Produces:** metrics and health routes, `infra/prometheus/**`, `infra/alertmanager/alertmanager.yml`, `docs/runbooks/alerts.md`, `scripts/verify.d/60-alert-rules.sh`.
- **Next Recommended Skills:** `opentelemetry-jaeger-tracing`, `log-aggregation`, `incident-response-postmortem`, `load-performance-testing`.

## Prerequisites & Latest-Version Check

Docker or Kubernetes, `jq`, `yq` v4. Look up current versions and digests of `prom/prometheus`, `prom/alertmanager`, `prom/node-exporter`, `grafana/grafana` and the client library. Assets were tested with Prometheus 3.16.0 and Alertmanager 0.35.1.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. SLO and window per service (default 99.9 % over 30 days, p95 300 ms). The user owns these numbers.
2. Targets and exporters.
3. Receivers for page, ticket and heartbeat, and who is on call.

## Step-by-Step Procedure

### Greenfield Path

1. **Probes** as in `engineering-contract`: `/health/live` with no I/O; `/health/ready` with every dependency check bounded at 2 s, 503 when a required one fails. Return dependency names and up/down only, no connection errors.
2. **Metrics:** default runtime metrics, `http_requests_total{method,route,status_class}` and `http_request_duration_seconds{method,route}` with a bucket at the latency SLO (0.3 for the default). Unmatched routes get the label `unmatched`. Count once per response, including errors thrown by handlers. The shipped rules depend on these names.
3. **Keep `/metrics` private:** do not route it at the edge; add a bearer token if the network is shared.
4. **Copy** [prometheus.yml](assets/prometheus.yml), [rules/slo.yml](assets/rules/slo.yml), [tests/slo_test.yml](assets/tests/slo_test.yml) to `infra/prometheus/` and [alertmanager.yml](assets/alertmanager.yml) to `infra/alertmanager/`. Set targets from the manifest. Replace `https://example.com/docs/runbooks/` in rules **and** tests with your URL.
5. **Change the SLO** by changing the `0.001` factor in every alert, then adjust the tests and see them fail before they pass.
6. **Runbooks:** one heading per alert name in `docs/runbooks/alerts.md`: meaning, first query, mitigation, escalation.
7. **Heartbeat:** send `Watchdog` to an outside service that alarms when it stops; otherwise a dead Prometheus looks healthy.
8. **Gate:** copy [check-alert-runbooks.sh](scripts/check-alert-runbooks.sh) and [check-targets.sh](scripts/check-targets.sh) to `scripts/`; `scripts/verify.d/60-alert-rules.sh` runs the first three checks under Verification.

> **STOP - ask first:** before routing real pages to people, sending a test alert to a live channel, reloading or restarting a shared Prometheus, raising retention (cost), or silencing an alert. Never loosen a threshold to stop an alert without the user's decision.

### Brownfield Path

1. Discover:
   ```bash
   git grep -nE '/(health|healthz|live|ready|metrics)([^[:alnum:]_]|$)' -- ':!*.lock'
   git grep -nE 'prom-client|prometheus_client|client_golang|micrometer' -- ':!*.lock'
   git ls-files | grep -Ei 'prometheus|alertmanager|grafana|servicemonitor'
   curl -fsS "$PROM_URL/api/v1/status/tsdb" | jq '.data.seriesCountByMetricName[:10]'
   ```
2. Report raw-path labels, unbounded readiness checks, public `/metrics`, alerts without runbooks, alerts that never or always fire.
3. Keep existing probe paths and metric names; add contract paths beside them, and adapt the recording rules to existing names instead of renaming metrics that dashboards use.
4. Run new alerts with severity `ticket` for a week before any of them pages.

### Day-to-day

New endpoint: check its `route` label is a template. New service: add a target, then run `check-targets.sh`. After an incident: add or fix one alert and its unit test.

## Owned Files & Environment Contract

- **Owns:** `infra/prometheus/**` (other skills add `rules/<skill>.yml`), `infra/alertmanager/**`, `docs/runbooks/alerts.md`, `scripts/check-targets.sh`, `scripts/check-alert-runbooks.sh`, `scripts/verify.d/60-alert-rules.sh`.
- **Environment:** `METRICS_AUTH_TOKEN` (blank in `.env.example`), `HEALTH_CHECK_TIMEOUT_MS=2000`. Webhook URLs are secret files under `/run/secrets/`.

## Verification & Smoke Tests

```bash
PROM_IMAGE='<verify: prom/prometheus digest>'
AM_IMAGE='<verify: prom/alertmanager digest>'
# 1. Config, rules and rule unit tests
docker run --rm --entrypoint promtool -v "$PWD/infra/prometheus:/w:ro" "$PROM_IMAGE" check config /w/prometheus.yml
docker run --rm --entrypoint promtool -v "$PWD/infra/prometheus:/w:ro" "$PROM_IMAGE" test rules /w/tests/slo_test.yml
# 2. Alertmanager config
docker run --rm --entrypoint amtool -v "$PWD/infra/alertmanager:/w:ro" "$AM_IMAGE" check-config /w/alertmanager.yml
# 3. Every alert has a runbook
bash scripts/check-alert-runbooks.sh infra/prometheus/rules .
# 4. Running stack: EVERY expected job is up, not just one
bash scripts/check-targets.sh http://127.0.0.1:9090 prometheus api node
# 5. Service (PORT from the manifest). Readiness must turn 503 when a dependency stops
curl -fsS "http://127.0.0.1:$PORT/health/live"
curl -fsS "http://127.0.0.1:$PORT/metrics" | grep -E '^http_requests_total\{'
docker compose stop "$DB_SERVICE"   # local stack only
test "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/health/ready")" = 503
docker compose start "$DB_SERVICE"
```

Show the rule tests failing once (change `14.4` to `30`), then restore.

## Common Failure Modes & Rollback

- **Cardinality growth:** raw URLs or user IDs in labels. Check `/api/v1/status/tsdb`; fix the label at the source.
- **Restart loops when the database blips:** liveness does I/O. Move it to readiness.
- **Alert never fires:** label names differ from the rules, or the ratio has no denominator. Query the recording rule directly.
- **Rollback:** restore the previous `infra/prometheus` files you changed, run `promtool check config`, then reload. Deleted time series cannot be restored.
