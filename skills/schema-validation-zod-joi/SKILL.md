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

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Parse at the boundary:** code behind it receives the parsed value, never the raw input.
- **Adapter / port over the Standard Schema interface** (`~standard`): `parse(schema, input)` takes a schema of any library that implements it, so the library is plug and play.
- **Fail closed on messages.** Several libraries print the rejected value. The port passes on only the part of a message known to be safe, otherwise `is not valid`. Trade-off: some messages are less specific.
- **Anti-Corruption Layer**: map parsed values to the domain object by name.

**Usually wrong here:** a second library where the framework already validates (its own validation is preferred there); a helper of one library in each handler (rejected: ties call sites, error shape and leak protection to that library); schemas built from user input (Interpreter on untrusted input).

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

`standalone` (default): the port in each service. `monorepo`: the port may move to a shared package once a second service needs it (`shared-utils-package`); it has no runtime dependency. `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: the service's error handler and request ID, its validation library if any, `engineering-manifest.json`.
- **Produces**: `src/validation/` (port, error, mapper), `test/validation/` (conformance tests), schemas beside their features.
- **Next Recommended Skills**: `vitest-jest-unit-integration-testing`, `openapi-asyncapi-contracts`, `security-hardening-jwt-auth`, `contract-testing`.

## Prerequisites & Latest-Version Check

`npm view <package> version engines` for the library and `@standard-schema/spec` (types only). Read its changelog before a major upgrade and rerun the conformance test after any upgrade: message wording and key handling are what it guards. Checked 2026-11-29: zod 4.6.7, joi 18.3.2 and 17.13.9, valibot 1.5.0, arktype 2.2.10, `@standard-schema/spec` 1.1.0, TypeScript 5.9, 6.0 and 7.0 with `strict`, Vitest 5.1.2, Node 22.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Which boundaries: HTTP bodies, queries, params, queue messages, webhooks, third-party responses, stored JSON?
2. Library, by the first rule that applies:
   1. The framework validates this boundary (Elysia with TypeBox, FastAPI with Pydantic, NestJS DTOs): use that for it and do not add a second library there. It covers HTTP routes only. Queue messages, third-party responses and stored JSON have no framework in front of them: for those go on with the next rules.
   2. The project already uses a library: keep it.
   3. New TypeScript code: Zod 4.
   4. Browser bundle size is a measured problem: Valibot.
   5. JSON Schema or OpenAPI is the source of truth: TypeBox, through its framework.
   6. Plain JavaScript on Node with hapi or an existing Joi habit: Joi.
   7. Joi to Zod: only when the request or a named need calls for it; state it.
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
3. Copy [parse.ts](assets/src/validation/parse.ts), [validation-error.ts](assets/src/validation/validation-error.ts) and [http-error.ts](assets/src/validation/http-error.ts) to `src/validation/`; [parse.conformance.test.ts](assets/test/validation/parse.conformance.test.ts), [http-error.test.ts](assets/test/validation/http-error.test.ts) and [libraries.ts](assets/test/validation/libraries.ts) to `test/validation/`; the library's folder of [examples](assets/examples/) to `test/validation/<library>/` (every library has the same two schemas and the same list-query test; `joi/` also tests the adapter). `libraries.ts` has the Zod row; for another library change its import and row ([all rows](assets/examples/libraries.all.ts)). The runner must include `test/**/*.test.ts` (the config of `vitest-jest-unit-integration-testing` does; the one of a fresh NestJS scaffold does not). Vitest, Jest and `bun test` run them. Joi below 18 also needs [joi-adapter.ts](assets/src/validation/joi-adapter.ts).
   No TypeScript in the project: compile the files, tests included, with the commands in [javascript.md](references/javascript.md).
4. Register the mapper where the service already turns errors into responses:
   ```ts
   const failure = validationFailure(error);
   if (failure) return res.status(failure.status).json(validationBody(failure, requestId));
   ```
   - The existing handler builds the body itself: pass `code`, `message` and `details` of `failure` to it. Do not edit a handler that another skill owns.
   - `nestjs-api-bootstrap`: the filter already maps an `HttpException`; copy [parse.pipe.ts](assets/examples/nestjs/parse.pipe.ts) to `src/common/` and bind it per parameter: `@Body(new ParsePipe(userSchema)) body: User`.
   - `bun-elysia-api-bootstrap`: route input uses Elysia's `t`. Client input that `t` does not cover: `throw new AppError(failure.status, failure.code, failure.message, { ...failure.details })`. Data that is not the client's fault: step 8.
5. Write schemas beside their feature, test first:
   - Strict objects at every level. Maximum length for each string, size for each array, range for each number. The server's body size limit stays on.
   - No coercion, except query strings and forms, and there spelled out ([zod.md](references/zod.md)).
   - Read the input inside the call: `const user = parse(userSchema, req.body)`. `parseAsync` is for schemas with asynchronous checks. First statement of the handler, before any business logic.
   - Never build a schema from user input.
6. Map the parsed value to the domain object **by name**. Never spread it into a database write or merge it into an existing object.
7. Forms on the client reuse a schema only if it holds no server-only rule. The server validates again.
8. Data you sent yourself but do not control (third-party response, queue message, stored JSON): same `parse`. A failure there is not the client's fault, so the mapper must not see it: catch the `ValidationError` at that call, log its `fields`, and throw the service's upstream or internal error (502 or 500), never 422. A queue consumer rejects the message instead.

Details per library: [zod.md](references/zod.md), [joi.md](references/joi.md), [others.md](references/others.md).

What the port adds to every library (each is one entry in `fields`, so 422 at an HTTP boundary):

- An own `__proto__` key and `constructor.prototype` are rejected at any depth.
- More than 64 levels, more than 20,000 values (list items and object properties together), or names longer than 1000 characters on the way to one value are rejected before the library runs; the message names the limit. Valibot, ArkType and Joi report every failing item before a maximum length counts: a 1 MB body filled a 256 MB heap. A route that needs more: `parse(schema, input, { maxValues: 50_000 })`, also for `parseAsync` and `new ParsePipe(schema, { maxValues: 50_000 })`, with the memory measured on an invalid input. A schema of 60 levels around such a list can still use a lot, so keep schemas shallow and the body limit small.
- The report has at most 100 fields, client text at most 200 characters, and the one error, `ValidationError`, holds only `fields`.
- A message that repeats a value becomes `is not valid`, also when the value belongs to another field or sits inside a JSON string. Not recognised: a part of a value, a transformed or encoded value, and a value under 4 characters that belongs to another field. So write fixed messages. With more than 10,000 values to compare, every message is generic.
- `path` repeats property names, as the contract requires, and names come from the client (unknown keys, record keys). Do not use secrets as keys, and escape `path` before showing it.

### Brownfield Path

1. Discover, no writes:
   ```bash
   cd <folder of the service>      # in a workspace: the package that has the routes, once per service; not the root
   node -p "const p=require('./package.json'); Object.keys({...p.dependencies,...p.devDependencies}).filter(n=>/zod|joi|valibot|arktype|typebox|class-validator|yup|ajv|celebrate|express-validator/.test(n)).join('\n')"
   bash <skill-dir>/scripts/find-unvalidated-input.sh src      # the folders that exist: src, app, routes, lib
   ```
   Dependencies of a workspace may be listed in the root too. [The script](scripts/find-unvalidated-input.sh) lists reads of input outside a parse call or a route schema (`UNVALIDATED`) and settings that accept unknown keys or coerce (`LOOSE`). It is a text search for review, with the limits in its header: check each line, and check middleware it cannot see. It is not a gate, so this skill ships no `verify.d` hook: it can miss a read and can flag a safe one, and a hook would need waivers. The gate is the rejection test of each route.
2. Report unvalidated boundaries first, as security findings, then loose settings, then error bodies or logs that echo input.
3. Add the port beside the existing library. Joi 18, Zod, Valibot and ArkType schemas plug in as they are; older Joi through the adapter. Move one route at a time, tests between steps.
4. **Stop for a yes** before: rejecting unknown keys (breaks clients that send extra fields: count them in a log first, names only, then reject), turning off coercion, tightening a limit, or changing the error body, status or message texts. Putting `parse` in front of a route does several of these at once, so show them before the first route moves: `__proto__` and `constructor.prototype` keys, more than 64 levels, more than 20,000 values and long names change from accepted (for example 201) to 422, and library messages change to the safe part or `is not valid` (clients may compare texts).
5. Joi to Zod: follow [joi-to-zod.md](references/joi-to-zod.md), under rule 2.7 of the inputs.
6. Swapping the library may change the number of tests (Joi has the adapter tests in addition) and the coverage. Where a count or coverage baseline exists (`quality-baseline.json`), a decrease needs the approval of a person, recorded there; do not lower it yourself.

Day to day: a new route needs a schema, a test of one rejected input and a test that an unknown key is rejected.

## Owned Files & Environment Contract

`src/validation/**`, `test/validation/**`, `scripts/find-unvalidated-input.sh` if copied into the project. Schemas belong to their feature. No environment variables, no port, no `verify.d` hook: the tests run with the project's unit tests (`40-unit-tests.sh`, where `vitest-jest-unit-integration-testing` is used). Jest: change the `vitest` imports of the tests to `@jest/globals`.

## Verification & Smoke Tests

In the folder of the service, with its runner:

```bash
npx vitest run test/validation       # or: npx jest test/validation, or: bun test test/validation. Conformance and mapper tests pass
bash <skill-dir>/scripts/find-unvalidated-input.sh src    # each UNVALIDATED line is fixed or explained in the report
```

Where `scripts/check-tests.mjs` exists, also `node --run test:unit && node scripts/check-tests.mjs --suite unit --junit reports/unit.xml` (count not below the baseline).

Running service: one request with an unknown field, one with `__proto__`, both must give 422 and must not repeat the password. A protected route needs a token of the test identity provider in `TOKEN`, otherwise the answer is 401:

```bash
auth=(); [ -z "${TOKEN:-}" ] || auth=(-H "authorization: Bearer ${TOKEN}")
body="$(curl -s -w '\n%{http_code}' "${auth[@]}" -H 'content-type: application/json' -d '{"password":"LEAKCANARY","__proto__":{"a":1}}' "${API_BASE_URL:?}/api/v1/<route>")"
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
- **`has too many values` on a valid request:** the message says which limit. Raise `maxValues` for that call or pipe, see above. In a NestJS service the global `HostileKeysPipe` of `nestjs-api-bootstrap` runs first (default 10,000; `new HostileKeysPipe({ maxValues })`).
- **A message became `is not valid`:** the library is unknown to the port, or the message repeats a value of the input. Write a fixed message in the schema; extend `SAFE_PART` only with a conformance run.
- **500 instead of 422:** a check or transform threw. Return a failure instead.
- **Rollback**: restore the owned paths and the handlers you changed from the restore point, and remove the dependency step 2 added. No data is touched.
