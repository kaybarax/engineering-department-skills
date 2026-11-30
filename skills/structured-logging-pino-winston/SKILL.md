---
name: structured-logging-pino-winston
description: "Use when adding or fixing application logging in Node.js: Pino or Winston setup, JSON log lines, request and trace IDs, redacting secrets, NestJS or Express wiring, or replacing console.log or Bunyan."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Structured Logging (Pino / Winston)

## Purpose & When to Use

Each Node.js or Bun service writes the log line of `engineering-contract` through one small module, with request and trace IDs and without secrets. Collection, labels and retention: `log-aggregation`. Spans: `opentelemetry-jaeger-tracing`. Exceptions and alerts on them: `error-monitoring`. Evidence of who did what: `audit-logging-rbac-service`. Python and Go services use their own loggers and the same line.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first a logger that already writes the contract line.

**Usually fits here:**

- **Port and adapter.** `Logger` has five methods (`debug`, `info`, `warn`, `error`, `child`). Pino and Winston are backends with one `write` method; tests use a two-line fake. Justified by two real implementations. Redaction, trace IDs, level filter and "logging never throws" live in the port, so every backend gets them. A swap changes one file and its test, one import, the conformance test's backend list, one dependency and, with `prettier-formatting-setup`, the `.prettierignore` lines of those files (it lists exact copies of skill files; a conformance test with a shortened list is project code and has no line).
- **Allowlist first, redaction second.** Name the fields you log. A key is judged by its words (`SECRET_STEM`, `SECRET_WORD` and "every key" in `redact.ts`, with named exceptions); text is read as pairs with the same rules, and the checker holds the same text. Trade-off: every string is checked, about 8 µs for a small line (measured on one laptop).
- **Composition root.** Create one logger at start-up and pass it in. Feature code imports the type only.

**Usually wrong here:**

- Pino's or Winston's own API at call sites (a swap then touches every call, and redaction has two dialects).
- Pino's `redact` paths (case-sensitive, fixed depth; they miss `Set-Cookie` beside `set-cookie`, lists and error causes).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under STOP.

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

- **Standalone (default):** `src/logging/` in the service. **Monorepo:** one internal package `@<org>/logging` with the same files; each app depends on it and picks the backend.
- **Greenfield / brownfield:** below.

## Handoff Contract

- **Consumes:** log line and `LOG_LEVEL` of `engineering-contract`, service name, framework, existing logger.
- **Produces:** `src/logging/**`, `scripts/check-log-line.mjs`, request log lines with `requestId`, `trace_id`, `span_id`.
- **Next Recommended Skills:** `log-aggregation`, `opentelemetry-jaeger-tracing`, `error-monitoring`.

## Prerequisites & Latest-Version Check

Look up: `npm view pino version engines`, `npm view winston version engines`, `npm view @opentelemetry/api version`. Tested 2026-11-29 with Pino 10.4.0, Winston 3.19.0, `@opentelemetry/api` 1.10.0, NestJS 12.6.3, Elysia 1.4.32, Node 22.22.3, Bun 1.3.14, TypeScript 6.0.2 and 7.0.2 (strict), Vitest 5.1.2.

`@opentelemetry/api` must be the version the tracing SDK accepts as a peer. On that day `sdk-node` 0.301.2 needs 1.10, the 2.12 trace packages need below 1.10. Without a tracing SDK it does nothing.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Which logger exists, who reads its fields (dashboards, alerts, saved searches)?
2. Framework and runtime. 3. Personal data that must not be logged (redaction here finds credentials, not names or emails).

## Step-by-Step Procedure

### Choose

1. The service already writes the contract line and redacts: keep its logger. Stop here after the checks in Verification.
2. Its logger can be configured to write the line (Winston, log4js, `nestjs-pino`): configure it. Replace it only if it cannot redact or correlate.
3. New Node service: Pino. Winston only if the team needs one of its transports.
4. Small NestJS service that logs no request data and needs no request or trace IDs: Nest's `ConsoleLogger` with `json: true` may stay, but its line does not carry the contract keys (checked on 12.6.3: `timestamp`, `message`, level `log`, no `service`); tell the user.
5. Bun and Elysia: the injected `log` function, with Pino behind it. Checked: all conformance cases, piped output, exit and closed pipe pass on Bun 1.3.14. Run the conformance test on your Bun version. Without Pino, keep the plain injected function.
6. Bunyan: move to Pino. State the choice.

