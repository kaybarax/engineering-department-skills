---
name: blockchain-zk-privacy
description: >-
  Implement zero-knowledge (ZK) proof and privacy-preserving credential verification with Groth16/
  PLONK/Noir circuits, on-chain and off-chain verifier contracts, nullifier-based replay protection,
  proof freshness checks, and metadata leakage prevention.
---

# Blockchain ZK & Privacy

## Purpose & When to Use

Use this skill to add zero-knowledge (ZK) proof verification and privacy-preserving credential flows (e.g., proving age >= 18, accredited investor status, KYC validity, DAO membership, or private balance thresholds without revealing underlying PII or wallet history). It covers circuit/prover selection, Solidity/off-chain verifiers, proof freshness & nullifier replay guards, and operational metadata-leakage prevention.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Client-Side Proving + Verifier Ports & Adapters** — private witness data NEVER leaves the user's device; the backend/contract only receives public inputs + proof bytes, routed through a `ProofVerifierPort` supporting both on-chain Solidity verifiers and off-chain native/WASM verification.
- **Recommended Design Patterns:**
  - **Commitment-Nullifier Pattern:** Commit to credentials via Poseidon hash (`commitment = H(secret, claimHash, salt)`) inside a Merkle tree; spend/present proofs with a domain-separated `nullifier = H(secret, externalNullifier, scope)` to prevent replay and cross-context correlation.
  - **Strategy Pattern:** Abstract proof backends (`Noir/UltraHonk`, `Circom/Groth16`, `Halo2/PLONK`, `zkVM/SP1/RISC0`) behind a uniform `ZkVerifierAdapter` (`verify(proof, publicInputs) -> VerificationResult`).
  - **Challenge-Response Freshness Pattern:** Bind proofs to a short-lived server nonce, blockhash/epoch, and `chainId`/`contractAddress` domain separator so captured proofs cannot be replayed across apps or time windows.

## Topology & Execution Mode

- **Standalone (Default):** Independent ZK circuits + verifier package (`circuits/`, `contracts/`, `src/verifier/`, `docs/privacy-threat-model.md`, `.env.example`) deployable alongside any API or smart-contract app.
- **Monorepo (Optional):** Circuits and generated verifiers live in `packages/zk/` (or `apps/smart-contracts/zk/`) consumed by web/mobile provers and API/contract verifiers.
- **Greenfield Mode:** Scaffolds a working reference circuit (e.g., Merkle membership + attribute threshold + nullifier), deterministic build & verification key generation, Solidity verifier + registry contract, off-chain verifier service, and privacy threat-model docs.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing circuits, trusted setup artifacts, public inputs, nullifier storage, and frontend/API logging). Report gaps (e.g., unconstrained signals, missing domain separation, PII leaked in HTTP headers/IP/logs or public inputs, missing proof expiry, unverified Merkle root freshness). Refactor incrementally by adding domain-separated nullifiers and stripping leaked metadata.

## Handoff Contract

- **Consumes:**
  - Signed issuer credentials / Merkle root commitments from `blockchain-compliance-identity`.
  - Optional gasless submission via `blockchain-account-abstraction` (paymasters/relayers) to avoid funding-wallet linkability.
- **Produces:**
  - Circuit source (`circuits/*.nr` or `*.circom`), verification keys, generated `Verifier.sol` + `CredentialVerifierGate.sol`, off-chain `ZkVerifierService`, and `docs/zk-privacy-threat-model.md`.
- **Next Recommended Skills:** `blockchain-compliance-identity`, `blockchain-account-abstraction`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Before scaffolding circuits or verifiers, **verify the latest stable versions on the web**:
- Noir stack: `nargo` + `@noir-lang/noir_js` + `@aztec/bb.js` (UltraHonk, no per-circuit trusted setup)
- OR Circom stack: `circom` + `snarkjs` (Groth16 with audited Powers of Tau ceremony)
- Solidity tooling: Foundry (`forge`) for gas-benchmarked verifier tests.

## Inputs to Confirm

1. **Proof system:** Noir/UltraHonk (recommended default — no circuit-specific trusted setup, clean Rust-like DSL) or Circom/Groth16 (lowest EVM verification gas, requires Phase-2 ceremony)?
2. **Verification target:** On-chain Solidity verifier, off-chain API verifier, or hybrid (off-chain fast check + on-chain settlement)?
3. **Use case:** Selective-disclosure credential (KYC/age/accreditation), anonymous set membership, or private state transition?
4. **Revocation & freshness model:** Rolling Merkle root with TTL window, or epoch-based credential expiry?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Author the circuit with strict constraints (`circuits/credential_check/`):**
   - Private inputs: `secret`, `claimValue`, `merklePath`, `merkleIndices`.
   - Public inputs: `merkleRoot`, `minClaimValue`, `epoch`, `scopeHash` (`H(chainId, verifierAddress, action)`), `nullifier`.
   - Enforce: (a) Merkle proof verifies against `merkleRoot`, (b) `claimValue >= minClaimValue`, (c) `nullifier == Poseidon(secret, scopeHash, epoch)`. Never leave intermediate signals unconstrained.
