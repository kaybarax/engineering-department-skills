---
name: openapi-asyncapi-contracts
description: >-
  Establish contract-first OpenAPI 3.1 (REST) and AsyncAPI 3.0 (events)
  specifications with linting (Spectral), breaking-change detection (oasdiff),
  and typed TypeScript/Python/Go client codegen for decoupled microservices.
---

# OpenAPI & AsyncAPI Contracts

## Purpose & When to Use

Use this skill when building decoupled microservices, multi-team APIs, or event-driven pipelines that need a single source of truth for HTTP (OpenAPI 3.1) and async messaging (AsyncAPI 3.0) contracts — complete with automated linting, CI breaking-change gates, and generated type-safe clients/schemas.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Contract-First Microservices & Event-Driven Architecture**. Services depend on versioned, immutable contract artifacts (OpenAPI / AsyncAPI) rather than importing each other's internal code or database schemas.
- **Recommended Design Patterns**:
  - **Published Language (DDD)**: Canonical OpenAPI and AsyncAPI schemas shared across bounded contexts.
  - **Consumer-Driven / Compatibility Gate**: Automated `oasdiff` checks ensuring additive evolution (Expand-and-Contract) and blocking accidental breaking changes in CI.
  - **Code Generation (Anti-Corruption Layer)**: Generate strongly typed DTOs and HTTP clients at build time so transport changes surface as compile-time errors.
  - **Versioned Event Envelope**: Standardize async events (`eventId`, `eventType`, `schemaVersion`, `occurredAt`, `correlationId`, `payload`).

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Dedicated contracts repository (`contracts/` with `openapi/`, `asyncapi/`, `scripts/`, CI workflow, and versioned package/artifact publishing) consumable by independent repos.
  - **`monorepo` (Optional)**: Shared `packages/contracts` directory generating types consumed by `apps/*` and `packages/services`.
- **Execution Mode**:
  - **`greenfield`**: Scaffold OpenAPI 3.1 + AsyncAPI 3.0 specs, Spectral lint rules, `oasdiff` breaking-change script, and typed codegen pipeline.
  - **`brownfield`**: Extract current OpenAPI JSON from running services (NestJS `/api/docs-json`, Elysia `/api/docs/json`, FastAPI `/openapi.json`), freeze it as a baseline spec, and enable `oasdiff` + Spectral incrementally without forcing an immediate rewrite.

## Handoff Contract

- **Consumes**: Service endpoint inventory, event topics/channels (Kafka, RabbitMQ, Redis Streams, SQS/SNS), and target consumer languages (TypeScript, Python, Go).
- **Produces**: Versioned `openapi/*.yaml` & `asyncapi/*.yaml` specs, `.spectral.yaml` ruleset, breaking-change diff script (`oasdiff`), generated typed clients/models, and CI workflow snippet.
- **Next Recommended Skills**: `shared-sdk-services-package`, `elysia-api-gateway-bootstrap`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

Before installing tools, **verify the latest stable versions on the web** (npm / GitHub releases) for:
- OpenAPI linting & bundling: `@stoplight/spectral-cli` or `@redocly/cli`
- Breaking-change diffing: `oasdiff` (Go binary / Homebrew / Docker `tufin/oasdiff`)
- TypeScript OpenAPI codegen: `openapi-typescript` + `openapi-fetch` (or `orval`)
- AsyncAPI CLI & codegen: `@asyncapi/cli` (AsyncAPI 3.0 validation & bundling)
- Optional Go/Python codegen: `oapi-codegen` (Go), `datamodel-code-generator` (Python Pydantic v2)

## Inputs to Confirm

1. Topology: `standalone` contracts repo (default) or `monorepo` (`packages/contracts`)?
2. Contract types needed: OpenAPI (REST), AsyncAPI (events), or both?
3. Consumer languages requiring generated types/clients (TypeScript, Python, Go)?
4. Approach: strict contract-first authoring or extract-baseline-from-existing-API (brownfield)?

## Step-by-Step Procedure

