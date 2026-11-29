---
name: nestjs-api-bootstrap
description: >-
  Bootstrap or harden a production-ready NestJS REST API with MongoDB/Mongoose
  or PostgreSQL, Redis caching, JWT auth, Swagger/OpenAPI, OpenTelemetry
  tracing, multi-stage Dockerfile, and /health/ready probes.
---

# NestJS API Bootstrap

## Purpose & When to Use

Use this skill when creating a new NestJS backend service or standardizing an existing NestJS API with production defaults: strict DTO validation, modular domain layout, JWT authentication, database + Redis integration, OpenAPI documentation, OpenTelemetry instrumentation, and container-ready health probes.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Modular Monolith** (feature modules such as `auth`, `user`, `health`, `<domain>` owning their controllers, services, DTOs, and persistence schemas) or **Hexagonal (Ports & Adapters)** when external integrations (payments, RPCs, third-party APIs) require strict isolation.
- **Recommended Design Patterns**:
  - **Dependency Injection / Composition Root**: NestJS IoC container injecting repositories, cache providers, and config into services.
  - **Repository / Data Mapper**: Isolate Mongoose/TypeORM/Prisma queries behind injectable data-access classes.
  - **Decorator & Chain of Responsibility**: Global `ValidationPipe`, `Helmet`, Guards (`JwtAuthGuard`), Interceptors, and Exception Filters.
  - **Cache-Aside**: Redis cache layer with graceful degradation or TTL invalidation on writes.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Independent repository (`package.json`, `tsconfig.json`, `Dockerfile`, `.env.example`, `/health/ready`) deployable to any container host or VPS.
  - **`monorepo` (Optional)**: Placed under `apps/<service-name>` when a workspace (`pnpm-workspace.yaml` / `turbo.json`) is detected or requested; consumes shared packages cleanly via workspace protocol.
- **Execution Mode**:
  - **`greenfield`**: Scaffold full module tree, security middleware, Swagger, OTEL, and container files from scratch.
  - **`brownfield`**: Run a read-only audit of `src/main.ts`, `src/app.module.ts`, `package.json`, and existing tests. Report missing pieces (e.g., global validation, `/health/ready`, Swagger, OTEL, Dockerfile) and apply changes additively without breaking existing routes or ORM conventions.

## Handoff Contract

- **Consumes**: Service name, port (default `3001`), database choice (`mongodb` or `postgres`), Redis availability, and optional `engineering-manifest.json` contract.
- **Produces**: Runnable NestJS API exposing `/api/v1/*`, `/api/docs` (Swagger/OpenAPI JSON at `/api/docs-json`), `/health` & `/health/ready`, `Dockerfile`, `.env.example`, and unit/e2e test scripts.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `openapi-asyncapi-contracts`, `docker-compose-local-infra`, `opentelemetry-jaeger-setup`.

## Prerequisites & Latest-Version Check

Before scaffolding or installing packages, **verify the latest stable versions on the web** (official NestJS docs / npm registry) for:
- `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express` (or Fastify), `@nestjs/cli`
- `@nestjs/config`, `@nestjs/swagger`, `@nestjs/jwt`, `@nestjs/passport`, `@nestjs/terminus`
- Database driver (`@nestjs/mongoose` + `mongoose`, or `@nestjs/typeorm`/`prisma` + `pg`)
- `ioredis` (or `@nestjs/cache-manager`), `helmet`, `class-validator`, `class-transformer`
- `@opentelemetry/sdk-node`, `@opentelemetry/auto-instrumentations-node`, `@opentelemetry/exporter-trace-otlp-http`

Ensure Node.js LTS (20+ or 22+) and the project package manager (`pnpm` preferred, or existing lockfile manager) are installed.

## Inputs to Confirm

