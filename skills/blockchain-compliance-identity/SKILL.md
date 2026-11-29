---
name: blockchain-compliance-identity
description: >-
  Implement blockchain compliance and identity workflows with SIWE/EIP-1271 wallet ownership proofs,
  W3C Verifiable Credentials, pluggable KYC/KYB provider abstractions, sanctions/allowlist/denylist
  screening hooks, and privacy-preserving ZK verification paths.
---

# Blockchain Compliance & Identity

## Purpose & When to Use

Use this skill to build regulatory-ready identity and compliance controls for Web3 applications (stablecoin payments, RWA issuance, institutional DeFi, or geofenced marketplaces). It covers cryptographic wallet ownership verification (SIWE / EIP-1271 / Solana Sign-In), W3C Verifiable Credentials, provider-agnostic KYC/KYB adapters, on-chain & off-chain sanctions/allowlist/denylist hooks, and a privacy-preserving ZK verification path so PII never touches the blockchain.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Ports & Adapters (Hexagonal) + Privacy-by-Design Separation** — store raw PII strictly inside the KYC/KYB vendor vault or an encrypted, access-controlled PII boundary; the application domain and smart contracts only handle **opaque subject IDs, signed Verifiable Credentials, risk decisions, or ZK proofs**.
- **Recommended Design Patterns:**
  - **Adapter / Provider Abstraction Pattern:** Isolate KYC/KYB vendors (Sumsub, Persona, Stripe Identity, Synaps) and blockchain analytics/sanctions screeners (Chainalysis, TRM Labs, Elliptic, OFAC local list) behind `KycProviderPort` and `SanctionsScreeningPort`.
  - **Challenge-Response Authentication Pattern (SIWE / SIWS):** Prove wallet ownership via single-use, domain-bound, short-TTL nonces supporting EOA, EIP-1271 deployed smart accounts, and EIP-6492 counterfactual wallets.
  - **Policy Decision Point (PDP) Pattern:** Combine wallet ownership, credential validity/revocation, jurisdiction rules, and sanctions screening into a single auditable `ComplianceDecision` (`ALLOW` | `DENY` | `MANUAL_REVIEW`) with reason codes and TTL.
  - **Selective Disclosure / ZK Attestation Pattern:** Issue Merkle-committed or signed credentials so users can prove compliance attributes (`isKycVerified && !sanctioned && jurisdiction != US`) via `blockchain-zk-privacy` without exposing PII on-chain.

## Topology & Execution Mode

- **Standalone (Default):** Independent Compliance & Identity service (`src/`, `contracts/`, `schemas/`, `Dockerfile`, `.env.example`, `/health/ready`) invoked by payments, RWA, or gateway services.
- **Monorepo (Optional):** Lives under `apps/compliance/` (or `apps/api/src/compliance/`) with shared credential/decision types in a workspace package.
- **Greenfield Mode:** Scaffolds SIWE/EIP-1271 wallet ownership verifier, W3C Verifiable Credential issuer/verifier + revocation list, pluggable KYC/KYB & sanctions adapters, on-chain allowlist/denylist registry sync, and ZK credential bridge.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing auth, PII storage, KYC webhook handlers, wallet screening, and smart-contract allowlists). Report gaps (e.g., PII written to on-chain events or app logs, unverified KYC webhooks, missing EIP-1271 support, stale sanctions caches, missing revocation checks). Adopt incrementally behind the PDP interface.

## Handoff Contract

- **Consumes:**
  - Encrypted DB (`DATABASE_URL`), Redis (nonce/decision cache), KYC/KYB provider webhook secrets, and sanctions screening API credentials.
- **Produces:**
  - Wallet ownership API (`POST /v1/identity/challenge`, `POST /v1/identity/verify`).
  - Compliance PDP API (`POST /v1/compliance/evaluate`, `POST /v1/compliance/webhooks/kyc`), Verifiable Credential issuance/revocation, and optional on-chain `ComplianceRegistry` / EAS attestation sync.
- **Next Recommended Skills:** `blockchain-zk-privacy`, `blockchain-rwa-tokenization`, `blockchain-stablecoin-payments`, `opentelemetry-observability`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web**:
- Wallet verification: `viem` (`verifySiweMessage`, `verifyMessage` with EIP-1271/6492), `@solana/kit` (Ed25519 SIWS)
- Credentials & validation: `jose` (SD-JWT / VC-JWT signing & verification) or W3C VC Data Model v2 libraries, `zod`.

## Inputs to Confirm

1. **Compliance scope:** Wallet ownership + sanctions screening only, full retail KYC, or institutional KYB + accredited investor checks?
2. **Providers:** Which KYC/KYB vendor and sanctions/analytics provider (or start with mock/sandbox adapters + OFAC list)?
3. **On-chain enforcement:** Off-chain API gating only, on-chain allowlist/denylist registry (e.g., for RWA), or privacy-preserving ZK credential verification?
4. **Data residency & retention:** Required PII retention window, right-to-erasure (GDPR) rules (strictly no PII on-chain!), and audit-log retention?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Implement Wallet Ownership Verification (`src/services/wallet-ownership.ts`):**
   - Issue single-use cryptographic nonces stored in Redis (`TTL = 300s`) bound to `domain`, `uri`, `chainId`, and `statement` (EIP-4361 SIWE for EVM; SIWS for Solana).
   - Verify signature via `viem` (`verifyMessage` supporting EOA + EIP-1271 + EIP-6492) and consume/delete the nonce atomically to prevent replay.
