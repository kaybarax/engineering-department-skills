---
name: nestjs-api-bootstrap
description: "Use when creating or hardening a NestJS REST API: scaffolding, validation, token guard, error shape, health probes, Swagger/OpenAPI, graceful shutdown."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# NestJS API Bootstrap

## Purpose & When to Use

Creates or hardens a NestJS service with tested plumbing, so the agent only writes domain code. For Bun use `bun-elysia-api-bootstrap`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Modular monolith** (default), one Nest module per domain. **Hexagonal** where an external system must stay swappable.
- **Dependency Injection, ports bound in the IoC container**: `TOKEN_VERIFIER` and `READINESS_CHECKS` are injection tokens; change the provider, not the users of it.
- **Deny by default** (secure by default): the guard is global; routes opt out with `@Public()`.
- **Chain of Responsibility**: guard, pipe, handler and error filter, with **Data Transfer Objects** validated at the boundary.
- **Repository** interface in a domain slice only where rules need isolation from queries.

**Usually wrong here:** CQRS, event bus or microservice transports at the start (YAGNI); a generic base service by inheritance (composition fits Nest better); returning database entities.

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

`standalone` (default) or `monorepo` (`apps/<name>`, when a workspace exists). **Several services in one repository without a workspace**: `services/<name>` (for example `services/api`, `services/web`), each with its own `package.json`, lockfile, `pnpm-workspace.yaml` and `Dockerfile`; `e2e/` with its own lockfile, `scripts/`, Compose file and manifest stay at the root. CI installs every lockfile it finds; `verify.d` scripts find the packages (`each-package.mjs` of `engineering-contract`) or start with `cd services/<name>`. `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: service name, database choice, `AUTH_*` values from `identity-provider-auth-contract`, `engineering-manifest.json`.
- **Produces**: API on port 3001 with `/api/v1/*`, `/health/live`, `/health/ready`, optional `/api/docs` and `/api/docs-json`, tests.
- **Next Recommended Skills**: `postgresql-migrations-orm` or `mongodb-migrations-seeding`, `deployable-service-contract`, `openapi-asyncapi-contracts`, `opentelemetry-jaeger-tracing`, `elysia-api-gateway-bootstrap`.

## Prerequisites & Latest-Version Check

Checked with NestJS 12 (ESM packages, Vitest and oxlint by default, TypeScript 6). Read the [migration guide](https://docs.nestjs.com/migration-guide) for the version you install. Use a Node LTS that is still supported; the v12 CLI needs 22.22.3+, 24.15+ or 26+.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Topology, name, port if 3001 is taken?
2. PostgreSQL, MongoDB or no database?
3. Issuer, audience, JWKS URL?
4. Public routes, if any?

## Step-by-Step Procedure

### Greenfield Path

1. Scaffold, with the CLI version resolved from the registry first:
   ```bash
   npx @nestjs/cli@<verify: latest stable @nestjs/cli> new <name> --type esm --strict --package-manager pnpm --no-observe --skip-skills --no-interactive --skip-git
   ```
   `--no-observe` and `--skip-skills` matter: without them the CLI wires a hosted telemetry product and installs agent instructions. Review the generated `AGENTS.md` and remove `@nestjs/mau` and the `deploy` script unless the user wants that hosting.
2. Delete the sample `app.controller*`, `app.service.ts`, `test/app.e2e-spec.ts`, `vitest.config.e2e.ts` and the `test:e2e` script.
3. Copy [assets](assets/) over the project, except `optional/` ([tsconfig.build.json](assets/tsconfig.build.json) replaces the generated one, which compiles `*.test.ts` into `dist/`), and token-verifier.ts with its test (`assets/typescript/`) and auth-contract.ts (`assets/contract/`) of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md) into `src/auth/`.
4. Install:
   ```bash
   pnpm add @nestjs/swagger helmet class-validator class-transformer zod jose
   npm pkg set scripts.typecheck="tsc --noEmit" packageManager="pnpm@$(pnpm -v)"
   perl -pi -e 's/: set this to true or false/: false/' pnpm-workspace.yaml
   pnpm install --frozen-lockfile
   ```
   pnpm 11 refuses to run any script while a dependency's build script is undecided (`ERR_PNPM_IGNORED_BUILDS`). After installing: `perl -pi -e 's/: set this to true or false/: false/' pnpm-workspace.yaml`, read the list, set `true` only for a package that fails without its script, commit the file, and repeat after adding dependencies. `false` was enough for everything here, `drizzle-kit` and Testcontainers included.
5. Database. All settings go through `src/config/env.ts`; no other file reads `process.env`. PostgreSQL: `pnpm add pg` and `pnpm add -D @types/pg`, copy [database.module.ts](assets/optional/database/database.module.ts) to `src/database/`, import it in `app.module.ts`, and
   - `env.ts`: `DATABASE_URL: z.url(), DB_POOL_MAX: z.coerce.number().int().min(1).default(10),`
   - `health.module.ts`: `{ provide: READINESS_CHECKS, inject: [DATABASE_POOL], useFactory: (pool: Pool): Record<string, Check> => ({ db: () => pool.query('select 1') }) }`
   - `app.int.test.ts`: add `DATABASE_URL: 'postgres://unused'` to `base` and `.overrideProvider(DATABASE_POOL).useValue({ query: () => Promise.resolve({}), end: () => Promise.resolve() })` in `start`, so these tests need no database.

   ORM clients wrap this pool (`drizzle(pool)`); do not create a second one, so leave out `client.ts` and `client.int.test.mjs` of `postgresql-migrations-orm`. MongoDB: same shape with `MONGODB_URI` and `MONGODB_DATABASE`.
6. Build one domain slice (controller, service, repository interface, DTOs), test first. DTOs carry validators; never return database entities.
7. `node src/config/env.ts --print-keys` feeds `check-env-example.sh` (`env-secrets-management`); list `OTEL_SERVICE_NAME` and `OTEL_EXPORTER_OTLP_ENDPOINT`, which the SDK reads itself, in `scripts/env-external-keys.txt`. Tracing: follow `opentelemetry-jaeger-tracing`. `OTEL_EXPORTER_OTLP_ENDPOINT` is a base URL without `/v1/traces`. The SDK must load before the app (`node --import`), not from an import inside `main.ts`.
   Logs: Nest's default lines are not JSON and its JSON option writes other keys than the contract line. Follow `structured-logging-pino-winston` (NestJS step); it changes `main.ts` only, and `new Logger(Name)` in these files stays.
8. Image: `deployable-service-contract`. Set `HOST=0.0.0.0` in the container.
9. Add `scripts/verify.d/20-<name>.sh` running `pnpm typecheck && pnpm lint && pnpm build && pnpm test`.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   jq '{type,scripts,dependencies,devDependencies}' package.json; ls *lock* ; cat src/main.ts src/app.module.ts
   rg -n "ValidationPipe|setGlobalPrefix|UseGuards|APP_GUARD|JWT_SECRET|enableShutdownHooks|enableCors|@Catch" src
   <pm> run build && <pm> test
   ```
2. Report gaps and conflicts before editing. Keep module system, test runner, ORM and paths.
3. One change per step, tests between steps: health paths (keep old ones working), error filter, body limit, shutdown hooks, OpenAPI.
4. **Stop for a yes** before: `forbidNonWhitelisted` (rejects clients that send extra fields; log offenders first with `whitelist` only), `HostileKeysPipe` (refuses `__proto__`, deep and very large bodies), changing the error body or message texts, number parameters that answered with `NaN` before, making the guard global, removing a path.
5. Shared `JWT_SECRET`: migrate with the two-verifier steps in `identity-provider-auth-contract`.
6. Upgrading Nest majors is its own task: `nest upgrade --dry-run` first.

Day to day: a new route needs a DTO, a 401 test, a validation test and a happy path. Params and queries get a DTO class too. A single `@Param('id') id: number`, with or without `ParseIntPipe`, answers 422 to `abc`; `ParseUUIDPipe`, `ParseEnumPipe` and the others answer 400 without `details.fields` (Nest does not tell the filter which parameter failed). A body with more than 10,000 values, 64 levels or 1000 characters of names on one path is refused with 422 (`MAX_VALUES` in `src/common/field-errors.ts`; raise it only with the memory measured). Messages in DTOs must be fixed text: a repeated value becomes `is not valid`, a part of a value or a transformed one is not recognised. Every DTO property that holds an object needs `@ValidateNested()` and `@Type()`, otherwise unknown fields inside it pass. A new required dependency needs a readiness check.

## Owned Files & Environment Contract

`src/main.ts`, `src/configure-app.ts`, `src/app.module.ts`, `src/{auth,common,config,health}/*`, `vitest.config.ts`, `tsconfig.build.json`, `test/app.int.test.ts`. `.env.example` block:
```dotenv
# >>> nestjs-api-bootstrap
APP_ENV=local
PORT=3001
HOST=127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:3000
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
OPENAPI_ENABLED=true
OTEL_SERVICE_NAME=nestjs-api
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
# <<< nestjs-api-bootstrap
```

## Verification & Smoke Tests

```bash
pnpm install --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm build && pnpm test
test -z "$(find dist -name '*.test.*')"      # no tests in the image
node dist/main.js &  # with the variables above set
curl -fsS localhost:3001/health/live && curl -fsS localhost:3001/health/ready
test "$(curl -s -o /dev/null -w '%{http_code}' localhost:3001/api/v1/me)" = 401
curl -s localhost:3001/nope | jq -e '.error | .code and .message and .requestId'
```
Stop the required database and check that `/health/ready` is 503 while `/health/live` is 200.

## Common Failure Modes & Rollback

- **Health paths 404**: they must be in the `setGlobalPrefix` `exclude` list.
- **Validation does nothing**: the DTO was imported with `import type`, so its metadata is gone. Keep DTO and injected-class imports as values.
- **`ERR_MODULE_NOT_FOUND`**: ESM needs `.js` on relative imports.
- **Jest cannot load Nest 12**: needs Node 24.9+ with Jest 30; Vitest is the default.
- **Rollback**: restore the owned paths from the restore point and `pnpm remove` what step 4 added. No data is touched.
