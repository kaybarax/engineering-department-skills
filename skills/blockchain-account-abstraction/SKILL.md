---
name: blockchain-account-abstraction
description: >-
  Implement EIP-4337 and EIP-7702 smart-account wallets with UserOperation builders, bundler/
  paymaster gas sponsorship policies, scoped session keys with spending limits, and social/guardian
  recovery flows.
---

# Blockchain Account Abstraction & Smart Wallets

## Purpose & When to Use

Use this skill to upgrade blockchain UX from seed phrases and native-gas friction to programmable smart accounts using **EIP-4337** (dedicated smart accounts + EntryPoint + bundlers/paymasters) and/or **EIP-7702** (EOA delegation to smart-account logic). It covers UserOperation construction, gas sponsorship policies, scoped session keys, spending limits, batched transactions, and guardian/social recovery.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Modular Smart Account (ERC-7579) + Ports & Adapters** — decouple wallet client SDKs, bundler transport, and paymaster sponsorship policies behind clean interfaces (`BundlerPort`, `PaymasterPolicyPort`, `SignerPort`) so providers (Pimlico, Alchemy, Biconomy, ZeroDev, self-hosted Alto/Rundler) are swappable without rewriting app logic.
- **Recommended Design Patterns:**
  - **Policy / Specification Pattern:** Evaluate paymaster sponsorship rules (allowlisted target contracts, max gas per UserOp, daily budget per user/org, anti-sybil rate limits) before signing `paymasterAndData`.
  - **Capability / Scoped Token Pattern (Session Keys):** Issue time-bounded, target-restricted, value-capped session keys (e.g., ERC-7579 validator modules) so apps or background actions never hold root owner keys.
  - **Command & Batch Pattern:** Combine multi-step UX flows (e.g., `approve` + `swap` or `mint` + `stake`) into a single atomic `executeBatch` UserOperation.
  - **Timelocked Guardian Recovery Pattern:** Require `M-of-N` guardian approvals plus a mandatory cancellation delay window (e.g., 48–72 hours) before rotating the root owner key.

## Topology & Execution Mode

- **Standalone (Default):** Independent smart-wallet SDK + paymaster policy service (`src/wallet/`, `src/paymaster/`, `contracts/modules/`, `Dockerfile`, `.env.example`) runnable against any EVM chain supporting EntryPoint v0.7+ / EIP-7702.
- **Monorepo (Optional):** Shared client SDK in `packages/services/src/wallet/` and paymaster policy backend in `apps/api/src/paymaster/` (or `apps/paymaster/`).
- **Greenfield Mode:** Scaffolds smart-account client factory (EIP-4337 + EIP-7702 delegation guide), bundler/paymaster adapters, sponsorship policy engine, session-key issuer/revoker, guardian recovery workflow, and `docs/aa-architecture.md`.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing wallet connection flows, EOA signing assumptions, `eth_sendTransaction` calls, and EIP-1271 signature verification on the backend). Report gaps (e.g., backend `ecrecover` failing for smart accounts, missing paymaster budget caps, over-privileged session keys). Adopt incrementally via EIP-7702 upgrade or dual EOA/smart-account support.

## Handoff Contract

- **Consumes:**
  - EVM RPC URL, EntryPoint address (v0.7+), bundler URL, and optional paymaster signer key/KMS.
  - Identity/rate-limit signals from auth or `blockchain-compliance-identity`.
- **Produces:**
  - Smart-account client module (`createSmartAccount`, `sendBatchedUserOp`, `createSessionKey`, `revokeSessionKey`, `initiateRecovery`).
  - Paymaster sponsorship policy service (`POST /v1/paymaster/sponsor`) with spend caps, contract allowlists, and circuit breakers.
  - Backend EIP-1271 / EIP-6492 smart-account signature verifier.
- **Next Recommended Skills:** `blockchain-stablecoin-payments`, `blockchain-ai-agent-wallets`, `blockchain-zk-privacy`, `redis-caching-layer`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web**:
- Core EVM & AA SDKs: `viem` (built-in `viem/account-abstraction` + EIP-7702 support), `permissionless` (or Safe/Kernel/Biconomy ERC-7579 SDKs)
- Contracts: `@account-abstraction/contracts` (EntryPoint v0.7+), ERC-7579 modular account interfaces, Foundry (`forge`).

## Inputs to Confirm

1. **Account model:** EIP-4337 smart account (Safe, Kernel, Nexus, LightAccount), EIP-7702 EOA delegation, or both?
2. **Root signer UX:** Passkey (WebAuthn / P-256), embedded MPC/social login, or external EOA wallet?
3. **Gas model:** Sponsored by app paymaster (with policy caps), ERC-20 paymaster (user pays gas in USDC), or user-funded native gas?
4. **Recovery model:** `M-of-N` social/guardian recovery with timelock, email/passkey backup, or institutional multisig?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Document EIP-4337 vs. EIP-7702 decision & EntryPoint config (`docs/aa-architecture.md`, `src/config/aa.ts`):**
   - Configure `chainId`, canonical `entryPointAddress` (v0.7), bundler RPC (with fallback), and paymaster endpoint.
   - Explain when to use EIP-4337 (net-new passkey/embedded accounts, full modular lifecycle) vs. EIP-7702 (upgrading existing EOA users in-place for batching/sponsorship while preserving their address).
