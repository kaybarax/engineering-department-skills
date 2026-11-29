---
name: gateway-graphql-mobile-bff
description: >-
  Add a GraphQL /graphql Backend-for-Frontend (BFF) layer on an API Gateway for
  mobile and web clients with typed SDL schema, resolvers, DataLoader N+1
  batching, depth/complexity limits, and persisted queries.
---

# Gateway GraphQL Mobile BFF

## Purpose & When to Use

Use this skill when mobile clients (React Native, Flutter, iOS/Android) or rich web dashboards suffer from over-fetching, chatty multi-roundtrip REST calls, or slow cellular networks, and need a unified `/graphql` BFF endpoint mounted on the API Gateway (or as a standalone GraphQL BFF service) that aggregates downstream REST/gRPC services efficiently.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Backend for Frontend (BFF) / API Gateway Composition**. The GraphQL layer translates mobile-tailored queries into batched downstream API calls; it does **not** connect directly to domain databases.
- **Recommended Design Patterns**:
  - **Facade & Aggregator**: Compose multiple downstream endpoints (e.g., user profile + recent items + badges) into a single mobile screen query.
  - **Batching & Request-Scoped Memoization (DataLoader)**: Eliminate N+1 upstream HTTP calls per request by batching keys with per-request `DataLoader` instances.
  - **Persisted Queries / Allowlist (Security Proxy)**: Reduce mobile upload bandwidth and block arbitrary expensive ad-hoc queries in production.
  - **Adapter**: Thin typed upstream data-source adapters forwarding `Authorization`, `x-request-id`, and `traceparent` headers.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Standalone Bun/Node GraphQL BFF service (`Dockerfile`, `.env.example`, `/graphql`, `/health/ready`) pointing at downstream REST/gRPC URLs.
  - **`monorepo` / Mounted on Gateway (Optional)**: Mounted as a plugin/route (`/graphql`) inside `apps/api-gateway` (e.g., `elysia-api-gateway-bootstrap`) sharing auth, rate limiting, and request ID middleware.
- **Execution Mode**:
  - **`greenfield`**: Scaffold GraphQL server (`graphql-yoga`), SDL schema, resolvers, request-scoped DataLoaders, persisted query store, depth/complexity guards, and tests.
  - **`brownfield`**: Inspect existing gateway or GraphQL setup read-only. Report N+1 resolver hotspots, missing depth limits, or unauthenticated introspection before applying incremental improvements.

## Handoff Contract

- **Consumes**: Downstream REST/OpenAPI endpoints (or `elysia-api-gateway-bootstrap` plugin host), auth header/JWT contract, and target mobile screen query shapes.
- **Produces**: `/graphql` endpoint with typed schema (`schema.graphql`), request-scoped `DataLoader` registry, persisted-query support, depth/complexity protection, and resolver integration tests.
- **Next Recommended Skills**: `react-native-expo-bootstrap`, `flutter-mobile-bootstrap`, `shared-sdk-services-package`, `openapi-asyncapi-contracts`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web** (npm / The Guild docs) for:
- `graphql`, `graphql-yoga` (works natively with Fetch API / Bun / Elysia / Node)
- `dataloader`
- `@envelop/depth-limit` (or `@escape.tech/graphql-armor-max-depth` + `@escape.tech/graphql-armor-cost-limit`)
- `@graphql-yoga/plugin-persisted-operations` (or `@graphql-yoga/plugin-apq` for Automatic Persisted Queries)
- Optional codegen: `@graphql-codegen/cli`, `@graphql-codegen/typescript`, `@graphql-codegen/typescript-resolvers`

## Inputs to Confirm

1. Host mode: mounted inside existing `api-gateway` (at `/graphql`) or standalone BFF service?
2. Persisted queries mode: strict allowlist (production mobile builds) or Automatic Persisted Queries (APQ)?
3. Introspection/GraphiQL policy: enabled in `development` only, disabled in `production` (default)?
4. Initial domain entities/screens to expose in the GraphQL schema?

