---
name: opentelemetry-jaeger-tracing
description: >-
  Configure OpenTelemetry (OTEL) Collector and Jaeger distributed tracing with
  W3C traceparent/tracestate context propagation across frontends, gateways,
  APIs, and background workers, plus OTLP-to-Prometheus metric export.
---

# OpenTelemetry & Jaeger Distributed Tracing

## Purpose & When to Use

Use this skill to instrument services and run a vendor-neutral **OpenTelemetry Collector + Jaeger** distributed tracing stack. It provides end-to-end request correlation via W3C Trace Context (`traceparent`/`tracestate`), automatic + manual span instrumentation across HTTP, gRPC, queues, and databases, and OTLP pipeline fan-out to Jaeger (traces) and Prometheus (metrics).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying telemetry pipelines or instrumentation, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Sidecar / Gateway Collector Pipeline (Vendor-Neutral Telemetry Hub)** — applications emit OTLP (`gRPC :4317` or `HTTP :4318`) to an OpenTelemetry Collector that buffers, limits memory, batches, enriches resource attributes, and exports to Jaeger / Prometheus / OTLP backends without coupling app code to any vendor.
- **Primary Design Patterns:**
  - **Pipes and Filters** — Collector pipelines (`receivers → processors [memory_limiter, batch, resource] → exporters`) keep ingestion resilient under traffic spikes.
  - **Cross-Cutting Interceptor / Middleware** — auto-instrumentation + W3C `TraceContextPropagator` inject/extract `traceparent` and `tracestate` headers transparently across gateway, API, and worker hops.
  - **Sampling Strategy (Head & Tail Sampling)** — `ParentBasedTraceIdRatio` at the SDK edge and optional tail-sampling in the Collector to control storage cost while keeping 100% of error and high-latency traces.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Each service embeds an OTEL SDK bootstrap module (`src/telemetry/tracing.ts|py|go`) loaded before app code, sending OTLP to a shared or local Collector (`docker-compose.observability.yml` with `otel-collector` + `jaeger`).
  - **Monorepo (optional):** Shared `@<org>/telemetry` package exporting `initTelemetry({ serviceName, serviceVersion })` plus root `infra/otel-collector/otel-collector-config.yml` and Compose wiring.
- **Execution Mode:**
  - **Greenfield:** Scaffolds Collector config, Jaeger v2 (native OTLP), service SDK bootstrap, W3C propagation middleware, and trace-ID log correlation.
  - **Brownfield:** Audits existing logging/tracing libraries (legacy Jaeger client, Zipkin, Datadog/NewRelic SDKs, Pino/Winston loggers), reports conflicts, and introduces OTEL additively with a non-blocking OTLP exporter so existing monitoring stays intact during migration.

## Handoff Contract

- **Consumes:** Service names, runtime stacks (Node.js/NestJS/Bun, Python/FastAPI, Go, Web/Mobile), ports, and Compose/Kubernetes network topology.
- **Produces:**
  - `infra/otel-collector/otel-collector-config.yml` (OTLP gRPC/HTTP receivers, `memory_limiter`, `batch`, Jaeger OTLP + Prometheus `:8889` exporters)
  - `docker-compose.observability.yml` (or Compose fragment for `otel-collector` and `jaeger`)
  - Service telemetry bootstrap module (`src/telemetry/tracing.*`) with W3C `traceparent`/`tracestate` propagation and graceful `sdk.shutdown()`
  - Trace-ID injection into structured logs (`trace_id`, `span_id`)
- **Next Recommended Skills:** `prometheus-metrics-alerting`, `elysia-api-gateway-bootstrap`, `load-performance-testing`.

## Prerequisites & Latest-Version Check

- Docker / Docker Compose (or Kubernetes) for running the Collector and Jaeger.
- Before scaffolding, **verify latest stable versions** on the web / package registries for:
  - `otel/opentelemetry-collector-contrib` and `jaegertracing/jaeger` (Jaeger v2 supports native OTLP on `:4317`/`:4318`)
  - Language SDKs: `@opentelemetry/sdk-node`, `@opentelemetry/auto-instrumentations-node`, `@opentelemetry/exporter-trace-otlp-http` (Node/TS); `opentelemetry-distro` + `opentelemetry-exporter-otlp` (Python); `go.opentelemetry.io/otel` (Go).

## Inputs to Confirm

1. **Services to instrument:** List of services (frontend, API gateway, backend APIs, queue/blockchain workers) and their runtimes.
2. **Sampling rate:** `1.0` (100%) for local/dev vs. ratio/tail-sampling (e.g., `0.1` + 100% errors) for production.
3. **Backend target:** Local/VPS Jaeger v2 (default), Grafana Tempo, or cloud OTLP endpoint (Datadog/Honeycomb/New Relic/GCP/AWS X-Ray).

## Step-by-Step Procedure

### Path A: Greenfield

