---
name: smart-contract-base
description: >-
  Bootstrap or harden a Base L2 (Mainnet/Sepolia) Solidity smart-contract workspace with Foundry
  or Hardhat, security patterns (CEI, Pull Payments, RBAC, Pausable), gas snapshots, Basescan
  verification, and an artifact/deployment registry handoff.
---

# Smart Contract — Base L2

## Purpose & When to Use

Use this skill to scaffold, test, fuzz, deploy, and verify Solidity smart contracts targeting **Base L2** (OP Stack rollup: `base` mainnet `chainId: 8453` and `base_sepolia` testnet `chainId: 84532`, plus local Anvil/Hardhat nodes). Supports **Foundry** (recommended default for fast fuzzing and `.gas-snapshot`) and **Hardhat** (or dual Foundry + Hardhat setups).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying contracts or scripts, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Minimal On-Chain Core + Off-Chain Indexer** — keep Base L2 calldata and storage compact (L1 data-availability costs dominate L2 fees), emitting concise indexed events for off-chain projections.
- **Mandatory Security & Design Patterns:**
  - **Checks-Effects-Interactions (CEI) + ReentrancyGuard:** Perform all validation and storage mutations before any external call or ETH transfer; protect external-call entry points with OpenZeppelin `ReentrancyGuard`.
  - **Pull over Push Payments:** Accumulate withdrawable balances in storage and let users claim via `withdraw()`, avoiding unbounded loops and griefable push transfers.
  - **Access Control (RBAC / Ownable2Step + Multisig/Timelock):** Separate operational roles (`PAUSER_ROLE`, `OPERATOR_ROLE`) from `DEFAULT_ADMIN_ROLE` using OpenZeppelin `AccessControl` or `Ownable2Step`, backed by a Safe multisig on Base Mainnet.
  - **Emergency Stop (Pausable):** Gate critical mutations with OpenZeppelin `Pausable` so incidents can be contained without blocking emergency withdrawals if designed as non-custodial.
  - **Upgradeability Discipline:** Default to **immutable contracts**; only introduce UUPS proxies with ERC-7201 namespaced storage and timelock governance when explicitly justified.

## Topology & Execution Mode

- **Standalone (Default):** Self-contained contract repository (`foundry.toml` and/or `hardhat.config.ts`, `src/` or `contracts/`, `test/`, `script/`, `deployments/`, `.env.example`).
- **Monorepo (Optional):** Lives in `apps/smart-contracts/base/` or `packages/contracts-base/`, exporting ABIs and `deployments/<network>.json` to APIs, web/mobile clients, and ingestion workers without hardcoding org namespaces.
- **Greenfield Mode:** Scaffolds Foundry (default) or Hardhat workspace, OpenZeppelin security base contracts, unit + invariant/fuzz tests, `.gas-snapshot`, Solhint/Slither checks, broadcast deploy scripts, Basescan verification, and deployment registry generation.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect `foundry.toml`/`hardhat.config.*`, `remappings.txt`, `evm_version`, security guards, hardcoded keys, and existing `.gas-snapshot`). Report gaps/conflicts before writing; preserve existing toolchain conventions unless migration is approved.

## Handoff Contract

- **Consumes:**
  - Domain rules (state transitions, roles, fee/withdrawal model, upgradeability policy).
  - RPC endpoints (`BASE_RPC_URL`, `BASE_SEPOLIA_RPC_URL`), Basescan API key (`BASESCAN_API_KEY`), and deployer/multisig signer configuration.
- **Produces:**
  - Compiled ABI/bytecode artifacts (`out/` or `artifacts/`) and `.gas-snapshot`.
  - Canonical **Deployment Registry** (`deployments/<network>.json`) containing `{ network, chainId, contractName, address, abiPath, deployTxHash, blockNumber, verified, gitCommit, deployedAt }`.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `ci-cd-github-actions`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Before scaffolding or upgrading, **verify the latest stable versions on the web**:
- Foundry (`forge`, `cast`, `anvil` via `foundryup`) and/or Hardhat (`hardhat`, `@nomicfoundation/hardhat-toolbox`).
- Latest stable `solc` `0.8.x` (confirm Base L2 supported EVM version, e.g., `cancun` / `prague` per OP Stack upgrade status) and `@openzeppelin/contracts` v5.x.
- Basescan / Etherscan v2 verification API URLs and chain IDs (`8453`, `84532`).

## Inputs to Confirm

