---
name: blockchain-depin
description: >-
  Build Decentralized Physical Infrastructure Network (DePIN) services with hardware-backed device
  registration, signed proof-of-service and proof-of-location ingestion, anti-spoofing verification,
  and epoch-based Merkle/on-chain reward accounting.
---

# Blockchain DePIN (Decentralized Physical Infrastructure)

## Purpose & When to Use

Use this skill to design and implement **DePIN** backends and on-chain settlement flows (e.g., wireless hotspots, compute/GPU nodes, energy/EV chargers, environmental sensors, mapping/mobility fleets). It covers cryptographic device identity & registration, high-throughput off-chain telemetry ingestion, proof-of-service / proof-of-location validation with anti-spoofing heuristics, and scalable epoch-based reward accounting.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Event-Driven Ingestion + Off-Chain Verification + On-Chain Merkle Settlement (Ports & Adapters)** — high-frequency device heartbeats and proofs are verified and aggregated off-chain (avoiding prohibitive on-chain gas), while device identities, epoch Merkle roots, and reward claims settle verifiably on-chain.
- **Recommended Design Patterns:**
  - **Hardware-Attested Identity Pattern:** Provision each physical device with an asymmetric keypair inside a Secure Element/TPM/TEE (e.g., ECDSA P-256 / Ed25519) and bind its public key + hardware attestation to an on-chain Device Registry (NFT/DID).
  - **Pipeline / Chain of Responsibility Pattern:** Route incoming device telemetry through modular verifiers: `SignatureVerifier` -> `NonceAndTimestampGuard` -> `PhysicalPlausibilityValidator` -> `PeerWitnessCorroborator` -> `RewardScorer`.
  - **Epoch Merkle Distributor Pattern:** Aggregate verified device work per epoch off-chain, publish the Merkle root + proof-summary hash on-chain, and allow device owners to claim rewards gas-efficiently (or batch-distribute on low-fee L2/Solana).
  - **Idempotent Event Ingestion Pattern:** Deduplicate telemetry via `${deviceId}:${epoch}:${sequenceNumber}` so flaky cellular/IoT retries never double-credit rewards.

## Topology & Execution Mode

- **Standalone (Default):** Independent DePIN ingestion, verification, and reward-accounting service (`src/`, `contracts/`, `Dockerfile`, `.env.example`, `/health/ready`) deployable on any VPS/cloud alongside MQTT/HTTP edge gateways.
- **Monorepo (Optional):** Contracts under `apps/smart-contracts/<network>/` and telemetry/reward services under `apps/depin/` (or `apps/api/src/depin/` + `apps/ingestion/`).
- **Greenfield Mode:** Scaffolds device registry schema & contract, signed device-event ingestion adapter (HTTP/MQTT), proof-of-service / proof-of-location verification pipeline, anti-spoofing checks, epoch reward calculator, and Merkle claim contract.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing device auth, telemetry ingestion, reward formulas, and payout scripts). Report gaps (e.g., shared API keys instead of per-device hardware keys, GPS spoofing/replay vulnerabilities, unbounded reward emissions, missing sybil/farming detection). Harden incrementally by adding per-device cryptographic signing and epoch-capped Merkle accounting.

## Handoff Contract

- **Consumes:**
  - Time-series / relational DB (`DATABASE_URL`), message broker/queue (optional), and low-fee settlement chain RPC (e.g., Base, Polygon, Solana).
- **Produces:**
  - `DeviceRegistry.sol` + `EpochRewardDistributor.sol` (or Solana program equivalents).
  - Device registration API (`POST /v1/depin/devices/register`), signed telemetry ingestion endpoint (`POST /v1/depin/events`), anti-spoofing verifier, and epoch reward/claim API (`GET /v1/depin/rewards/:deviceId/proof`).
- **Next Recommended Skills:** `async-queue-workflow-service`, `blockchain-ingestion-worker`, `blockchain-zk-privacy` (optional ZK proof of device work), `opentelemetry-observability`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web**:
- Crypto & Merkle: `viem` / `@solana/kit`, `@openzeppelin/merkle-tree`, `@noble/ed25519` or `@noble/curves` (P-256 hardware-element verification), `zod`
- Optional IoT/broker: `mqtt`, `bullmq` / NATS / Kafka for high-volume telemetry buffering.

## Inputs to Confirm

