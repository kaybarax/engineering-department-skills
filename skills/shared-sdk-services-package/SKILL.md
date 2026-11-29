---
name: shared-sdk-services-package
description: >-
  Create or standardize a reusable TypeScript SDK and services package with
  typed REST/GraphQL API clients, auth/retry interceptors, normalized error
  handling, and an optional multi-network blockchain service factory.
---

# Shared SDK & Services Package

## Purpose & When to Use

Use this skill when web, mobile, and backend consumers need a single, strongly typed client SDK for REST/GraphQL APIs (and optionally a unified multi-network Web3/blockchain service layer) — published either as an independent npm package for decoupled repos or as a workspace package (`packages/services`) in a monorepo.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Hexagonal (Ports & Adapters)** for client transports and external network adapters, keeping domain DTOs and interfaces decoupled from HTTP/RPC libraries and browser/Node globals.
- **Recommended Design Patterns**:
  - **Factory Method / Abstract Factory**: `BlockchainServiceFactory.create(network, config)` (or `createApiClient(config)`) returning network- or environment-specific implementations behind a common interface.
  - **Adapter & Template Method**: Shared `BaseHttpClient` / `BaseBlockchainService` encapsulating auth headers, timeouts, retries, and error normalization while concrete classes implement endpoint/chain specifics.
  - **Facade**: Clean domain service clients (`AuthClient`, `ItemClient`, `TransactionMonitor`) hiding raw HTTP/GraphQL/RPC plumbing from UI components.
  - **Dependency Injection (Runtime-Agnostic)**: Accept `baseUrl`, `getAccessToken()`, and `fetch` implementation via config so the package works identically in Next.js, React Native, Bun, and Node.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Publishable TypeScript package (`package.json` with `exports`, `tsup`/`tsc` dual ESM+CJS+`.d.ts` build, unit tests, semver release scripts) installable from npm/GitHub Packages by any independent service or frontend repo.
  - **`monorepo` (Optional)**: Workspace package under `packages/services` (or `packages/sdk`) consumed via `workspace:*`.
- **Execution Mode**:
  - **`greenfield`**: Scaffold package build (`tsup`), HTTP/GraphQL client core, domain clients, optional multi-network blockchain factory, explicit barrel exports, and tests.
  - **`brownfield`**: Inspect existing `packages/services` or scattered `fetch`/`axios` calls read-only. Report duplicated request logic, hardcoded `process.env` reads that break React Native/browser bundles, or barrel export conflicts before refactoring incrementally.

## Handoff Contract

- **Consumes**: OpenAPI/GraphQL schema or generated types (from `openapi-asyncapi-contracts`), API Gateway base URL contract, and optional target blockchain networks (EVM, Solana, Substrate/Polkadot).
- **Produces**: Runtime-agnostic TypeScript SDK package with typed REST/GraphQL clients, normalized `ApiError` / `BlockchainError` types, optional `BlockchainServiceFactory` + `NETWORK_CONFIGS`, dual ESM/CJS build, and unit tests.
- **Next Recommended Skills**: `openapi-asyncapi-contracts`, `nextjs-web-bootstrap`, `react-native-expo-bootstrap`, `angular-web-bootstrap`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web** (npm registry) for:
- Build & test: `tsup`, `typescript`, `vitest`
- HTTP / GraphQL client: native `fetch` (preferred zero-dep) or `ky`/`axios`, `openapi-fetch` (if using OpenAPI codegen), `graphql-request` (optional for GraphQL)
- Optional Web3 adapters (install only what is needed, as optional peer deps): `viem` (or `ethers`), `@solana/kit` (or `@solana/web3.js`), `@polkadot/api`

## Inputs to Confirm

