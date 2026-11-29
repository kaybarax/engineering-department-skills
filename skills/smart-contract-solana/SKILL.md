---
name: smart-contract-solana
description: >-
  Bootstrap or harden a Solana Rust/Anchor program workspace with PDA/account validation,
  CEI/Pull-Vault/RBAC/Pausable security patterns, local validator tests, deterministic Program ID
  management, upgrade authority policy, and IDL/deployment registry handoff.
---

# Smart Contract — Solana (Rust / Anchor)

## Purpose & When to Use

Use this skill to scaffold, test, audit, and deploy **Solana programs** using **Rust + Anchor** across `localnet`, `devnet`, and `mainnet-beta`. Use it whenever building on-chain Solana state machines, vaults, or registries that require deterministic Program ID management, strict account validation, and governed upgrade authority.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying programs or scripts, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Minimal On-Chain Core (Stateless Program + PDA Accounts) + Off-Chain Indexer** — keep program accounts rent-exempt, fixed-size (`InitSpace`), and deterministically addressed via PDAs; emit Anchor `#[event]` logs for off-chain indexers.
- **Mandatory Security & Design Patterns:**
  - **Checks-Effects-Interactions (CEI):** Validate all signers, PDA seeds/bumps, account ownership, and invariants first; mutate account state second; execute Cross-Program Invocations (CPIs) last. Never trust unvalidated remaining accounts.
  - **Pull over Push Payments (Escrow/Vault PDA):** Hold lamports/SPL tokens in a program-owned Vault PDA and let recipients call a `withdraw` instruction (signing with PDA seeds) rather than pushing transfers to arbitrary account lists.
  - **Access Control (RBAC via Config PDA + Multisig):** Store explicit `admin` and `pauser` pubkeys in a singleton `Config` PDA; enforce `has_one` / constraint checks on every privileged instruction and transfer mainnet admin + program upgrade authority to a multisig (e.g., Squads).
  - **Emergency Stop (Pausable):** Include a `paused: bool` flag in the `Config` PDA checked via Anchor `constraint = !config.paused @ ErrorCode::ProgramPaused` on all mutating user instructions, while keeping emergency admin/withdrawal escape hatches explicit.
  - **Upgrade Authority Policy:** Treat upgradeability as a governed lifecycle—`devnet` may use a team deployer key, `mainnet-beta` MUST transfer upgrade authority to a hardware/Squads multisig (`solana program set-upgrade-authority`) or freeze it permanently (`--final`) once audited.

## Topology & Execution Mode

- **Standalone (Default):** Self-contained Anchor workspace (`Anchor.toml`, `Cargo.toml`, `programs/<program_name>/`, `tests/`, `scripts/`, `deployments/`, `package.json`, `.env.example`).
- **Monorepo (Optional):** Lives under `apps/smart-contracts/solana/` or `packages/programs-solana/`, exporting generated `target/idl/*.json`, `target/types/*.ts`, and `deployments/<cluster>.json` without hardcoding org package names.
- **Greenfield Mode:** Scaffolds Anchor workspace, `Config` PDA (RBAC + Pausable), domain PDAs with `InitSpace`, custom `#[error_code]`, Anchor events, TypeScript/Mocha integration tests against `solana-test-validator`, Program ID sync scripts, and deployment registry output.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect `Anchor.toml`, `Cargo.toml`, `declare_id!`, missing `Signer`/`has_one`/`seeds` constraints, unchecked arithmetic, committed keypairs, and upgrade authority). Report security gaps before editing; add tests and constraint checks non-destructively.

## Handoff Contract

- **Consumes:**
  - Domain instruction set, PDA seed schema, SPL token/vault rules, and multisig authority pubkeys.
  - Cluster RPC URLs (`SOLANA_RPC_URL`) and external keypair path (`ANCHOR_WALLET`, never committed).
- **Produces:**
  - Compiled BPF binary (`target/deploy/<program>.so`), Anchor IDL (`target/idl/<program>.json`), and generated TypeScript types (`target/types/<program>.ts`).
  - Canonical **Deployment Registry** (`deployments/<cluster>.json`) containing `{ cluster, programName, programId, idlPath, typesPath, upgradeAuthority, deploySignature, slot, verified, gitCommit, deployedAt }`.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `ci-cd-github-actions`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Before scaffolding or upgrading, **verify the latest stable versions on the web**:
- Rust toolchain (`rustup`, stable `rustc`), Solana/Agave CLI (`agave-install` / `solana --version`), and Anchor CLI (`avm` / `anchor --version`).
- Anchor crates (`anchor-lang`, `anchor-spl`) and JS/TS test client (`@coral-xyz/anchor`, `@solana/web3.js` or `@solana/kit`).
- Verify `solana-verify` CLI availability for verifiable on-chain builds (OtterSec/Anchor verifiable builds).

## Inputs to Confirm

