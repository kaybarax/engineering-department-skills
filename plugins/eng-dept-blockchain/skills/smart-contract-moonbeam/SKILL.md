---
name: smart-contract-moonbeam
description: "Use when a project mentions Moonbeam, Moonriver, Moonbase, GLMR or MOVR contracts. Retirement only: inventory, preserve evidence, migrate elsewhere. The team announced the networks would run until 31 July 2026. No new deployments."
license: Apache-2.0
metadata:
  department: smart-contracts-networks
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Smart Contract — Moonbeam (retired chain profile)

## Purpose & When to Use

**Retirement only. Do not start new work on Moonbeam, Moonriver or Moonbase.** Use this skill for code that still targets them: take inventory, keep evidence, move the product to another chain with `smart-contract-evm`.

What is evidenced (2026-11-29), and what is not:

| Statement | Evidence |
|---|---|
| **31 July 2026 was the announced deadline for holders to bridge** GLMR and MOVR 1:1 to Base ERC-20 tokens | both announcements |
| The Moonbeam announcement says the network "will continue operating" until that date and speaks of the chain winding down; it names no shutdown block or time | Moonbeam announcement |
| Newest block served: Moonbeam 2026-08-10 11:36 UTC, Moonriver 2026-08-10 08:27 UTC, Moonbase Alpha 2026-07-30 14:31 UTC | one third-party RPC each (OnFinality, dRPC, dRPC); blocks continued after the deadline |
| `docs.moonbeam.network` does not resolve; `rpc.api.moonbeam.network` resolves but answers no JSON-RPC; Etherscan V2 does not list 1284, 1285 or 1287 | DNS, HTTP, chain list |
| **Not evidenced:** an official shutdown date, the reason the blocks stop, the state of balances left behind, a date for Moonbase Alpha | no source found |

Do not write that the network "shut down on 31 July". Say: bridge deadline 31 July 2026; no newer block than those above found.

Sources: [Moonbeam announcement](https://moonbeam.network/news/moonbeam-strategic-update-moonbeam-network-relaunches-on-base), [Moonriver announcement](https://moonbeam.network/news/moonriver-strategic-update-movr-is-migrating-to-base).

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first contracts and tests already in the project.

**Usually fits here:**

- **Strangler Fig** for clients and services: move one at a time, compare, remove the old path.
- **Port** for anything that called a Moonbeam precompile (XCM, staking, batch, XC-20): it has no equivalent address elsewhere.
- **Immutable archive:** checksummed snapshot of addresses, ABIs and balances, because the chain may not answer again.

**Usually wrong here:**

- Re-deploying unchanged code at the same address elsewhere (the address may belong to someone else); new work on a retired chain.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: anything involving funds or obligations: re-issue, claim or abandonment.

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

Brownfield only.

## Handoff Contract

- **Consumes:** existing repository, deployment records, any archive-node or indexer data the team holds.
- **Produces:** inventory, decision record, migration plan; [chain-profile.json](assets/chain-profile.json) marks the chain retired.
- **Next recommended skills:** `smart-contract-base`, `smart-contract-polygon`, `smart-contract-polkadot`, `blockchain-cross-chain-interop`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Re-read the announcements and check whether the chain answers before relying on this page. A node that answers with chain ID 1284 is not proof the network is live: `chain-check.mjs` prints the block age and always fails on this profile, because the networks are marked retired.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Are there still user funds or obligations on the old contracts? This needs the owner, and legal advice if funds are stranded.
2. Target chain, and whether state is re-issued, claimed with a Merkle proof, or abandoned.
3. Which archived data is trusted, and at which block?

## Step-by-Step Procedure

### Greenfield Path

Do not build here: explain the status, recommend another chain with the reason, and continue there with the assumption stated if the request leaves the chain open. For Polkadot-based EVM contracts look at Polkadot Hub through `smart-contract-evm`; for a FRAME pallet use `smart-contract-polkadot`.

### Brownfield Path

1. Discovery, read-only:
   ```bash
   grep -rnE '\b(1284|1285|1287|1281)\b|moonbeam|moonriver|moonbase|GLMR|MOVR|moonscan|MOONSCAN_API_KEY|0x0{37}[48][0-9a-fA-F]{2}' . --exclude-dir={node_modules,lib,out,artifacts}
   node ../smart-contract-evm/scripts/chain-check.mjs --profile assets/chain-profile.json --network moonbeam --rpc "$EVM_RPC_URL"   # exits 1 by design; read the block age
   ```
2. Export what is left: addresses, ABIs, source, roles, last indexed block, balances snapshot with its source. Store it with checksums.
3. Tell the user which parts of the product depend on the chain. State the recommended target and the reason, then continue with reversible work. **Stop** for anything involving funds or obligations, including whether state is re-issued, claimed or abandoned.
4. Rebuild on the target chain through `smart-contract-evm`, all gates. Never reuse an address from the old chain: the same address elsewhere may belong to someone else or have no code.
5. Remove the old network from deploy configuration, CI, alerts and wallets in one reviewed change per area. Keep the historical registry file and set its status to retired.

A test network that only borrows the chain ID 1281 or 1284 does not have Moonbeam's precompiles; tests that passed that way proved nothing about them.

## Owned Files & Environment Contract

- **Owned:** `chain-profile.json`, `docs/moonbeam-retirement.md`. Deployment records are kept, not deleted.
- **Env:** remove `MOONBEAM_RPC_URL`, `MOONBASE_RPC_URL`, `MOONSCAN_API_KEY`, `MOONBEAM_PRIVATE_KEY` after approval; rotate any key that was stored in a file.

## Verification & Smoke Tests

```bash
# Fails while any live configuration still points at the retired chains.
if grep -rnE 'moonbeam|moonbase|moonriver' foundry.toml hardhat.config.* .env.example .github 2>/dev/null; then echo "FAIL: retired network in live configuration"; exit 1; fi
jq -e '.status == "retired" and all(.networks[]; .retired)' assets/chain-profile.json
bash scripts/verify.sh
```

## Common Failure Modes & Rollback

- **Someone offers an RPC or a "recovery" site:** treat as hostile; use only the project's own announcements, and leave any claim to the owner.
- **Finality polling:** where a node is still available, read the `finalized` block; never count blocks.
- **Deleting old config breaks the indexer's history reads:** archive first.
- **Rollback:** configuration changes are ordinary commits on the owned paths; on-chain state on the old network cannot be changed.
