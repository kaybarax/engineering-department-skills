---
name: python-fastapi-pydantic-bootstrap
description: >-
  Bootstrap or harden a production async Python FastAPI + Pydantic v2 REST API
  with uv, Ruff, mypy, SQLAlchemy 2.0 async or Beanie ODM, OpenAPI,
  OpenTelemetry, multi-stage Dockerfile, and /health/ready probes.
---

# Python FastAPI + Pydantic v2 Bootstrap

## Purpose & When to Use

Use this skill when creating a new async Python API service (ML/AI inference gateway, data service, or domain microservice) or hardening an existing FastAPI codebase with modern Python tooling (`uv`, Ruff, mypy), Pydantic v2 strict models, async persistence, OpenTelemetry, and container readiness probes.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Layered / Modular Monolith** (`api/routers` -> `services` -> `repositories` -> `models`) or **Hexagonal (Ports & Adapters)** when wrapping ML models, external APIs, or swappable storage backends.
- **Recommended Design Patterns**:
  - **Dependency Injection**: FastAPI `Depends()` with typed `Annotated[...]` providers for DB sessions, current user, and settings.
  - **Repository & Unit of Work**: Encapsulate async SQLAlchemy sessions or Beanie document queries so services stay storage-agnostic and unit-testable.
  - **DTO / Boundary Validation**: Distinct Pydantic v2 `Request`, `Response`, and `Settings` (`pydantic-settings`) models; never expose ORM models directly.
  - **Lifespan Context Manager**: Manage DB pools, HTTP clients, and OTEL exporters cleanly via FastAPI `lifespan`.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Independent Python repo (`pyproject.toml`, `uv.lock`, `Dockerfile`, `.env.example`, `/health/ready`).
  - **`monorepo` (Optional)**: Placed under `services/<service-name>` or `apps/<service-name>` with its own `pyproject.toml` and virtual environment.
- **Execution Mode**:
  - **`greenfield`**: Initialize with `uv`, scaffold `app/` package, async DB layer, Pydantic v2 settings, OTEL, pytest suite, and multi-stage Dockerfile.
  - **`brownfield`**: Inspect `pyproject.toml`/`requirements.txt`, FastAPI entrypoint, Pydantic version (v1 vs v2), and test runner read-only. Report conflicts (e.g., legacy `pip` setup, sync DB blocking event loop, Pydantic v1 validators) before applying incremental upgrades.

## Handoff Contract

- **Consumes**: Service name, port (default `8000`), persistence (`sqlalchemy` + Postgres or `beanie` + MongoDB), Python version (3.12+), and optional `engineering-manifest.json`.
- **Produces**: Runnable FastAPI service exposing `/api/v1/*`, `/openapi.json`, `/docs`, `/health` & `/health/ready`, `pyproject.toml` + `uv.lock`, `Dockerfile`, `.env.example`, and `pytest` suite.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `openapi-asyncapi-contracts`, `docker-compose-local-infra`, `opentelemetry-jaeger-setup`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (PyPI / official docs) for:
- `uv` CLI (`uv --version`) and Python LTS (3.12 or 3.13)
- `fastapi`, `uvicorn[standard]`, `pydantic` (v2), `pydantic-settings`
- Persistence: `sqlalchemy[asyncio]` + `asyncpg` + `alembic` OR `beanie` + `motor`
- Quality & testing: `ruff`, `mypy`, `pytest`, `pytest-asyncio`, `httpx`
- Observability: `opentelemetry-sdk`, `opentelemetry-instrumentation-fastapi`, `opentelemetry-exporter-otlp`, `structlog`

## Inputs to Confirm