2. **Generate artifacts & deterministic verifier (`scripts/build-circuit.sh`):**
   - Compile circuit, generate verification key (and run/verify trusted setup if Groth16), export `Verifier.sol` and JSON/binary VK. Commit checksums of `.vkey` and circuit hash.
3. **Implement `CredentialVerifierGate.sol` (`contracts/CredentialVerifierGate.sol`):**
   - Maintain a rolling window of recent valid `merkleRoots` (e.g., last N roots or non-expired roots) to avoid race conditions during root updates.
   - Check `!usedNullifiers[nullifier]`, verify `epoch` is within freshness window, call `verifier.verify(proof, publicInputs)`, mark `usedNullifiers[nullifier] = true`, and emit `ProofVerified(bytes32 indexed nullifier, uint256 epoch)`.
4. **Implement off-chain verifier & challenge service (`src/verifier/zk-verifier.service.ts`):**
   - Issue short-lived `scopeHash`/`nonce` challenges (TTL 2–5 minutes) stored in Redis/DB.
   - Verify proof cryptographically before forwarding to chain or issuing a session/capability token.
5. **Prevent metadata leakage (`docs/zk-privacy-threat-model.md` + middleware):**
   - **Never** log raw witness inputs, IP-to-nullifier mappings, or browser fingerprints alongside proofs.
   - Document network-level linkability risks (gas funding EOA linking identity to anonymous wallet) and recommend ERC-4337 paymasters or relayers for on-chain submission.
   - Avoid unique timing/amount correlations (e.g., fixed denomination pools or jittered submission).

### Path B: Brownfield

1. **Read-only audit:** Review circuit constraints (check for under-constrained signals, field overflow, malleable proofs), `Verifier.sol` public input ordering, nullifier uniqueness, and API log scrubbing.
2. **Report findings:** Flag any server-side proving (which breaks zero-knowledge privacy), missing domain separation, stale root acceptance, or PII/IP correlation in logs.
3. **Incremental hardening:** Move proving client-side, add `scopeHash`/`epoch` public inputs and nullifier tracking in a V2 verifier, and scrub telemetry logs.

## Owned Files & Environment Contract

- **Owned files:** `circuits/*`, `scripts/build-circuit.sh`, `contracts/{Verifier,CredentialVerifierGate}.sol`, `src/verifier/*`, `docs/zk-privacy-threat-model.md`, `.env.example`.
- **Environment variables:**
  - `ZK_VERIFICATION_KEY_PATH`, `ZK_CHALLENGE_TTL_SECONDS` (default `300`)
  - `ZK_ALLOWED_ROOT_WINDOW` (default `10`), `CHAIN_ID`, `VERIFIER_CONTRACT_ADDRESS`
  - `REDACT_PROOF_METADATA_LOGS` (`true` by default)

## Verification & Smoke Tests

```bash
# 1. Compile circuit and run native circuit tests (valid proof, invalid witness, wrong root)
nargo test   # or: pnpm circuits:test

# 2. Run Foundry tests against CredentialVerifierGate.sol (valid proof, replay nullifier revert, stale epoch revert)
forge test -vvv --gas-report

# 3. Verify off-chain verifier rejects tampered public inputs and expired challenges
pnpm typecheck && pnpm lint && pnpm test
```

## Common Failure Modes & Rollback

- **Under-constrained circuit bug (forged proofs):** Audit all constraints with automated linters/fuzzers (`picus`, `zk-fuzz`, negative witness tests) and gate production circuits behind an external cryptographic audit.
- **Proof malleability / replay across chains:** Always bind `chainId`, `verifierAddress`, and `epoch` inside `scopeHash` as public inputs.
- **Gas-wallet deanonymization:** If users pay gas from their KYC'd EOA to submit a ZK proof, privacy is broken; integrate `blockchain-account-abstraction` paymaster/relayer submission.
- **Rollback:** Pause `CredentialVerifierGate` (`setVerificationEnabled(false)`), rotate to the previous audited `Verifier.sol` + verification key hash via timelocked governance, and invalidate compromised Merkle roots.
