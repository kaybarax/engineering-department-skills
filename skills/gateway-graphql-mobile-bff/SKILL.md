---
name: gateway-graphql-mobile-bff
description: "Use when mobile or rich web screens need one GraphQL endpoint over several REST services: BFF schema, DataLoader batching, depth and cost limits, persisted operations."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Gateway GraphQL Mobile BFF

## Purpose & When to Use

Adds a read-focused `/graphql` that composes REST backends for screens. If one screen needs one or two calls, plain REST is simpler; say so.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **BFF** (backend for frontend): no database access, no business rules.
- **Request-scoped DataLoader** (batching and cache-aside for one request): created in `createContext`, never at module level.
- **Persisted operations** as an allowlist (secure by default): production clients send hashes only.
- **Anti-Corruption Layer**: only `upstream.ts` knows backend URLs.
- **Timeout** on every upstream call, and limits that fail fast when invalid.

**Usually wrong here:** GraphQL for one or two calls per screen (KISS: plain REST); a Singleton loader or cache (one user sees another's data); writes retried through the BFF.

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

`standalone` (default, port 4000 or the next free one) or mounted on the gateway. `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: backend REST contracts including a batch endpoint (`?ids=`), screen queries, `AUTH_*` values.
- **Produces**: `/graphql`, `schema.graphql`, limits, persisted-operation lookup, tests.
- **Next Recommended Skills**: `shared-sdk-services-package`, `react-native-expo-bootstrap`, `flutter-mobile-bootstrap`, `deployable-service-contract`.

## Prerequisites & Latest-Version Check

Tested with `graphql` 16.15.0, `graphql-yoga` 6.1.1, the four `@escape.tech/graphql-armor-*` plugins and Bun 1.3.14. Stay on `graphql` 16 while the armor plugins depend on `^16`: two copies of `graphql` in one process fail with "another module or realm". Check with `bun pm ls --all | grep ' graphql@'`; exactly one line.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Mounted or standalone?
2. First screens and their fields?
3. Do backends offer batch reads? If not, that comes first; batching without them still makes N calls.
4. Can the client build emit persisted operations?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/) into the project, and token-verifier.ts (`assets/typescript/token-verifier.ts` of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md)) into `src/auth/`. `bun install`, `bun test`.
2. Replace the example types in `schema.graphql`, `upstream.ts`, `context.ts` and the resolvers with the real screens, test first. Lists take `first` and `after`; cap `first` in the resolver, since the cost plugin only sees literal numbers.
3. Mounting on `elysia-api-gateway-bootstrap`: `.all('/graphql', ({ request }) => handle(request), { parse: 'none' })`, with the gateway's rate limit and body limit applied before it. For cookie sessions turn the `AUTH_COOKIE_NAME` cookie into a Bearer header first and apply `cookieWriteAllowed` (`auth-contract.ts`) to every POST.
4. Limits: depth 6, cost 2000 as a start. Measure real screen queries and set the limit just above the most expensive one.
5. Persisted operations: the client build writes `persisted-operations.json` (sha256 of the query to query); ship it with the BFF and keep the hashes of every client version still in use.
6. Writes: prefer REST through the gateway. If a mutation is needed, forward one `Idempotency-Key` and never retry.
7. Image: `deployable-service-contract`. Gate: `scripts/verify.d/20-graphql-bff.sh` running `bun install --frozen-lockfile && bun run typecheck && bun test`.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   rg -n "new DataLoader|createYoga|ApolloServer|introspection|depthLimit|graphiql" -g '!node_modules'; bun pm ls --all | grep ' graphql@'
   curl -s -XPOST "$URL/graphql" -H 'content-type: application/json' -d '{"query":"{__schema{types{name}}}"}'   # non-production
   ```
2. Report: shared loaders (cross-user leak: fix first), N+1 resolvers, open introspection, missing limits, upstream error text reaching clients.
3. Count upstream calls for the main screens before and after.
4. **Stop for a yes** before: removing or renaming a field, lowering a limit on a live endpoint, `GRAPHQL_PERSISTED_ONLY=true`.

Roll out persisted-only: ship hashes in clients, log free-text operations, wait until they come only from versions you no longer support, then switch.

## Owned Files & Environment Contract

`src/{schema.graphql,config.ts,upstream.ts,context.ts,server.ts,index.ts,persisted-operations.json}`, `test/graphql.test.ts`. `.env.example` block:
```dotenv
# >>> gateway-graphql-mobile-bff
PORT=4000
PRIMARY_API_URL=http://127.0.0.1:3001
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
GRAPHQL_EXPLORE_ENABLED=false
GRAPHQL_PERSISTED_ONLY=false
GRAPHQL_MAX_DEPTH=6
GRAPHQL_MAX_COST=2000
UPSTREAM_TIMEOUT_MS=5000
# <<< gateway-graphql-mobile-bff
```
A limit or flag that is not a valid value stops the start: a limit that is `NaN` would otherwise be no limit. Introspection and GraphiQL are off unless `GRAPHQL_EXPLORE_ENABLED=true`; they do not depend on `NODE_ENV`.

## Verification & Smoke Tests

```bash
bun install --frozen-lockfile && bun run typecheck && bun test
test "$(bun pm ls --all | grep -c ' graphql@')" -eq 1
if GRAPHQL_MAX_DEPTH=six PRIMARY_API_URL=http://127.0.0.1:3001 bun src/index.ts; then echo 'started without a depth limit'; exit 1; fi
bun src/index.ts &   # with the variables above set
test "$(curl -s -o /dev/null -w '%{http_code}' -XPOST localhost:4000/graphql)" = 401
```
The tests check call counts (ten items, three owners, two upstream calls), loader isolation between users, each limit before any upstream call, and refusal of unknown hashes.

## Common Failure Modes & Rollback

- **One user sees another's data**: a loader or cache outlives the request.
- **DataLoader length error**: the batch function must return one entry per key, in key order, `null` for missing.
- **Old app versions break**: their hashes were removed, or a field was. Deprecate with `@deprecated` and wait.
- **Rollback**: `GRAPHQL_PERSISTED_ONLY=false`, or remove the `/graphql` route; REST is unaffected.
