---
name: prometheus-metrics-alerting
description: >-
  Configure Prometheus scrape targets, standardized /health/live, /health/ready,
  and /metrics endpoints, RED/USE metric instrumentation, SLO burn-rate alerts,
  Grafana dashboards, and actionable alert runbooks.
---

# Prometheus Metrics, Health Probes & Alerting

## Purpose & When to Use

Use this skill to add production-grade metrics, Kubernetes/Docker health probes, SLO dashboards, and alerting to any service or multi-service deployment using **Prometheus**, **Alertmanager**, and **Grafana**—covering application RED metrics (Rate, Errors, Duration), infrastructure USE metrics (Utilization, Saturation, Errors), and datastore exporters.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying metrics, probes, or alert rules, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Pull-Based Time-Series Monitoring + Multi-Window SLO Alerting** — services expose `/metrics` in Prometheus text/OpenMetrics format on an internal port or authenticated route; Prometheus scrapes targets on a fixed interval, evaluates recording/alerting rules, and dispatches alerts through Alertmanager.
- **Primary Design Patterns:**
  - **Health Check API Pattern (Liveness vs. Readiness Separation)** — `/health/live` checks process responsiveness only (no external I/O, prevents cascading restarts); `/health/ready` checks critical dependencies (DB, Redis, queue) with bounded timeouts.
  - **Decorator / Middleware Instrumentation** — HTTP/gRPC middleware records `http_requests_total` and `http_request_duration_seconds` with bounded, low-cardinality route templates (`/users/:id`, never raw UUIDs).
  - **Multi-Window Multi-Burn-Rate SLO Alerting** — page on fast error-budget burn (e.g., 14.4x over 5m/1h) and ticket on slow burn (e.g., 3x over 6h/3d) to eliminate alert fatigue.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Service exposes `/health/live`, `/health/ready`, and `/metrics` (via `prom-client`, `prometheus-fastapi-instrumentator`, or `prometheus/client_golang`), paired with `infra/prometheus/prometheus.yml` and `infra/prometheus/alerts.yml`.
  - **Monorepo (optional):** Shared `@<org>/metrics` helper + central `infra/prometheus/` scraping all services, `otel-collector:8889`, `node-exporter:9100`, `redis-exporter:9121`, and DB exporters.
- **Execution Mode:**
  - **Greenfield:** Implements health probes, RED/default runtime metrics, Prometheus scrape config, SLO alert rules, Alertmanager routing, and starter Grafana dashboard JSON.
  - **Brownfield:** Audits existing `/health` or `/metrics` routes, inspects Docker/K8s probe configs, avoids breaking existing probe paths (adds `/health/live` and `/health/ready` alongside legacy `/health` if present), and flags high-cardinality labels.

## Handoff Contract

- **Consumes:** Service ports, dependency list (PostgreSQL/MongoDB, Redis, queues), OTEL Collector metrics port (`8889`), and SLO targets (availability %, p95/p99 latency).
- **Produces:**
  - Standardized `/health/live`, `/health/ready`, and `/metrics` endpoints
  - `infra/prometheus/prometheus.yml` and `infra/prometheus/rules/slo-alerts.yml`
  - `infra/alertmanager/alertmanager.yml` (Slack/PagerDuty/Email/Webhook routing)
  - `docs/runbooks/alerts.md` linking every alert `runbook_url` to triage & mitigation steps
- **Next Recommended Skills:** `opentelemetry-jaeger-tracing`, `load-performance-testing`, `docker-compose-local-infra`, `vps-production-deploy`.

## Prerequisites & Latest-Version Check

- Docker / Compose (or Prometheus Operator / kube-prometheus-stack on Kubernetes).
- Before scaffolding, **verify latest stable versions** of `prom/prometheus`, `prom/alertmanager`, `grafana/grafana`, `prom/node-exporter`, and language client libraries (`prom-client`, `prometheus_client`, `github.com/prometheus/client_golang`).

## Inputs to Confirm

1. **Targets to scrape:** App services, OTEL Collector (`:8889`), host (`node-exporter:9100`), databases (`postgres_exporter`/`mongodb_exporter`), Redis (`redis_exporter:9121`).
2. **SLO targets:** Default `99.9%` availability (`5xx` rate) and `p95 < 300ms` latency, or custom per service.
3. **Alert notification channel:** Slack webhook, PagerDuty, Opsgenie, email, or generic webhook.

## Step-by-Step Procedure

### Path A: Greenfield