1. **Toolchain:** Foundry (recommended default), Hardhat, or dual Foundry + Hardhat?
2. **Upgradeability:** Immutable (default) or UUPS proxy with Timelock/Safe?
3. **Target networks:** Local Anvil/Hardhat, Base Sepolia (`84532`), and/or Base Mainnet (`8453`)?
4. **L2-specific needs:** Any `block.number` vs. `block.timestamp` assumptions, L1-to-L2 cross-domain messaging, or ERC-4337 Smart Wallet compatibility?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Initialize workspace & config:**
   - **Foundry (default):** Configure `foundry.toml` (`src = "src"`, `out = "out"`, `libs = ["lib"]`, `optimizer = true`, `optimizer_runs = 200`, `fs_permissions = [{ access = "read-write", path = "./deployments" }]`, `[profile.ci]` with `fuzz_runs = 10000`, `[rpc_endpoints]` for `base` and `base_sepolia`, `[etherscan]` for Basescan).
   - **Hardhat (optional):** Configure `hardhat.config.ts` with `base` (`8453`), `base_sepolia` (`84532`), `gasReporter` (`token: 'ETH'`), `hardhat-contract-sizer`, and `etherscan.customChains` for Basescan.
   - Use Foundry encrypted keystores (`cast wallet import`) or hardware wallets—never commit raw private keys.
2. **Author contracts with mandatory security & L2 patterns:**
   - Inherit OpenZeppelin `AccessControl` (or `Ownable2Step`), `Pausable`, and `ReentrancyGuard`.
   - Follow strict CEI ordering, pull-based `withdraw()`, custom errors, packed storage structs, and compact calldata to minimize L1 data fees.
   - Use `block.timestamp` (not `block.number`) for time-based locks/deadlines since Base produces fixed ~2s blocks.
3. **Write unit, fuzz, and invariant tests:**
   - Test RBAC permissions, pause/unpause behavior, reentrancy attack contracts, pull-payment claims, and fuzz/invariant properties (`forge test --fuzz-runs 256` locally, `10000` in CI).
   - Commit `.gas-snapshot` (`forge snapshot`) to detect gas regressions in PRs.
4. **Implement deploy, registry export & Basescan verification:**
   - Author `script/Deploy.s.sol` (or `scripts/deploy.ts`) that deploys, transfers admin/pauser roles to the target multisig if configured, and writes `deployments/<network>.json`.
   - Run with `--broadcast --verify` (Foundry) or `hardhat verify --network base_sepolia` and record `verified: true` in `deployments/<network>.json`.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing `foundry.toml`/`hardhat.config.*`, `remappings.txt`, security modifiers, test coverage, and deployment scripts.
2. **Report gaps & conflicts:** Flag missing CEI/reentrancy guards, push-payment loops, hardcoded keys, or missing deployment registry output.
3. **Incremental hardening:** Add Foundry fuzz/invariant tests and `.gas-snapshot` first, introduce `deployments/<network>.json` emission, then apply approved contract security fixes without breaking verified live interfaces.

## Owned Files & Environment Contract

- **Owned files:** `foundry.toml`, `remappings.txt`, `.gas-snapshot`, `hardhat.config.ts` (if Hardhat), `.solhint.json`, `.env.example`, `src/` (or `contracts/`), `test/`, `script/` (or `scripts/`), `deployments/<network>.json`.
- **Environment variables (`.env.example`, never commit `.env`):**
  - `BASE_RPC_URL`, `BASE_SEPOLIA_RPC_URL`
  - `BASESCAN_API_KEY`
  - `DEPLOYER_ACCOUNT` (Foundry keystore name) or `BASE_PRIVATE_KEY` (testnet/dev only)

## Verification & Smoke Tests

```bash
# Foundry path (default)
forge build --sizes
forge test -vvv --gas-report
forge snapshot --check

# Local Anvil deploy + deployment registry check
anvil &
forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
cat deployments/localhost.json

# Base Sepolia dry-run simulation (no broadcast)
forge script script/Deploy.s.sol --rpc-url base_sepolia -vvvv
```

## Common Failure Modes & Rollback

- **EVM opcode mismatch on Base:** Ensure `evm_version` in `foundry.toml`/`hardhat.config.ts` matches Base's active OP Stack hardfork (check Base docs before enabling newer opcodes).
- **`fs_permissions` denied writing `deployments/`:** Add `fs_permissions = [{ access = "read-write", path = "./deployments" }]` in `foundry.toml`.
- **Basescan verification timeout/rate limit:** Re-run `forge verify-contract` with `--watch` and explicit `--chain-id 84532` (or `8453`) after 30 seconds.
- **Rollback:** Immediately call `pause()` via `PAUSER_ROLE` on critical bugs; deploy a new immutable version (or execute timelocked UUPS upgrade), update `deployments/<network>.json`, and repoint off-chain services/indexers.
