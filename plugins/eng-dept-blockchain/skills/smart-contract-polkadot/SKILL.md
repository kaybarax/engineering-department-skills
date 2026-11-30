---
name: smart-contract-polkadot
description: "Use when building, benchmarking or migrating a FRAME pallet or runtime with polkadot-sdk in Rust: origins, weights, storage migrations, try-runtime. Not for Solidity on Polkadot Hub."
license: Apache-2.0
metadata:
  department: smart-contracts-networks
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Smart Contract — Polkadot SDK Pallet

## Purpose & When to Use

Build and maintain FRAME pallets for a parachain or solo chain: deterministic weights, bounded storage, tested migrations, governance-controlled upgrades. Solidity on **Polkadot Hub** (pallet-revive) is EVM work: use `smart-contract-evm` with a profile for chain 420420419 (mainnet) or 420420417 (testnet), as listed in the Polkadot developer docs on 2026-11-29; verify with `chain-check.mjs`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first maintained FRAME pallets, and [assets/workspace](assets/workspace), a working example.

**Usually fits here:**

- **Minimal pallet, off-chain indexer** on events. Bounded storage only (`MaxEncodedLen`).
- **Origin-based roles** as `Config` types (dependency inversion); no account IDs in the pallet. Unpausing needs a stronger origin than pausing.
- **Checks, effects, external trait calls last.** Extrinsics are transactional; test that a late failure rolls back.
- **Pull payouts** out of the pallet with `Preservation::Preserve`.
- **Design by contract:** invariants in `try_state`, checked in tests and on live state.
- **Versioned migrations** with `VersionedMigration`.

**Usually wrong here:**