1. **Implement Health Probes in Each Service:**
   - `GET /health/live` → `200 OK` `{ "status": "ok", "uptime_s": ... }` with zero external calls.
   - `GET /health/ready` → checks DB/Redis/broker ping with a `<= 2s` timeout; returns `200 OK` when healthy or `503 Service Unavailable` with per-dependency status.
2. **Expose `/metrics` with RED + Runtime Metrics:**
   - Enable default process/runtime metrics (`collectDefaultMetrics()` in `prom-client`).
   - Register `http_requests_total{method,route,status_class}` (Counter) and `http_request_duration_seconds{method,route}` (Histogram with buckets `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5]`).
   - Normalize `route` to matched route patterns (never raw URLs/IDs) to prevent cardinality explosion.
   - Restrict `/metrics` to internal network / metrics port or bearer token in production.
3. **Configure Prometheus (`infra/prometheus/prometheus.yml`):**
   ```yaml
   global:
     scrape_interval: 15s
     evaluation_interval: 15s
   alerting:
     alertmanagers:
       - static_configs:
           - targets: ["alertmanager:9093"]
   rule_files:
     - "/etc/prometheus/rules/*.yml"
   scrape_configs:
     - job_name: "prometheus"
       static_configs: [{ targets: ["localhost:9090"] }]
     - job_name: "api"
       metrics_path: /metrics
       static_configs: [{ targets: ["api:3000"] }]
     - job_name: "otel-collector"
       static_configs: [{ targets: ["otel-collector:8889"] }]
     - job_name: "node"
       static_configs: [{ targets: ["node-exporter:9100"] }]
   ```
4. **Author Alerting Rules (`infra/prometheus/rules/slo-alerts.yml`) & Runbooks:**
   - Define `TargetDown` (`up == 0` for `2m`), `HighErrorRateBurn` (5xx ratio > 2% over `5m` & `1h`), `HighLatencyP95` (histogram_quantile > SLO for `10m`), and `HostDiskAlmostFull` (< 15% free).
   - Every alert MUST include `severity`, `summary`, and `runbook_url` pointing to `docs/runbooks/alerts.md#<alert-name>`.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing health endpoints, metric middleware, `prometheus.yml`, and Docker/K8s healthchecks. Report any raw-path labels, missing timeouts in readiness checks, or exposed unauthenticated `/metrics` on public ingresses.
2. **Incremental Adoption:** Add `/health/live`, `/health/ready`, and `/metrics` without removing legacy `/health`; validate rules with `promtool` before reloading Prometheus (`POST /-/reload`).

## Owned Files & Environment Contract

- **Owned files:** `infra/prometheus/prometheus.yml`, `infra/prometheus/rules/slo-alerts.yml`, `infra/alertmanager/alertmanager.yml`, `docs/runbooks/alerts.md`, service health/metrics routes.
- **Environment contract (`.env.example`):**
  ```env
  METRICS_ENABLED=true
  METRICS_PATH=/metrics
  METRICS_AUTH_TOKEN=
  HEALTH_CHECK_TIMEOUT_MS=2000
  ALERTMANAGER_WEBHOOK_URL=
  ```

## Verification & Smoke Tests

```bash
# 1. Validate Prometheus config and alert rules with promtool
docker run --rm --entrypoint promtool \
  -v "$PWD/infra/prometheus:/etc/prometheus:ro" \
  prom/prometheus:latest check config /etc/prometheus/prometheus.yml

docker run --rm --entrypoint promtool \
  -v "$PWD/infra/prometheus:/etc/prometheus:ro" \
  prom/prometheus:latest check rules /etc/prometheus/rules/slo-alerts.yml

# 2. Verify service probes and metrics format
curl -fsS http://localhost:3000/health/live
curl -fsS http://localhost:3000/health/ready
curl -fsS http://localhost:3000/metrics | grep -E "^(http_requests_total|process_cpu)" | head -n 10

# 3. Verify Prometheus target health
curl -fsS http://localhost:9090/api/v1/targets | grep -q '"health":"up"' && echo "Scrape targets UP"
```

## Common Failure Modes & Rollback

- **Failure Mode:** Prometheus memory spikes due to high-cardinality labels (e.g., `user_id` or unnormalized URLs in `route`).
  - **Mitigation:** Always use parameterized route templates, cap histogram buckets, and inspect `/tsdb-status` for top cardinality series.
- **Failure Mode:** Cascading container restarts when DB blips because `/health/live` queries the database.
  - **Mitigation:** Strictly separate `/health/live` (process-only) from `/health/ready` (dependency-aware).
- **Rollback:** Disable scrape job in `prometheus.yml`, reload Prometheus, and toggle `METRICS_ENABLED=false` if instrumentation impacts latency.
