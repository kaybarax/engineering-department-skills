---
name: blockchain-restaking-security
description: >-
  Design and monitor restaking and shared-security (AVS) integrations with operator/validator
  health ingestion, slashing-risk scoring, quorum & stake-concentration bounds, and correlated-risk
  mitigation controls.
---

# Blockchain Restaking & Shared Security (AVS)

## Purpose & When to Use

Use this skill to architect, integrate, or monitor **restaking and Actively Validated Services (AVS)** (e.g., EigenLayer, Symbiotic, Babylon, Jito Restaking). It provides a shared-security architecture blueprint, operator/validator health ingestion hooks, an objective slashing-risk & stake-concentration scoring model, and correlated-risk warning controls so applications never treat restaked economic security as risk-free.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Event-Driven Risk Telemetry + Ports & Adapters (Hexagonal)** — isolate protocol-specific registries (EigenLayer DelegationManager/AVSDirectory, Symbiotic Vaults, Babylon Finality Providers) behind a `RestakingProtocolPort`, feeding a normalized operator health, quorum, and slashing-risk engine.
- **Recommended Design Patterns:**
  - **Observer / Telemetry Pipeline Pattern:** Ingest operator registration, stake delegation/undelegation, task attestation liveness, and slashing events asynchronously into a time-series/relational risk store.
  - **Specification / Risk-Rule Pattern:** Evaluate composable risk invariants (`MaxOperatorConcentrationRule`, `MinActiveQuorumRule`, `CorrelatedAvsOverlapRule`, `SlashingVetoWindowRule`) and emit structured risk grades (`HEALTHY`, `ELEVATED`, `CRITICAL`).
  - **Circuit Breaker / Graceful Degradation Pattern:** Automatically widen confirmation windows, pause automated delegation, or fail over to fallback consensus/oracles when effective slashable stake drops below safety thresholds.

## Topology & Execution Mode

- **Standalone (Default):** Independent AVS/restaking risk-monitoring service + architecture docs (`src/`, `config/risk-thresholds.json`, `docs/restaking-security-model.md`, `Dockerfile`, `.env.example`, `/health/ready`).
- **Monorepo (Optional):** Lives under `apps/restaking-monitor/` (or `apps/api/src/restaking/`) consuming indexed chain events from `blockchain-ingestion-worker`.
- **Greenfield Mode:** Scaffolds AVS/shared-security architecture docs, protocol adapter interface, operator/validator health ingestion worker, slashing & correlated-risk scoring service, alert webhooks, and `/v1/restaking/health` API.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing AVS contracts, operator sets, quorum configs, slashing conditions, and monitoring). Report gaps (e.g., single operator controlling >33% of quorum, unmonitored stake withdrawal queues, overlapping restaked collateral across multiple high-risk AVSs, missing slashing veto/delay). Add read-only risk monitoring first before wiring automated circuit breakers.

## Handoff Contract

- **Consumes:**
  - Chain RPCs / indexed registry events from `blockchain-ingestion-worker`, AVS contract addresses, and operator telemetry endpoints.
- **Produces:**
  - Operator/validator health & quorum API (`GET /v1/restaking/avs/:id/health`, `GET /v1/restaking/operators/:id/risk`).
  - Slashing & correlated-risk scoring engine, alerting hooks, and `docs/restaking-correlated-risk.md`.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `blockchain-modular-rollups`, `opentelemetry-observability`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Before installing packages or configuring contracts, **verify the latest stable versions & slashing mechanics on the web**:
- Chain SDKs: `viem` / `@solana/kit`, `zod`
- Verify current protocol contract ABIs and slashing/allocation status (e.g., EigenLayer AllocationManager / Operator Sets, Symbiotic Slasher contracts, Babylon slashing parameters).

## Inputs to Confirm

1. **Role in ecosystem:** Building an AVS that consumes restaked security, integrating an existing AVS (e.g., DA/oracle/bridge), or managing restaking/operator risk for a vault/treasury?
2. **Target protocol(s):** EigenLayer, Symbiotic, Babylon, Jito, or multi-protocol abstraction?
3. **Slashing conditions:** Objective on-chain cryptographic faults (equivocation, invalid state proof) vs. subjective/committee-vetoed slashing?
4. **Quorum & concentration thresholds:** Max stake % per single operator (e.g., <= 15%), minimum active operator count, and minimum slashable TVL floor?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Document AVS & Shared-Security Architecture (`docs/restaking-security-model.md`):**
   - Define the exact **Cost of Corruption (CoC)** vs. **Profit from Corruption (PfC)** invariant (`CoC > PfC`) and distinguish **unique slashable stake** from **re-hypothecated / shared stake** across multiple AVSs.