- Iterating an unbounded map in a hook: the block can exceed its weight.
- `Expendable` transfers out: they can reap the pallet account and burn other users' dust.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under Approval stops.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before any action that is destructive, costly, public, aimed at a shared or production system, moves money, weakens security, or cannot be undone, and at every stop this skill names. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` and `software-engineering-principles`, and look for existing code to reuse. About to write a third copy of the same logic: extract it and reuse it instead. The final reply of every task that changed something contains this line, with real names:
   `Why this path: <architecture or pattern> + <principle>, because <reason>; reuses <what>; assumes <what>`
   "No pattern needed, because ..." is valid. Order: correct and safe, then simplest (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Topology & Execution Mode

Standalone Cargo workspace (default) or inside a runtime repository. One layout everywhere: `pallets/<name>/`, crate `pallet-<name>`. Greenfield copies the workspace; brownfield keeps call and pallet indices.

## Handoff Contract

- **Consumes:** extrinsics, bounds, origins, target runtime, WebSocket RPC for read-only state.
- **Produces:** the pallet crate, generated `weights.rs`, runtime Wasm hash, metadata, `deployments/<network>.json` with `network`, `specName`, `specVersion`, `palletIndex`, `storageVersion`, `runtimeWasmHash`, `proposalHash`, `gitCommit`.
- **Next recommended skills:** `blockchain-ingestion-worker`, `github-actions-ci-cd`, `threat-modeling`.

## Prerequisites & Latest-Version Check

Checked 2026-11-29: polkadot-sdk stable2611 (crates 2611.0.0: frame-support and frame-system 50.0.0), Rust 1.97, try-runtime-cli 0.10.1, frame-omni-bencher 0.30.0. Take every `frame-*`, `sp-*`, `pallet-*` version from one release; mixing releases gives confusing trait errors.

- Wasm target is **`wasm32v1-none`** for Rust 1.84 or newer (wasm-builder docs); `wasm32-unknown-unknown` is for older toolchains.
- A bare no_std check needs `RUSTFLAGS='--cfg substrate_runtime'`; without it `sp-core` pulls std-only crates and the check fails.
- Use `core` and `alloc` in new code, not `sp_std`.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Pallet only, or runtime integration? Which chain and release?
2. Which origins are admin, pauser and operator (Root, OpenGov track, collective)?
3. Native or multiple assets? Who endows the pallet account with the existential deposit?
4. Who submits and enacts the upgrade?

## Approval stops

Get a yes before: any extrinsic on a shared testnet, adding or renumbering pallet or call indices, a storage migration, buying coretime. **Production chains: the agent prepares the runtime, hash and call data; people submit, vote and sign.** The agent never holds a seed or submits extrinsics to a production chain, including `authorize_upgrade` and sudo.

## Step-by-Step Procedure

### Greenfield Path

1. Copy the workspace, rename, `cargo generate-lockfile`, commit the lockfile.
2. Tests first: each wrong origin, paused, rollback of a failed transfer, overflow, existential-deposit edge, broken invariant detected by `try_state`.
3. Implement. `DecodeWithMemTracking` and `MaxEncodedLen` on stored and call types; `checked_*`; the workspace lints deny plain arithmetic and `unwrap`.
4. Benchmarks for each call with worst-case state. The shipped [weights.rs](assets/workspace/pallets/pull-payouts/src/weights.rs) holds **placeholders** with a marker; generate real ones on reference hardware:
   ```bash
   cargo build --profile production -p <runtime> --features runtime-benchmarks
   frame-omni-bencher v1 benchmark pallet --runtime target/production/wbuild/<runtime>/<runtime>.compact.compressed.wasm \
     --pallet "pallet_<name>" --extrinsic "*" --template frame-weight-template.hbs --output pallets/<name>/src/weights.rs
   cargo check -p pallet-<name> && ! grep -q WEIGHTS-NOT-BENCHMARKED pallets/<name>/src/weights.rs
   ```
   `--template` is needed for a pallet: the built-in template writes `struct WeightInfo<T>` for a runtime and no `trait WeightInfo`, so the pallet no longer compiles. Take the file from the same release tag as the crates (`substrate/.maintain/frame-weight-template.hbs` in polkadot-sdk; present in `polkadot-stable2611`) and commit it.
5. Install [50-pallets.sh](assets/workspace/scripts/verify.d/50-pallets.sh). `RELEASE=1` also fails on placeholder weights.
6. Release: [references/runtime-release.md](references/runtime-release.md).

### Brownfield Path

1. Read-only discovery:
   ```bash
   grep -nE 'polkadot-v0\.9|branch *=|polkadot-sdk|frame-support|sp-std' -r --include=Cargo.toml .
   cat rust-toolchain.toml; cargo tree -d -i frame-support | head
   grep -rnE 'Vec<|weight\(([0-9]|Weight::from_parts)|StorageVersion|on_initialize|\.iter\(\)|unwrap\(\)|sp_std|Expendable' pallets --include='*.rs'
   ```
2. Baseline: `cargo test --workspace --all-features`; keep counts. Export current metadata and storage versions.
3. Report. Call indices, pallet indices, storage prefixes and encodings are public interface.
4. Add tests, then one fix per change. A changed storage type always comes with a migration and its test.

### Migrations

Write it as in [migrations.rs](assets/workspace/pallets/pull-payouts/src/migrations.rs): storage alias for the old type, `VersionedMigration`, `pre_upgrade` and `post_upgrade` that compare counts and totals. Compiling is not evidence. Required: the unit test on old-format data (including a second run), **and** a run on a snapshot of live state. Large maps need a multi-block migration.

## Owned Files & Environment Contract

- **Owned:** `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `pallets/<name>/**`, `scripts/verify.d/50-pallets.sh`, `deployments/<network>.json`.
- **Env:** `POLKADOT_RPC_URL` (WebSocket, read-only use), `POLKADOT_NETWORK`. No seed phrase anywhere.

## Verification & Smoke Tests

```bash
bash scripts/verify.sh       # fmt, clippy, wasm32v1-none no_std build, try-runtime tests (migrations), benchmark tests
RELEASE=1 bash scripts/verify.d/50-pallets.sh
cargo build --release -p <runtime> --features try-runtime
try-runtime --runtime target/release/wbuild/<runtime>/<runtime>.wasm on-runtime-upgrade --blocktime 6000 --checks=all live --uri "$POLKADOT_RPC_URL"
```

`--blocktime` is mandatory in try-runtime-cli 0.10 (milliseconds; 6000 is only right for a 6-second chain, so read the target's block time). Without `--checks=all` it skips `try_state`.

Save a snapshot for repeatable runs: `try-runtime --runtime existing create-snapshot --uri "$POLKADOT_RPC_URL" -- state.snap`, then `on-runtime-upgrade --blocktime 6000 --checks=all snap -p state.snap`. Run `on-runtime-upgrade --help` for the weight and idempotency checks; do not disable one to pass.

## Common Failure Modes & Rollback

- **`can't find crate for std`:** missing `--cfg substrate_runtime`, or a crate whose `std` feature is not propagated.
- **Migration never runs:** on-chain `StorageVersion` differs from the expected one, or it is missing from the runtime's migrations tuple.
- **Overweight block:** migration too large for one block.
- **Claim fails with `NotExpendable`:** the pallet account was not endowed with the existential deposit.
- **Rollback:** pause through the pauser origin (people sign). A bad upgrade is corrected by another upgrade with a higher `spec_version` and, if storage changed, a forward migration; enacted state cannot be reverted. Source rollback touches only the owned paths.
