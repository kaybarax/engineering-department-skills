---
name: smart-contract-solana
description: "Use when building, testing, auditing, deploying or upgrading a Solana program in Rust with Anchor: PDA and account checks, LiteSVM tests, verifiable builds, Squads upgrade authority."
license: Apache-2.0
metadata:
  department: smart-contracts-networks
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Smart Contract — Solana (Anchor)

## Purpose & When to Use

Build and release Solana programs on localnet, devnet and mainnet-beta, with account validation, tests that run the compiled program, and a multisig-held upgrade authority.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first SPL programs, and the reference program in [assets/workspace](assets/workspace), which shows all of these.

**Usually fits here:**

- **Minimal on-chain state in PDAs, off-chain indexer** on events.
- **Checks, effects, then CPIs.** Every account has an owner, seeds, signer or `has_one` check. `UncheckedAccount` needs a written reason.
- **Pull payments:** one payout PDA per recipient; the recipient signs.
- **Separate roles** (admin, pauser, operator) in a config PDA, two-step admin transfer, deployer holds none.
- **Guarded initialization:** only by the upgrade authority; otherwise anyone can front-run it and become admin.
- **Pausable:** stops new credits, not withdrawals. **Upgrade authority:** multisig on mainnet, or immutable after audit.

**Usually wrong here:**

- EVM habits such as one contract holding all balances in a map (accounts are the storage and the lock); single-key upgrade authority on mainnet (one theft replaces the program).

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

Standalone Anchor workspace (default) or `packages/programs-solana/`. Greenfield copies the workspace; brownfield keeps the Anchor version and account layouts.

## Handoff Contract

- **Consumes:** instruction set, PDA seeds, roles, RPC URLs, **public keys** of multisig and roles.
- **Produces:** `target/deploy/*.so`, `target/idl/*.json`, types, `deployments/<cluster>.json` written by [program-registry.mjs](scripts/program-registry.mjs).
- **Next recommended skills:** `blockchain-ingestion-worker`, `github-actions-ci-cd`, `threat-modeling`.

## Prerequisites & Latest-Version Check

Checked 2026-11-29: Anchor 1.2.2 (2.0 is a release candidate), Rust 1.89, litesvm 0.15, solana-verify 0.5.2. `avm` picks the matching Solana CLI and platform-tools. Pin with `avm` and `Anchor.toml [toolchain]`. Keep the shipped `Cargo.lock`: a fresh resolve pulls crates that need a newer Rust. Check the release notes before changing.

Changed in Anchor 1.x: the TypeScript client is `@anchor-lang/core`; `anchor test` starts Surfpool (`--validator legacy` for solana-test-validator); the IDL lives in the Program Metadata program; duplicate mutable accounts are refused; `CpiContext::new` takes the program id; one `#[error_code]` per program. Pin `anchor-lang` exactly and check in `Cargo.lock` that all `anchor-*` macro crates have the same version. Since 1.2 `anchor build` defaults to SBPF v3 and platform-tools v1.57; an old LiteSVM refuses to load that binary (`InvalidAccountData`), and `cargo build-sbf` or `solana-verify build` must be told the same `--arch`. Confirm the target cluster accepts that version on devnet. `NO_DNA=1` turns off Anchor's prompts for agents and CI.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Program names and clusters? SOL, SPL Token or Token-2022 (which extensions)?
2. Fresh program key, or an existing program ID? Who keeps the program keypair?
3. Squads multisig address and threshold, or immutable after audit?
4. Who signs mainnet, and which audit firm?

## Approval stops

Get a yes, with command, cluster and cost, before: any devnet deploy or airdrop-funded write, closing accounts or buffers, changing any authority, uploading an IDL or verification record. **Mainnet-beta: the agent prepares, people sign in the multisig.** The agent never reads, creates, asks for or uses a mainnet keypair, and never runs `anchor deploy`, `anchor upgrade`, `solana program deploy`, `write-buffer`, `set-upgrade-authority` or `--final` against mainnet-beta. No mainnet wallet appears in `Anchor.toml`, `ANCHOR_WALLET` or CI. `--final` is irreversible.

Addresses (multisig, mints, oracles, other programs): copy from the owner's current documentation, record the URL, then check on chain that the account exists, is owned by the expected program and, for programs, record its hash with the registry script. Never from memory.

## Step-by-Step Procedure

