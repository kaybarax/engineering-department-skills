---
name: blockchain-rwa-tokenization
description: >-
  Design and implement Real-World Asset (RWA) tokenization systems with fungible (ERC-3643/ERC-20)
  and non-fungible (ERC-721/ERC-1155) templates, canonical asset metadata schemas, off-chain legal
  document hash linkage, transfer-restriction compliance hooks, and mint/redemption/burn lifecycles.
---

# Blockchain RWA Tokenization

## Purpose & When to Use

Use this skill to architect and implement compliant Real-World Asset (RWA) tokenization workflows — such as tokenized treasuries, private credit, real estate shares, invoices, or physical commodities. It covers fungible and non-fungible token templates, versioned off-chain asset metadata schemas, cryptographic document linkage, on-chain transfer-restriction hooks, and auditable mint-to-redemption lifecycles.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Layered Compliance-First Domain + Ports & Adapters (Hexagonal)** — separate on-chain token contracts (minimal, auditable state + compliance hook interface) from off-chain issuer workflows (KYC/accreditation registry, legal document vault, NAV oracle, redemption queue).
- **Recommended Design Patterns:**
  - **Hook / Chain of Responsibility Pattern:** Route every `mint`, `transfer`, and `burn` through a modular `IComplianceModule` registry (allowlist check, jurisdiction cap, lockup period, investor count limit, freeze flag).
  - **Content-Addressed Document Linkage Pattern:** Store legal agreements, appraisals, and custody attestations off-chain (encrypted S3/R2/IPFS) and anchor immutable `sha256` content hashes + version URIs on-chain.
  - **Lifecycle State Machine Pattern:** Track each asset and redemption request through deterministic states (`DRAFT` -> `ATTESTED` -> `ISSUED` -> `FROZEN` | `MATURED` -> `REDEMPTION_REQUESTED` -> `BURNED_AND_SETTLED`).
  - **Role-Based Access Control (RBAC) + Timelock Pattern:** Split `ISSUER_ADMIN`, `COMPLIANCE_AGENT`, `CUSTODIAN_ATTESTER`, and `PAUSER` across distinct multisig/hardware signers — never a single EOA super-admin.

## Topology & Execution Mode

- **Standalone (Default):** Independent RWA issuer service + smart-contract package (`contracts/`, `src/`, `schemas/`, `Dockerfile`, `.env.example`) deployable to any EVM network and any cloud/VPS.
- **Monorepo (Optional):** Contracts under `apps/smart-contracts/<network>/` and issuer API/worker under `apps/rwa-issuer/` (or `apps/api/src/rwa/`), sharing JSON schemas via a workspace package.
- **Greenfield Mode:** Scaffolds ERC-3643/permissioned ERC-20 and ERC-721/ERC-1155 RWA contract templates, compliance hook interface, asset metadata JSON Schema, off-chain document anchoring service, and mint/redemption API + audit trail.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing token contracts, admin keys, transfer restrictions, metadata storage, and legal/custody reconciliation). Report gaps (e.g., unrestricted ERC-20 transfers violating securities rules, mutable unhashed metadata URLs, missing freeze/forced-transfer recovery, single-EOA admin). Migrate incrementally via a new compliant token or wrapper vault.

## Handoff Contract

- **Consumes:**
  - Identity/allowlist attestations from `blockchain-compliance-identity`.
  - Encrypted document storage (`object-storage-media-pipeline`) and stablecoin settlement rails (`blockchain-stablecoin-payments`) for subscription/redemption payouts.
- **Produces:**
  - Permissioned fungible (`RWAFungibleToken.sol`) and non-fungible (`RWANonFungibleAsset.sol`) contracts with `IComplianceRegistry` hooks, `pause`, `freezeAddress`, and `forcedTransfer` (court/custodian recovery).
  - Canonical `rwa-asset-metadata.schema.json`, off-chain document hash registry, and issuer/redemption lifecycle API.
- **Next Recommended Skills:** `blockchain-compliance-identity`, `blockchain-stablecoin-payments`, `blockchain-ingestion-worker`, `object-storage-media-pipeline`.

## Prerequisites & Latest-Version Check

Before scaffolding contracts or services, **verify the latest stable versions on the web**:
- Solidity toolchain: Foundry (`forge`, `cast`) or Hardhat, OpenZeppelin Contracts v5 (`@openzeppelin/contracts`, `AccessControl`, `Pausable`, `ERC20`, `ERC721`, `ERC1155`), and ERC-3643 (T-REX) / ERC-7518 reference interfaces.
- Schema & storage: `ajv` or `zod` for metadata validation, `viem` for contract interaction.

## Inputs to Confirm

