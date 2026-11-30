---
name: smart-contract-polygon
description: "Use when Solidity contracts target Polygon PoS or Amoy: chain IDs, POL gas fees, finality, Polygonscan verification and leaving Mumbai. Adds Polygon facts to smart-contract-evm."
license: Apache-2.0
metadata:
  department: smart-contracts-networks
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Smart Contract — Polygon PoS (chain profile)

## Purpose & When to Use

Polygon PoS facts for `smart-contract-evm`, which holds the procedure, assets, gates and approval stops. Not for Polygon zkEVM or CDK chains.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new. Design follows `smart-contract-evm`.

**Usually fits here:**

- **Strategy as data:** [chain-profile.json](assets/chain-profile.json) is the plug-in point for this chain; the procedure stays in one place.
- **Reuse (DRY):** the assets and gates of `smart-contract-evm`; add only chain facts here.

**Usually wrong here:**

- A Polygon copy of the EVM procedure or tooling (two gates drift apart); counting confirmations instead of the finalized block (reorgs).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: broadcasts and everything under Approval stops in `smart-contract-evm`.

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

As in `smart-contract-evm`: standalone by default, monorepo optional, greenfield and brownfield.

## Handoff Contract

- **Consumes:** [chain-profile.json](assets/chain-profile.json), `smart-contract-evm` assets.
- **Produces:** the same outputs, with `deployments/polygon.json` and `deployments/amoy.json`.
- **Next recommended skills:** `blockchain-ingestion-worker`, `blockchain-stablecoin-payments`.

## Prerequisites & Latest-Version Check

| Fact | Value | Checked 2026-11-29 |
|---|---|---|
| Mainnet / testnet | 137 / Amoy 80002 | Polygon docs, `eth_chainId` |
| Public RPC (rate limited) | `https://polygon.drpc.org`, `https://polygon-amoy.drpc.org` | Polygon docs |
| Opcodes | Shanghai, Cancun, Prague (BLS precompile) and Osaka (CLZ) probes passed on both; the public Amoy RPC timed out on `finalized` | `chain-check.mjs` |
| Priority fee | floor 25 gwei documented for mainnet; node answered 30 gwei | gas station docs, RPC |
| Finality | `finalized` tag works, 2-3 blocks behind | RPC |
| Explorer API | Etherscan V2, chains 137 and 80002 | chain list |

Forks change gas prices and opcodes (the 2026 Chicago fork repriced some), so re-run the check; do not trust this table.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

Those of `smart-contract-evm`, and: Polygon PoS is meant, not another Polygon chain? Which RPC provider?

## Step-by-Step Procedure

### Greenfield Path

1. Follow `smart-contract-evm` with this profile:
   ```bash
   node ../smart-contract-evm/scripts/chain-check.mjs --profile assets/chain-profile.json --network amoy --rpc "$EVM_RPC_URL" --evm cancun
   ```
2. Fees: use `eth_maxPriorityFeePerGas` and the latest base fee, or the gas station URL in the profile. Never a constant. Foundry: `--priority-gas-price` only with a value just queried.
3. Wait for the `finalized` block, not for a number of confirmations. `deployment-registry.sh` does this.

### Brownfield Path

Run the discovery of `smart-contract-evm`, then:

```bash
grep -rnE '80001|mumbai|polygonscan\.com/api|POLYGONSCAN_API_KEY|MATIC|30e9|30 ?gwei|maxPriorityFee' . --exclude-dir={node_modules,lib,out,artifacts}
```

Mumbai (80001) is gone: move to Amoy. Replace the Polygonscan key with `ETHERSCAN_API_KEY`. The native token is POL. Show the changes before applying them.

## Owned Files & Environment Contract

- **Owned:** `chain-profile.json`, `deployments/polygon.json`, `deployments/amoy.json`.
- **Env:** that of `smart-contract-evm`. Existing names such as `POLYGON_RPC_URL` stay; map them to `EVM_RPC_URL` when calling the scripts.

## Verification & Smoke Tests

```bash
node ../smart-contract-evm/scripts/chain-check.mjs --profile assets/chain-profile.json --network polygon --rpc "$EVM_RPC_URL" --evm cancun
bash ../smart-contract-evm/scripts/deployment-registry.sh verify deployments/polygon.json
```

Show it failing once: pass an RPC of another chain; the chain ID check exits 1.

## Common Failure Modes & Rollback

- **Transaction underpriced:** the fee was static. Query again; the base fee moves quickly.
- **Reorg seen by the indexer:** it read `latest`. Use `finalized`.
- **Token or bridge address wrong:** bridged and native USDC are different contracts. Apply the address rule of `smart-contract-evm`.
- **Rollback:** as in `smart-contract-evm`; only the owned files above.
