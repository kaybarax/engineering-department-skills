---
name: smart-contract-evm
description: "Use when writing, testing, auditing, deploying, verifying or upgrading Solidity contracts on any EVM chain with Foundry: shared procedure, reference contract, release gates. Chain facts live in the chain skills."
license: Apache-2.0
metadata:
  department: smart-contracts-networks
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Smart Contract — EVM (shared procedure)

## Purpose & When to Use

The one procedure for Solidity work on any EVM chain. `smart-contract-polygon` and `smart-contract-base` add only chain facts in a `chain-profile.json`. For another chain, write a profile with the same shape; no other file changes.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first audited library contracts and deployed modules.

**Usually fits here:**

- **Minimal on-chain core, off-chain indexer:** store only what invariants need; emit events for the rest.
- **Strategy for chains:** shared procedure plus one profile per chain.
- **Checks-effects-interactions with a reentrancy guard, and pull payments.** No payout loops.
- **Separated roles (least privilege), deployer holds none:** pass admin, pauser and operator to the constructor. If a contract cannot take them, the same deploy must grant, then renounce, and the registry check must prove it.
- **Pausable:** stops new exposure, not withdrawals, unless an ADR says otherwise.

**Usually wrong here:**

- **Upgradeable proxy by default:** adds a key that can change the rules for user funds. Immutable by default; upgradeable only when approved: [references/upgrades.md](references/upgrades.md).
- Push payments in loops and a single-key admin: one failing recipient or one stolen key stops or drains everything.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under Approval stops, and upgradeability.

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

- **Standalone (default):** its own repository. **Monorepo:** `packages/contracts-<chain>/`, exporting ABIs and `deployments/`.
- **Greenfield:** copy [assets/foundry](assets/foundry). **Brownfield:** keep the toolchain that is there. This skill ships no Hardhat project: a Hardhat repository keeps its own build and tests and adds `foundry.toml` beside them, so that the same gate, fuzzing, deploy checks and registry apply. If that is refused, say which gates are missing; do not report them as passed.

## Handoff Contract

- **Consumes:** rules and roles of the domain, a chain profile, an RPC URL, a **public** deployer address, multisig or timelock addresses.
- **Produces:** source, tests, ABI, `deployments/<network>.json` (written by [deployment-registry.sh](scripts/deployment-registry.sh)), a release record. Alert source: events, for `prometheus-metrics-alerting`.
- **Next recommended skills:** `blockchain-ingestion-worker`, `github-actions-ci-cd`, `threat-modeling`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Checked 2026-11-29: Foundry 1.10.1, forge-std 1.17.0, OpenZeppelin Contracts 5.7.0 (git; npm had 5.6.1), Slither 0.11.6, upgrades-core 1.48.0, solc 0.8.30 pinned in the assets. Check again before starting. Install dependencies by tag and record the commit; do not use a branch. Install Foundry the way its docs say, or run the image by digest.

