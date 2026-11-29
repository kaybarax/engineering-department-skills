---
name: go-service-bootstrap
description: >-
  Bootstrap or harden a production Go HTTP/gRPC microservice with chi or
  net/http, structured logging (log/slog), sqlc + pgx, OpenTelemetry, graceful
  shutdown, distroless multi-stage Dockerfile, and /health/ready probes.
---

# Go Service Bootstrap

## Purpose & When to Use

Use this skill when building a high-throughput, low-memory Go microservice (HTTP REST and/or gRPC) or hardening an existing Go service with idiomatic project layout, `log/slog` structured logging, type-safe PostgreSQL access (`sqlc` + `pgx/v5`), OpenTelemetry tracing, graceful shutdown, and a minimal distroless container image.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Hexagonal (Ports & Adapters)** or **Clean Architecture** using standard Go `internal/` visibility boundaries (`internal/domain`, `internal/service`, `internal/adapter/http`, `internal/adapter/postgres`).
- **Recommended Design Patterns**:
  - **Constructor-Based Dependency Injection**: Explicit `NewService(repo, logger)` wiring in `cmd/server/main.go` (no hidden globals).
  - **Middleware Chain (Decorator)**: Composable `func(http.Handler) http.Handler` middleware for request IDs, panic recovery, structured request logging, OTEL spans, and timeouts.
  - **Repository / Consumer-Defined Interfaces**: Small Go interfaces defined in the consuming service package, satisfied by `sqlc`/`pgx` adapters.
  - **Context Propagation & Graceful Shutdown**: `signal.NotifyContext` + `http.Server.Shutdown(ctx)` / `grpc.Server.GracefulStop()` draining in-flight requests cleanly.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Independent Go module (`go.mod`, `cmd/server/main.go`, `internal/`, `Dockerfile`, `.env.example`, `/health/ready`).
  - **`monorepo` (Optional)**: Placed under `services/<service-name>` with its own `go.mod` (and optional root `go.work` workspace).
- **Execution Mode**:
  - **`greenfield`**: Initialize `go.mod`, scaffold `cmd/` + `internal/`, `sqlc.yaml`, OTEL, tests, and distroless `Dockerfile`.
  - **`brownfield`**: Audit `go.mod`, `cmd/`, router/gRPC setup, logging, DB driver, and tests read-only. Report gaps (e.g., global loggers, missing `ReadHeaderTimeout`, missing graceful shutdown or `/health/ready`) and apply incrementally.

## Handoff Contract

- **Consumes**: Module path (`github.com/<org>/<service>`), transport (`http`, `grpc`, or both), port (default `8080` / gRPC `9090`), database requirement, and optional `engineering-manifest.json`.
- **Produces**: Runnable Go binary & distroless container exposing `/api/v1/*` (and/or gRPC), `/health` & `/health/ready`, `sqlc.yaml` + migrations dir, `Dockerfile`, `.env.example`, and `go test -race ./...`.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `openapi-asyncapi-contracts`, `docker-compose-local-infra`, `opentelemetry-jaeger-setup`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (go.dev / pkg.go.dev / GitHub releases) for:
- Go toolchain (`go version`, latest stable 1.23+ / 1.24+)
- Router: `github.com/go-chi/chi/v5` (or stdlib `net/http` Go 1.22+ enhanced routing)
- Database: `github.com/jackc/pgx/v5`, `sqlc` CLI, `golang-migrate` or `goose`
- gRPC (optional): `google.golang.org/grpc`, `google.golang.org/protobuf`
- Observability: `go.opentelemetry.io/otel`, `go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp`
- Linter: `golangci-lint`

## Inputs to Confirm