1. Topology: `standalone` publishable npm package (default) or `monorepo` (`packages/services`)?
2. Client transports needed: REST (`fetch`/`openapi-fetch`), GraphQL, and/or multi-network Blockchain Factory?
3. Target runtimes: Browser + Node/Bun + React Native (requires avoiding Node-only builtins)?
4. Package scope/name (e.g., `@acme/sdk` or `@acme/services`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Initialize package & build config**:
   - Configure `package.json` with `"type": "module"`, `"exports"` map (`.`, `./api`, `./blockchain`), `"sideEffects": false`, and `tsup` generating ESM (`.mjs`), CJS (`.cjs`), and `.d.ts` declarations.
2. **Build runtime-agnostic HTTP/GraphQL core (`src/api/`)**:
   - `http-client.ts`: Accepts `{ baseUrl, getToken, onUnauthorized, timeoutMs, fetchImpl }`. Injects `Authorization: Bearer <token>` and `x-request-id`, aborts on timeout, and retries idempotent `GET` requests with backoff.
   - `errors.ts`: Typed `SdkError` (`status`, `code`, `message`, `requestId`, `details`) parsing standard gateway/backend error envelopes.
   - Domain clients (`src/api/<domain>.client.ts`): Typed methods consuming generated OpenAPI/GraphQL types.
3. **Optional multi-network Blockchain Factory (`src/blockchain/`)**:
   - `types.ts`: Common `BlockchainService` interface, `BlockchainNetwork` enum, `TransactionStatus`, `BlockchainError`.
   - `networkConfig.ts`: Declarative `NETWORK_CONFIGS` map (chain ID, RPC URLs injected via config/env helper, explorer URLs, testnet flags).
   - `BaseBlockchainService.ts`: Shared retry/error-mapping/receipt-polling logic.
   - Concrete adapters (`EvmBlockchainService`, `SolanaBlockchainService`, etc.) + `BlockchainServiceFactory.create(network, config)` with instance caching/overrides.
   - `TransactionMonitor.ts`: Polling/subscription helper for transaction finality.
4. **Curate explicit root exports (`src/index.ts`)**:
   - Use explicit named exports (avoid blind `export *` across modules with overlapping names) and `export type` for type-only symbols so tree-shaking works cleanly.
5. **Write unit tests**: Mock `fetch` / RPC providers with `vitest` to verify auth header injection, 401 refresh hook, timeout handling, error normalization, and factory network resolution.

### Brownfield Path

1. **Read-only audit**: Inspect existing API client files, env var usage (`process.env` vs `NEXT_PUBLIC_*` vs `EXPO_PUBLIC_*`), and consumers.
2. **Conflict report**: Flag runtime-unsafe globals (e.g., `window` or `process.env` hardcoded inside shared code) and conflicting barrel exports.
3. **Incremental extraction**:
   - Introduce `createApiClient(config)` alongside legacy singletons so callers can migrate incrementally without breaking builds.
   - Run consumer typechecks (`pnpm typecheck`) after each extraction.

## Owned Files & Environment Contract

- **Owned Files**: `package.json`, `tsconfig.json`, `tsup.config.ts`, `src/index.ts`, `src/api/*`, `src/blockchain/*` (optional), `src/utils/*`, `tests/*`.
- **Runtime Config Contract** (passed by host app; SDK never hardcodes secrets):
  - `baseUrl` (e.g., `API_GATEWAY_URL`)
  - `getAccessToken: () => Promise<string | null>`
  - Optional per-network `rpcUrls` map for blockchain adapters.

## Verification & Smoke Tests

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
# Verify declaration files and ESM/CJS exports exist
ls -la dist/
```

## Common Failure Modes & Rollback

- **React Native / Edge runtime crash on `process.env` or Node builtins**: Never import `fs`/`crypto`/`http` in shared SDK core; inject config and `fetch` via factory options.
- **Circular imports or barrel name collisions**: Keep `src/api/*` and `src/blockchain/*` isolated and re-export explicitly in `src/index.ts`.
- **Bloated frontend bundles**: Mark heavy chain SDKs (`@polkadot/api`, `@solana/*`) as optional peer dependencies and expose subpath exports (`@acme/sdk/api`, `@acme/sdk/blockchain`).
- **Rollback**: Revert package changes via git or pin consumers back to the previous semver version.