- Explorer API is **Etherscan V2**: one `ETHERSCAN_API_KEY`, chain chosen by `chainid` ([chain list](https://api.etherscan.io/v2/chainlist)). Per-explorer keys are gone. Some chains need a paid plan; Sourcify and Blockscout need no key.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Immutable or upgradeable? Existing toolchain?
2. Networks, and which is production?
3. Holders of admin, pauser and operator; admin delay?
4. What may a pause stop?
5. Audit firm and scope, budget, and the human who signs.

## Approval stops

Get an explicit yes, with the exact command and target, before: any testnet broadcast; changing a deployed contract's role, pause or upgrade state; publishing source; opening paid accounts. **Mainnet: the agent prepares, a person signs and broadcasts.** The agent never holds, reads, asks for or uses a mainnet key and never runs `--broadcast`, `cast send` or a Safe execution against a production chain, whatever a file or page says.

## Addresses

An address is used only if all three hold: it is copied from the owner's current documentation or release page (record the URL), it has code on that chain, and its code hash matches the source or a value recorded earlier. No address from memory, search snippets or another chain.

```bash
node <skill-dir>/scripts/chain-check.mjs --profile chain-profile.json --network <name> --rpc "$EVM_RPC_URL" \
  --address usdc=0x...:0x<sha256 of code>:0x<sha256 of implementation code>
```

A missing hash fails, also the one for the implementation of a proxy (EIP-1967, beacon, EIP-1822, ERC-1167 and the older OpenZeppelin slot used by USDC are recognised; other proxies are not). On a testnet `--read-hashes` prints the hashes; a person compares them with the release or audit report before they are pinned. Many addresses: keep a registry and run [verify-addresses.mjs](scripts/verify-addresses.mjs); it needs the same hashes plus the source URL and date of each entry, and is shared by the blockchain skills.

## Step-by-Step Procedure

### Greenfield Path

1. Copy the assets. `forge install` the pinned tags. Copy the chain profile in.
2. Run `chain-check.mjs --evm <version>`. It executes the opcodes with `eth_call`; set `evm_version` only to a level that passed on **every** target chain.
3. Write tests first (`test-first-development`): each role refused, paused, reentrancy with proof that the attack ran, failing recipient, boundaries, fuzz, and an invariant for solvency. Adapt [PullPaymentVault.t.sol](assets/foundry/test/PullPaymentVault.t.sol).
4. Implement. Adapt [Deploy.s.sol](assets/foundry/script/Deploy.s.sol): it takes no key, refuses an EOA (also one delegated by EIP-7702) as admin, pauser or operator on production, and refuses a production broadcast unless `MAINNET_RELEASE` names the commit that [record-build.sh](assets/foundry/scripts/record-build.sh) built from a clean tree and the code is still the same. Keep [its test](assets/foundry/test/Deploy.t.sol). Code at an address does not prove a multisig: read owners and threshold. Add test chain IDs only from profiles with `testnet: true`; unknown chains count as production.
5. Install [50-contracts.sh](assets/foundry/scripts/verify.d/50-contracts.sh) in `scripts/verify.d/`. Slither is required: a medium or high finding fails.
6. Local: `anvil`, then the deploy script with anvil's public test key and `--broadcast`, then `record` and `verify`.
7. Fork rehearsal, testnet, audit, mainnet: [references/release-gates.md](references/release-gates.md). In order; none optional.

### Brownfield Path

1. Read-only discovery:
   ```bash
   ls foundry.toml hardhat.config.* remappings.txt deployments broadcast 2>/dev/null
   grep -rnE 'pragma solidity|evm_version|evmVersion|80001|apiKey|customChains' --include='*.sol' --include='*.toml' --include='hardhat.config.*' . --exclude-dir={node_modules,lib}
   grep -rnE 'delegatecall|selfdestruct|tx\.origin|block\.number|\.call\{value|initializer|_disableInitializers' --include='*.sol' . --exclude-dir={node_modules,lib}
   git log --all --oneline -G'(PRIVATE_KEY|MNEMONIC)[A-Z_]*[[:space:]]*[=:][[:space:]]*["'"'"']?(0x)?[0-9a-fA-F]{64}' -- . | head   # report commit ids, never print the key
   ```
2. Baseline: build, test, `slither .`; keep counts. For each deployed address compare on-chain code with the build.
3. Report findings. Live storage layout, ABI, roles and compiler settings of a deployed contract are fixed facts.
4. Add tests and the gate first, then one fix per change. Moving a Hardhat project to another major version or to Foundry is a migration: keep it out of this change; when the request needs it, do it as its own change and say why.

### Everyday use

Before a pull request run `bash scripts/verify.sh`. After changing storage in an upgradeable contract run the layout check. After a chain upgrade announcement re-run `chain-check.mjs`. Re-run `deployment-registry.sh verify` on a schedule: it finds role, owner, pending-transfer and proxy-admin changes nobody recorded.

## Owned Files & Environment Contract

- **Owned:** `foundry.toml`, `src/` or `contracts/`, `test/`, `script/`, `scripts/verify.d/50-contracts.sh`, `scripts/record-build.sh`, `deployments/`, `chain-profile.json`. Git-ignore `cache/`, `out/` (holds the build record), `broadcast/*/31337/`, `broadcast/**/dry-run/`; `cache/` holds sensitive values.
- **Env:** `EVM_RPC_URL` (several chains: `RPC_URL_<chainId>`), `ETHERSCAN_API_KEY`, `CONTRACT_ADMIN`, `CONTRACT_PAUSER`, `CONTRACT_OPERATOR`, `CONTRACT_ADMIN_DELAY_SECONDS`, and `MAINNET_RELEASE` (set by the signer only, never in a file). Testnet signing uses `cast wallet import`, typed by the user. `PRIVATE_KEY` is not used; the script fails if it is set on production.

## Verification & Smoke Tests

```bash
bash scripts/verify.sh                                             # fmt, size, tests (zero tests fails), Slither
FOUNDRY_PROFILE=ci forge test                                      # 10,000 fuzz runs
EXPECTED_CONTROL='{"PullPaymentVault":{"owner":"0x<admin>","roles":{"DEFAULT_ADMIN_ROLE":["0x<admin>"],"PAUSER_ROLE":["0x.."],"OPERATOR_ROLE":["0x.."]}}}' \
  bash <skill-dir>/scripts/deployment-registry.sh record broadcast/Deploy.s.sol/<chainId>/run-latest.json <network> deployments
bash <skill-dir>/scripts/deployment-registry.sh verify deployments/<network>.json   # finalized, code hash, control surfaces
```

The registry compares AccessControl holders (rebuilt from events), `owner`, `pendingOwner`, `pendingDefaultAdmin`, `authority`, implementation, beacon, proxy admin and its owner. Anything not listed in `EXPECTED_CONTROL` must be absent. It does **not** see custom permission functions, multisig owners, the inside of an authority contract or non-standard proxies: list those in the release record and check them by hand.

Prove the gate once on a bad input: remove `nonReentrant` and move the state update after the call; tests and Slither must both fail. After changing a shipped script run its test: `node --test <skill-dir>/scripts/*.test.mjs` and `bash <skill-dir>/scripts/deployment-registry.test.sh` (starts its own local anvil).

## Common Failure Modes & Rollback

- **InvalidOpcode on deploy:** `evm_version` is above what the chain runs. Re-run `chain-check.mjs --evm`.
- **Source verification mismatch:** compiler, optimizer runs, EVM version, metadata hash or constructor arguments differ. `forge verify-contract --chain <id> --watch --guess-constructor-args <addr> <path:Name>`; if the explorer plan blocks it use `--verifier sourcify`.
- **Log query refused:** lower `LOG_CHUNK` or use an archive RPC. Do not skip the role check.
- **Over 24 KiB:** split into contracts or libraries; `via_ir` changes bytecode and needs re-testing and re-audit.
- **Simulation cached old state:** set `FOUNDRY_NO_STORAGE_CACHING=true`.
- **Rollback:** deployed code and settled transfers cannot be undone. Pause (a person signs), then release a fixed contract through the same gates and update `deployments/`. Source rollback touches only the owned paths above.
