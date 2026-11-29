---
name: blockchain-modular-rollups
description: >-
  Architect and evaluate modular blockchain and rollup deployments across execution, settlement,
  consensus, and data availability (DA) layers, with an L1/L2/rollup/appchain decision matrix,
  DA provider comparison, and production deployment checklist.
---

# Blockchain Modular Rollups & Appchains

## Purpose & When to Use

Use this skill when designing, evaluating, or preparing to deploy on — or operate — a modular blockchain, L2/L3 rollup, or dedicated appchain (e.g., OP Stack, Arbitrum Orbit, ZKsync Elastic Chain, Polygon CDK, Starknet/Madara, Cosmos SDK). It establishes clear architectural boundaries across **Execution, Settlement, Consensus, and Data Availability (DA)**, produces a scored L1/L2/appchain decision ADR, compares DA layers, and delivers a production launch & operations checklist.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Modular Layered Architecture (Execution / Settlement / Consensus / DA) + Ports & Adapters** — decouple application logic and RPC/prover/DA clients from any single rollup framework so teams can start on a shared L2 and graduate to a dedicated rollup/appchain without rewriting contracts or backends.
- **Recommended Design Patterns:**
  - **Architecture Decision Record (ADR) + Trade-Off Matrix Pattern:** Capture quantitative throughput, fee predictability, finality, security-inheritance, and operational-cost trade-offs before committing to a chain topology.
  - **Anti-Corruption Layer (ACL) Pattern:** Wrap chain-specific primitives (L1<->L2 messaging, precompiles, gas-fee oracles, custom gas tokens, DA blob verification) behind a narrow domain interface.
  - **Defense-in-Depth / Fail-Safe Escape Hatch Pattern:** Require documented sequencer-downtime forced-inclusion paths, fault/validity-proof monitoring, and multisig upgrade timelocks (L2Beat Stage 1/2 alignment).

## Topology & Execution Mode

- **Standalone (Default):** Independent architecture & infra-readiness repo (`docs/modular-architecture/`, `config/chain-profile.json`, `scripts/check-rollup-readiness.sh`, optional Terraform/Helm IaC stubs) usable with any RaaS (Conduit, Caldera, Gelato, Alchemy Rollups) or self-hosted node stack.
- **Monorepo (Optional):** Lives under `docs/blockchain/modular-rollups/` and `infra/rollup/` alongside existing smart contracts and services.
- **Greenfield Mode:** Produces the 4-layer modular architecture guide, L1 vs. L2 vs. L3/Appchain decision matrix ADR, DA provider comparison (Ethereum Blobs EIP-4844, Celestia, EigenDA, Avail), chain-profile config, and an executable launch/operations checklist.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect current target chain(s), gas spend, throughput bottlenecks, bridge dependencies, and RPC/sequencer assumptions). Report gaps (e.g., single-sequencer dependency with no forced-inclusion monitoring, L1-only gas assumptions breaking on L2 fee models, undocumented upgrade keys). Produce a staged migration plan (e.g., L1 -> shared L2 -> dedicated L2/L3).

## Handoff Contract

- **Consumes:**
  - Product workload profile (expected TPS, latency SLA, gas-sponsorship budget, compliance/sovereignty requirements, target ecosystem liquidity).
- **Produces:**
  - `docs/modular-rollups/architecture-4-layers.md` (Execution, Settlement, Consensus, DA).
  - `docs/modular-rollups/l1-l2-appchain-decision-adr.md` (scored decision matrix + recommendation).
  - `docs/modular-rollups/da-provider-comparison.md` (cost, security inheritance, blob/DAS guarantees, failover).
  - `docs/modular-rollups/deployment-checklist.md` + `config/chain-profile.json` (sequencer, batcher, proposer/prover, RPC, explorer, bridge, monitoring).
- **Next Recommended Skills:** `blockchain-cross-chain-interop`, `blockchain-ingestion-worker`, `blockchain-account-abstraction`, `engineering-docs-adr-runbooks`, `opentelemetry-observability`.

## Prerequisites & Latest-Version Check

Before recommending stacks or parameters, **verify the latest stable versions & ecosystem status on the web**:
- Rollup stacks: OP Stack (Optimism), Arbitrum Orbit/Nitro, ZKsync ZK Stack, Polygon CDK/AggLayer, Starknet/SN Stack
- DA layers: Ethereum EIP-4844 / PeerDAS blob pricing, Celestia, EigenDA, Avail
- Security benchmarks: Check current L2Beat stage criteria (Stage 0 / 1 / 2) and fault/validity proof maturity.

## Inputs to Confirm