1. **Program name(s) & cluster targets:** Localnet, Devnet, and/or Mainnet-Beta?
2. **Token handling:** Native SOL lamports, SPL Token, or Token-2022?
3. **Program ID & keypair custody:** Generate fresh program keypair locally (stored outside git) or reuse an existing deployed Program ID?
4. **Upgrade authority policy:** Transfer mainnet upgrade authority to a Squads multisig or make immutable (`--final`) after audit?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Initialize Anchor workspace & Program ID hygiene:**
   - Scaffold with `anchor init <workspace>` (or workspace `Cargo.toml` + `Anchor.toml`).
   - Run `anchor keys sync` to align `declare_id!(...)` in `lib.rs` with `[programs.<cluster>]` in `Anchor.toml`.
   - Ensure `target/deploy/*-keypair.json` and `*.json` wallet files are `.gitignore`d; document keypair vaulting in `deployments/README.md`.
2. **Design accounts & security constraints (`programs/<name>/src/`):**
   - Modularize into `state/`, `instructions/`, `errors.rs`, and `events.rs`.
   - Create an `initialize_config` instruction creating the singleton `Config` PDA (`admin`, `pauser`, `paused`, `bump`).
   - Derive `InitSpace` on all account structs (never guess byte offsets); use `checked_add`/`checked_sub` for all arithmetic; validate PDA `seeds`, `bump`, `has_one`, and account `owner` explicitly.
   - Implement pull-based vault withdrawals and emit `#[event]` on every state change.
3. **Write local validator tests (`tests/`):**
   - Test instruction happy paths, unauthorized signer/admin reverts, paused-state reverts, PDA seed spoofing attempts, duplicate init attempts, and pull-withdrawal flows against `solana-test-validator`.
4. **Deploy, enforce upgrade authority & emit deployment registry:**
   - Build reproducible artifacts (`anchor build --verifiable` for devnet/mainnet).
   - Deploy (`anchor deploy --provider.cluster <cluster>`), then verify/transfer upgrade authority (`solana program show <PROGRAM_ID>` and `solana program set-upgrade-authority <PROGRAM_ID> --new-upgrade-authority <MULTISIG>`).
   - Run `scripts/export-deployment.ts` to write `deployments/<cluster>.json` with `programId`, `idlPath`, `upgradeAuthority`, `slot`, and `gitCommit`.

### Path B: Brownfield

1. **Read-only audit:** Inspect `Anchor.toml`, `declare_id!`, account structs, arithmetic (`+`/`-` vs. `checked_*`), CPI call order (CEI), missing `paused`/`admin` checks, and git history for leaked keypairs.
2. **Report findings:** Surface account-validation or authority risks and confirm whether state layout changes require a new PDA version/migration.
3. **Incremental hardening:** Add missing negative security tests first, add `checked_*` arithmetic and RBAC/Pausable constraints, sync Program IDs, and emit `deployments/<cluster>.json`.

## Owned Files & Environment Contract

- **Owned files:** `Anchor.toml`, `Cargo.toml`, `package.json`, `tsconfig.json`, `.env.example`, `programs/<name>/src/**`, `tests/**`, `scripts/export-deployment.ts`, `deployments/<cluster>.json`.
- **Environment variables (`.env.example`, never commit `.env` or keypairs):**
  - `ANCHOR_PROVIDER_URL` (e.g., `http://127.0.0.1:8899` or Devnet/Mainnet RPC)
  - `ANCHOR_WALLET` (local path to deployer keypair, e.g., `~/.config/solana/id.json`)
  - `SOLANA_CLUSTER` (`localnet` | `devnet` | `mainnet-beta`)
  - `UPGRADE_AUTHORITY_PUBKEY` (multisig address for non-local deploys)

## Verification & Smoke Tests

```bash
# 1. Lint Rust and verify deterministic Program IDs
cargo clippy --all-targets -- -D warnings
anchor keys list

# 2. Build BPF binary and run full localnet validator test suite
anchor build
anchor test

# 3. Verify deployment registry & IDL artifacts exist
ls -la target/idl/*.json target/types/*.ts deployments/localnet.json
```

## Common Failure Modes & Rollback

- **`DeclaredProgramIdMismatch` error:** Run `anchor keys sync` and rebuild so `declare_id!()` matches `target/deploy/<program>-keypair.json` and `Anchor.toml`.
- **Account size / rent-exemption errors (`AccountDidNotDeserialize` / `InsufficientFundsForRent`):** Use `#[derive(InitSpace)]` and `space = 8 + MyAccount::INIT_SPACE` (accounting for the 8-byte Anchor discriminator).
- **Transaction dropped / blockhash expired on devnet/mainnet:** Use a dedicated RPC provider with priority fees (`ComputeBudgetProgram.setComputeUnitPrice`) and `confirmed`/`finalized` commitment.
- **Rollback:** Trigger `pause()` via `pauser` authority immediately. If upgrade authority is retained by multisig, propose and execute a verified rollback deployment of the previous `.so` artifact; if frozen (`--final`), deploy a new Program ID, update `deployments/<cluster>.json`, and coordinate client/indexer cutover.
