---
name: go-service-bootstrap
description: "Use when creating or hardening a Go HTTP or gRPC service: net/http routing, token check, error shape, health probes, slog, sqlc and pgx, graceful shutdown, distroless."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Go Service Bootstrap

## Purpose & When to Use

Creates or hardens a Go service from tested files that use only the standard library plus the token verifier. Test and lint setup on its own: `go-quality-testing`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Hexagonal** (default) with `internal/<domain>` (types, service, small consumer-defined interfaces: interface segregation) and adapters beside it.
- **Dependency Injection** by constructor in `cmd/server/main.go`; no globals, no framework container.
- **Decorator** chain (**Chain of Responsibility**) for request ID, access log, panic recovery, CORS and body limit.
- **Timeout and graceful drain** on the server, **Health Check** per required dependency.
- **KISS** for the router: `net/http` patterns (method and wildcards). Use `chi` only if the project already does or needs route groups.

**Usually wrong here:** an interface per struct on the producer side (no second implementation); a framework container for dependencies; Repository layers for a stateless or single-query service.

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

`standalone` (default) or `monorepo` (`services/<name>` with its own `go.mod`). `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: module path, transport, database need, `AUTH_*` values, `engineering-manifest.json`.
- **Produces**: static binary on port 8080 (gRPC 50051) with `/api/v1/*`, `/health/live`, `/health/ready`, `-healthcheck` flag, tests.
- **Next Recommended Skills**: `go-quality-testing`, `postgresql-migrations-orm`, `deployable-service-contract`, `opentelemetry-jaeger-tracing`.

## Prerequisites & Latest-Version Check

Needs Go 1.25+ (`sync.WaitGroup.Go`); tested with 1.26. Check go.dev/dl; only the two newest minor releases get security fixes. Check pkg.go.dev before adding a module.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Module path, topology, port if 8080 is taken?
2. HTTP, gRPC or both?
3. PostgreSQL or stateless?
4. Issuer, audience, JWKS URL?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/) into the project, verifier.go and its test (`assets/go/` of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md)) into `internal/auth/`, then:
   ```bash
   go mod init <module-path>
   grep -rl '<module-path>' cmd internal | xargs perl -pi -e 's#<module-path>#the/real/path#g'
   go mod tidy && gofmt -w cmd internal && go vet ./... && go test -race -count=1 ./...
   ```
2. Add routes with `api.Handle("GET /api/v1/...", func(w, r, principal) error {...})`. Return `*httpserver.Error` for what the client may see; anything else becomes a logged 500.
3. PostgreSQL:
   - `pgx/v5` pool (`pgxpool`) with `MaxConns` and `MaxConnLifetime`; register `pool.Ping` in `checks`; close after `Shutdown`.
   - `sqlc` for queries, with `sql_package: "pgx/v5"`. Generated code is committed; CI runs `sqlc diff`.
   - **`goose`** for migrations (plain SQL files, `-- +goose NO TRANSACTION` for concurrent indexes). One tool only; keep `golang-migrate` if the project already has it. Run migrations as their own step with `DATABASE_DIRECT_URL`, never at startup. Safety rules: `database-migration-safety`.
4. gRPC, if needed: separate listener on 50051, `grpc.health.v1` health service, an interceptor that calls the same `auth.Verifier`, `GracefulStop` with a time limit followed by `Stop`.
5. Logs: `internal/logging` writes the contract line with `log/slog`, `requestId` inside a request. It redacts nothing, so log named fields.
6. Tracing: `opentelemetry-jaeger-tracing`; `OTEL_EXPORTER_OTLP_ENDPOINT` is a base URL without `/v1/traces`. Wrap `api.Handler()` with `otelhttp.NewHandler`.
7. Image: `deployable-service-contract`. Build with `CGO_ENABLED=0 go build -trimpath`, distroless static nonroot base pinned by digest, `HOST=0.0.0.0`, and `HEALTHCHECK CMD ["/server", "-healthcheck"]`, since there is no shell or `curl`.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   head -5 go.mod; go vet ./... && go test -race -count=1 ./...
   rg -n "http\.ListenAndServe|ReadHeaderTimeout|RealIP|X-Forwarded-For|log\.(Print|Fatal)|JWT_SECRET|ParseUnverified|http\.DefaultClient" -g '*.go'
   ls -d migrations db/migrations internal/db/migrations 2>/dev/null
   ```
2. Report: servers without timeouts, no drain on SIGTERM, trusted forwarding headers, missing probes.
3. `middleware.RealIP` (chi) overwrites `RemoteAddr` with a client-supplied header. Remove it unless every path to the service goes through a proxy that sets the header itself; then accept it only from that proxy's address.
4. Add in this order, tests between: server timeouts and drain, health, errors, auth.
5. **Stop for a yes** before: changing the error body, renaming routes, any migration run outside local or test. Keep the migration tool; if a requirement forces another, state the reason and make it its own change.

Day to day: a new route needs a 401 test, a bad-body test and a happy path. A handler longer than 30 seconds extends its deadline with `http.ResponseController`.

## Owned Files & Environment Contract

`cmd/server/main.go`, `internal/{auth,config,httpserver,logging}/*`, `sqlc.yaml`, `migrations/` when PostgreSQL is used. `.env.example` block:
```dotenv
# >>> go-service-bootstrap
APP_ENV=local
PORT=8080
HOST=127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:3000
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
LOG_LEVEL=info
OTEL_SERVICE_NAME=go-service
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
# <<< go-service-bootstrap
```

## Verification & Smoke Tests

```bash
( set -euo pipefail                                     # the block stops at the first failing line
go mod tidy -diff; go vet ./...; go test -race -count=1 ./...; go build -trimpath -o ./bin/server ./cmd/server
./bin/server & pid=$!   # with the variables above set
trap 'kill $pid 2>/dev/null || :' EXIT
for _ in $(seq 1 50); do curl -fsS -o /dev/null localhost:8080/health/live 2>/dev/null && break; sleep 0.2; done
curl -fsS localhost:8080/health/live; ./bin/server -healthcheck
test "$(curl -s -o /dev/null -w '%{http_code}' localhost:8080/api/v1/me)" = 401
curl -s localhost:8080/nope | jq -e '.error | .code and .message and .requestId'
kill -TERM $pid; wait $pid
code=0; PORT=1 ./bin/server -healthcheck || code=$?; test "$code" -eq 1     # the check can fail
); echo "exit $?"
```

## Common Failure Modes & Rollback

- **`no Go files` or import errors after copying**: the `<module-path>` placeholder is still there.
- **Streams cut after 30 seconds**: `WriteTimeout`; extend it per request.
- **Pool exhaustion**: pass the request context to every query and bound the pool.
- **Rollback**: restore the owned paths from the restore point, then `go mod tidy`. Applied migrations are not undone by this.
