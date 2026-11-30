---
name: opentelemetry-jaeger-tracing
description: "Use when adding distributed tracing, OpenTelemetry instrumentation, an OTLP collector or Jaeger, propagating traceparent through gateways and queues, or when spans are missing or disconnected."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# OpenTelemetry & Jaeger Distributed Tracing

## Purpose & When to Use

Follow one request across services. Metrics and alerts are `prometheus-metrics-alerting`, logs `log-aggregation`, exceptions `error-monitoring`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first an existing collector and tracer.

**Usually fits here:**

- **Gateway (collector):** services speak OTLP to a collector; the backend can change without touching them. Trade-off: one more process; losing it loses telemetry, never requests.
- **Pipes and filters:** `memory_limiter` first, `batch` last.
- **Interceptor instrumentation** with W3C `traceparent`.
- **Sampling in one place:** SDK head sampling *or* collector tail sampling. "10 % plus all errors" needs tail sampling with the SDK sending everything.

**Usually wrong here:**

- Head sampling at 10 % when errors matter: it drops 90 % of errors before the collector sees them.
- Two tracers patching the same modules (they conflict); vendor SDK in services (locks in the backend).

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

- **Standalone (default):** one bootstrap file per service, one local collector.
- **Monorepo:** shared `@<org>/telemetry` package plus one collector config.
- **Several collectors:** put a trace-ID load-balancing tier before tail sampling.

## Handoff Contract

- **Consumes:** service names and ports from the manifest, runtimes, queues in use.
- **Produces:** `infra/otel-collector/otel-collector-config.yml`, `docker-compose.observability.yml`, `src/telemetry/tracing.*`, `scripts/check-trace.sh`.
- **Next Recommended Skills:** `prometheus-metrics-alerting`, `log-aggregation`, `error-monitoring`.

## Prerequisites & Latest-Version Check

Docker, `jq`. Look up the collector, Jaeger v2 and SDK versions together; SDK packages release in step. Component names change: the gRPC exporter is `otlp_grpc` in 0.166 (`otlp` still accepted). Always run `validate` with your version.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Services and runtimes, including queue workers.
2. Share of normal traces to keep, and retention (storage cost).
3. Backend: local Jaeger (in memory), or a durable one with authentication.
4. Data that must not enter spans.

## Step-by-Step Procedure

### Greenfield Path

1. **Collector and Jaeger:** copy [otel-collector-config.yml](assets/otel-collector-config.yml) to `infra/otel-collector/` and [docker-compose.observability.yml](assets/docker-compose.observability.yml). Ports bind to 127.0.0.1. For `:8889` metrics add an `otel-collector` scrape job. Remove `tail_sampling` if you sample in the SDK.
2. **Node bootstrap:** copy [tracing.ts](assets/tracing.ts) to `src/telemetry/`. Switch off with the standard `OTEL_SDK_DISABLED=true`, which NodeSDK honours. `OTEL_ENABLED` is not a standard variable and does nothing.
3. **Preload before the application:**
   - ESM: `node --experimental-loader=@opentelemetry/instrumentation/hook.mjs --import ./dist/telemetry/tracing.js dist/main.js`. The OpenTelemetry JS docs name this loader as the supported hook. Without it only modules loaded through `require` and core `http` are patched, so you get HTTP spans but no framework or database spans. Node prints an experimental warning; re-check the docs when upgrading.
   - CommonJS: `node --require ./dist/telemetry/tracing.js dist/main.js`.
   - Importing it at the top of `main.ts` is not enough in ESM: imports are hoisted.
   - Bundled code is not patched; mark instrumented packages external. Bun and edge runtimes need their own support: check docs.
4. **Python:** `opentelemetry-instrument`; **Go:** explicit `otelhttp`, `otelgrpc` and database wrappers. Look up current packages.
5. **Queues:** inject the context into message headers when publishing, extract when consuming; use a span link when one job serves many requests.
6. **Browser:** allow `traceparent, tracestate` in CORS, and propagate only to your own origins. Treat incoming trace context at the public edge as untrusted: start a new trace there or accept the ID but not the sampled flag.
7. **Logs:** `trace_id` and `span_id` of the active span go into each log line (`engineering-contract`). Node.js and Bun: `structured-logging-pino-winston` does it; keep the logger instrumentations' log sending off (`disableLogSending`).
8. **Privacy:** never record bodies, tokens or full query strings. The collector scrub is a second line only.

> **STOP - ask first:** sending telemetry to an external vendor (data leaves the system, cost), exposing the Jaeger UI or OTLP ports, raising sampling or retention in production, removing an existing tracer.

### Brownfield Path

1. Discover:
   ```bash
   git grep -nE 'opentelemetry|jaeger-client|dd-trace|newrelic|zipkin|traceparent|@sentry' -- ':!*.lock' ':!*lock.yaml'
   for p in 4317 4318 8889 13133 16686; do lsof -nP -iTCP:$p -sTCP:LISTEN; done
   ```
2. Two tracers patching the same modules conflict. Enable OpenTelemetry on one service in staging, compare latency and error rate with the baseline, then remove the old one after a yes.

### Day-to-day

New service: bootstrap file, `OTEL_SERVICE_NAME`, then `check-trace.sh` through the gateway naming both services.

## Owned Files & Environment Contract

- **Owns:** `infra/otel-collector/**`, `docker-compose.observability.yml`, `src/telemetry/**`, `scripts/check-trace.sh`.
- **Environment:**
  ```env
  OTEL_SDK_DISABLED=false
  OTEL_SERVICE_NAME=api
  OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318
  OTEL_TRACES_SAMPLER=parentbased_always_on
  ```
  The endpoint is a base URL; `deployment.environment.name` goes in `OTEL_RESOURCE_ATTRIBUTES`.

## Verification & Smoke Tests

```bash
# 1. Config is valid for the version you run
docker run --rm -v "$PWD/infra/otel-collector/otel-collector-config.yml:/c.yml:ro" \
  otel/opentelemetry-collector-contrib:0.166.0 validate --config=/c.yml
# 2. Collector is up
docker compose -f docker-compose.observability.yml up -d && curl -fsS --retry 10 --retry-all-errors http://127.0.0.1:13133/
# 3. One trace contains spans from EVERY service. Polls: spans are batched and tail-sampled first
bash scripts/check-trace.sh http://127.0.0.1:4000/api/v1/<traced route> http://127.0.0.1:16686 gateway api
# 4. Negative control: with OTEL_SDK_DISABLED=true on api, command 3 must fail
```

Health and metrics routes are deliberately not traced; do not use them in check 3.

## Common Failure Modes & Rollback

- **HTTP spans but no database spans:** ESM without the loader hook, or bundled dependencies.
- **Broken trace at a hop:** header stripped by proxy or CORS, or a queue without injection.
- **Spans lost on deploy:** shutdown not awaited, or killed before flush; raise the grace period.
- **Partial traces with tail sampling:** spans of one trace reach different collectors, or `decision_wait` is shorter than the request.
- **Rollback:** `OTEL_SDK_DISABLED=true` and restart; then remove the preload flag and the owned files. Traces in memory are lost when Jaeger restarts.
