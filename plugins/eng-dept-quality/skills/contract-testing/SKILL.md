---
name: contract-testing
description: "Use when one service's change can break another: API or client changes, consumer-driven contracts with Pact, checking a gateway against the API behind it, or proving a rewrite matches the old service."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns vitest-jest-unit-integration-testing
  last-verified: "2026-11-29"
---

# Contract Testing

## Purpose & When to Use

Catch breaking changes between separately deployed services without running them all together. The API description itself and its compatibility checks belong to `openapi-asyncapi-contracts`.

| Situation | Use |
|---|---|
| You own consumer and provider, deployed separately | Pact, committed pact files or a broker |
| Public API, unknown consumers | schema compatibility (`openapi-asyncapi-contracts`) |
| Two implementations must match (gateway/API, old/new) | parity suite below |
| One deployable, shared types | neither; the compiler and integration tests cover it |

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Consumer-driven contract:** the consumer's real client code produces the contract; the provider replays it. Trade-off: covers shape and status, not business rules.
- **Anti-Corruption Layer:** the client module is the only place that knows the provider's shape, so it is the unit under test.
- **Tolerant reader**: match by type, and only fields the client reads.
- **Expand and contract** for breaking changes, consumers first.

**Usually wrong here:** Pact for one deployable with shared types (the compiler covers it); copying whole responses (couples to unused fields); a broker before committed pact files stop being enough.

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

- **Standalone (default):** each repository holds its own side; pact files travel through a broker or an approved artifact store. **Monorepo:** pacts committed in `pacts/`.
- **Greenfield:** start with one consumer and its most important call. **Brownfield:** capture what clients use today before changing anything.

## Handoff Contract

- **Consumes:** client modules, a startable provider, `scripts/check-tests.mjs`, error shape and prefix from `engineering-contract`.
- **Produces:** `test/contract/**`, `pacts/*.json`, `vitest.contract.config.ts`, `scripts/verify-pacts.mjs`, `scripts/verify.d/55-contracts.sh`, script `test:contract`.
- **Next Recommended Skills:** `openapi-asyncapi-contracts`, `polyrepo-service-orchestration`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

`npm view @pact-foundation/pact version engines`. Checked 2026-11-29: 17.1.4, Node 22+. Since v16 `Pact` is the V4 builder and `Matchers` the V3 matchers; older examples mean `PactV2`. It ships a native library, so check the platform and allow its install script.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Consumer, provider, and who deploys each.
2. How pacts are shared. A broker is a new service: **stop** and ask before creating one or an account.
3. How the provider starts locally and how to set up each state.

## Step-by-Step Procedure

### Greenfield Path

1. Consumer: copy [orders-client.pact.int.test.ts](assets/contract/orders-client.pact.int.test.ts), [vitest.contract.config.ts](assets/vitest.contract.config.ts) and the script in its header. Replace names and calls. Import the **real** client.
2. Match by type, and only the fields the client reads. Do not copy a whole response. Cover success, empty, not found, unauthorised and validation error.
3. Run `node --run test:contract`, review the JSON in `pacts/`, record the baseline with `check-tests.mjs --suite contract … --write`, commit.
4. Copy [55-contracts.sh](assets/verify.d/55-contracts.sh): it regenerates the pacts and fails if the committed files differ.
5. Provider: copy [verify-pacts.mjs](scripts/verify-pacts.mjs) and [provider-states.mjs](assets/contract/provider-states.mjs), implement every state against the test datastore, start the provider with `APP_ENV=test`, run the verification. Add it to the provider's own `verify.d` with the start and stop commands. The script also fails when no pact matches, when a state has no handler and when a handler throws; Pact alone lets those pass.
6. With a broker: publish pacts and results from CI, and before a deploy run `pact-broker can-i-deploy --pacticipant <name> --version <commit> --to-environment <env>` (exit 1 means no; CLI from `@pact-foundation/pact-cli`).

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   git grep -nlE 'pact|contract' -- '*.json' '*.ts' '*.js' '*.yml' | head -30
   git grep -nE 'fetch\(|axios|ky\.|HttpClient' -- 'src' | head -50
   ```
2. List each client call: method, path, fields read, statuses handled. That list is the first contract.
3. A provider that fails the first verification may be right. Compare with production behaviour, state the evidence and which side you change, and continue; ask only if a released client would break.

### Parity

Copy [parity.int.test.ts](assets/contract/parity.int.test.ts). It needs two different URLs, asserts the expected status as well as equality (two equal 500s are not parity) and compares bodies after replacing only named volatile fields. Read-only requests; local or test targets. Adding a volatile field needs a reason.

### Everyday Work

- Adding a field the provider returns: no contract change. Removing, renaming, retyping or making a request field required: breaking; use expand and contract, consumers first.
- Contract diff in a pull request: ask the provider's owner before merging.

### Approval Stops

Publishing to a shared broker, recording a deployment, deleting or weakening an interaction, creating a broker or account, running parity against a shared environment.

## Owned Files & Environment Contract

- **Owned:** files under Produces.
- **`.env.example` block:** `PARITY_PRIMARY_URL=`, `PARITY_SECONDARY_URL=`; with a broker `PACT_BROKER_BASE_URL=`, `PACT_BROKER_TOKEN=`.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/55-contracts.sh
APP_ENV=test node scripts/verify-pacts.mjs --pacts pacts --provider <name> --url http://127.0.0.1:<port> --states test/contract/provider-states.mjs
```

Prove it: change one provider field from string to number, show verification fail, undo.

## Common Failure Modes & Rollback

- **Pact file has old interactions:** it is merged on each run; `test:contract` deletes `pacts/` first.
- **Two tests share state and description:** Pact requires the pair to be unique.
- **Verifier passes though a handler did nothing:** assert inside the handler that the data exists.
- **Rollback:** revert the owned paths. Never delete an interaction to unblock a provider; agree the change with the consumer.