### Greenfield Path

1. **Install** exactly one library, pinned: `npm install --save-exact pino@<verify: latest stable pino> @opentelemetry/api@<verify: version your tracing SDK accepts>` (or `winston`). No pretty printer in production dependencies; locally pipe through one.
2. **Copy** to `src/logging/`: [logger.ts](assets/src/logging/logger.ts), [redact.ts](assets/src/logging/redact.ts), [pino.ts](assets/src/logging/pino.ts) or [winston.ts](assets/src/logging/winston.ts) with [winston.test.ts](assets/src/logging/winston.test.ts), and [logger.conformance.test.ts](assets/src/logging/logger.conformance.test.ts) (delete the two lines of the backend you did not copy). Copy [check-log-line.mjs](scripts/check-log-line.mjs) and [its test](scripts/check-log-line.test.mjs) to `scripts/`. Copy [find-log-calls.mjs](scripts/find-log-calls.mjs) and [its test](scripts/find-log-calls.test.mjs) there too. Run the tests before wiring anything. Plain JavaScript project (CommonJS or ESM, Vitest or Jest): follow [plain-javascript.md](references/plain-javascript.md).
3. **Create the logger** in the composition root, before the framework:
   ```ts
   const logger = createLogger(optionsFromEnv(process.env), pinoBackend);
   ```
   A missing `OTEL_SERVICE_NAME` or unknown `LOG_LEVEL` stops start-up. If the project checks that one module reads the environment, pass that module's source object and list both names as external keys.
4. **Request lines:** copy [request-logger.ts](assets/optional/http/request-logger.ts) and [its test](assets/optional/http/request-logger.test.ts) to `src/logging/`. Express: `app.use(requestLogger(logger))` first. `node:http` and Fastify (`req.raw`): pass `route`, returning the pattern, never the raw path. Inside a request use `loggerOf(req)`.
5. **NestJS:** also copy [logging.module.ts](assets/optional/nestjs/logging.module.ts) and [its test](assets/optional/nestjs/logging.module.test.ts) to `src/logging/`. In `main.ts`:
   ```ts
   const app = await NestFactory.create<NestExpressApplication>(
     { module: AppModule, imports: [LoggingModule.forRoot(logger)] },
     { bodyParser: false, logger: new NestLogger(logger) },
   );
   useRequestLogging(app, logger); // before configureApp, so unmatched routes are logged too
   ```
   The logger exists before the app, so `bufferLogs` is not needed: buffered lines of a failed start would be printed by Nest's own logger in another format. `new Logger(Name)` call sites stay as they are; new code injects `LOGGER`.
6. **Elysia:** copy [log-function.ts](assets/optional/elysia/log-function.ts) and [its test](assets/optional/elysia/log-function.test.ts) to `src/logging/` and in `src/index.ts` set `log = toLogFunction(logger)`: the same `log` goes to `createApp` and writes the start-up line, so no line bypasses it (`bun-elysia-api-bootstrap` and `elysia-api-gateway-bootstrap` have a plain `src/log.ts` there; it goes). In tests import from `bun:test`. That asset logs the raw path: add no route with a secret in its path.
7. **Trace IDs** come from the active span; the tracing bootstrap stays unchanged. The Pino and Winston instrumentations may stay loaded: no key is doubled. Keep their log sending off (`disableLogSending`), stdout already ships the lines.
8. **Use it:** `log.info('order stored', { orderId })`, `log.error('charge failed', { err })`. A constant message plus fields. `error` means someone must act. An error is written as `name`, `message`, `stack`, `code`, `cause`, `errors`; nothing else of it. Never pass `req`, `headers`, `body`, `config`, `process.env` or a client object: they are written as `[Omitted]`.
9. Do not log an error in every layer: once, where it is handled.

> **STOP - ask first:** `LOG_LEVEL=debug` in production (data exposure, cost), logging new personal data, adding a transport that sends lines to a third party, renaming fields that others read.

### Brownfield Path

1. **Discover**, read-only:
   ```bash
   node scripts/find-log-calls.mjs     # or by its path in the installed skill; needs check-log-line.mjs beside it
   git grep -nE "(from|require\() *['\"](pino|winston|bunyan|log4js|nestjs-pino|nest-winston)" -- '*.[jt]s' '*.[jt]sx' '*.[cm][jt]s'
   ```
   The first lists every log call with a secret name or a request part in it, over several lines and in templates, and counts the calls. It does not follow values: a secret under a harmless name, or a logger of its own name, needs reading.