1. Topology: `standalone` (default) or `monorepo` (`services/<name>`)?
2. Transport: HTTP (`chi` / `net/http`), gRPC, or dual HTTP + gRPC?
3. Database: PostgreSQL (`pgx/v5` + `sqlc`) or stateless / external store?
4. Module path and port (default HTTP `8080`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Initialize Go module**:
   ```bash
   go mod init <module-path>
   ```
   Install `github.com/go-chi/chi/v5`, `github.com/jackc/pgx/v5`, and OTEL packages as needed.
2. **Scaffold idiomatic layout**:
   - `cmd/server/main.go`: Composition root — parse config, initialize `slog.New(slog.NewJSONHandler(os.Stdout, ...))`, init OTEL tracer, connect `pgxpool`, wire handlers, listen with `signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)`, and shut down gracefully with a 15s deadline.
   - `internal/config/config.go`: Typed env loader failing fast on missing required vars.
   - `internal/telemetry/otel.go`: OTLP HTTP/gRPC trace exporter with `Shutdown(ctx)`.
   - `internal/httpserver/`: `chi.NewRouter()` with `middleware.RequestID`, `middleware.RealIP`, `middleware.Recoverer`, `otelhttp.NewHandler`, structured `slog` request middleware, and explicit `http.Server` timeouts (`ReadHeaderTimeout: 5s`, `ReadTimeout: 15s`, `WriteTimeout: 30s`, `IdleTimeout: 60s`).
   - `internal/httpserver/health.go`: `GET /health` (200 OK liveness) and `GET /health/ready` (`pgxpool.Ping(ctx)` with 2s timeout).
   - `internal/db/`: `sqlc.yaml`, `migrations/`, `queries/`, and generated type-safe Go queries.
   - `internal/<domain>/`: Pure domain types, service logic, and HTTP/gRPC handlers.
3. **Add distroless multi-stage `Dockerfile`**:
   - Builder stage (`golang:<latest>-alpine`): `CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /bin/server ./cmd/server`.
   - Runtime stage (`gcr.io/distroless/static-debian12:nonroot`): copies `/bin/server`, runs as non-root UID 65532. (Add a tiny `-healthcheck` flag to the binary so `HEALTHCHECK` works without `curl`/shell inside distroless.)

### Brownfield Path

1. **Read-only audit**: Inspect `go.mod`, `main.go`, HTTP/gRPC server timeouts, logging library, DB pool config, and existing tests.
2. **Conflict report**: Highlight missing server timeouts, non-structured logging, missing graceful shutdown, or missing `/health/ready`.
3. **Incremental hardening**:
   - Add `/health` and `/health/ready` handlers and `slog` JSON handler without renaming existing endpoints.
   - Wrap existing `http.Server` with `signal.NotifyContext` shutdown and safe timeouts.
   - Add `Dockerfile` (distroless) and run `go test -race ./...` + `go vet ./...`.

## Owned Files & Environment Contract

- **Owned Files**: `go.mod`, `go.sum`, `cmd/server/main.go`, `internal/config/*`, `internal/telemetry/*`, `internal/httpserver/*`, `internal/db/*`, `sqlc.yaml`, `Dockerfile`, `.env.example`.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  APP_ENV=development
  PORT=8080
  GRPC_PORT=9090
  DATABASE_URL=postgres://postgres:postgres@localhost:5432/app?sslmode=disable
  LOG_LEVEL=info
  OTEL_SERVICE_NAME=go-service
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
  ```

## Verification & Smoke Tests

```bash
go mod tidy
go vet ./...
go test -race -count=1 ./...
go build -o ./bin/server ./cmd/server
# Start service and verify probes
curl -fsS http://localhost:8080/health
curl -fsS http://localhost:8080/health/ready
docker build -t go-service:local .
```

## Common Failure Modes & Rollback

- **Distroless healthcheck fails because `curl`/`sh` is absent**: Implement a `--healthcheck` CLI flag in `cmd/server/main.go` that performs an `http.Get("http://127.0.0.1:"+port+"/health/ready")` and exits 0/1.
- **Slowloris / hung sockets**: Always configure `ReadHeaderTimeout` on `http.Server`; Go's zero-value `http.Server` has no timeouts.
- **Database pool exhaustion**: Set `MaxConns`, `MinConns`, and `MaxConnLifetime` on `pgxpool.Config` and pass request `ctx` with timeouts to every query.
- **Rollback**: Revert modified files via git and run `go mod tidy`; no destructive schema changes are executed automatically.