1. **Asset class & token standard:** Fungible shares (permissioned ERC-20 / ERC-3643) or unique/semi-fungible assets (ERC-721 / ERC-1155)?
2. **Transfer restrictions required:** Allowlist-only transfers, jurisdiction rules, lockup periods, max holder count, or forced recovery (`clawback`/`reissue`)?
3. **Document custody model:** Private encrypted object storage with signed URLs + on-chain SHA-256 hash (default for confidential legal docs) or public IPFS/Arweave?
4. **Redemption settlement:** Off-chain fiat wire + burn attestation, or atomic on-chain burn-for-stablecoin (e.g., USDC)?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Define canonical Asset Metadata Schema (`schemas/rwa-asset-metadata.schema.json`):**
   - Include `assetId`, `isinOrExternalId`, `assetClass`, `issuer`, `custodian`, `jurisdiction`, `valuation` (`amountMinor`, `currency`, `asOf`, `source`), `maturityDate`, and `documents[]` (`{ docType, uri, sha256, issuedAt, version }`).
2. **Build modular compliance hook contract (`contracts/IComplianceHook.sol`, `contracts/ComplianceRegistry.sol`):**
   - Implement `canTransfer(address from, address to, uint256 amountOrId) external view returns (bool, bytes32 reasonCode)`.
   - Enforce identity registry membership (`isVerified(to)`), non-frozen status, lockup expiry, and optional jurisdiction/cap rules.
3. **Implement RWA token templates (`contracts/RWAFungibleToken.sol`, `contracts/RWANonFungibleAsset.sol`):**
   - Override `_update` (OpenZeppelin v5) so **every** mint, transfer, and burn invokes `complianceRegistry.canTransfer(...)` (with explicit bypass only for `COMPLIANCE_AGENT` forced recovery when legally mandated).
   - Emit rich indexed events: `DocumentAnchored(bytes32 indexed assetId, bytes32 docHash, string uri)`, `AddressFrozen(address indexed account, bool frozen)`, `RedemptionRequested(bytes32 indexed reqId, address indexed holder, uint256 amount)`.
   - Separate roles via `AccessControl`: `ISSUER_ROLE`, `COMPLIANCE_ROLE`, `PAUSER_ROLE`, `DEFAULT_ADMIN_ROLE` (assigned to multisig + timelock).
4. **Implement off-chain document linkage & proof-of-reserve service (`src/services/document-vault.ts`):**
   - Compute `sha256` on upload, store encrypted blob in object storage, record metadata in DB, and anchor `docHash` on-chain. Verify hash equality on every read/audit.
5. **Implement subscription (mint) & redemption (burn) workflow (`src/services/lifecycle.ts`):**
   - **Mint:** Verify KYC/accreditation + custodian proof-of-funds/custody attestation -> queue multisig/MPC mint -> emit receipt.
   - **Redemption:** Holder calls `requestRedemption` (escrows/locks tokens) -> compliance & custodian verify payout (USDC or fiat wire) -> `completeRedemption` burns escrowed tokens and records settlement reference.
6. **Add reconciliation & audit trail (`src/services/audit.ts`):**
   - Reconcile on-chain `totalSupply` against off-chain custodian statement on a scheduled cadence; halt minting automatically if reserve delta fails threshold.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing token contract bytecode/source, admin role assignments, transfer restrictions, metadata URIs, and redemption procedures.
2. **Report findings:** Flag unrestricted transfers, missing pause/freeze controls, single-signer admin keys, or unhashed mutable legal links.
3. **Incremental hardening:** Move admin roles to a multisig/timelock, deploy the `ComplianceRegistry` and document hash anchor contract, and if existing token transfers cannot be restricted in-place, plan a controlled snapshot + migration to a compliant V2 token.

## Owned Files & Environment Contract

- **Owned files:** `contracts/{IComplianceHook,ComplianceRegistry,RWAFungibleToken,RWANonFungibleAsset}.sol`, `schemas/rwa-asset-metadata.schema.json`, `src/services/{document-vault,lifecycle,audit}.ts`, `src/api/*`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `DATABASE_URL`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ENDPOINT`
  - `CHAIN_ID`, `RPC_URL`, `RWA_TOKEN_ADDRESS`, `COMPLIANCE_REGISTRY_ADDRESS`
  - `ISSUER_SIGNER_MODE` (`multisig-queue` | `kms` | `sandbox`)

## Verification & Smoke Tests

```bash
# 1. Run smart-contract unit & invariant tests (allowlist, freeze, lockup, forced recovery, burn)
forge test -vvv

# 2. Validate asset metadata schema and document SHA-256 verification tests
pnpm typecheck && pnpm lint && pnpm test

# 3. Verify non-allowlisted transfer reverts and allowlisted transfer + redemption succeeds on local Anvil
pnpm test:integration
```

## Common Failure Modes & Rollback

- **Bypassing compliance via secondary DEX pools:** Deny unverified smart-contract/AMM addresses in `ComplianceRegistry` unless explicitly whitelisted as a compliant venue.
- **Lost investor keys:** Provide a documented, multi-party-approved `forcedTransfer` / re-issuance procedure tied to off-chain identity re-verification and legal sign-off.
- **Off-chain reserve / on-chain supply drift:** Auto-pause minting (`pause()`) if custodian attestation is stale or `totalSupply > attestedReserves`.
- **Rollback:** Trigger `pause()` via `PAUSER_ROLE` to halt transfers/mints during an incident, fix off-chain policy or swap a buggy `IComplianceModule` via timelocked governance, then unpause after reconciliation passes.
