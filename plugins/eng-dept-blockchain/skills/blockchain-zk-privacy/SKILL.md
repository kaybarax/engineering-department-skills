---
name: blockchain-zk-privacy
description: "Use when adding zero-knowledge proofs or private credentials (age, membership, KYC) with Noir or Circom: circuit, Solidity verifier, nullifiers, trusted setup, audit gate, metadata leaks."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Blockchain ZK & Privacy

## Purpose & When to Use

Prove a fact about private data without revealing it, on chain or off chain. Ships a working Noir credential circuit, a gate contract and tests with a real proof. ZK circuits fail silently: a missing constraint passes every happy-path test, so the audit gate below is mandatory.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the shipped circuit and audited library gadgets.

**Usually fits here:**

- **Client-side proving.** The witness never leaves the device. Server-side proving is not private.
- **Commitment and nullifier.** One definition, used everywhere, with a tag so a leaf can never be a nullifier:
  - `leaf = Poseidon(1, secret, claimValue, salt)`
  - `nullifier = Poseidon(2, secret, scopeHash, epoch)`
  - `scopeHash = keccak256(abi.encode(chainId, gate, action)) mod FIELD`
- **Adapter** for the verifier: the gate depends on `verify(bytes, bytes32[])`, which the generated contract implements.
- **Bind the recipient** as a public input, so a copied proof is useless to a front-runner.

**Usually wrong here:**

- Own hash or proof system (fails silently); a circuit where a signature or access check would do (KISS).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under Approval stops, and the audit gate.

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

Standalone `circuits/`, `contracts/`, `test/` (default) or `packages/zk/`. Greenfield copies [assets](assets); brownfield audits first.

## Handoff Contract

- **Consumes:** issuer tree roots and credential definition (`blockchain-compliance-identity`), chain profile, role addresses.
- **Produces:** circuit, verification key, generated `Verifier.sol`, `CHECKSUMS`, gate contract, `docs/zk-privacy-threat-model.md`. Optional verifier service on port 3028.
- **Next recommended skills:** `blockchain-account-abstraction` (sponsored submission), `threat-modeling`, `smart-contract-evm` (release gates).

## Prerequisites & Latest-Version Check

