---
name: load-performance-testing
description: >-
  Build reproducible k6 (or Artillery) load, stress, spike, and soak benchmarks
  with SLO latency/error thresholds, Prometheus/Grafana metric export, and
  evidence-based API, gateway, and VPS capacity sizing reports.
---

# Load, Stress & Performance Benchmarking (k6 / Artillery)

## Purpose & When to Use

Use this skill to measure real throughput, tail latency (`p95`/`p99`), saturation points, and memory/connection leaks for APIs, gateways, and VPS/cloud deployments using **Grafana k6** (default, lightweight Go engine with JS/TS scenarios) or **Artillery**—turning performance SLOs into automated regression gates and repeatable capacity-sizing reports.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or running load tests, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Closed- & Open-Model Workload Simulation with Threshold Gates** — use open-model `constant-arrival-rate` / `ramping-arrival-rate` executors (preventing coordinated omission) to drive realistic RPS against a production-like staging target while scraping Prometheus/host telemetry to correlate latency knees with CPU, DB pool, or GC saturation.
- **Primary Design Patterns:**
  - **Scenario Matrix Pattern (4 Workload Profiles)** — separate composable scripts for `smoke` (sanity), `load` (expected peak RPS), `stress/spike` (find breaking point & recovery), and `soak` (long-duration leak/connection-exhaustion detection).
  - **Threshold-as-Code (SLO Quality Gate)** — declare hard pass/fail thresholds (`http_req_duration: ['p(95)<250', 'p(99)<600']`, `http_req_failed: ['rate<0.01']`) so k6 exits non-zero on regression in CI.
  - **Parameterized Think-Time & Realistic Data Pool** — draw unique payloads from `SharedArray` datasets and realistic auth tokens to avoid artificial cache-hit bias.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** `perf/` (or `tests/perf/`) containing `smoke.js`, `load.js`, `stress.js`, `soak.js`, `lib/auth.js`, `lib/thresholds.js`, and `docs/performance/capacity-report-template.md`.
  - **Monorepo (optional):** Root `test/perf/` (or per-service `apps/<svc>/perf/`) sharing `lib/thresholds.js` and Dockerized k6 runner for CI/staging runs.
- **Execution Mode:**
  - **Greenfield:** Scaffolds k6 scenario suite, SLO thresholds, `SharedArray` test data fixtures, optional Prometheus Remote Write output, and capacity-sizing runbook.
  - **Brownfield:** Audits existing Artillery/JMeter/k6 scripts, identifies coordinated-omission bugs (fixed-VU loops without arrival-rate pacing) or single-endpoint bias, and adds standardized SLO thresholds and telemetry correlation.

## Handoff Contract

- **Consumes:** Target staging/local `BASE_URL`, critical API endpoints & traffic mix (read/write ratio), SLO targets (`p95`, `p99`, error rate), and Prometheus/Grafana URLs.
- **Produces:**
  - `perf/scenarios/{smoke,load,stress,soak}.js` (k6 scripts with SLO thresholds)
  - `perf/lib/{config,auth,checks}.js`
  - `docs/performance/capacity-report-template.md` (RPS ceiling, p95/p99, CPU/RAM/DB saturation, VPS sizing recommendation)
  - Optional GitHub Actions manual/nightly performance workflow
- **Next Recommended Skills:** `prometheus-metrics-alerting`, `opentelemetry-jaeger-tracing`, `redis-caching-layer`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

- `k6` CLI (or Docker image `grafana/k6:latest`) — or `artillery` if Node/YAML-first is preferred.
- **Safety rule:** NEVER run stress/spike/soak tests against production without explicit approval; target a production-parity staging or dedicated benchmark environment.
- Before scaffolding, **verify latest stable version** of `grafana/k6` (or `artillery`) on official releases.

## Inputs to Confirm