## Step-by-Step Procedure

### Greenfield Path

1. **Install dependencies**: `graphql`, `graphql-yoga`, `dataloader`, depth/complexity plugins, and persisted-operations plugin.
2. **Define GraphQL schema (`src/graphql/schema.graphql`)**:
   - Design schema around **client use cases**, not 1:1 DB tables.
   - Use cursor-based Relay pagination (`Connection` / `Edge` / `PageInfo`) for lists.
   - Model typed error unions or standardized GraphQL `extensions.code` (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `UPSTREAM_TIMEOUT`).
3. **Create per-request context & DataLoaders (`src/graphql/context.ts`, `src/graphql/loaders.ts`)**:
   - Extract `Authorization`, `x-request-id`, and `traceparent` from the incoming request.
   - Instantiate **fresh** `DataLoader` instances per request (never share across requests to prevent cross-user cache leaks).
   - Map batch keys to upstream batch endpoints (e.g., `GET /api/v1/items?ids=...`) and preserve input key order in the returned array.
4. **Mount `createYoga` (`src/graphql/server.ts`)**:
   - Register plugins: max query depth (e.g., `maxDepth: 6`), cost/complexity limit, persisted queries (`usePersistedOperations` or `useAPQ`), and disable GraphiQL + introspection when `NODE_ENV === 'production'`.
   - When mounting on Elysia: forward `/graphql` (`GET`, `POST`, `OPTIONS`) to `yoga.fetch(request, serverContext)`.
5. **Add tests**:
   - Verify DataLoader batches N nested lookups into 1 upstream HTTP request.
   - Verify queries exceeding max depth are rejected before execution.
   - Verify persisted query hash resolution and unknown-hash rejection in strict mode.

### Brownfield Path

1. **Read-only audit**: Inspect existing `/graphql` endpoint, resolvers, upstream fetch calls, and error formatting.
2. **Conflict report**: Flag shared/global DataLoaders (cache leak risk), unbatched loops inside field resolvers (N+1), open introspection in prod, or missing depth limits.
3. **Incremental hardening**:
   - Introduce per-request `DataLoader` factory into existing context without breaking resolver signatures.
   - Add depth limits and APQ/persisted operations behind feature flags (`GRAPHQL_PERSISTED_ONLY=false` during mobile rollout, then enable once clients ship hashes).

## Owned Files & Environment Contract

- **Owned Files**: `src/graphql/schema.graphql`, `src/graphql/server.ts`, `src/graphql/context.ts`, `src/graphql/loaders.ts`, `src/graphql/resolvers/*`, `src/graphql/datasources/*`, `src/graphql/persisted-queries.json`.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  GRAPHQL_PATH=/graphql
  GRAPHQL_GRAPHIQL_ENABLED=true
  GRAPHQL_MAX_DEPTH=6
  GRAPHQL_PERSISTED_ONLY=false
  PRIMARY_API_URL=http://localhost:3001
  ```

## Verification & Smoke Tests

```bash
bun test src/graphql
# Smoke test GraphQL query
curl -fsS -X POST http://localhost:4000/graphql \
  -H "Content-Type: application/json" \
  -d '{"query":"{ __typename }"}'
```

## Common Failure Modes & Rollback

- **Cross-user data leak via DataLoader**: Always construct `DataLoader` inside the per-request `context` factory, never at module scope.
- **DataLoader length mismatch error**: Batch functions MUST return an array of the exact same length and order as `keys` (returning `null` or `new Error(...)` for missing items).
- **Mobile clients broken by strict persisted queries**: Roll out persisted query hashes in mobile apps first, monitor unknown-hash metrics, then flip `GRAPHQL_PERSISTED_ONLY=true`.
- **Rollback**: Unmount `/graphql` route or toggle `GRAPHQL_PERSISTED_ONLY=false` via env; REST `/api/v1/*` routes remain completely unaffected.