2. **Define Verifiable Credential Model & Revocation (`schemas/verifiable-credential.schema.json`, `src/services/credentials.ts`):**
   - Model W3C VC / SD-JWT claims: `{ id, issuer, subjectId, walletBindings[], credentialType ("KYC_TIER_1" | "KYB" | "ACCREDITED"), jurisdiction, issuedAt, expiresAt, statusListIndex }`.
   - Maintain a fast revocation check (Bitstring Status List / DB revocation registry) checked on every evaluation.
3. **Build KYC/KYB Provider Abstraction (`src/ports/kyc-provider.port.ts`, `src/adapters/kyc/`):**
   - Normalize `createVerificationSession()`, `verifyWebhookSignature()`, and `mapProviderStatus()` (`PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`, `MANUAL_REVIEW`).
   - Always verify HMAC/Ed25519 webhook signatures and handle out-of-order/duplicate webhooks idempotently; store only `providerApplicantId` + verification tier (never raw passport scans in app DB).
4. **Implement Sanctions, Allowlist & Denylist Hooks (`src/ports/sanctions.port.ts`, `src/services/compliance-pdp.ts`):**
   - Evaluate in order: (1) local emergency denylist -> (2) sanctions/analytics risk score (`SanctionsScreeningPort`) -> (3) credential validity & expiry -> (4) jurisdiction/allowlist policy.
   - Cache decisions with short TTL (e.g., 5–15 minutes for sanctions), fail-closed (`DENY` or `MANUAL_REVIEW`) on screening timeouts for regulated flows, and log every decision with policy version & timestamp.
5. **Wire Privacy-Preserving ZK Verification Path (`src/services/zk-credential-bridge.ts`):**
   - When an app needs on-chain compliance without linking a user's real-world identity to their public address, insert the user's blinded credential commitment into a Merkle tree and delegate proof verification to `blockchain-zk-privacy` instead of publishing wallet-to-identity mappings.

### Path B: Brownfield

1. **Read-only audit:** Inspect auth/SIWE flows, PII columns, KYC vendor coupling, webhook verification, and smart-contract allowlists.
2. **Report findings:** Flag any PII stored on-chain or in plaintext logs, unauthenticated webhooks, missing nonce consumption, or vendor-locked KYC logic scattered across controllers.
3. **Incremental hardening:** Introduce `KycProviderPort`, `SanctionsScreeningPort`, and `CompliancePDP` behind existing routes, enforce webhook signature checks and nonce burn, and purge leaked PII from logs.

## Owned Files & Environment Contract

- **Owned files:** `src/ports/{kyc-provider,sanctions}.port.ts`, `src/adapters/{kyc,sanctions}/*`, `src/services/{wallet-ownership,credentials,compliance-pdp,zk-credential-bridge}.ts`, `src/api/compliance/*`, `schemas/verifiable-credential.schema.json`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `DATABASE_URL`, `REDIS_URL`, `PORT` (default `3009`)
  - `SIWE_DOMAIN`, `SIWE_NONCE_TTL_SECONDS` (default `300`)
  - `KYC_PROVIDER` (`sandbox` | `sumsub` | `persona` | `stripe`), `KYC_API_KEY`, `KYC_WEBHOOK_SECRET`
  - `SANCTIONS_PROVIDER` (`sandbox` | `chainalysis` | `trm` | `elliptic`), `SANCTIONS_API_KEY`, `COMPLIANCE_FAIL_CLOSED` (`true`)

## Verification & Smoke Tests

```bash
# 1. Run unit tests (SIWE/EIP-1271 verify + nonce replay, VC expiry/revocation, sanctions fail-closed, webhook HMAC)
pnpm typecheck && pnpm lint && pnpm test

# 2. Smoke-test SIWE challenge issuance and sanctions denylist rejection
curl -sf -X POST http://localhost:3009/v1/identity/challenge \
  -H "Content-Type: application/json" -d '{"address":"0x000000000000000000000000000000000000dEaD","chainId":8453}'
curl -sf http://localhost:3009/health/ready
```

## Common Failure Modes & Rollback

- **PII accidentally persisted on-chain or in logs:** Enforce schema validation and log-redaction middleware; never emit names, emails, or government IDs in events or structured logs.
- **Sanctions provider outage blocking or bypassing checks:** Default to `COMPLIANCE_FAIL_CLOSED=true` for regulated mint/payout flows, route to `MANUAL_REVIEW` queue, and configure a secondary screening provider or cached OFAC list fallback.
- **Credential revocation lag:** Check the revocation list on every high-value action rather than relying on long-lived JWTs.
- **Rollback:** Switch `KYC_PROVIDER` or `SANCTIONS_PROVIDER` to fallback/previous adapter version via env config, keep denylist enforcement active, and replay missed KYC webhooks from the provider dashboard after recovery.
