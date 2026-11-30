---
name: python-fastapi-pydantic-bootstrap
description: "Use when creating or hardening a Python FastAPI service: Pydantic settings, token check, error shape, health probes, uv project, async database, graceful shutdown."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Python FastAPI + Pydantic Bootstrap

## Purpose & When to Use

Creates or hardens an async FastAPI service from tested files. Test and lint setup on its own: `python-quality-testing`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Layered** (default: `routes` -> `services` -> `repositories`); **hexagonal** when wrapping models or external APIs.
- **Factory function** (application factory): `create_app(settings, verifier, checks)`; tests pass fakes, nothing is patched.
- **Dependency Injection** with `Annotated[..., Depends()]`.
- **Data Transfer Object, parse at the boundary**: separate request, response and persistence models.
- **Chain of Responsibility** for request context, errors and CORS middleware.

**Usually wrong here:** blocking clients or CPU work in `async def` (stalls every request; use a worker); one model for API and table; a global Singleton session (pass it per request).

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

`standalone` (default) or `monorepo` (`services/<name>` with its own `pyproject.toml`). `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: service name, database choice, `AUTH_*` values, `engineering-manifest.json`.
- **Produces**: API on port 8000 with `/api/v1/*`, `/health/live`, `/health/ready`, optional `/openapi.json`, `uv.lock`, pytest suite.
- **Next Recommended Skills**: `python-quality-testing`, `postgresql-migrations-orm` or `mongodb-migrations-seeding`, `deployable-service-contract`, `opentelemetry-jaeger-tracing`.

## Prerequisites & Latest-Version Check

Tested with Python 3.14, FastAPI 0.165.0, pydantic-settings 2.16.3, uvicorn 0.55.0, uv 0.11. Check PyPI before pinning and python.org for supported versions.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Topology, name, port if 8000 is taken?
2. PostgreSQL (SQLAlchemy async + Alembic), MongoDB (Beanie 2 or the PyMongo async API) or none? Motor is deprecated since 14 May 2025; do not add it.
3. Issuer, audience, JWKS URL?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/) as the project root. This replaces `uv init`: the package is `app/`, configured in `pyproject.toml` (`module-root = ""`). To rename it, change the folder, `module-name`, `project.scripts`, `coverage.source` and the imports together. Set `project.name`.
2. Copy token_verifier.py (`assets/python/token_verifier.py` of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md)) to `app/` and its test (`assets/python/test_token_verifier.py` of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md)) to `tests/`, importing from `app.token_verifier`.
3. `/me` answers with `to_me`. `uv sync`; commit `uv.lock`. Run with `uv run serve`, which reads `PORT` and `HOST`.
4. Database:
   - PostgreSQL: `uv add 'sqlalchemy[asyncio]' asyncpg alembic`. `DATABASE_URL` needs the `postgresql+asyncpg://` scheme here.
   - MongoDB: `uv add beanie` (2.x uses `pymongo.AsyncMongoClient`), with `MONGODB_URI` and `MONGODB_DATABASE`.
   - Open pools in `lifespan`, add one entry per required dependency to `app.state.checks`, close them after `yield`. Migrations run as their own step, never at startup.
5. Build one domain slice, test first. Request models: `ConfigDict(extra="forbid", strict=True)`.
6. Logs: `app/logs.py` writes the contract line for every logger, the server's included, and `requestId` inside a request. It redacts nothing: `log.info("order stored", extra={"fields": {"orderId": 7}})`.
7. Tracing: `opentelemetry-jaeger-tracing`; `OTEL_EXPORTER_OTLP_ENDPOINT` is a base URL without `/v1/traces`.
8. Image: `deployable-service-contract`. Set `HOST=0.0.0.0` in the container. Slim images have no `curl`; health check with `python -c "import os,urllib.request as u; u.urlopen('http://127.0.0.1:'+os.environ['PORT']+'/health/ready', timeout=3)"`.
9. Add the gate from `python-quality-testing`.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   ls pyproject.toml uv.lock poetry.lock requirements*.txt 2>/dev/null; rg -n "FastAPI\(|on_event|lifespan|BaseHTTPMiddleware|JWT_SECRET|algorithms=|verify_signature" -g '*.py'
   rg -n "^(import|from) (requests|psycopg2|pymongo|motor)|time\.sleep|@validator|orm_mode|\.dict\(" -g '*.py'
   uv run pytest -q 2>&1 | tail -3
   ```
2. Report: blocking calls in `async def`, Pydantic v1 patterns, Motor, missing probes, `proxy_headers` with `forwarded_allow_ips="*"`.
3. Keep Poetry or pip if that is what the project uses.
4. Add in this order, tests between: health router, error handlers, request context, settings, auth.
5. **Stop for a yes** before: changing the error body, `extra="forbid"` on live request models, any migration outside local or test. Replacing Motor is a separate change by MongoDB's migration guide, with its reason stated.

Day to day: a new route needs models, a 401 test, a 422 test and a happy path. CPU-bound work goes to a worker (`async-queue-workflow-service`), not into a route.

## Owned Files & Environment Contract

`pyproject.toml`, `uv.lock`, `app/{auth,errors,health,logs,main,middleware,settings,token_verifier}.py`, `tests/test_app.py`, `tests/test_logs.py`, `tests/test_token_verifier.py`. `.env.example` block:
```dotenv
# >>> python-fastapi-pydantic-bootstrap
APP_ENV=local
PORT=8000
HOST=127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:3000
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
OPENAPI_ENABLED=true
LOG_LEVEL=info
OTEL_SERVICE_NAME=fastapi-service
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
# <<< python-fastapi-pydantic-bootstrap
```

## Verification & Smoke Tests

```bash
uv sync --locked && uv run ruff check . && uv run ruff format --check . && uv run mypy app tests && uv run pytest -q
export PORT=<any free port>   # not the default, so this proves PORT is read
uv run serve &                # with the other variables set
curl -fsS localhost:$PORT/health/live && curl -fsS localhost:$PORT/health/ready
test "$(curl -s -o /dev/null -w '%{http_code}' localhost:$PORT/api/v1/me)" = 401
curl -s localhost:$PORT/nope | jq -e '.error | .code and .message and .requestId'
```

## Common Failure Modes & Rollback

- **Latency spikes under load**: a blocking call inside `async def`. Use an async client or a plain `def` route.
- **CORS errors hide a 500**: the CORS middleware must be added last so error responses pass through it.
- **`CORS_ALLOWED_ORIGINS` parse error**: pydantic-settings expects JSON for lists; the asset uses `NoDecode` for the comma format.
- **Client IP is the proxy's**: set uvicorn `proxy_headers` with `forwarded_allow_ips` naming the proxy, never `*`.
- **Rollback**: restore the owned paths from the restore point, then `uv sync --locked`. Migrations are not touched by this skill.