1. **Tool choice:** `k6` (default, high efficiency & Prometheus Remote Write support) or `Artillery`?
2. **Workload & SLO targets:** Expected steady/peak RPS, read/write endpoint mix, and `p95`/`p99`/error-rate thresholds.
3. **Target environment:** Local Docker Compose, dedicated staging VPS (e.g., 2 vCPU / 4 GB RAM), or cloud cluster.

## Step-by-Step Procedure

### Path A: Greenfield

1. **Create Shared Config & SLO Thresholds (`perf/lib/thresholds.js`):**
   ```javascript
   export const DEFAULT_THRESHOLDS = {
     http_req_failed: ['rate<0.01'],
     http_req_duration: ['p(95)<250', 'p(99)<600'],
     checks: ['rate>0.99'],
   };
   ```
2. **Author the 4 Core k6 Scenarios (`perf/scenarios/`):**
   - `smoke.js`: 1–5 VUs for `30s` — verifies scripts, auth, and endpoints before heavier runs (safe for PR/staging CI).
   - `load.js`: `ramping-arrival-rate` ramping to expected peak RPS, holding `5–10m`, ramping down; mixes realistic read/write endpoints and `SharedArray` payloads.
   - `stress.js`: step-wise `ramping-arrival-rate` beyond peak until latency knee or error threshold breaches, then steps down to verify graceful recovery (no wedged connection pools).
   - `soak.js`: steady `70–80%` peak RPS for `30–60m+` to surface memory leaks, FD exhaustion, or DB connection drift.
3. **Wire Telemetry Export & Summary Output:**
   - Export JSON summaries (`--summary-export=perf/results/summary.json`) for CI trend diffing.
   - Optionally stream live metrics to Prometheus (`K6_PROMETHEUS_RW_SERVER_URL=http://localhost:9090/api/v1/write k6 run -o experimental-prometheus-rw perf/scenarios/load.js`).
4. **Produce VPS / Service Capacity Sizing Report (`docs/performance/capacity-report-template.md`):**
   - Record hardware spec (vCPU, RAM, DB pool size, worker concurrency), max sustainable RPS at SLO, bottleneck resource (CPU, DB locks, event-loop lag, network), and recommended headroom (`>= 2x` peak traffic).

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing benchmark scripts, API rate limiters (note whether rate limits will skew load tests), and DB pool sizes.
2. **Incremental Adoption:** Add `perf/scenarios/smoke.js` + `load.js` first with `DEFAULT_THRESHOLDS`, run a baseline against staging, document baseline numbers, then tune caching/indexes/pools and re-benchmark to prove gains.

## Owned Files & Environment Contract

- **Owned files:** `perf/scenarios/*.js`, `perf/lib/*.js`, `docs/performance/capacity-report-template.md`.
- **Environment contract (`.env.example`):**
  ```env
  PERF_BASE_URL=http://localhost:3000
  PERF_AUTH_TOKEN=
  PERF_TARGET_RPS=100
  K6_PROMETHEUS_RW_SERVER_URL=
  ```

## Verification & Smoke Tests

```bash
# 1. Run smoke benchmark locally (native k6 or Docker)
k6 run -e PERF_BASE_URL=http://localhost:3000 perf/scenarios/smoke.js

# 2. Docker fallback (zero local install required)
docker run --rm --network=host -v "$PWD/perf:/perf:ro" \
  -e PERF_BASE_URL=http://localhost:3000 \
  grafana/k6:latest run /perf/scenarios/smoke.js
```

## Common Failure Modes & Rollback

- **Failure Mode:** Load generator saturates its own CPU or ephemeral ports before the target service does.
  - **Mitigation:** Run k6 on a separate host from the target, monitor k6 `dropped_iterations`, and raise `ulimit -n` if needed.
- **Failure Mode:** Rate limiter returns `429` for all load-test traffic from a single IP.
  - **Mitigation:** Test rate-limit behavior in a dedicated scenario and allowlist a dedicated staging load-test header/subnet for capacity benchmarks.
- **Rollback:** Abort any running test (`Ctrl+C` / kill container), verify target `/health/ready` recovers, and clean up synthetic test records created with the benchmark prefix.
