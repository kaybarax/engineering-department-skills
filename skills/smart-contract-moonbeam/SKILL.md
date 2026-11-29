---
name: smart-contract-moonbeam
description: >-
  Bootstrap or harden a Moonbeam EVM (Mainnet/Moonbase Alpha) Solidity smart-contract workspace
  with Hardhat, security patterns (CEI, Pull Payments, RBAC, Pausable), GLMR gas reports, Moonscan
  verification, and an artifact/deployment registry handoff.
---

# Smart Contract — Moonbeam EVM

## Purpose & When to Use

Use this skill to scaffold, test, audit, deploy, and verify Solidity smart contracts on **Moonbeam** (Polkadot's Ethereum-compatible parachain: `moonbeam` mainnet `chainId: 1284`, `moonbase` Alpha testnet `chainId: 1287`, optional `moonriver` `chainId: 1285`, and local dev node `chainId: 1281`). Use it for standalone Moonbeam EVM contracts or cross-chain Polkadot/XCM-enabled EVM integrations.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying contracts or scripts, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Minimal On-Chain Core + Off-Chain Indexer** — keep EVM storage lean to stay within Substrate parachain block weight/gas limits, emitting structured indexed events for off-chain consumers.
- **Mandatory Security & Design Patterns:**
  - **Checks-Effects-Interactions (CEI) + ReentrancyGuard:** Validate inputs and update state before any external contract call or precompile invocation; guard external-call paths with OpenZeppelin `ReentrancyGuard`.
  - **Pull over Push Payments:** Track withdrawable GLMR/DEV/ERC-20 balances per recipient and expose `withdraw()` rather than looping over recipients to push funds.
  - **Access Control (RBAC / Ownable2Step + Multisig/Timelock):** Use OpenZeppelin `AccessControl` (or `Ownable2Step`) to isolate `PAUSER_ROLE`, `OPERATOR_ROLE`, and `DEFAULT_ADMIN_ROLE` (held by a Safe multisig on Moonbeam Mainnet).
  - **Emergency Stop (Pausable):** Protect state-changing entry points with OpenZeppelin `Pausable` for rapid incident containment.
  - **Adapter Pattern for Moonbeam Precompiles:** Isolate any Substrate precompile calls (e.g., Batch, XCM, Staking, ERC-20 XC-20s) behind dedicated interface adapters so core domain contracts remain portable and testable on standard Hardhat/Anvil networks.

## Topology & Execution Mode

- **Standalone (Default):** Self-contained Hardhat repository (`package.json`, `hardhat.config.ts`, `contracts/`, `test/`, `scripts/`, `deployments/`, `.env.example`).
- **Monorepo (Optional):** Lives under `apps/smart-contracts/moonbeam/` or `packages/contracts-moonbeam/`, publishing ABIs and `deployments/<network>.json` to downstream services without hardcoding org namespaces.
- **Greenfield Mode:** Scaffolds Hardhat TypeScript workspace configured for `moonbeam` (`1284`), `moonbase` (`1287`), and local `moonbeam_dev` (`1281`), OpenZeppelin v5 security contracts, Solhint, contract sizer, GLMR gas reporter, Moonscan custom-chain verification, and deployment registry output.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect `hardhat.config.*`, chain IDs, EVM version compatibility with Moonbeam runtime, precompile assumptions, hardcoded keys, and missing security guards). Report gaps/conflicts before modifying files; add tests and deployment registry output non-destructively.

## Handoff Contract

- **Consumes:**
  - Domain requirements (roles, fee/withdrawal model, optional XCM/precompile requirements, upgradeability policy).
  - RPC URLs (`MOONBEAM_RPC_URL`, `MOONBASE_RPC_URL`), `MOONSCAN_API_KEY`, and deployer/multisig addresses.
- **Produces:**
  - Compiled ABI/bytecode artifacts (`artifacts/`), gas report (`GLMR`), and contract size report.
  - Canonical **Deployment Registry** (`deployments/<network>.json`) containing `{ network, chainId, contractName, address, abiPath, deployTxHash, blockNumber, verified, gitCommit, deployedAt }`.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `smart-contract-polkadot`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check

Before scaffolding or upgrading, **verify the latest stable versions on the web**:
- Hardhat toolchain: `hardhat`, `@nomicfoundation/hardhat-toolbox`, `hardhat-contract-sizer`, `solhint`.
- Compiler & libraries: Latest stable `solc` `0.8.x` and **verify Moonbeam's currently supported EVM hardfork version** (e.g., `shanghai` / `cancun` — mismatches cause `InvalidOpcode` reverts on deployment), plus `@openzeppelin/contracts` v5.x.
- Explorer & RPC: Verify current Moonbeam/Moonbase Alpha RPC URLs and Moonscan / Etherscan v2 verification endpoints.

## Inputs to Confirm

