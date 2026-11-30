---
name: blockchain-modular-rollups
description: "Use when choosing between an L1, a shared L2 or an own rollup or appchain, comparing data-availability layers, or monitoring an L2 your app depends on."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Blockchain Modular Rollups & Appchains

## Purpose & When to Use

Two jobs only: (1) produce a sourced **decision record** for where an application should run, and (2) describe and **monitor** a chain the application depends on.

**Out of scope, stop for a specialist team:** launching or operating a rollup, genesis or proof-system configuration, sequencer, batcher, proposer or prover keys, bridge deployment, upgrades, sequencer decentralisation, running data-availability nodes. If the decision is to launch one, this skill ends with a requirements hand-off to the stack vendor, a RaaS provider or an experienced operator, plus an external audit.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first a mature shared chain before any own chain.

**Usually fits here:**

- **ADR with measured inputs:** a score without a source is an opinion; mark it as one.
- **Anti-corruption layer:** chain-specific fee, finality and messaging behaviour sits behind one interface, so the app can move.
- **Configuration as data:** `config/chain-profile.json` drives one generic check.
- **YAGNI:** a shared L2 unless a requirement is proven unmet by test.

**Usually wrong here:**

- Own rollup or appchain for branding or a guess about load (operations and trust cost); L1 assumptions about block time in application code.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: launch, spend, vendor contracts, bridge deposits and value-moving migration.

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

Files in the application repo (`docs/`, `config/`) or a small standalone repo. No service and no package dependencies. Greenfield writes the decision record; brownfield profiles the chain in use first.

## Handoff Contract

- **Consumes:** measured workload, security and legal constraints, RPC endpoints.
- **Produces:** `docs/modular-rollups/decision.md`, `docs/modular-rollups/da-comparison.md`, `config/chain-profile.json`, a scheduled check.
- **Next Recommended Skills:** `engineering-docs-adr-runbooks`, `blockchain-cross-chain-interop`, `blockchain-ingestion-worker`, `prometheus-metrics-alerting`, `cost-budget-alerts`.

## Prerequisites & Latest-Version Check

Node 22+. Read on the day, with URLs in the record: each stack's docs and release status; each chain's entry and the stage criteria at ethbeat.org (L2BEAT's current name; `l2beat.com/stages` redirects there). As checked, Stage 1 asks for at least 75% of the Security Council to be needed to block or forge withdrawals and a 7-day exit window for other upgrades; Stage 2 asks for a permissionless proof system and 30 days. Stages describe rollups with data on L1; do not give a validium or alt-DA chain a rollup stage.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Measured or estimated transactions per second, size, latency target, and where the numbers come from.
2. What the app needs that a shared chain cannot give (custom gas token, permissioning, isolation).
3. Value at risk, acceptable withdrawal delay, acceptable upgrade-key trust.
4. Budget and on-call capacity. No on-call team means no own chain.
5. Data residency and other legal constraints (a person from legal).

## Step-by-Step Procedure

### Greenfield Path

1. **Describe the layers** for each candidate: execution, ordering, settlement, data availability. For each, who can stop it, censor it, change it or lose its data.
2. **Decision record** with the options *shared L2*, *L1*, *managed rollup*, *self-operated rollup*, *sovereign appchain*. Columns: requirement met (yes/no, evidence), cost per month (quote or calculator link), withdrawal delay, forced-inclusion path, upgrade delay, proof status, exit plan. Default: a mature shared L2 unless a requirement is proven unmet by test.
3. **DA comparison** when data is not on L1. State plainly who must be honest, what users lose if data is withheld, what the fallback does and whether the stack supports that DA option today (link). Unknown stays "unknown".
4. **Chain profile.** Copy [chain-profile.example.json](assets/chain-profile.example.json); fill every `<verify: …>` from the chain's official docs. The placeholders fail the check on purpose.
5. **Application rules:** include the L1 data fee in fee estimates; do not assume `block.number` or `block.timestamp` behave like L1 (read the chain's docs); use `safe` or `finalized` for value; define behaviour when the sequencer is down. On the OP Stack, forced transactions go to `OptimismPortal` on L1 and are included when the sequencer resumes or after the 12-hour sequencing window.
6. **Schedule** [check-chain-profile.mjs](scripts/check-chain-profile.mjs) `--live` and alert on a non-zero exit. A run that cannot reach the chain is a failure.
7. **Decision.** Give the user the record with the choice and the reason, and continue with reversible work (profile, check, adapters). Any launch, spend, vendor contract or bridge deposit is outside this skill and needs the user's explicit yes.

### Brownfield Path

1. Read only:
   ```bash
   rg -n "chainId|rpcUrl|RPC_URL|block\.number|block\.timestamp|blockTag|'latest'" --glob '!node_modules'
   rg -n "estimateGas|gasPrice|maxFeePerGas|getL1Fee|estimateTotalFee" --glob '!node_modules'
   ```
2. Report single RPC, `latest` used for value, missing L1 fee, unmonitored sequencer, unknown upgrade keys.
3. Add the profile and the check; then fix one assumption at a time with tests. Migration between chains needs its own plan, with `blockchain-cross-chain-interop` and an approval for each value-moving step.

## Owned Files & Environment Contract

`docs/modular-rollups/*.md`, `config/chain-profile.json`, `scripts/check-chain-profile.mjs`, `scripts/verify.d/60-chain-profile.sh` (static mode only; live mode belongs in the scheduler). Env: the names listed in the profile (`RPC_URL_<chainId>` for each chain, `RPC_URL_<chainId>_FALLBACK` for the second endpoint, which must be another host).

## Verification & Smoke Tests

```bash
set -euo pipefail   # run as a bash script: any failing line is a failure
node --test scripts/check-chain-profile.test.mjs            # copied next to the script
node scripts/check-chain-profile.mjs config/chain-profile.json
node scripts/check-chain-profile.mjs config/chain-profile.json --live
# no unresolved placeholder and at least one https source in each record
if grep -rn '<verify:' config/chain-profile.json docs/modular-rollups; then exit 1; fi
for f in docs/modular-rollups/*.md; do grep -q 'https://' "$f" || { echo "no source in $f"; exit 1; }; done
```

## Common Failure Modes & Rollback

- **Safe head stops while latest advances:** batches are not reaching L1. Treat `latest` as reversible; pause value-moving actions.
- **Batcher out of funds (own chain):** listed under `funded`; the operator tops up, not the agent.
- **Instant upgrades:** record `upgradeDelaySeconds` as 0 honestly; users then trust the keys.
- **Rollback:** revert the owned files; keep the previous RPC entries until traffic has moved back. Deposited or bridged funds are not affected by a file rollback.