1. Topology: `standalone` (default) or `monorepo` (`apps/<name>`)?
2. Primary database: MongoDB (`@nestjs/mongoose`) or PostgreSQL (`Prisma` / `TypeORM`)?
3. Auth strategy: JWT Bearer (access + refresh tokens) or delegated auth behind an API Gateway?
4. API prefix and port (defaults: `/api/v1`, `3001`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Initialize project**:
   - Standalone: `npx @nestjs/cli@latest new <service-name> --package-manager pnpm --strict` (or initialize cleanly in current dir).
   - Monorepo: create `apps/<service-name>` and wire `tsconfig.json` + scripts.
2. **Configure `src/main.ts` bootstrap pipeline**:
   - Initialize OpenTelemetry SDK **before** importing `AppModule` (`import './telemetry/otel';`).
   - Enable `app.enableShutdownHooks()` for graceful SIGTERM/SIGINT handling.
   - Apply `helmet()`, strict `app.enableCors({ origin, credentials: true })`, and global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
   - Set global prefix `api/v1` (excluding `health` and `health/ready` so orchestrators can probe root paths).
   - Mount `SwaggerModule` at `/api/docs` with `DocumentBuilder().addBearerAuth()` (guarded or toggleable via `SWAGGER_ENABLED`).
3. **Wire core infrastructure modules**:
   - `src/config/`: Typed `@nestjs/config` validation schema (Joi or Zod) failing fast on missing required env vars.
   - `src/database/`: Async connection factory (`MongooseModule.forRootAsync` or Postgres module) reading `DATABASE_URL` / `MONGODB_URI`.
   - `src/cache/`: Injectable Redis service (`ioredis`) with connection retry strategy and `ping()` health check.
   - `src/health/`: `@nestjs/terminus` controller exposing `GET /health` (liveness) and `GET /health/ready` (checks DB + Redis).
   - `src/auth/`: JWT strategy, `JwtAuthGuard`, password hashing (`argon2` or `bcryptjs`), and `@CurrentUser()` param decorator.
   - `src/telemetry/`: OTEL NodeSDK setup reading `OTEL_SERVICE_NAME` and `OTEL_EXPORTER_OTLP_ENDPOINT`.
4. **Scaffold domain module**: Create one vertical slice (`src/<domain>/`) with controller, service, repository/schema, DTOs, and unit spec.
5. **Add multi-stage `Dockerfile` & `.dockerignore`**:
   - Builder stage installs deps and runs `pnpm build`.
   - Runtime stage uses `node:<lts>-alpine` (non-root `node` user), copies `dist/` + production `node_modules`, sets `HEALTHCHECK` against `/health/ready`, and runs `node dist/main.js`.

### Brownfield Path

1. **Read-only audit**: Inspect `package.json`, `src/main.ts`, `src/app.module.ts`, existing guards/pipes, DB config, and test suite.
2. **Conflict report**: Present gaps (e.g., missing `forbidNonWhitelisted`, missing `/health/ready`, unvalidated env vars, missing OTEL/Dockerfile) and confirm before editing.
3. **Incremental hardening**:
   - Add `/health` and `/health/ready` module without altering existing domain routes.
   - Add Swagger/OpenAPI decorators and global exception filter additively.
   - Introduce `ValidationPipe` carefully (verify existing payloads won't break before enabling `forbidNonWhitelisted: true`).
   - Add OTEL bootstrap and multi-stage `Dockerfile`, then run existing tests to confirm zero regressions.

## Owned Files & Environment Contract

- **Owned Files**: `src/main.ts`, `src/app.module.ts`, `src/config/*`, `src/database/*`, `src/cache/*`, `src/health/*`, `src/auth/*`, `src/telemetry/*`, `Dockerfile`, `.dockerignore`, `.env.example`.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  NODE_ENV=development
  PORT=3001
  CORS_ORIGIN=http://localhost:3000
  DATABASE_URL=mongodb://localhost:27017/app
  REDIS_URL=redis://localhost:6379
  JWT_SECRET=change-me-in-production
  JWT_EXPIRES_IN=15m
  OTEL_SERVICE_NAME=nestjs-api
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces
  ```

## Verification & Smoke Tests

```bash
pnpm install
pnpm typecheck && pnpm lint
pnpm test
pnpm build
# Start service and verify probes + OpenAPI
curl -fsS http://localhost:3001/health
curl -fsS http://localhost:3001/health/ready
curl -fsS http://localhost:3001/api/docs-json | head -c 200
docker build -t nestjs-api:local .
```

## Common Failure Modes & Rollback

- **OTEL misses Express/HTTP spans**: Ensure `telemetry/otel.ts` is imported as line 1 of `src/main.ts` before NestJS loads.
- **Health probes return 404**: Confirm `app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] })`.
- **Container hangs on shutdown**: Verify `app.enableShutdownHooks()` is enabled and DB/Redis clients close on `onModuleDestroy`.
- **Rollback**: Revert added modules/Dockerfile via `git checkout -- <files>` and remove newly added packages from `package.json`; no destructive DB migrations are executed by this skill.
