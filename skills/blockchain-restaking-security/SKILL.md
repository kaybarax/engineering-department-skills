---
name: blockchain-restaking-security
description: "Use when your app relies on EigenLayer or another restaking or shared-security service and you need to monitor operators, slashable stake, quorum or concentration risk."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Blockchain Restaking & Shared Security

## Purpose & When to Use

**Read-only monitoring** of a shared-security service you depend on: snapshots of operators and slashable stake, graded against thresholds a person set. EigenLayer is the worked example.

**Out of scope, stop for a protocol specialist and an audit:** building an AVS, slashing conditions, veto committees, operator-set or quorum configuration, running an operator, delegating or withdrawing stake, choosing operators as an investment. Other protocols (Symbiotic, Babylon, Jito) have different stake semantics; add an adapter only after a specialist confirms what its numbers mean. Grades are engineering signals, not financial advice and not proof of safety.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing metrics, alerting and chain-read code.

**Usually fits here:**

- **Snapshot pipeline (pipes and filters):** one finalized block per snapshot; pure scoring; storage and alerting as adapters.
- **Specification rules:** each rule is independent and testable.
- **Fail-unknown:** missing, partial or old data is `UNKNOWN`, never `HEALTHY`.
- **Least privilege:** read-only, no key.

**Usually wrong here:**

- Event-by-event running totals (one missed log makes the grade wrong without notice); automatic enforcement from the first day (false positives stop the product).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: anything automatic that pauses or changes a product.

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

Standalone worker and API (port 3023, `/api/v1`) or a module beside the indexer. Starts in alert-only mode in both greenfield and brownfield.

## Handoff Contract

- **Consumes:** archive-capable RPC, operator-set identity (AVS address and set id) from the service's own docs, value secured, client-software data if available.
- **Produces:** snapshots, `GET /api/v1/restaking/sets/:id/health`, metrics `restaking_grade` and `restaking_snapshot_age_seconds`, alert rules.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `prometheus-metrics-alerting`, `engineering-docs-adr-runbooks`, `threat-modeling`.

## Prerequisites & Latest-Version Check

Node 22+, `viem` (pin the current version). Take addresses from the protocol repository; [contracts.example.json](assets/contracts.example.json) holds the EigenLayer Ethereum mainnet proxies from its README and must be re-checked. Take the ABI from the same release tag as the deployment, not from memory. Facts checked:

- `AllocationManager.getMinimumSlashableStake(operatorSet, operators, strategies, futureBlock)` returns a minimum only when `futureBlock` is above the current block and fewer than `DEALLOCATION_DELAY` blocks ahead. It is 0 for operators not slashable now, and does **not** count slashable stake in the withdrawal queue.
- `getAllocatedStake` and delegated totals are not slashable stake. Do not use them as security.
- Read on mainnet on the recorded date: `DEALLOCATION_DELAY()` and `DelegationManager.minWithdrawalDelayBlocks()` 100800 blocks, `ALLOCATION_CONFIGURATION_DELAY()` 126000. Read them again; testnets differ.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Which service, operator set ids and strategies; where they are documented.
2. Value secured and its price source (stakes in different tokens need one audited conversion; without it, score each strategy separately).
3. Thresholds and quorum, set by the risk owner. The example values are placeholders, not recommendations.
4. What "live" means: the service's own signing data. If none exists, say liveness is unmonitored.
5. Who is paged, and who may act.

## Step-by-Step Procedure

### Greenfield Path

1. **Dependency note** (`docs/restaking-dependency.md`): what breaks if operators collude, stop or are slashed; which faults are actually slashable today, with a link to the code. "Slashable in principle" is not a control.
2. **Registry** check with `verify-addresses.mjs` from `smart-contract-evm`; code hashes, implementations and their hashes are required. Alert when one changes.
3. **Ingest** at a finalized block: `getMembers`, `getStrategiesInOperatorSet`, then `getMinimumSlashableStake`, all pinned to the same block number. Any failed call discards the snapshot. Watch `OperatorSlashed` and `AllocationUpdated` events.
4. **Score.** Copy [risk-scorer.mjs](assets/risk-scorer.mjs), [its tests](assets/risk-scorer.test.mjs) and [risk-thresholds.example.json](assets/risk-thresholds.example.json). Count operators under common control as one before scoring; the chain cannot tell you, so record how it was decided.
5. **Alert** on a grade change, snapshot age and implementation change.
6. **Stop: enforcement approval.** Anything automatic (pausing a feature, widening confirmations) needs the user's yes after at least the agreed shadow period and a false-positive review. This service holds no key and never moves stake.

### Brownfield Path

1. Read only: `rg -n "AllocationManager|DelegationManager|AVSDirectory|operatorSet|quorum|slash" --glob '!node_modules'`
2. Report: totals that include delegated or queued stake, data of unknown age shown as healthy, one RPC, hardcoded delays, claims in docs or marketing that exceed what is slashable.
3. Run the scorer beside the current dashboard, explain each difference, then replace.

## Owned Files & Environment Contract

`src/restaking/**`, `config/risk-thresholds.json`, `config/contracts.json`, `docs/restaking-dependency.md`, `rules/blockchain-restaking-security.yml`, `scripts/verify.d/60-restaking.sh`. Env: `PORT=3023`, `DATABASE_URL`, `RPC_URL_<chainId>`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`. The health endpoint needs a token with scope `restaking:read`.

## Verification & Smoke Tests

```bash
set -euo pipefail   # run as a bash script: any failing line is a failure
node --test src/restaking/risk-scorer.test.mjs       # includes stale, partial and unfinalized fixtures
node <skills-dir>/smart-contract-evm/scripts/verify-addresses.mjs config/contracts.json
cast call "$ALLOCATION_MANAGER" 'DEALLOCATION_DELAY()(uint32)' --rpc-url "$RPC_URL_1"
# SET_ID: the id recorded in docs/restaking-dependency.md. .tokens/reader.hdr: one line `Authorization: Bearer <test token>`
# stop the ingester, wait past maxSnapshotAgeSeconds: the grade must become UNKNOWN
test "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:3023/api/v1/restaking/sets/$SET_ID/health")" = 401
test "$(curl -sf -H @.tokens/reader.hdr "http://127.0.0.1:3023/api/v1/restaking/sets/$SET_ID/health" | jq -er .grade)" = UNKNOWN
```

Compare one snapshot by hand with the same calls made through `cast` at the same block.

## Common Failure Modes & Rollback

- **Archive data missing:** the call fails; do not fall back to `latest` mid-snapshot.
- **Protocol upgrade changes semantics:** implementation alert, grade `UNKNOWN` until a person re-reads the release.
- **One bug hits most operators:** `CLIENT_MONOCULTURE` and `CLIENT_UNKNOWN` exist for this; unknown is not fine.
- **Rollback:** disable the consumers' use of the grade, redeploy the previous version of `src/restaking`. Nothing on chain was changed.
