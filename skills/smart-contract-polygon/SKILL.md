---
name: smart-contract-polygon
description: >-
  Bootstrap or harden a Polygon PoS (Mainnet/Amoy) Solidity smart-contract workspace with Hardhat
  or Foundry, security patterns (CEI, Pull Payments, RBAC, Pausable), gas/size reports, Polygonscan
  verification, and an artifact/deployment registry handoff.
---

# Smart Contract — Polygon PoS

## Purpose & When to Use

Use this skill to scaffold, test, audit, deploy, and verify Solidity smart contracts targeting **Polygon PoS** (`polygon` mainnet `chainId: 137` and `amoy` testnet `chainId: 80002`, plus local Hardhat/Anvil nodes). Use it for both new contract workspaces and hardening existing Polygon repos before testnet or mainnet releases.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying contracts or scripts, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Minimal On-Chain Core + Off-Chain Indexer** — store only canonical state transitions and invariant checks on Polygon; emit structured indexed events for off-chain read models/indexers to minimize gas and storage bloat.
- **Mandatory Security & Design Patterns:**
  - **Checks-Effects-Interactions (CEI) + ReentrancyGuard:** Validate all preconditions, mutate state, and only then invoke external calls; guard state-mutating external-call entry points with OpenZeppelin `ReentrancyGuard`.
  - **Pull over Push Payments:** Record claimable balances (`pendingWithdrawals[account]`) and expose a `withdraw()` function rather than pushing POL/ERC-20 transfers inside loops.
  - **Access Control (RBAC / Ownable2Step + Multisig/Timelock):** Use OpenZeppelin `AccessControl` (or `Ownable2Step` for single-owner systems) separating `PAUSER_ROLE`, `OPERATOR_ROLE`, and `DEFAULT_ADMIN_ROLE` (held by a Gnosis Safe + Timelock in production).
  - **Emergency Stop (Pausable):** Inherit OpenZeppelin `Pausable` on critical value/state-mutating entry points with explicit pause/unpause role boundaries.
  - **Upgradeability Discipline:** Prefer **immutable contracts** by default; only adopt UUPS (`UUPSUpgradeable`) with storage gaps/ERC-7201 namespaced storage and timelocked governance if explicitly required.

## Topology & Execution Mode

- **Standalone (Default):** Self-contained contract repository (`package.json` or `foundry.toml`, `contracts/` or `src/`, `test/`, `scripts/`, `deployments/`, `.env.example`) deployable independently from web/API repos.
- **Monorepo (Optional):** Lives under `apps/smart-contracts/polygon/` or `packages/contracts-polygon/`, exporting ABIs and `deployments/<network>.json` to downstream services without hardcoding org package names.
- **Greenfield Mode:** Scaffolds Hardhat (default) or Foundry workspace, OpenZeppelin security base contracts, unit/fuzz tests, gas reporter, contract sizer (<24 KiB EIP-170 limit), Solhint/Slither linting, deploy + verify scripts, and deployment registry output.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect `hardhat.config.*`/`foundry.toml`, Solidity pragma, deprecated Mumbai `80001` references, missing CEI/RBAC/Pausable guards, hardcoded private keys, and test coverage). Report conflicts and security gaps before editing; migrate non-destructively (add tests and security wrappers before modifying live contract interfaces).

## Handoff Contract

- **Consumes:**
  - Domain specification (entities, roles, fee/withdrawal rules, upgradeability policy).
  - Funded deployer/multisig addresses, RPC URLs (`POLYGON_RPC_URL`, `POLYGON_AMOY_RPC_URL`), and explorer API key (`POLYGONSCAN_API_KEY`).
- **Produces:**
  - Compiled ABI/bytecode artifacts (`artifacts/` or `out/`).
  - Canonical **Deployment Registry** (`deployments/<network>.json`) containing `{ network, chainId, contractName, address, abiPath, deployTxHash, blockNumber, verified, gitCommit, deployedAt }`.
  - Gas snapshot / report and contract size report.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `ci-cd-github-actions`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Before scaffolding or upgrading, **verify the latest stable versions on the web**:
- Toolchain: Hardhat (`hardhat`, `@nomicfoundation/hardhat-toolbox`, `hardhat-contract-sizer`, `solhint`) **or** Foundry (`forge`, `cast`, `anvil` via `foundryup`).
- Compiler & libraries: Latest stable `solc` `0.8.x` (e.g., `0.8.28+` with explicit EVM version `cancun` or `paris` compatible with Polygon PoS) and `@openzeppelin/contracts` v5.x.
- Explorer API: Confirm Polygonscan / Etherscan v2 API verification endpoint and Amoy (`80002`) support.

## Inputs to Confirm