1. **Target networks:** Local Hardhat/Moonbeam dev node (`1281`), Moonbase Alpha (`1287`), Moonriver (`1285`), and/or Moonbeam Mainnet (`1284`)?
2. **Moonbeam precompiles:** Standard EVM only, or interacting with XC-20 / XCM / Batch precompiles (which require mock adapters for local unit tests)?
3. **Upgradeability:** Immutable (default) or UUPS proxy behind a Safe/Timelock?
4. **Governance & roles:** Multisig/admin addresses for `DEFAULT_ADMIN_ROLE` and `PAUSER_ROLE`?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Initialize Hardhat workspace (`hardhat.config.ts`):**
   - Configure `solidity` with optimizer (`enabled: true, runs: 200`) and Moonbeam-compatible `evmVersion`.
   - Define networks: `hardhat` (`chainId: 1281`), `localhost` (`1281`), `moonbeam_dev` (`http://127.0.0.1:9944`, `1281`), `moonbase` (`1287`), and `moonbeam` (`1284`). Avoid static hardcoded `gasPrice` on mainnet—let EIP-1559 fee estimation query the RPC.
   - Configure `etherscan` with `customChains` for `moonbeam` (`1284`) and `moonbaseAlpha` (`1287`), `gasReporter` (`token: 'GLMR'`), and `hardhat-contract-sizer`.
2. **Author contracts with mandatory security patterns:**
   - Inherit OpenZeppelin `AccessControl` (or `Ownable2Step`), `Pausable`, and `ReentrancyGuard`.
   - Enforce CEI ordering, pull-payment `withdraw()`, custom errors, and indexed events.
   - Wrap any Moonbeam precompile interactions behind an injectable interface so local Hardhat tests can substitute mocks.
3. **Write tests & static analysis:**
   - Cover role-based access control, pause/unpause invariants, reentrancy attempts, pull-withdrawal accounting, and precompile adapter mocks.
   - Configure `.solhint.json` and run `slither .` if available.
4. **Implement deploy, registry export & Moonscan verification:**
   - `scripts/deploy.ts` deploys contracts, optionally hands off admin/pauser roles, and writes `deployments/<network>.json`.
   - `scripts/verify.ts` waits for block finalization (Polkadot relay finality ~2-3 blocks on Moonbeam) and runs `hardhat verify --network <network>`, updating `verified: true` in `deployments/<network>.json`.

### Path B: Brownfield

1. **Read-only audit:** Inspect `hardhat.config.*`, `evmVersion`, RPC endpoints (note older `9933` HTTP vs. unified `9944` port on modern Substrate nodes), security guards, and test suite.
2. **Report findings:** Highlight `InvalidOpcode` risks, hardcoded private keys, missing CEI/RBAC/Pausable checks, or missing deployment registry files.
3. **Incremental hardening:** Update network/EVM config, add security and gas tests, wire `deployments/<network>.json` emission into deploy scripts, and verify all existing tests pass.

## Owned Files & Environment Contract

- **Owned files:** `package.json`, `tsconfig.json`, `hardhat.config.ts`, `.solhint.json`, `.env.example`, `contracts/`, `test/`, `scripts/deploy.ts`, `scripts/verify.ts`, `deployments/<network>.json`.
- **Environment variables (`.env.example`, never commit `.env`):**
  - `MOONBEAM_RPC_URL`, `MOONBASE_RPC_URL`
  - `MOONSCAN_API_KEY`
  - `MOONBEAM_PRIVATE_KEY` (testnet/dev only; use hardware wallet / Safe for mainnet)
  - `REPORT_GAS=true`, `COINMARKETCAP_API_KEY` (optional)

## Verification & Smoke Tests

```bash
# 1. Compile (with contract sizer) and lint Solidity
pnpm compile
pnpm lint:sol

# 2. Run test suite with GLMR gas report
REPORT_GAS=true pnpm test

# 3. Deploy to local Hardhat node and verify deployment registry output
npx hardhat node &
npx hardhat run scripts/deploy.ts --network localhost
cat deployments/localhost.json
```

## Common Failure Modes & Rollback

- **`InvalidOpcode` (e.g., `PUSH0` / `MCOPY`) on Moonbase/Moonbeam:** Set `evmVersion` in `hardhat.config.ts` to the highest hardfork supported by Moonbeam's active runtime.
- **RPC port mismatch on local dev node:** Modern Moonbeam dev nodes serve both HTTP and WebSocket JSON-RPC on port `9944` (replacing legacy `9933`).
- **Moonscan verification fails:** Verify `customChains` chainId (`1284` / `1287`), API URL, and constructor arguments; wait for finalized blocks before retrying.
- **Rollback:** Invoke `pause()` via `PAUSER_ROLE` to halt state mutations immediately, deploy a patched contract (or execute timelocked UUPS upgrade), update `deployments/<network>.json`, and redirect downstream indexers/APIs.
