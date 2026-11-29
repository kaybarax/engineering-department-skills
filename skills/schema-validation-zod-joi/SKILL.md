---
name: schema-validation-zod-joi
description: "Use when validating request bodies, forms or external data in TypeScript or JavaScript with Zod, Joi, Valibot, ArkType, TypeBox or class-validator, choosing one of them, or migrating between them such as Joi to Zod."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Schema Validation (Zod, Joi and others)

## Purpose & When to Use

Every untrusted input is parsed once, at the boundary, into a typed value. A failure becomes the validation failure of `engineering-contract`. The library can be swapped without touching handlers, the error mapper or clients. Environment variables: `env-secrets-management`. API documents: `openapi-asyncapi-contracts`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and tell the user which patterns you use and why.

- **Parse at the boundary:** code behind it receives the parsed value, never the raw input.
- **Port over the Standard Schema interface** (`~standard`): `parse(schema, input)` takes a schema of any library that implements it.
- Alternatives: the framework's own validation (preferred where it exists); a helper of one library in each handler (rejected: ties call sites, error shape and leak protection to that library).
- **Fail closed on messages.** Several libraries print the rejected value. The port passes on only the part of a message known to be safe, otherwise `is not valid`. Trade-off: some messages are less specific.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before anything destructive, costly, public, or aimed at a shared or production system. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Apply the principles** in `software-engineering-principles` to code you write or review: correct and safe first, then the simplest thing that meets the requirement (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Topology & Execution Mode

`standalone` (default): the port in each service. `monorepo`: the port may move to a shared package once a second service needs it (`shared-utils-package`); it has no runtime dependency. `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: the service's error handler and request ID, its validation library if any, `engineering-manifest.json`.
- **Produces**: `src/validation/` (port, error, mapper), `test/validation/` (conformance tests), schemas beside their features.
- **Next Recommended Skills**: `vitest-jest-unit-integration-testing`, `openapi-asyncapi-contracts`, `security-hardening-jwt-auth`, `contract-testing`.

## Prerequisites & Latest-Version Check

`npm view <package> version engines` for the library and `@standard-schema/spec` (types only). Read its changelog before a major upgrade and rerun the conformance test after any upgrade: message wording and key handling are what it guards. Checked 2026-11-29: zod 4.6.7, joi 18.3.2 and 17.13.9, valibot 1.5.0, arktype 2.2.10, `@standard-schema/spec` 1.1.0, TypeScript 5.9, 6.0 and 7.0 with `strict`, Vitest 5.1.2, Node 22.

## Inputs to Confirm

1. Which boundaries: HTTP bodies, queries, params, queue messages, webhooks, third-party responses, stored JSON?
2. Library, by the first rule that applies:
   1. The framework validates here (Elysia with TypeBox, FastAPI with Pydantic, NestJS DTOs): use that and stop.
   2. The project already uses a library: keep it.
   3. New TypeScript code: Zod 4.
   4. Browser bundle size is a measured problem: Valibot.
   5. JSON Schema or OpenAPI is the source of truth: TypeBox, through its framework.
   6. Plain JavaScript on Node with hapi or an existing Joi habit: Joi.
   7. Joi to Zod: only with approval.
3. Existing service: which clients send extra fields or numbers as strings?

## Step-by-Step Procedure

### Greenfield Path

1. Apply the rule above. One library per service; record it: `manifest.mjs record decision` (`engineering-contract`).
2. Install exact versions, for example:
   ```bash
   pnpm add --save-exact zod@<verify: latest stable zod>
   pnpm add --save-dev --save-exact @standard-schema/spec@<verify: latest stable @standard-schema/spec>
   ```
   Zod needs TypeScript `strict` (`typescript-strict-config`). A published package that exports the port needs `@standard-schema/spec` as a dependency.
3. Copy [parse.ts](assets/src/validation/parse.ts), [validation-error.ts](assets/src/validation/validation-error.ts) and [http-error.ts](assets/src/validation/http-error.ts) to `src/validation/`; [parse.conformance.test.ts](assets/test/validation/parse.conformance.test.ts), [http-error.test.ts](assets/test/validation/http-error.test.ts) and [libraries.ts](assets/test/validation/libraries.ts) to `test/validation/`; the library's folder of [examples](assets/examples/) to `test/validation/<library>/`. `libraries.ts` has the Zod row; for another library change its import and row ([all rows](assets/examples/libraries.all.ts)). The runner must include `test/**/*.test.ts` (the config of `vitest-jest-unit-integration-testing` does; the one of a fresh NestJS scaffold does not). Joi below 18 also needs [joi-adapter.ts](assets/src/validation/joi-adapter.ts).
   No TypeScript in the project: compile the copied `src/validation` files once with `tsc --module nodenext --target es2023` and commit the output.
4. Register the mapper where the service already turns errors into responses:
   ```ts
   const failure = validationFailure(error);
   if (failure) return res.status(failure.status).json(validationBody(failure, requestId));
   ```
   - The existing handler builds the body itself: pass `code`, `message` and `details` of `failure` to it. Do not edit a handler that another skill owns.
   - `nestjs-api-bootstrap`: the filter already maps an `HttpException`; copy [parse.pipe.ts](assets/examples/nestjs/parse.pipe.ts) to `src/common/` and bind it per parameter: `@Body(new ParsePipe(userSchema)) body: User`.
   - `bun-elysia-api-bootstrap`: route input uses Elysia's `t`. Elsewhere (queue message, third-party response) throw `new AppError(failure.status, failure.code, failure.message, { ...failure.details })`.
5. Write schemas beside their feature, test first:
   - Strict objects at every level. Maximum length for each string, size for each array, range for each number. The server's body size limit stays on.
   - No coercion, except query strings and forms, and there spelled out ([zod.md](references/zod.md)).
   - Read the input inside the call: `const user = parse(userSchema, req.body)`. `parseAsync` is for schemas with asynchronous checks. First statement of the handler, before any business logic.
   - Never build a schema from user input.
6. Map the parsed value to the domain object **by name**. Never spread it into a database write or merge it into an existing object.
7. Forms on the client reuse a schema only if it holds no server-only rule. The server validates again.
8. Data you sent yourself but do not control (third-party response, queue message, stored JSON): same `parse`. A failure there is not the client's fault: catch it and answer with the service's upstream or internal error, not 422.

Details per library: [zod.md](references/zod.md), [joi.md](references/joi.md), [others.md](references/others.md).

What the port adds to every library: rejects an own `__proto__` key and `constructor.prototype` at any depth, limits nesting to 64, limits the report to 100 fields and client text to 200 characters, and throws one `ValidationError` that holds only `fields`.

### Brownfield Path

1. Discover, no writes:
   ```bash
   node -p "const p=require('./package.json'); Object.keys({...p.dependencies,...p.devDependencies}).filter(n=>/zod|joi|valibot|arktype|typebox|class-validator|yup|ajv|celebrate|express-validator/.test(n)).join('\n')"
   bash <skill-dir>/scripts/find-unvalidated-input.sh src
   ```
   [The script](scripts/find-unvalidated-input.sh) lists reads of input outside a parse call (`UNVALIDATED`) and settings that accept unknown keys or coerce (`LOOSE`). It is a text search: check each line, and check middleware it cannot see.
2. Report unvalidated boundaries first, as security findings, then loose settings, then error bodies or logs that echo input.
3. Add the port beside the existing library. Joi 18, Zod, Valibot and ArkType schemas plug in as they are; older Joi through the adapter. Move one route at a time, tests between steps.
4. **Stop for a yes** before: rejecting unknown keys (breaks clients that send extra fields: count them in a log first, names only, then reject), turning off coercion, tightening a limit, or changing the error body or status.
5. Joi to Zod: follow [joi-to-zod.md](references/joi-to-zod.md), after approval.

Day to day: a new route needs a schema, a test of one rejected input and a test that an unknown key is rejected.

## Owned Files & Environment Contract

`src/validation/**`, `test/validation/**`, `scripts/find-unvalidated-input.sh` if copied into the project. Schemas belong to their feature. No environment variables, no port, no `verify.d` hook: the tests run in `40-unit-tests.sh` of `vitest-jest-unit-integration-testing`. Jest: change the `vitest` imports of the tests to `@jest/globals`.

## Verification & Smoke Tests

```bash
node --run test:unit                                                  # conformance and mapper tests pass
node scripts/check-tests.mjs --suite unit --junit reports/unit.xml    # OK, count not below the baseline
bash <skill-dir>/scripts/find-unvalidated-input.sh src                # exit 0, no UNVALIDATED line
```

Running service: one request with an unknown field, one with `__proto__`, both must give 422 and must not repeat the password:

```bash
body="$(curl -s -w '\n%{http_code}' -H 'content-type: application/json' -d '{"password":"LEAKCANARY","__proto__":{"a":1}}' "${API_BASE_URL:?}/api/v1/<route>")"
[ "$(tail -n1 <<<"$body")" = 422 ] && sed '$d' <<<"$body" | jq -e '.error | .code == "VALIDATION_FAILED" and .details.fields[0].path == "__proto__"'
if grep -q LEAKCANARY <<<"$body"; then echo 'FAIL: value leaked'; exit 1; fi
```

Show two deliberate breaks and undo them: replace the strict object with a loose one (the unknown-key cases fail); add the input to a message (the leak case fails). After changing a file of this skill: [test-shipped.sh](scripts/test-shipped.sh) and [find-unvalidated-input.test.sh](scripts/find-unvalidated-input.test.sh).

## Common Failure Modes & Rollback

- **NestJS validation does nothing:** see the failure modes of `nestjs-api-bootstrap` (DTO imported as a type).
- **Wrong types pass after a move from Joi:** Joi converted them. Compare both schemas first.
- **The client bundle shows server rules:** the form imported the server schema. Split it.
- **Validation after business logic:** parse must be the first statement.
- **Bodies or logs repeat the input:** a library error was logged or returned. Log only `ValidationError.fields`.
- **A message became `is not valid`:** the library is unknown to the port, or the message repeats the value. Write a fixed message in the schema; extend `SAFE_PART` only with a conformance run.
- **500 instead of 422:** a check or transform threw. Return a failure instead.
- **Rollback**: restore the owned paths and the handlers you changed from the restore point, and remove the dependency step 2 added. No data is touched.