1. **Toolchain preference:** Hardhat (TypeScript/JS) or Foundry (Solidity tests + fuzzing)?
2. **Upgradeability:** Immutable deployment (recommended default) or UUPS proxy behind a Timelock/Safe?
3. **Target networks:** Local only, Polygon Amoy (`80002`), and/or Polygon PoS Mainnet (`137`)?
4. **Governance & roles:** Which addresses/multisig hold `DEFAULT_ADMIN_ROLE` and `PAUSER_ROLE`?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Initialize workspace & config:**
   - **Hardhat:** Configure `hardhat.config.ts` with `solidity` optimizer (`enabled: true, runs: 200`), networks (`hardhat`, `localhost`, `amoy` `80002`, `polygon` `137`), `etherscan`/`polygonscan` verification config, `gasReporter` (`token: 'POL'`), and `hardhat-contract-sizer`.
   - **Foundry:** Configure `foundry.toml` with `solc_version`, `optimizer = true`, `[rpc_endpoints]` (`polygon`, `polygon_amoy`), `[etherscan]`, and `fuzz.runs` (`256` local, `10000` CI).
   - Never hardcode or fall back to a real private key; load `PRIVATE_KEY` strictly from env only when deploying to non-local networks.
2. **Author contracts with mandatory security patterns:**
   - Inherit OpenZeppelin `AccessControl` (or `Ownable2Step`), `Pausable`, and `ReentrancyGuard`.
   - Use custom errors (cheaper than revert strings), strict input checks, CEI ordering, pull-payment withdrawal mapping, and indexed events for every state mutation.
3. **Write comprehensive tests & static analysis:**
   - Cover happy paths, unauthorized role reverts, paused-state reverts, reentrancy attempts, pull-withdrawal edge cases, and boundary fuzz tests.
   - Add `.solhint.json` and run `slither .` (when installed) to catch reentrancy, unchecked transfers, and shadowing.
4. **Implement idempotent deploy, registry export & verification scripts:**
   - Deploy script writes/updates `deployments/<network>.json` atomically with address, txHash, blockNumber, ABI path, and git SHA.
   - Wait for 5+ confirmations on Amoy/Mainnet before invoking `hardhat verify` or `forge verify-contract`, then update `verified: true` in `deployments/<network>.json`.

### Path B: Brownfield

1. **Read-only audit:** Check compiler version, OpenZeppelin major version, deprecated Mumbai (`80001`) configs, missing `Pausable`/`AccessControl`/CEI checks, and EIP-170 contract size.
2. **Conflict & security report:** Present findings (including any ABI-breaking changes) and confirm before refactoring.
3. **Incremental hardening:** Replace Mumbai with Amoy (`80002`), add missing unit/reentrancy/gas tests, add `deployments/<network>.json` emission to existing deploy scripts, and verify all existing tests still pass.

## Owned Files & Environment Contract

- **Owned files:** `package.json` / `foundry.toml`, `hardhat.config.ts`, `.solhint.json`, `.env.example`, `contracts/` (or `src/`), `test/`, `scripts/deploy.*`, `scripts/verify.*`, `deployments/<network>.json`.
- **Environment variables (`.env.example`, never commit `.env`):**
  - `PRIVATE_KEY` (testnet/dev only; use hardware wallet / Safe / KMS for mainnet)
  - `POLYGON_RPC_URL`, `POLYGON_AMOY_RPC_URL`
  - `POLYGONSCAN_API_KEY`
  - `REPORT_GAS=true`, `COINMARKETCAP_API_KEY` (optional)

## Verification & Smoke Tests

```bash
# Hardhat path
pnpm compile
REPORT_GAS=true pnpm test
pnpm lint:sol # solhint 'contracts/**/*.sol'
# Local deploy + registry check
npx hardhat node &
npx hardhat run scripts/deploy.ts --network localhost
cat deployments/localhost.json

# Foundry path (if selected)
forge build --sizes
forge test -vvv --gas-report
forge snapshot --check
```

## Common Failure Modes & Rollback

- **Deprecated Mumbai (`80001`) RPC failure:** Migrate network config and faucet funding to Polygon Amoy (`80002`).
- **Underpriced transaction / gas spike on Polygon PoS:** Use EIP-1559 fee estimation (`maxFeePerGas`, `maxPriorityFeePerGas` >= 30 gwei) instead of static `gasPrice`.
- **Polygonscan verification fails ("Bytecode mismatch"):** Confirm exact `solc` version, `optimizer.runs`, `evmVersion`, and constructor args match deployment; wait 5+ blocks before verifying.
- **Contract > 24 KiB (EIP-170):** Extract pure logic into external libraries, replace revert strings with custom errors, or enable `viaIR` after re-auditing.
- **Rollback:** Smart contracts are immutable once deployed—trigger `pause()` via `PAUSER_ROLE` immediately on incident, deploy a patched contract at a new address (or execute timelocked UUPS upgrade if proxy-backed), update `deployments/<network>.json`, and point off-chain consumers/indexers to the new registry entry.