### Greenfield Path

1. **Create contract directory structure**:
   ```text
   contracts/
     openapi/
       gateway.v1.yaml
       components/errors.yaml
     asyncapi/
       events.v1.yaml
       schemas/envelope.yaml
     .spectral.yaml
     scripts/check-breaking.sh
   ```
2. **Author base OpenAPI 3.1 spec (`openapi/gateway.v1.yaml`)**:
   - Define standard `ErrorResponse` (`code`, `message`, `requestId`, `details`), `PaginationMeta`, BearerAuth security scheme, and `/health/ready`.
   - Use explicit `operationId` on every endpoint (required for clean client codegen).
3. **Author base AsyncAPI 3.0 spec (`asyncapi/events.v1.yaml`)**:
   - Define channels, operations (`send`/`receive`), and a shared immutable `EventEnvelope` (`eventId`, `eventType`, `schemaVersion`, `occurredAt`, `correlationId`, `source`, `payload`).
4. **Configure linting & breaking-change checks**:
   - `.spectral.yaml`: Extend `spectral:oas` and `spectral:asyncapi`; enforce `operationId`, `description`, error responses, and kebab/camelCase conventions.
   - `scripts/check-breaking.sh`: Run `oasdiff breaking <base-spec> <head-spec> --fail-on ERR` against the `main` branch baseline in CI.
5. **Wire typed client codegen**:
   - TypeScript: `npx openapi-typescript openapi/gateway.v1.yaml -o generated/ts/api.d.ts` (pairs cleanly with `openapi-fetch`).
   - Python: `datamodel-code-generator --input openapi/gateway.v1.yaml --output-model-type pydantic_v2.BaseModel --output generated/py/models.py`.
   - Go: `oapi-codegen -config oapi-codegen.yaml openapi/gateway.v1.yaml`.

### Brownfield Path

1. **Read-only audit**: Locate existing Swagger/OpenAPI endpoints or event payload interfaces across services.
2. **Freeze baseline**: Export current specs into `contracts/openapi/<service>.baseline.yaml` and run Spectral in warn-only mode first to list existing debt without blocking devs.
3. **Gate new changes**: Enable `oasdiff breaking` in CI against the baseline so **no new breaking changes** ship while legacy warnings are cleaned up gradually.

## Owned Files & Environment Contract

- **Owned Files**: `openapi/*.yaml`, `asyncapi/*.yaml`, `.spectral.yaml`, `scripts/check-breaking.sh`, `scripts/generate-clients.sh`, `generated/*` (or build-time output).
- **Environment Contract**: No runtime secrets required; CI uses `BASE_REF` (default `origin/main`) to compare OpenAPI revisions.

## Verification & Smoke Tests

```bash
# Lint OpenAPI & AsyncAPI specs
npx @stoplight/spectral-cli lint openapi/*.yaml asyncapi/*.yaml
npx @asyncapi/cli validate asyncapi/*.yaml
# Verify breaking-change diffing works (0 breaking changes against self)
oasdiff breaking openapi/gateway.v1.yaml openapi/gateway.v1.yaml --fail-on ERR
# Generate TypeScript types and verify they compile
npx openapi-typescript openapi/gateway.v1.yaml -o generated/ts/api.d.ts
npx tsc --noEmit generated/ts/api.d.ts
```

## Common Failure Modes & Rollback

- **Drift between runtime API and OpenAPI spec**: In code-first services, add a CI test asserting the emitted `/api/docs-json` matches the committed contract; in contract-first services, validate requests/responses against the spec in integration tests.
- **Accidental breaking change (removing a field or tightening a type)**: Follow Expand-and-Contract — add the new field/versioned endpoint first, deprecate the old one (`deprecated: true`), wait for consumers to migrate, then remove in a new major version.
- **Missing `operationId` produces ugly generated method names**: Enforce `operation-operationId` as an error in `.spectral.yaml`.
- **Rollback**: Revert spec/script commits via git; generated artifacts are deterministic and safe to regenerate.
