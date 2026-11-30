---
name: smart-contract-base
description: "Use when Solidity contracts target Base or Base Sepolia: chain IDs, 200 ms blocks, L1 data fees, finality, Basescan verification. Adds Base facts to smart-contract-evm."
license: Apache-2.0
metadata:
  department: smart-contracts-networks
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Smart Contract — Base (chain profile)

## Purpose & When to Use

Base facts for `smart-contract-evm`, which holds the procedure, assets, gates and approval stops.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new. Design follows `smart-contract-evm`.

**Usually fits here:**

- **Strategy as data:** [chain-profile.json](assets/chain-profile.json) is the plug-in point for this chain; the procedure stays in one place.
- **Reuse (DRY):** the assets and gates of `smart-contract-evm`; add only chain facts here.

**Usually wrong here:**

- A Base copy of the EVM procedure or tooling (two gates drift apart); block-number timing taken from L1 (it behaves differently on an L2).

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
- **Produces:** the same outputs, with `deployments/base.json` and `deployments/base-sepolia.json`.
- **Next recommended skills:** `blockchain-account-abstraction`, `blockchain-ingestion-worker`, `blockchain-stablecoin-payments`.

## Prerequisites & Latest-Version Check

| Fact | Value | Checked 2026-11-29 |
|---|---|---|
| Mainnet / testnet | 8453 / Base Sepolia 84532 | Base docs, `eth_chainId` |
| Public RPC (rate limited, no trace) | `https://mainnet.base.org`, `https://sepolia.base.org` | Base docs |
| Opcodes | Shanghai, Cancun, Prague (BLS precompile) and Osaka (CLZ) probes passed on both | `chain-check.mjs` |
| Block time | 200 ms since the Denim upgrade (mainnet 5 November 2026); `block.timestamp` stays in whole seconds, so five blocks share one | Base docs |
| Flashblocks | retired by Denim | Base docs |
| Finality | `finalized` is L1-based: about 5,300 to 7,000 blocks behind when checked | RPC |
| Explorer API | Etherscan V2; Base is listed as paid tier for most endpoints, source endpoints are listed as free | Etherscan docs |

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

Those of `smart-contract-evm`, and: any logic measured in blocks? L1 messaging? Smart-account users (`blockchain-account-abstraction`)?

## Step-by-Step Procedure

### Greenfield Path

1. Follow `smart-contract-evm` with this profile:
   ```bash
   node ../smart-contract-evm/scripts/chain-check.mjs --profile assets/chain-profile.json --network base-sepolia --rpc "$EVM_RPC_URL" --evm cancun
   ```
2. Measure time with `block.timestamp`, never `block.number`. Do not use the timestamp as a unique or ordering key. Use a timestamp clock for governance votes (ERC-6372).
3. Fees have an execution part and an L1 data part. Estimate with the node on a real Base RPC; Anvil does not charge the L1 part. Keep calldata small only where measurement shows it matters.
4. Treat `latest` as reversible. Release value only after the `safe` or `finalized` block, by a written rule per amount.

### Brownfield Path

Run the discovery of `smart-contract-evm`, then:

```bash
grep -rnE 'block\.number|blockhash|votingDelay|votingPeriod|observe\(|flashblock|basescan\.org/api|BASESCAN_API_KEY' . --include='*.sol' --include='*.ts' --include='*.toml' --exclude-dir={node_modules,lib,out,artifacts}
```

Block-count durations now run ten times faster. Deployed and tunable: multiply durations by 10 and divide per-block caps by 10 (a person signs). Deployed and immutable: report the effect and plan a migration. Replace the Basescan key with `ETHERSCAN_API_KEY`.

## Owned Files & Environment Contract

- **Owned:** `chain-profile.json`, `deployments/base.json`, `deployments/base-sepolia.json`.
- **Env:** that of `smart-contract-evm`. Existing names such as `BASE_RPC_URL` stay; map them to `EVM_RPC_URL` when calling the scripts.

## Verification & Smoke Tests

```bash
node ../smart-contract-evm/scripts/chain-check.mjs --profile assets/chain-profile.json --network base --rpc "$EVM_RPC_URL" --evm cancun
bash ../smart-contract-evm/scripts/deployment-registry.sh verify deployments/base.json
if grep -rnE 'block\.number' src; then echo "FAIL: justify or remove block.number"; exit 1; fi
```

`record` refuses until the deploy block is finalized; on Base that takes many minutes. Wait; do not lower the check.

## Common Failure Modes & Rollback

- **Timelock ended early, votes too short, rate limit too high:** block counting; see Brownfield.
- **Fork test cheaper than reality:** the L1 data fee is missing on Anvil.
- **Log ranges refused:** 200 ms blocks make ranges long. Lower `LOG_CHUNK` and verify soon after deployment.
- **Explorer API refuses verification:** use `--verifier sourcify` or `--verifier blockscout`.
- **Rollback:** as in `smart-contract-evm`; only the owned files above.