2. **Implement `RestakingProtocolPort` & Operator Ingestion Hooks (`src/ports/restaking.port.ts`, `src/services/operator-ingestor.ts`):**
   - Ingest per-operator metrics: `operatorAddress`, `totalDelegatedStake`, `uniqueAllocatedStake`, `activeAvsCount`, `livenessScore24h`, `missedAttestations`, `pendingWithdrawals`, `slashingHistory[]`.
   - Normalize across protocols via adapter pattern.
3. **Build Service Health & Slashing-Risk Model (`src/services/risk-scorer.ts`, `config/risk-thresholds.json`):**
   - Compute deterministic risk indicators:
     - **Nakamoto Coefficient & Concentration:** Flag if top operator > `MAX_SINGLE_OPERATOR_SHARE` (e.g., 15%) or top-3 operators > 33%.
     - **Effective Slashable Stake Ratio:** Compare active slashable stake (excluding queued withdrawals) against protocol TVL / value secured.
     - **Liveness & Quorum Margin:** Alert if active signing stake approaches the quorum threshold (e.g., < 1.25x quorum).
     - **Correlated Overlap Score:** Track how many other AVSs share the same operator set and collateral pool.
4. **Document Correlated-Risk Warnings & Incident Playbooks (`docs/restaking-correlated-risk.md`):**
   - Explicitly cover: (a) cascading slashing across shared collateral, (b) client-software monoculture (one bug slashing >33% of operators simultaneously), (c) withdrawal-queue bank runs, and (d) L1 consensus overload risks.
   - Define mandatory mitigations: client diversity requirements, capped slashable allocation per AVS, slashing veto/timelock committees during early maturity, and circuit-breaker pause thresholds.
5. **Expose Health API & Alerting (`src/api/restaking-health.ts`):**
   - Expose `GET /v1/restaking/health` (overall risk grade + failing invariants) and emit Prometheus/OTEL metrics + webhook alerts (`Slack`/`PagerDuty`) on `ELEVATED` or `CRITICAL` transitions.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing AVS operator lists, quorum smart contracts, stake allocations, and monitoring dashboards.
2. **Report findings:** Identify unmonitored withdrawal spikes, hidden stake concentration, overstated security claims (counting non-slashable or doubly-encumbered stake), and missing client-diversity checks.
3. **Incremental hardening:** Deploy the operator health ingestor and risk scorer in alert-only mode first, then wire automated circuit breakers into dependent bridges/oracles/vaults.

## Owned Files & Environment Contract

- **Owned files:** `src/ports/restaking.port.ts`, `src/adapters/*`, `src/services/{operator-ingestor,risk-scorer}.ts`, `src/api/restaking-health.ts`, `config/risk-thresholds.json`, `docs/{restaking-security-model,restaking-correlated-risk}.md`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `DATABASE_URL`, `PORT` (default `3006`), `RPC_URL`
  - `AVS_REGISTRY_ADDRESS`, `DELEGATION_MANAGER_ADDRESS`
  - `MAX_SINGLE_OPERATOR_SHARE` (default `0.15`), `MIN_QUORUM_MARGIN` (default `1.25`), `ALERT_WEBHOOK_URL`

## Verification & Smoke Tests

```bash
# 1. Run unit tests (concentration math, withdrawal-adjusted stake, correlated overlap, circuit breaker)
pnpm typecheck && pnpm lint && pnpm test

# 2. Verify health endpoint and risk-grade evaluation against fixture operator dataset
curl -sf http://localhost:3006/v1/restaking/health
curl -sf http://localhost:3006/health/ready
```

## Common Failure Modes & Rollback

- **Counting queued withdrawals as active security:** Always subtract pending undelegations/deallocations when computing effective slashable stake.
- **Correlated client-bug mass slashing:** Require multi-client diversity among top operators and configure a slashing-veto/circuit-breaker window for non-malicious software bugs.
- **Stale operator telemetry:** Mark risk grade `UNKNOWN/DEGRADED` if ingestion lag exceeds `MAX_TELEMETRY_LAG_SECONDS` rather than assuming `HEALTHY`.
- **Rollback:** Switch downstream consumers from automated circuit-breaker enforcement to alert-only mode (`RISK_ENFORCEMENT_MODE=shadow`), inspect false-positive rule thresholds, and re-deploy calibrated `config/risk-thresholds.json`.
