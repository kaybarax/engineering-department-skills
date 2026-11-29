---
name: smart-contract-polkadot
description: >-
  Bootstrap or harden a Polkadot/Substrate FRAME pallet workspace in Rust with no_std discipline,
  Origin RBAC, Pausable/Safe-Mode, CEI/transactional storage, unit & benchmark tests, try-runtime
  upgrade policy, and metadata/deployment registry handoff.
---

# Smart Contract — Polkadot / Substrate Pallet

## Purpose & When to Use

Use this skill to scaffold, test, benchmark, and maintain **Polkadot SDK / Substrate FRAME pallets** (runtime modules) and their integration runtime workspace. Use it whenever building custom on-chain logic for a Polkadot/Kusama parachain or standalone Substrate chain that requires deterministic weights, bounded storage, and forkless runtime upgrade safety.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying pallets or runtime configs, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Minimal On-Chain Core (FRAME Pallet) + Off-Chain Indexer** — keep on-chain state strictly bounded (`BoundedVec`, `MaxEncodedLen`), delegate heavy queries/aggregations to off-chain indexers subscribing to pallet `Event`s.
- **Mandatory Security & Design Patterns:**
  - **Checks-Effects-Interactions (CEI) + Transactional Storage:** Validate origin, bounds, and state preconditions first; mutate storage inside transactional extrinsics (Substrate's `#[pallet::call]` wraps calls in storage transactions by default, and explicit `with_transaction` for nested fallible flows); invoke external pallet hooks/traits last.
  - **Pull over Push Payments:** Credit claimable balances in a `PendingPayouts` `StorageMap` (or reserve/hold funds via `frame_support::traits::fungible::MutateHold`) and expose a `claim_payout` extrinsic rather than iterating unbounded storage maps in `on_initialize`/`on_finalize`.
  - **Access Control (Origin-Based RBAC):** Parameterize privileged actions through associated `Config` origin types (`type AdminOrigin: EnsureOrigin<Self::RuntimeOrigin>; type PauserOrigin: EnsureOrigin<Self::RuntimeOrigin>;`) wired in the runtime to Root, OpenGov track, or a Multisig/Collective—never hardcode account IDs in a pallet.
  - **Emergency Stop (Pausable / Safe Mode):** Provide a `Paused` `StorageValue<bool>` (or integrate `pallet-safe-mode` / `pallet-tx-pause`) checked at the top of every mutating user extrinsic so governance can halt execution without a full runtime upgrade.
  - **Runtime Upgrade & Storage Migration Discipline:** Treat every storage schema change as a versioned `StorageVersion` migration implementing `OnRuntimeUpgrade` (`pre_upgrade` / `post_upgrade` hooks), validated with `try-runtime` before governance enactment.

## Topology & Execution Mode

- **Standalone (Default):** Self-contained Cargo workspace (`Cargo.toml`, `pallets/<pallet-name>/`, optional minimal `runtime/`, `deployments/`, `scripts/`) buildable and testable independently.
- **Monorepo (Optional):** Lives under `apps/smart-contracts/polkadot/` or `pallets/<pallet-name>/`, exporting runtime metadata (`metadata.scale` / `metadata.json`) and `deployments/<network>.json` to downstream services without hardcoding org names.
- **Greenfield Mode:** Scaffolds Cargo workspace using the unified **`polkadot-sdk`** crates, `pallet-<name>` (`lib.rs`, `mock.rs`, `tests.rs`, `benchmarking.rs`, `weights.rs`, `migrations.rs`), `no_std` feature wiring, `runtime-benchmarks` + `try-runtime` features, and metadata/deployment registry export script.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect `Cargo.toml` for legacy git branches like `polkadot-v0.9.x`, unbounded `Vec` in storage, `#[pallet::weight(10_000)]` hardcoded weights, missing `MaxEncodedLen`, or missing `StorageVersion`). Report findings before editing; preserve existing pallet call indices unless a breaking runtime upgrade is approved.

## Handoff Contract

- **Consumes:**
  - Domain extrinsics, storage schema, bounded limits (`#[pallet::constant]`), and governance origin policies.
  - Target parachain/node WebSocket RPC (`POLKADOT_RPC_URL`) for metadata export and `try-runtime` state checks.
- **Produces:**
  - `no_std`-clean pallet crate (`pallet-<name>`), generated `weights.rs`, and runtime WASM / SCALE metadata (`artifacts/metadata.scale`).
  - Canonical **Deployment / Runtime Registry** (`deployments/<network>.json`) containing `{ network, specName, specVersion, palletName, palletIndex, storageVersion, metadataPath, runtimeWasmHash, proposalHash, gitCommit, deployedAt }`.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `smart-contract-moonbeam`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check

Before scaffolding or upgrading, **verify the latest stable versions on the web**:
- Rust toolchain (`rustup` stable + `wasm32-unknown-unknown` target + `rust-src` component).
- Unified **`polkadot-sdk`** release on crates.io (e.g., `polkadot-sdk` umbrella crate or matching `frame-support`, `frame-system`, `frame-benchmarking`, `sp-runtime`, `parity-scale-codec`, `scale-info` versions).
- `try-runtime-cli` and `frame-omni-bencher` (or node `--features runtime-benchmarks`) for weight generation and migration dry-runs.

## Inputs to Confirm