1. **Workload profile:** Expected sustained/peak TPS, transaction size, latency SLA, and whether custom gas tokens or private/permissioned execution are required?
2. **Security & liquidity priority:** Need maximum Ethereum L1 security inheritance + existing DeFi/USDC liquidity (shared L2), or dedicated blockspace/custom fee economics (appchain/L3)?
3. **Proof system preference:** Optimistic rollup (mature tooling, 7-day canonical exit mitigated by intent bridges) vs. ZK rollup (fast cryptographic finality, higher prover cost)?
4. **Operations model:** Deploy on an existing public L2, use a Rollup-as-a-Service (RaaS) provider, or self-host sequencer/prover nodes?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Document the 4 Modular Layers (`docs/modular-rollups/architecture-4-layers.md`):**
   - **Execution:** VM environment (EVM, SVM, MoveVM, CairoVM), block time, gas limit, sequencer ordering/MEV policy.
   - **Settlement:** Canonical bridge & dispute/proof verification layer (Ethereum L1 vs. L2 settlement for L3s), canonical exit window, and upgrade governance.
   - **Consensus:** Sequencer election (centralized with forced-inclusion vs. decentralized/shared sequencer) and soft-confirmation vs. hard-finality guarantees.
   - **Data Availability (DA):** Where transaction batches/state diffs are posted so any full node can reconstruct state independently.
2. **Produce L1 / Shared L2 / Dedicated Rollup / Appchain Decision ADR (`docs/modular-rollups/l1-l2-appchain-decision-adr.md`):**
   - Score each option across: liquidity/composability, unit tx cost, throughput isolation, customizability (gas token, precompiles, compliance hooks), security maturity, and DevOps TCO.
   - Default pragmatic rule: **Start on a mature shared L2** unless proven blockspace contention, custom gas/privacy rules, or fee capture justify operating an appchain.
3. **Create DA Provider Comparison (`docs/modular-rollups/da-provider-comparison.md`):**
   - Compare Ethereum Blobs (highest security inheritance, variable blob base fee), Celestia (DAS light nodes, low cost), EigenDA (high throughput, restaked security), and Avail / DACs (validium trade-offs — explicitly document data-withholding risk).
4. **Author Chain Profile Config (`config/chain-profile.json`):**
   - Capture `chainId`, `settlementChainId`, `stack`, `proofType`, `daLayer`, `blockTimeMs`, `softFinalityMs`, `hardFinalitySeconds`, `forcedInclusionWindowSeconds`, `rpcEndpoints[]`, `explorerUrl`, `bridgeContracts`, and `upgradeTimelockSeconds`.
5. **Produce Appchain / Rollup Deployment & Ops Checklist (`docs/modular-rollups/deployment-checklist.md`):**
   - Pre-launch: Genesis config audit, key separation (sequencer, batcher, proposer/prover, admin multisig + timelock), canonical bridge audit, L1 gas-buffer funding alerts for batcher/proposer.
   - Infra & Observability: Redundant archive/full RPC nodes, block explorer, indexer (`blockchain-ingestion-worker`), sequencer liveness & L1-submission lag alerts, DA posting failure alerts, and incident runbook for forced-inclusion/halt.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing chain configuration, gas fee estimation logic (check for missing L1 data-fee component on L2s), bridge dependencies, and RPC failover.
2. **Report findings:** Flag L1-centric assumptions (e.g., `block.number` vs. L1 block number, missing L1 DA fee estimation, unmonitored sequencer downtime, single RPC endpoint).
3. **Incremental adoption:** Introduce `config/chain-profile.json`, update gas/finality adapters, and add sequencer/L1-lag health checks before migrating or launching a dedicated rollup.

## Owned Files & Environment Contract

- **Owned files:** `docs/modular-rollups/{architecture-4-layers,l1-l2-appchain-decision-adr,da-provider-comparison,deployment-checklist}.md`, `config/chain-profile.json`, `scripts/check-rollup-readiness.sh`.
- **Environment variables:**
  - `L1_SETTLEMENT_RPC_URL`, `L2_EXECUTION_RPC_URL`, `L2_EXECUTION_FALLBACK_RPC_URL`
  - `DA_ENDPOINT_URL` (when using alt-DA), `BATCHER_MIN_BALANCE_WEI`, `PROPOSER_MIN_BALANCE_WEI`

## Verification & Smoke Tests

```bash
# 1. Validate chain-profile.json against schema and check required ADR/checklist sections
pnpm typecheck && pnpm test

# 2. Verify RPC connectivity, chainId match, and L1/L2 sync lag
./scripts/check-rollup-readiness.sh --config ./config/chain-profile.json

# 3. Verify batcher/proposer balance thresholds and forced-inclusion contract addresses are non-zero
cast code "$PORTAL_OR_INBOX_ADDRESS" --rpc-url "$L1_SETTLEMENT_RPC_URL" | grep -qv '^0x$'
```

## Common Failure Modes & Rollback

- **Batcher/proposer runs out of L1 gas:** Transactions stop finalizing on L1 and canonical withdrawals stall. Configure automated balance alerts at 7-day runway + automated top-up runbook.
- **DA layer outage or blob fee spike:** Implement fee-cap policies, fallback DA/blob-retry queues, and clear UX degradation notices when safe-head lag increases.
- **Instant-upgrade multisig without timelock:** Violates user exit safety; enforce a timelock >= canonical challenge/exit window so users can always exit before unapproved upgrades take effect.
- **Rollback:** For appchain config/routing changes, keep previous RPC/bridge route active in `config/chain-profile.json` and drain traffic before decommissioning; for contract upgrades, halt via guardian/pause mechanism and revert via timelocked governance.
