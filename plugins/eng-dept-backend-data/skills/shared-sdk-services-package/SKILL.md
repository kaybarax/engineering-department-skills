---
name: shared-sdk-services-package
description: "Use when several apps need one typed TypeScript API client: token refresh, timeouts, safe retries, error type, dual ESM/CJS package that also works in React Native."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Shared SDK & Services Package

## Purpose & When to Use

Creates one client package for web, mobile and backend consumers, optionally with a multi-network blockchain layer. For pure helpers use `shared-utils-package`. With a single consumer, generate types with `openapi-asyncapi-contracts` and skip the package.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Dependency Injection, ports passed by configuration**: `fetch`, token source, refresh and clock come from the host; the package reads no globals and no environment.
- **Facade** per domain over one `HttpClient`; endpoint types are generated, not typed by hand (DRY).
- **Timeout, Retry with backoff and jitter** for `GET` and `HEAD` only, one shared refresh.
- **Factory function with an Adapter** per network, only if blockchain support is really needed.

**Usually wrong here:** the package for one consumer (YAGNI: generate types); a Singleton client (two hosts, two sessions); retrying writes in the client.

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

`standalone` (default, published package) or `monorepo` (`packages/sdk`, `workspace:*`). `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: OpenAPI file or generated types, gateway URL, list of target runtimes.
- **Produces**: package with `createHttpClient`, `ApiError`, domain clients, checked exports map, tests.
- **Next Recommended Skills**: `openapi-asyncapi-contracts`, `release-versioning-publishing`, `nextjs-web-bootstrap`, `react-native-expo-bootstrap`.

## Prerequisites & Latest-Version Check

Tested with tsdown 0.23.7, TypeScript 6.0.2, Vitest 5.1.2, publint 0.3.25, `@arethetypeswrong/cli` 0.18.5; tsdown needs Node 22.18+ or 24.11+. `tsup` states that it is no longer actively maintained and points to tsdown; keep it only in projects that already use it. Check npm before pinning.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Package name and registry, owned by the user?
2. Runtimes: browser, React Native, Node, Bun? Is CommonJS still needed? If not, drop the `require` branch.
3. Browser auth: HttpOnly cookie through the gateway (`credentials: 'include'`, no `getToken`) or tokens (mobile)?
4. Blockchain layer: which networks, or none?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/); set `name`; install; commit the lockfile.
2. Generate endpoint types from the contract: `npx openapi-typescript <spec> -o src/generated/api.d.ts`. Domain clients (`src/<domain>.client.ts`) take an `HttpClient` and use those types.
3. Exports: every path has `types` and `default` under both `import` and `require` ([package.json](assets/package.json)). With `"type": "module"` and tsup, ESM is `.js` and not `.mjs`; tsdown's `fixedExtension` gives `.mjs` and `.cjs`, matching the map. Name exports one by one in `src/index.ts`.
4. Rules built into [http-client.ts](assets/src/http-client.ts): only `GET` and `HEAD` are retried on failure; one shared refresh on 401; one request ID across attempts; timeout covers the body; errors keep `code` and `requestId`.
5. Blockchain layer (optional): `src/blockchain/` with one interface, one adapter per network as an **optional peer dependency** under its own export path, RPC URLs passed in. Read-only and unsigned-transaction building only; signing stays with the user's wallet.
6. Gate: `scripts/verify.d/30-sdk.sh` running `typecheck`, `test`, `build`, `check:package`.
7. **Stop for a yes** before publishing; publishing belongs to `release-versioning-publishing`.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   rg -n "axios|fetch\(|ky\(" -g '*.ts' -g '*.tsx' -l; rg -n "process\.env|window\.|localStorage" packages src -g '*.ts'
   jq '{type,main,module,types,exports,sideEffects}' package.json; npx publint; npx attw --pack .
   ```
2. Report: retried writes, missing timeouts, tokens in `localStorage`, environment reads in shared code, export-map errors.
3. Add `createHttpClient` next to the old client; move one domain at a time; run each consumer's typecheck and tests after each.
4. **Stop for a yes** before removing an export or changing a type that consumers import: that is a major version.

## Owned Files & Environment Contract

`package.json`, `tsdown.config.ts`, `tsconfig.json`, `src/*`, `test/*` of this package. No environment variables: the host passes `API_BASE_URL` in.

## Verification & Smoke Tests

```bash
npm ci && npm run typecheck && npm test && npm run build && npm run check:package
node -e "if (typeof require('<package>').createHttpClient !== 'function') process.exit(1)"
node --input-type=module -e "import { createHttpClient } from '<package>'; if (typeof createHttpClient !== 'function') process.exit(1)"
```
Show once that it can fail: point `import.default` at `./dist/index.js` (`check:package` exits 1); add `import 'node:fs'` to a source file with a used binding (`typecheck` fails). Undo both. Typecheck one real consumer.

## Common Failure Modes & Rollback

- **"Masquerading as CJS/ESM"**: one `types` entry is shared by both formats; keep `.d.mts` and `.d.cts`.
- **Refresh storm**: several refresh calls race and rotate each other's token; keep the shared promise.
- **React Native crash on `crypto.randomUUID`**: pass `newRequestId`.
- **Rollback**: consumers pin the previous version; a published version is superseded by a new one, not overwritten.