1. **Create Collector Configuration (`infra/otel-collector/otel-collector-config.yml`):**
   ```yaml
   receivers:
     otlp:
       protocols:
         grpc:
           endpoint: 0.0.0.0:4317
         http:
           endpoint: 0.0.0.0:4318
   processors:
     memory_limiter:
       check_interval: 1s
       limit_mib: 512
       spike_limit_mib: 128
     batch:
       timeout: 1s
       send_batch_size: 1024
   exporters:
     otlp/jaeger:
       endpoint: jaeger:4317
       tls:
         insecure: true # Enable TLS + auth in production
     prometheus:
       endpoint: "0.0.0.0:8889"
       namespace: otel
       resource_to_telemetry_conversion:
         enabled: true
   service:
     pipelines:
       traces:
         receivers: [otlp]
         processors: [memory_limiter, batch]
         exporters: [otlp/jaeger]
       metrics:
         receivers: [otlp]
         processors: [memory_limiter, batch]
         exporters: [prometheus]
   ```
   *(Place `memory_limiter` first in every processor chain to prevent Collector OOM kills.)*
2. **Add Jaeger + Collector to Compose (`docker-compose.observability.yml`):**
   - Run `jaegertracing/jaeger` exposing UI on `:16686` and OTLP gRPC on internal `:4317`.
   - Run `otel/opentelemetry-collector-contrib` mounting `otel-collector-config.yml`, exposing `:4317` (gRPC), `:4318` (HTTP), and `:8889` (Prometheus metrics).
3. **Bootstrap Service SDK Before Application Code:**
   - **Node.js / TypeScript:** Initialize `NodeSDK` in `src/telemetry/tracing.ts` and import/preload it first (`--import ./dist/telemetry/tracing.js` or top of `main.ts`). Configure `OTLPTraceExporter`, `W3CTraceContextPropagator`, `W3CBaggagePropagator`, `resourceFromAttributes({ [ATTR_SERVICE_NAME]: ... })`, and hook `SIGTERM`/`SIGINT` to `await sdk.shutdown()`.
   - **Frontend / Gateway / Workers:** Enable CORS `Access-Control-Allow-Headers: traceparent, tracestate` on gateways; propagate `traceparent` in job/queue message headers (BullMQ/Kafka/NATS) and extract parent context when processing jobs.
4. **Correlate Logs with Traces:**
   - Add a logger mixin (Pino/Winston/structlog/slog) that reads `trace.getActiveSpan()?.spanContext()` and appends `trace_id` and `span_id` to every JSON log entry.

### Path B: Brownfield

1. **Read-Only Audit:** Search for existing tracing/logging setup (`@opentelemetry/*`, `jaeger-client`, `dd-trace`, `pino`, `winston`), CORS headers, and `docker-compose*.yml` port allocations (`4317`, `4318`, `8889`, `16686`). Report port collisions and legacy SDKs.
2. **Non-Destructive Rollout:** Start the Collector + Jaeger stack on non-conflicting ports, gate SDK initialization behind `OTEL_ENABLED=true`, verify traces appear without latency regression, then decommission legacy tracers.

## Owned Files & Environment Contract

- **Owned files:** `infra/otel-collector/otel-collector-config.yml`, `docker-compose.observability.yml`, `src/telemetry/tracing.*`.
- **Environment contract (`.env.example`):**
  ```env
  OTEL_ENABLED=true
  OTEL_SERVICE_NAME=api-service
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
  OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
  OTEL_TRACES_SAMPLER=parentbased_traceidratio
  OTEL_TRACES_SAMPLER_ARG=1.0
  OTEL_RESOURCE_ATTRIBUTES=deployment.environment=development
  ```

## Verification & Smoke Tests

```bash
# 1. Validate Collector config syntax
docker run --rm -v "$PWD/infra/otel-collector/otel-collector-config.yml:/etc/otelcol/config.yaml:ro" \
  otel/opentelemetry-collector-contrib:latest validate --config=/etc/otelcol/config.yaml

# 2. Verify Jaeger UI & Collector Prometheus exporter are reachable
curl -fsS http://localhost:16686/ > /dev/null && echo "Jaeger UI OK"
curl -fsS http://localhost:8889/metrics | head -n 10

# 3. Send a traced request and verify trace exists in Jaeger API
TRACE_ID="4bf92f3577b34da6a3ce929d0e0e4736"
curl -fsS -H "traceparent: 00-${TRACE_ID}-00f067aa0ba902b7-01" http://localhost:3000/health/live
curl -fsS "http://localhost:16686/api/traces/${TRACE_ID}" | grep -q "${TRACE_ID}" && echo "Trace propagated OK"
```

## Common Failure Modes & Rollback

- **Failure Mode:** Traces never appear in Jaeger or spans are disconnected across services.
  - **Mitigation:** Ensure SDK initializes **before** `http`/`express`/`fastify`/`fetch` imports; verify `traceparent` is allowed by gateway CORS and forwarded in downstream HTTP/queue headers.
- **Failure Mode:** Collector OOMs under burst load or drops spans on shutdown.
  - **Mitigation:** Keep `memory_limiter` first in `processors`, tune `batch` size, and await `sdk.shutdown()` in `SIGTERM` handlers.
- **Rollback:** Set `OTEL_ENABLED=false`, stop `otel-collector`/`jaeger` containers, and remove the telemetry preload flag from the service entrypoint.