1. **Physical resource & proof type:** Proof-of-service (compute, bandwidth, storage), proof-of-location/coverage (RF/GPS/witnesses), or metered IoT sensor telemetry?
2. **Hardware trust anchor:** Dedicated Secure Element/TPM/TEE attestation, manufacturer-signed device certs, or software keypair (dev/prototype)?
3. **Settlement chain & payout cadence:** Which low-fee chain (Base, Polygon, Arbitrum, Solana) and reward epoch cadence (hourly, daily, weekly)?
4. **Emission policy:** Fixed epoch reward pool split pro-rata by verified score (recommended to prevent runaway inflation) or fixed rate per verified unit?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Implement Device Registration Model (`contracts/DeviceRegistry.sol`, `src/services/device-registry.ts`):**
   - Store `{ deviceId, devicePubKey, hardwareAttestationHash, ownerAddress, deviceType, status (ACTIVE | SUSPENDED | REVOKED), registeredAt }`.
   - Require manufacturer attestation or signed owner-binding challenge (`ownerSignature` + `deviceSignature`) to prevent hijacking.
2. **Build Signed Device-Event Ingestion Adapter (`src/adapters/device-event-ingestor.ts`):**
   - Accept batched signed telemetry events over HTTP/MQTT: `{ deviceId, sequenceNumber, timestamp, payload, signature }`.
   - Verify signature against registered `devicePubKey`, enforce strictly monotonic `sequenceNumber` and bounded clock skew (e.g., `±120s`), and persist idempotently.
3. **Implement Proof-of-Service / Proof-of-Location Pipeline & Anti-Spoofing (`src/services/proof-verifier.ts`):**
   - **Challenge-Response:** Issue randomized, unpredictable challenges (compute tasks, bandwidth probes, or peer-witness beacons) so devices cannot pre-compute or replay work.
   - **Anti-Spoofing Heuristics:** Check impossible velocity/teleportation between GPS coordinates, identical-cluster RF/IP/ASN sybil rings, abnormal uptime/jitter patterns, and cross-corroborate with independent peer witnesses where applicable.
   - Flag suspicious devices into `QUARANTINED` state (withheld rewards pending review) rather than silently paying out.
4. **Build Epoch Reward Accounting & Merkle Settlement (`src/services/reward-accounting.ts`, `contracts/EpochRewardDistributor.sol`):**
   - At epoch close, compute deterministic `rewardMinor` per verified device using `bigint` math, enforce `sum(rewards) <= epochBudgetCap`, generate a Standard Merkle Tree, persist proofs, and publish `(epochId, merkleRoot, totalAllocation)` on-chain.
   - Expose `GET /v1/depin/rewards/:deviceId/proof?epoch=<n>` so device owners claim on-chain without central server gas bottlenecks.

### Path B: Brownfield

1. **Read-only audit:** Inspect device onboarding, event authentication, reward calculation scripts, and payout logs.
2. **Report findings:** Flag unsigned telemetry, replayable payloads, missing epoch budget caps, and lack of sybil/spoofing anomaly detection.
3. **Incremental hardening:** Enforce per-device signatures and idempotency keys first, add anti-spoofing quarantine scoring in shadow mode, then migrate direct push payouts to capped `EpochRewardDistributor` Merkle claims.

## Owned Files & Environment Contract

- **Owned files:** `contracts/{DeviceRegistry,EpochRewardDistributor}.sol`, `src/adapters/device-event-ingestor.ts`, `src/services/{device-registry,proof-verifier,reward-accounting}.ts`, `src/api/depin/*`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `DATABASE_URL`, `PORT` (default `3007`), `RPC_URL`
  - `DEVICE_REGISTRY_ADDRESS`, `REWARD_DISTRIBUTOR_ADDRESS`
  - `EVENT_MAX_CLOCK_SKEW_SECONDS` (default `120`), `EPOCH_DURATION_SECONDS` (default `86400`), `EPOCH_MAX_REWARD_CAP_MINOR`

## Verification & Smoke Tests

```bash
# 1. Run unit tests (device sig verification, replay rejection, velocity spoofing check, Merkle root/proof math)
pnpm typecheck && pnpm lint && pnpm test

# 2. Run smart-contract tests (device registration, Merkle claim, double-claim revert, epoch cap enforcement)
forge test -vvv

# 3. Smoke-test signed device event ingestion and replay rejection (second identical event -> 409/deduped)
curl -sf http://localhost:3007/health/ready
```

## Common Failure Modes & Rollback

- **GPS / telemetry spoofing farming rewards:** Never rely on self-reported GPS alone; require hardware attestation, randomized server/peer challenges, and anomaly quarantine before epoch finalization.
- **Unbounded token emission bug:** Always enforce a hard `EPOCH_MAX_REWARD_CAP_MINOR` in both the off-chain accounting engine and the on-chain `EpochRewardDistributor` contract.
- **Offline IoT devices dropping events:** Support buffered batch uploads with device-local sequence numbers and a bounded late-arrival grace window before epoch closure.
- **Rollback:** Pause new epoch root publication (`pause()` on `EpochRewardDistributor`), quarantine affected epoch calculations, fix the scoring rule, and re-publish the corrected Merkle root (unclaimed epochs only).