2. **Measure:** send real requests to a local run, save its stdout and run `node scripts/check-log-line.mjs < file`. Its report is the gap list. It prints keys, never values. Run it with the service's variables set: it also fails when a line holds the value of a variable with a secret name, such as `API_KEY` inside a message. It skips shell variables and paths, and names those whose value is one plain word (`postgres`): pass such a value with `--forbid`.
3. **Secrets already in logs:** stop the source first, tell the user which secret to rotate, then discuss deletion with `log-aggregation`.
4. **Winston stays:** give the existing logger `contractFormat(service)` from [winston.ts](assets/src/logging/winston.ts) as its format: old call sites then write the contract line, redacted ([winston.md](references/winston.md)). Pino, Bunyan, console: [migration.md](references/migration.md).
5. **Renamed fields break dashboards and alerts.** List every reader and wait for a yes.
6. Move call sites to the port module by module, tests green between steps. Remove the old library last.

## Owned Files & Environment Contract

- **Owned in a project:** `src/logging/**`, `scripts/check-log-line.mjs`, `scripts/find-log-calls.mjs`, their tests. No `verify.d` file: the conformance test runs with the unit tests (`vitest-jest-unit-integration-testing`).
- **Environment:** `OTEL_SERVICE_NAME`, `LOG_LEVEL`; `.env.example` block `structured-logging-pino-winston` with `LOG_LEVEL=info`.

## Verification & Smoke Tests

```bash
node --run test:unit                              # or: npx vitest run src/logging
node --test scripts/check-log-line.test.mjs scripts/find-log-calls.test.mjs
canary="CANARY-$RANDOM$RANDOM$RANDOM"   # made up; must not appear in the log
start=(node dist/main.js)   # the service's own start command: (bun src/index.ts), (npm start), ...
"${start[@]}" > service.log & pid=$!   # with the service's variables set
curl -s -o /dev/null --retry 15 --retry-delay 1 --retry-connrefused -H 'x-request-id: smoke-12345678' -H "Authorization: Bearer ${canary}" \
  "http://127.0.0.1:${PORT:?}/health/live?token=${canary}"
sleep 1; kill "$pid"
node scripts/check-log-line.mjs --service "${OTEL_SERVICE_NAME:?}" --request-id smoke-12345678 --forbid "$canary" < service.log
```

A start command that forks (a package manager) may keep running after `kill`: start the runtime itself. The last command exits 1 and names the line and key otherwise. Delete `service.log`. With `log-aggregation` installed, run its `scripts/check-logs.sh` for this service.

Show the tests failing, then undo: remove `passwo|passwd|` from `SECRET_STEM` in `redact.ts` (secret cases fail); remove `formatters` in `pino.ts` (line case fails).

## Common Failure Modes & Rollback

- **Numeric `level`, epoch `time`:** a second Pino instance with defaults writes to stdout. Loki's `level` label breaks. Find it with the checker.
- **Lines lost at exit:** an asynchronous transport. Both backends write synchronously; with a worker transport, flush and wait before `process.exit`. Winston on `process.stdout` lost 4,662 of 5,000 lines in a pipe on macOS and died when the pipe closed; `winston.ts` avoids both.
- **A slow reader slows the service:** the price of synchronous writes. Log less before making it asynchronous.
- **Pretty printing in production:** the checker reports `not JSON`.
- **Two lines per request:** another request logger (`pino-http`, `morgan`, a proxy). Installing this one twice writes one line.
- **Duplicated lines in the store:** stdout collection and log sending by an SDK are both on. Keep stdout.
- **A useful field shows `[Redacted]`:** its key contains a secret word, or text looks like `token: ...`. Rename the field; do not loosen the rules. A key that names something harmless goes to `PLAIN_KEY` or `ABOUT`, in `redact.ts` and `check-log-line.mjs` (the test compares them).
- **Not found by redaction:** a secret in free text without a key or known shape (`password is x`, `curl -u a:b`, XML elements, the words after the first in an unquoted value), under a harmless key (`code`, `state`, `nonce`), a plain word in a list of names (`fields`, `tags`, `scopes`; `NAME_LIST`), in a URL path, or personal data. Do not pass it.
- **Rollback:** restore the owned paths and the composition root from the restore point, reinstall the previous logger. Lines already shipped stay in the store.
