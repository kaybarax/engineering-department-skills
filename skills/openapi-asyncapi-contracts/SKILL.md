---
name: openapi-asyncapi-contracts
description: "Use when writing, linting or versioning an OpenAPI or AsyncAPI spec, generating typed clients, or failing CI on breaking API changes (oasdiff, Spectral)."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# OpenAPI & AsyncAPI Contracts

## Purpose & When to Use

Keeps REST and event contracts in files, linted, diffed against the base branch, and turned into types. To test that a running service obeys its contract use `contract-testing`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Contract first** for new APIs; **extract and freeze** for existing ones: one source of truth for types and docs.
- **Expand and contract** with a **tolerant reader** for every incompatible change.
- **Publish-Subscribe with one event envelope** for all events, payload versioned in the channel address.
- **Data Transfer Object**: generated types, so no hand-copied shape drifts (DRY).

**Usually wrong here:** a shared domain-model package instead of a contract (couples releases); a new API version for an optional field; one ruleset for both document kinds.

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

`standalone` (default, contracts repository) or `monorepo` (`packages/contracts`). `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: endpoint list, event list, consumer languages.
- **Produces**: `openapi/*.yaml`, `asyncapi/*.yaml`, one Spectral ruleset per folder, `scripts/check-breaking.sh`, generated types.
- **Next Recommended Skills**: `shared-sdk-services-package`, `contract-testing`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

Tested with `@stoplight/spectral-cli` 6.17.1, oasdiff 1.41.0, `@asyncapi/cli` 6.3.1, `openapi-typescript` 7.13.0 (with TypeScript 5). Spectral's `spectral:asyncapi` covers AsyncAPI 2.x, 3.0 and 3.1. Check releases before pinning; install tools as dev dependencies or pinned binaries. The AsyncAPI CLI sends usage data; run `asyncapi config analytics --disable` first.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Separate repository or package?
2. REST, events or both? Which broker?
3. Consumer languages?
4. Which branch or tag is the released contract (the base to compare with)?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/) (`openapi/` and `asyncapi/`, each with its own `.spectral.yaml`) and [check-breaking.sh](scripts/check-breaking.sh) to `scripts/`.
2. Replace the example paths and event. Keep the `ErrorResponse`, security scheme and event envelope: they match `engineering-contract`. Every operation has an `operationId` (it names the generated method), a description, a tag and the shared `default` error response; the ruleset enforces this.
3. Writes that clients may repeat take a required `Idempotency-Key`.
4. Generate types in the consumer, pinned:
   - TypeScript: `openapi-typescript openapi/api.v1.yaml -o generated/api.d.ts`
   - Python: `datamodel-codegen --input openapi/api.v1.yaml --output-model-type pydantic_v2.BaseModel --output generated/models.py`
   - Go: `oapi-codegen -config oapi-codegen.yaml openapi/api.v1.yaml`; check its OpenAPI 3.1 support first, and keep the spec at 3.0 if the Go generator you pick needs it.
5. Gate, as `scripts/verify.d/15-contracts.sh`:
   ```bash
   #!/usr/bin/env bash
   set -euo pipefail
   npx --no-install spectral lint --fail-severity=warn -r openapi/.spectral.yaml 'openapi/*.yaml'
   npx --no-install spectral lint --fail-severity=warn -r asyncapi/.spectral.yaml 'asyncapi/*.yaml'
   npx --no-install asyncapi validate asyncapi/events.v1.yaml
   bash scripts/check-breaking.sh "${CONTRACT_BASE_REF:-origin/main}" openapi/api.v1.yaml
   ```
   CI needs the base branch: `fetch-depth: 0`, or fetch that ref. The script exits 2 instead of passing when it is missing.

### Brownfield Path

1. Export from the running non-production service: NestJS `/api/docs-json`, Elysia `/api/docs/json`, FastAPI `/openapi.json`. Commit it unchanged as the baseline.
2. Lint it and report the debt. Switch off only the rules that fail today, each with a dated comment; `check-breaking.sh` is on from day one.
3. Drift check: in the service's tests, export the spec and compare it with the committed file.
4. **Stop for a yes** before an incompatible change. The path is: add the new field or `/api/v2`, mark the old one `deprecated: true`, watch usage reach zero, then remove it. An approved break is one line in `.oasdiff-ignore` (the message text as oasdiff prints it), removed after release; never change the base ref to get a pass.

Event payloads: add optional fields freely; anything else is a new channel address (`item.created.v2`) published next to the old one. No diff tool gates AsyncAPI here, so a person reviews each event change.

## Owned Files & Environment Contract

`openapi/*`, `asyncapi/*`, `scripts/check-breaking.sh`, `scripts/verify.d/15-contracts.sh`, `generated/*`. Variable: `CONTRACT_BASE_REF`.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/15-contracts.sh
npx --no-install openapi-typescript openapi/api.v1.yaml -o generated/api.d.ts && npx --no-install tsc --noEmit --strict generated/api.d.ts
```
Show once that it can fail, then undo: delete an `operationId` (lint exits 1); add a required property to a request body (`check-breaking.sh` exits 1); use a base ref that does not exist (exit 2). Comparing a file with itself proves nothing.

## Common Failure Modes & Rollback

- **Breaking check passes on everything**: base equals head, or the file is new on the base. The script prints `NEW` for the latter; read it.
- **Rules of the wrong kind fire**: keep one ruleset per folder. Spectral filters by document format, but custom rules without `formats` apply to both.
- **Ugly generated names**: missing `operationId`.
- **Rollback**: restore the owned paths from the restore point and regenerate. A contract already released to consumers is changed forward, not reverted.