### Greenfield Path

1. Copy `assets/workspace`, rename, `anchor keys sync` (replaces the placeholder ID; the keypair in `target/deploy` is git-ignored and backed up by a person). Commit `Cargo.lock`.
2. Tests first, in [tests/vault.rs](assets/workspace/programs/pull-vault/tests/vault.rs) style: LiteSVM loads the compiled `.so`, and each negative test asserts the **specific** error code. Cover wrong signer, another user's PDA, second initialize, front-run initialize, paused, zero, overflow, rent kept.
3. Implement. `InitSpace` for sizes, `checked_*`, `overflow-checks = true`, events on every change. Token accounts: check mint, owner and token program; decide on Token-2022 transfer fees and hooks explicitly.
4. Install [50-programs.sh](assets/workspace/scripts/verify.d/50-programs.sh).
5. Devnet (after approval, throwaway key typed by the user): deploy, transfer the upgrade authority to a devnet multisig, run one upgrade **through the multisig**, pause, withdraw. Then `program-registry.mjs record`.
6. Mainnet release: [references/mainnet-release.md](references/mainnet-release.md).

### Brownfield Path

1. Read-only discovery:
   ```bash
   anchor --version; grep -nE 'anchor_version|solana_version|cluster|wallet' Anchor.toml; grep -rn 'declare_id!' programs
   grep -rnE 'UncheckedAccount|AccountInfo<|init_if_needed|remaining_accounts|invoke(_signed)?\(|unwrap\(\)' programs --include='*.rs'
   git ls-files | grep -E '(-keypair|id)\.json$'
   node <skill-dir>/scripts/program-registry.mjs verify --registry deployments/<cluster>.json --rpc "$SOLANA_RPC_URL"   # if a registry exists
   ```
2. Baseline: `anchor build && cargo test` (and the TypeScript suite if present); keep counts. Compare the build hash with the deployed program.
3. Report. Account layouts, seeds and discriminators of a live program are fixed: changing one needs a migration instruction and a test that loads an account in the old layout.
4. Add negative tests, then one constraint per change. A 0.x to 1.x move is a separate migration: its own change, only when the request needs it, with the reason stated.

### Everyday use

`bash scripts/verify.sh` before each pull request. Re-run the registry check on a schedule; it reports an unexpected upgrade or authority change.

## Owned Files & Environment Contract

- **Owned:** `Anchor.toml`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `programs/`, `scripts/verify.d/50-programs.sh`, `deployments/<cluster>.json`. Git-ignore `target/`, `*-keypair.json`, `.anchor/`.
- **Env:** `SOLANA_RPC_URL`, `SOLANA_CLUSTER` (`localnet`, `devnet`, `mainnet-beta`), `UPGRADE_AUTHORITY_PUBKEY`, `ANCHOR_WALLET` (localnet and devnet only).

## Verification & Smoke Tests

```bash
bash scripts/verify.sh                 # no tracked keypair, fmt, clippy -D warnings, anchor build, tests (zero fails)
node <skill-dir>/scripts/program-registry.mjs record --cluster devnet --rpc "$SOLANA_RPC_URL" --program <id> \
  --so target/deploy/<name>.so --signature <tx> --authority <multisig vault> --commit "$(git rev-parse HEAD)" --out deployments/devnet.json
node <skill-dir>/scripts/program-registry.mjs verify --registry deployments/devnet.json --rpc "$SOLANA_RPC_URL" --so target/deploy/<name>.so
```

The registry script checks the cluster by genesis hash, finality, executable hash and upgrade authority. Prove the tests once: delete a `has_one` line and rebuild; a test must fail.

## Common Failure Modes & Rollback

- **DeclaredProgramIdMismatch:** `anchor keys sync`, rebuild. Never `--ignore-keys` in a release.
- **Tests pass against an old binary:** they load `target/deploy`; build first, as the gate does.
- **Upgrade needs more space:** `solana program extend` first (costs rent; approval).
- **Blockhash expired:** priority fee from the RPC's recent fees, dedicated RPC, finalized commitment.
- **Verified hash differs:** the release was not built by `solana-verify build` from that commit.
- **Rollback:** a person pauses; the multisig executes a proposal with the previously verified buffer, if the program is still upgradeable and layouts allow it. A finalized program cannot change: new program ID and client cutover. Lost lamports cannot be recovered.