1. **Scope:** Standalone pallet crate with mock runtime, or full pallet + runtime integration workspace?
2. **Governance origins:** Which origin controls `AdminOrigin` and `PauserOrigin` (Root, Collective/Multisig, or OpenGov track)?
3. **Token/fee handling:** Does the pallet interact with native currency (`fungible::Inspect/Mutate`) or stay asset-agnostic?
4. **Target network:** Local Substrate node, Paseo/Westend testnet parachain, or Polkadot/Kusama mainnet parachain?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Initialize Cargo workspace (`Cargo.toml`, `pallet-<name>/Cargo.toml`):**
   - Set `resolver = "2"`, `[profile.release] panic = "unwind"`, and strict `no_std` feature propagation (`default = ["std"]`, `std = [...]`, `runtime-benchmarks = [...]`, `try-runtime = [...]`).
   - Add `#![cfg_attr(not(feature = "std"), no_std)]` at the top of `pallet-<name>/src/lib.rs`.
2. **Implement pallet with mandatory security & FRAME patterns (`src/lib.rs`):**
   - Define `STORAGE_VERSION: StorageVersion = StorageVersion::new(1);` and attach `#[pallet::storage_version(STORAGE_VERSION)]`.
   - Use `BoundedVec<T, T::MaxItems>` and derive `Encode, Decode, TypeInfo, MaxEncodedLen` on all stored structs.
   - Define `AdminOrigin`, `PauserOrigin`, and `WeightInfo` in `#[pallet::config]`.
   - Implement `Paused` storage flag + `set_paused` extrinsic (`PauserOrigin`), pull-based `claim_payout` (if handling value), `checked_*` arithmetic, explicit `Error<T>` variants, and rich `Event<T>` emissions.
3. **Write unit tests, benchmarks & weights (`mock.rs`, `tests.rs`, `benchmarking.rs`, `weights.rs`):**
   - Unit tests cover happy paths, `BadOrigin` reverts, `PalletPaused` reverts, storage bound overflows, and arithmetic edge cases.
   - Author `#[benchmarks]` covering worst-case storage reads/writes and generate `weights.rs` via `WeightInfo` trait (never ship hardcoded dummy weights to production).
4. **Enforce runtime upgrade policy & emit deployment registry:**
   - For any storage change, implement `OnRuntimeUpgrade` with `#[cfg(feature = "try-runtime")] pre_upgrade` and `post_upgrade` assertions, bump `spec_version`, and test against live state snapshots with `try-runtime`.
   - Export runtime metadata and write `deployments/<network>.json` with `specVersion`, `palletIndex`, `storageVersion`, `runtimeWasmHash`, and `gitCommit`.

### Path B: Brownfield

1. **Read-only audit:** Check `Cargo.toml` dependencies (flag outdated git refs), `no_std` compilation, unbounded collections, hardcoded weights, missing `EnsureOrigin` checks, and `StorageVersion` gaps.
2. **Report findings:** Flag any call-index or storage-layout changes that require a versioned `OnRuntimeUpgrade` migration.
3. **Incremental hardening:** Add unit tests and `no_std` checks first, introduce `WeightInfo` benchmarks and `Paused`/Origin RBAC guards, add `StorageVersion` + `try-runtime` checks, and emit `deployments/<network>.json`.

## Owned Files & Environment Contract

- **Owned files:** `Cargo.toml`, `pallet-<name>/Cargo.toml`, `pallet-<name>/src/{lib,mock,tests,benchmarking,weights,migrations}.rs`, `runtime/` (optional), `scripts/export-metadata.sh`, `deployments/<network>.json`.
- **Environment variables (`.env.example`, never commit `.env` or seed phrases):**
  - `POLKADOT_RPC_URL` (e.g., `ws://127.0.0.1:9944` or testnet/mainnet WS endpoint)
  - `POLKADOT_NETWORK` (`local` | `paseo` | `westend` | `polkadot`)
  - `SPEC_VERSION` (runtime spec version for upgrade tracking)

## Verification & Smoke Tests

```bash
# 1. Verify no_std WASM build and clippy hygiene
cargo check -p pallet-<name> --no-default-features --target wasm32-unknown-unknown
cargo clippy --workspace --all-targets -- -D warnings

# 2. Run unit tests and benchmark test suite
cargo test --workspace
cargo test -p pallet-<name> --features runtime-benchmarks

# 3. Verify try-runtime feature compiles (and run against live snapshot when available)
cargo check --workspace --features try-runtime
```

## Common Failure Modes & Rollback

- **`no_std` compilation failure in WASM runtime:** Guard `std`-only imports behind `#[cfg(feature = "std")]`, use `sp_std`/`alloc`, and propagate every crate's `std` feature in `Cargo.toml`.
- **Hardcoded or inaccurate extrinsic weights (DoS vector):** Always run `runtime-benchmarks` on reference hardware and wire generated `WeightInfo` into `#[pallet::weight(...)]`.
- **Broken storage decoding after runtime upgrade:** Never change a storage item's type in place without an `OnRuntimeUpgrade` migration and `StorageVersion` check verified via `try-runtime`.
- **Rollback:** Immediately invoke `set_paused(true)` via `PauserOrigin` (or `pallet-tx-pause` / `pallet-safe-mode`) to halt extrinsics; prepare and enact a corrective forkless runtime upgrade (with bumped `spec_version` and reverse migration if needed) through governance, and update `deployments/<network>.json`.