2. **Implement Smart Account Client & Batch Execution (`src/wallet/smart-account.ts`):**
   - Support counterfactual address derivation (`getAddress()` before deployment), atomic `executeBatch(calls[])`, and UserOp gas estimation with safety buffers (`verificationGasLimit`, `callGasLimit`, `preVerificationGas`).
3. **Build Paymaster Policy Engine (`src/paymaster/policy-engine.ts`):**
   - Validate every sponsorship request before signing `paymasterAndData`:
     - Target contract + function selector MUST be on an explicit allowlist.
     - Enforce per-user and global daily gas spend caps (tracked in Redis/DB) + per-UserOp `maxFeePerGas` ceiling.
     - Simulate the UserOp (`eth_estimateUserOperationGas` / `debug_traceCall`) before sponsoring to prevent griefing.
4. **Implement Scoped Session Keys & Spending Limits (`src/wallet/session-keys.ts`):**
   - Constrain every session key by: `validAfter`, `validUntil`, `allowedTargets[]`, `allowedSelectors[]`, `maxValuePerTx`, `maxCumulativeSpend`, and `maxExecutions`.
   - Store session private keys in ephemeral secure storage and expose one-click on-chain revocation (`revokeSessionKey`).
5. **Implement Guardian / Social Recovery (`src/wallet/recovery.ts`):**
   - Configure `M-of-N` guardians (e.g., 2-of-3: hardware wallet, trusted contact, institutional/passkey backup).
   - Enforce a mandatory timelock (e.g., 48h) during which the current owner can call `cancelRecovery()` and trigger out-of-band security alerts.
6. **Upgrade backend auth to EIP-1271 + EIP-6492 (`src/auth/verify-signature.ts`):**
   - Use `viem`'s `publicClient.verifyMessage` (which supports EOA, deployed EIP-1271 smart accounts, and undeployed EIP-6492 counterfactual accounts).

### Path B: Brownfield

1. **Read-only audit:** Inspect existing wallet connection libraries, backend signature checks (`ecrecover`), and transaction submission paths.
2. **Report findings:** Call out EOA-only signature checks that break smart wallets, raw `approve`+`call` two-step UX, and missing gas-sponsorship abuse controls.
3. **Incremental adoption:** Upgrade backend signature verification to EIP-1271/EIP-6492 first (zero breaking change for EOAs), then introduce optional EIP-7702 or EIP-4337 smart accounts + paymaster sponsorship behind a feature flag.

## Owned Files & Environment Contract

- **Owned files:** `src/config/aa.ts`, `src/wallet/{smart-account,session-keys,recovery}.ts`, `src/paymaster/{policy-engine,signer}.ts`, `src/auth/verify-signature.ts`, `docs/aa-architecture.md`, `.env.example`.
- **Environment variables:**
  - `CHAIN_ID`, `RPC_URL`, `ENTRYPOINT_ADDRESS`
  - `BUNDLER_RPC_URL`, `BUNDLER_FALLBACK_RPC_URL`
  - `PAYMASTER_ADDRESS`, `PAYMASTER_SIGNER_KMS_KEY_ID` (or sandbox key), `PAYMASTER_DAILY_BUDGET_WEI`, `PAYMASTER_MAX_USER_DAILY_WEI`

## Verification & Smoke Tests

```bash
# 1. Run unit tests (paymaster allowlist/caps, session-key bounds, recovery timelock, EIP-1271/6492)
pnpm typecheck && pnpm lint && pnpm test

# 2. Execute smart-account contract & module tests against local EntryPoint
forge test -vvv

# 3. Smoke-test paymaster policy rejection (disallowed target -> 403) and allowed sponsorship
curl -sf -X POST http://localhost:3004/v1/paymaster/sponsor \
  -H "Content-Type: application/json" \
  -d '{"sender":"0x...","target":"0xDISALLOWED","selector":"0x12345678"}'
```

## Common Failure Modes & Rollback

- **Paymaster drain via gas griefing:** Enforce strict target/selector allowlists, simulation before signing, per-user rate limits, and an automated kill switch when daily spend exceeds threshold.
- **EIP-7702 delegation phishing:** Never prompt users to sign opaque EIP-7702 authorizations; pin audited implementation addresses and display human-readable delegation summaries.
- **Bundler outage / stuck UserOps:** Configure a fallback bundler RPC and implement automatic gas-price bump replacement using the same UserOp nonce.
- **Rollback:** Disable paymaster sponsorship (`PAYMASTER_ENABLED=false`) to fall back to user-paid gas immediately; revoke compromised session keys on-chain via root owner without migrating the account address.