Checked 2026-11-29. `nargo` and `bb` must be a matching pair: install `nargo`, then run `bbup`, which reads the [pairing file](https://github.com/AztecProtocol/aztec-packages/blob/master/barretenberg/bbup/bb-versions.json) (it lists Noir 1.0.0 with bb 6.0.0). Commit both versions; `CHECKSUMS` records them. The assets were run with nargo 1.0.0-beta.25 and bb 5.3.0, so re-run everything on your pair. Noir's compiler accepts `--skip-underconstrained-check` and `--skip-brillig-constraints-check`; never use them.

Circom path: circom 2.2.3, snarkjs 0.7.6, circomspect 0.9.0. Optional research tools: Picus (R1CS, little recent activity) and zkFuzz (the name is one word; Circom). We know of no equivalent detector for Noir.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Noir/UltraHonk (default: universal setup, no ceremony per circuit) or Circom/Groth16 (cheaper verification, ceremony per circuit)?
2. On-chain, off-chain or both? Value protected?
3. Statement, issuer, revocation, epoch length, root lifetime?
4. May an action happen once ever, or once per epoch? (`epoch` is in the nullifier: this design gives once per epoch, per scope.)
5. Audit firm, and privacy/legal review for personal data?

## Approval stops

Get a yes before: any testnet deployment, running a ceremony step that others rely on, publishing artifacts. **Mainnet goes through the gates in `smart-contract-evm`; a person signs.** In addition, no production use before an **independent cryptographic audit of this circuit and gate**; a change to the circuit, compiler pair or verifier restarts it.

## Step-by-Step Procedure

### Greenfield Path

1. Write the statement in words: public inputs, private inputs, what each must satisfy, who could cheat and how.
2. Copy [credential_check](assets/circuits/credential_check). One negative test per constraint, using `should_fail_with`: a circuit test that only succeeds proves nothing. Depth 20 and `u64` claims are examples.
3. Build and check:
   ```bash
   bash <skill-dir>/scripts/build-circuit.sh circuits/credential_check contracts/generated            # tests, vk, Verifier.sol, CHECKSUMS
   bash <skill-dir>/scripts/build-circuit.sh circuits/credential_check contracts/generated --check    # reproducible?
   bash <skill-dir>/scripts/make-proof-fixture.sh circuits/credential_check contracts/generated/vk test/fixture
   ```
   Target `evm` is the zero-knowledge one. `evm-no-zk` leaks information about the witness.
4. Copy [CredentialVerifierGate.sol](assets/contracts/CredentialVerifierGate.sol) and its [test](assets/test/CredentialVerifierGate.t.sol). The test uses the real proof and verifier, because a mock hides a wrong input order. Public input order in the circuit, the fixture and `consume` is one contract; change all three together.
5. The gate rejects non-canonical field values (`nullifier + FIELD` is the same element), expired roots, stale epochs and reuse. Keep these when adapting.
6. The generated verifier links libraries: deploy and verify them too, and record all addresses.
7. Groth16 only: run the ceremony in [references/groth16-ceremony.md](references/groth16-ceremony.md) and follow the same gate tests.
8. Off-chain verifier (optional): native `bb verify` or `@aztec/bb.js`; single-use challenge with a TTL; nullifier insert with a unique constraint **before** granting anything; never log proofs with IP or user id.
9. Privacy threat model: gas payer, timing, amounts, small anonymity set, IP and RPC provider, public inputs that identify, `min_claim_value` chosen per user.

### Brownfield Path

1. Read-only discovery:
   ```bash
   find . -name '*.circom' -o -name 'Nargo.toml' -o -name '*.zkey' -o -name '*.ptau' -o -name 'Verifier*.sol' | grep -v node_modules
   grep -rnE '<--|unconstrained|assume|Num2Bits|LessThan|skip-underconstrained|no-zk' --include='*.circom' --include='*.nr' --include='*.sh' --include='*.json' . --exclude-dir=node_modules
   grep -rnE 'nullifier|usedNullifiers|verifyProof|publicSignals' --include='*.sol' --include='*.ts' . --exclude-dir={node_modules,lib}
   grep -rniE 'log.*(witness|secret|proof|nullifier)' --include='*.ts' --include='*.py' . --exclude-dir=node_modules
   ```
2. Circom: `circomspect circuits/`; every `<--` needs a matching constraint; every comparator input needs a bit-length check.
3. Compare the deployed verification key with a rebuild. Groth16: verify the zkey against the r1cs and ptau. If the setup transcript is missing, report it as unresolved, not as fine.
4. Fixes create a **new** verifier and gate. Old nullifiers do not carry over: close the old gate first, and if an action must stay once-only, the consumer records it.

## Release gates (extra to `smart-contract-evm`)

1. Reproducible build by a second person; same `CHECKSUMS`.
2. Negative test per constraint; tampered proof, input, recipient, epoch, root, chain and reuse rejected.
3. Independent cryptographic audit of circuit, setup and gate, for this commit; findings closed.
4. Groth16: ceremony transcript verified by someone outside the team.
5. Value cap and pause in place; monitoring for unexpected nullifier volume.

## Owned Files & Environment Contract

- **Owned:** `circuits/**`, `contracts/generated/**`, `contracts/CredentialVerifierGate.sol`, `test/CredentialVerifierGate.t.sol`, `test/fixture/`, `docs/zk-privacy-threat-model.md`. Git-ignore `target/`, `Prover.toml`.
- **Env (verifier service):** `ZK_VERIFICATION_KEY_PATH`, `ZK_CHALLENGE_TTL_SECONDS` (default 300), `EVM_RPC_URL`, `VERIFIER_GATE_ADDRESS`.

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/build-circuit.sh circuits/credential_check contracts/generated --check   # fails on stale or non-reproducible artifacts
(cd circuits/credential_check && nargo test)
forge build --sizes contracts && forge test
bash scripts/verify.sh
```

Prove the tests once: remove the `merkle_root` assertion; `inflated_claim_fails` must fail. Then remove the canonical check in the gate; the aliasing test must fail.

## Common Failure Modes & Rollback

- **Under-constrained value:** forged proofs, all tests green. Only adversarial tests and an audit find it.
- **Proof valid in `bb`, rejected on chain:** different pair, target, or input order.
- **Public input above the field:** reduce `keccak256` modulo FIELD on both sides.
- **User deanonymised:** gas paid from a known wallet. Use a relayer or paymaster.
- **Verifier over 24 KiB:** `optimizer_runs = 1` as in [foundry.toml](assets/foundry.toml), or the `--optimized` verifier after re-testing.
- **Rollback:** pause the gate and revoke roots (people sign), deploy the previous audited verifier with a new gate. Accepted proofs and leaked metadata cannot be undone. Source rollback touches only the owned paths.