1. Topology: `standalone` (default) or `monorepo` (`services/<name>`)?
2. Database: PostgreSQL (`SQLAlchemy 2.0 async` + `alembic`) or MongoDB (`Beanie`)?
3. Auth: JWT verification (`PyJWT` / JWKS) or delegated to API Gateway?
4. Port & API prefix (defaults: `8000`, `/api/v1`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Initialize project with `uv`**:
   ```bash
   uv init --app <service-name>
   uv add fastapi "uvicorn[standard]" pydantic pydantic-settings structlog
   uv add --dev ruff mypy pytest pytest-asyncio httpx
   ```
   Add chosen DB driver (`sqlalchemy[asyncio] asyncpg alembic` or `beanie motor`) and OpenTelemetry packages.
2. **Configure `pyproject.toml`**:
   - Configure `[tool.ruff]` (line-length, lint rules `E,F,I,B,UP,ASYNC`, format) and `[tool.mypy]` (`strict = true`, `plugins = ["pydantic.mypy"]`).
   - Configure `[tool.pytest.ini_options]` with `asyncio_mode = "auto"`.
3. **Scaffold application layout (`src/<pkg>/`)**:
   - `core/config.py`: `BaseSettings` with `SettingsConfigDict(env_file=".env", extra="ignore")`.
   - `core/logging.py` & `core/telemetry.py`: `structlog` JSON logging + OTEL `TracerProvider` and `FastAPIInstrumentor`.
   - `core/errors.py`: Global exception handlers returning consistent `{ "error": { "code", "message", "request_id" } }`.
   - `db/session.py`: Async engine / session factory (or Beanie `init_beanie`) with `ping()` health check.
   - `api/routes/health.py`: `GET /health` (liveness) and `GET /health/ready` (DB readiness).
   - `api/routes/<domain>.py`, `schemas/<domain>.py`, `services/<domain>.py`, `repositories/<domain>.py`.
   - `main.py`: `create_app()` factory using `@asynccontextmanager async def lifespan(app: FastAPI)` for startup/shutdown.
4. **Add multi-stage `Dockerfile`**:
   - Builder stage using `ghcr.io/astral-sh/uv:<latest>-python3.12-bookworm-slim` running `uv sync --frozen --no-dev --no-editable`.
   - Runtime stage copies `.venv` and `src/` to a slim non-root image, exposes `8000`, adds `HEALTHCHECK` against `/health/ready`, and runs `uvicorn <pkg>.main:app --host 0.0.0.0 --port 8000 --proxy-headers`.

### Brownfield Path

1. **Read-only audit**: Check `pyproject.toml`/`requirements.txt`, FastAPI app creation, sync vs async DB drivers, Pydantic version, and existing tests.
2. **Conflict report**: Flag blocking I/O in `async def` routes, missing `/health/ready`, unpinned deps, or Pydantic v1 patterns.
3. **Incremental integration**:
   - Adopt `uv` or respect existing Poetry/pip workflow if migration is declined.
   - Add `lifespan`, `/health/ready`, `structlog`, and OTEL instrumentation without breaking existing routes.
   - Introduce `ruff` and `mypy` scoped to new/touched files first if the legacy repo has broad lint debt.

## Owned Files & Environment Contract

- **Owned Files**: `pyproject.toml`, `uv.lock`, `src/<pkg>/main.py`, `src/<pkg>/core/*`, `src/<pkg>/db/*`, `src/<pkg>/api/*`, `src/<pkg>/schemas/*`, `src/<pkg>/services/*`, `tests/*`, `Dockerfile`, `.env.example`.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  APP_ENV=development
  PORT=8000
  CORS_ORIGINS=["http://localhost:3000"]
  DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/app
  JWT_SECRET=change-me-in-production
  OTEL_SERVICE_NAME=fastapi-service
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces
  ```

## Verification & Smoke Tests

```bash
uv sync
uv run ruff check .
uv run mypy src
uv run pytest -q
# Start server and verify probes + OpenAPI
curl -fsS http://localhost:8000/health
curl -fsS http://localhost:8000/health/ready
curl -fsS http://localhost:8000/openapi.json | head -c 200
docker build -t fastapi-service:local .
```

## Common Failure Modes & Rollback

- **Blocking the asyncio event loop**: Never call synchronous DB drivers (`psycopg2`, `pymongo`) or `requests` inside `async def` routes; use `asyncpg`/`motor`/`httpx.AsyncClient` or `def` endpoints.
- **Pydantic v2 migration errors**: Use `model_validate()`, `model_dump()`, and `ConfigDict(from_attributes=True)` instead of deprecated v1 `from_orm`/`dict`.
- **Missing container healthcheck curl**: Slim Python images omit `curl`; use Python one-liner (`python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health/ready')"`) in `HEALTHCHECK`.
- **Rollback**: Revert added modules and `Dockerfile` via git; `uv.lock` changes can be rolled back cleanly without affecting database state.
