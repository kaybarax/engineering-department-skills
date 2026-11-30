---
name: blockchain-account-abstraction
description: "Use when adding smart accounts, gas sponsorship, session keys, passkey wallets or account recovery with ERC-4337 or EIP-7702: EntryPoint choice, paymaster policy, EIP-1271 login."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Account Abstraction & Smart Wallets

## Purpose & When to Use

Give users smart accounts (ERC-4337) or delegated EOAs (EIP-7702) with batching, sponsored gas, limited session keys and recovery. Contracts you write or deploy go through `smart-contract-evm` and its gates.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first an audited, deployed account and module set (ERC-7579).

**Usually fits here:**

- **Ports and adapters:** `BundlerPort`, `PaymasterSignerPort`, `AccountPort`, `BudgetLedger`. Vendors differ in SDKs, so they sit behind these; the app never imports one directly.
- **Specification, deny by default** for sponsorship: what cannot be decoded is refused.
- **Capability (least privilege)** for session keys: target, selector, value, count and time are enforced **on chain** by an audited validator module, never only in the backend.
- **Timelock with M-of-N recovery** the current owner can cancel.

**Usually wrong here:**

- Writing your own account (unaudited code holds user funds); session limits only in the backend (a leaked key bypasses them).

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

Standalone paymaster service plus client package (default), or `apps/paymaster` and `packages/wallet`. Greenfield starts on a testnet; brownfield starts with signature verification.

## Handoff Contract

- **Consumes:** chain profile, RPC, bundler URL, verified EntryPoint, user identity from the gateway JWT, `REDIS_URL` or `DATABASE_URL` for budgets.
- **Produces:** wallet client, `POST /api/v1/paymaster/sponsor`, EIP-1271/6492 verifier, budget metrics and alerts, `docs/aa-architecture.md`.
- **Next recommended skills:** `blockchain-stablecoin-payments`, `blockchain-ai-agent-wallets`, `prometheus-metrics-alerting`, `threat-modeling`.

## Prerequisites & Latest-Version Check

Checked 2026-11-29: viem 2.58.8, permissionless 0.5.2, EntryPoint releases 0.7, 0.8, 0.9.

| EntryPoint | Use |
|---|---|
| 0.9 | newest; ABI-compatible with 0.7/0.8, parallel paymaster signing. Some bundlers do not serve it yet |
| 0.8 | first with native EIP-7702 support. Default when 7702 is used |
| 0.7 | keep for existing accounts built on it |

Choose by asking both ends, not by this table: the bundler (`eth_supportedEntryPoints`) and the account implementation must support the same version. Addresses, source and code hashes: [entrypoints.json](assets/entrypoints.json). **Verify on chain before use**, per chain (hashes of 0.8 and 0.9 differ per chain):

```bash
node ../smart-contract-evm/scripts/chain-check.mjs --profile chain-profile.json --network <name> --rpc "$EVM_RPC_URL" \
  --address entrypoint=<address>:<codeSha256 for this chain>
curl -fsS "$BUNDLER_RPC_URL" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' | jq -e --arg a "<address>" '[.result[]|ascii_downcase]|index($a|ascii_downcase)!=null'
```

Apply the same rule to the account factory, implementation, validator modules and paymaster. If a chain is missing from the file, compare the address and hash with the release and audit report first.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. ERC-4337 accounts, EIP-7702 delegation, or both? Which account implementation and audit report?
2. Root signer: passkey, embedded wallet, hardware wallet?
3. Sponsored, ERC-20 or user-paid gas? Budgets per operation, user and day?
4. Recovery guardians, threshold, delay? Custody and regulatory review needed (legal)?

## Approval stops

Get a yes before: funding a paymaster or its stake, raising a budget, adding a sponsored call, adding a delegate or module, sending any operation on a shared testnet. **Mainnet deposits, stakes, withdrawals, module installs and owner changes are prepared by the agent and signed by a person.** The paymaster's runtime signer is a KMS key the agent cannot export; the agent does not call it for mainnet outside the running service.

## Step-by-Step Procedure

### Greenfield Path

1. Write `docs/aa-architecture.md`: model, EntryPoint and why, addresses with source and hash, trust in the bundler and paymaster.
2. **Policy:** copy [paymaster-policy.ts](assets/paymaster-policy.ts) and its [test](assets/paymaster-policy.test.ts) (it decodes ERC-7579 `execute`; another account ABI needs its own decoder and tests). Implement `BudgetLedger.reserve` as one SQL transaction or Lua script on the key the policy computes (`reservationKey`); store sender and nonce with it, settle to actual cost from the `UserOperationEvent` of that sender and nonce, release on expiry. Never accept a key or hash from the request. Quantities are non-negative; anything else is denied before the ledger is touched.
3. **Endpoint:** authenticate; look up the `sender` registered for the token's `sub` and pass both to the policy, which refuses others; read the body with `parseUserOp`; policy; simulate with the bundler; sign with short `validUntil`. Return `{paymaster, paymasterData, ...}`, or 403 with the contract's error body and the `PAYMASTER_*` code. Deny if the ledger or simulation is unavailable.
4. **Calls that hand out authority** (`approve`, `permit`, `setApprovalForAll`) need an `argsOk` check on the spender; without one the policy refuses them.
5. **EIP-7702:** sign only for an allowlisted, audited implementation; never `chainId` 0; show the user the implementation and what it can do. Initialization must be authenticated by the account's own key, or someone can front-run it. Re-delegation keeps old storage: use namespaced storage. Receiving code must not assume `tx.origin == msg.sender` or `code.length == 0` means a plain EOA.
6. **Session keys:** on-chain limits, expiry in hours, no module-install or owner functions, one-step revocation, key in platform secure storage. Test each limit by exceeding it.
7. **Recovery:** delay of at least 48 hours, cancel by the owner, alert on every step, guardians that do not share a failure. Test cancel, early execution and a guardian below threshold.
8. **Login:** verify with viem's `publicClient.verifyMessage` / `verifyTypedData` (EOA, EIP-1271, EIP-6492) with a nonce, domain and expiry. Never `ecrecover` alone. A contract signature can become invalid later, so re-verify for high-risk actions.

### Brownfield Path

1. Read-only discovery:
   ```bash
   grep -rnE 'ecrecover|verifyMessage|recoverAddress|recoverMessageAddress|tx\.origin|isContract|code\.length|eth_sendTransaction|entryPoint|0x5FF137D4|0x00000000717' . --include='*.ts' --include='*.tsx' --include='*.sol' --exclude-dir={node_modules,lib,out,dist}
   ```
2. Baseline tests and current sponsorship spend.
3. Add EIP-1271/6492 verification first (EOAs keep working; prove it with both kinds). Then offer smart accounts behind a flag. Moving EntryPoint version is a migration of accounts and budgets: old and new run side by side.

### Everyday use

New sponsored call: add the rule, add an allowed and a denied test, review, raise no budget in the same change. Watch daily spend, denial rate, deposit level and stuck operations.

## Owned Files & Environment Contract

- **Owned:** `src/wallet/**`, `src/paymaster/**`, `src/auth/verify-signature.ts`, `docs/aa-architecture.md`.
- **Port:** 3021. **Env:** `EVM_RPC_URL`, `BUNDLER_RPC_URL`, `BUNDLER_FALLBACK_RPC_URL`, `ENTRYPOINT_ADDRESS`, `PAYMASTER_ADDRESS`, `PAYMASTER_SIGNER_KMS_KEY_ID`, `PAYMASTER_ENABLED` (default `false`), `PAYMASTER_DAILY_BUDGET_WEI`, `PAYMASTER_MAX_USER_DAILY_WEI`, plus the `AUTH_*` and `REDIS_URL` names of the contract.

## Verification & Smoke Tests

```bash
node --test 'src/paymaster/*.test.ts'   # Node 22.18+ runs the shipped .ts test; or the project's runner
bash scripts/verify.sh
node src/paymaster/make-requests.ts "$TEST_ACCOUNT" "$ALLOWED_TOKEN" "$ALLOWED_SPENDER" fixtures   # copied from assets/; values from the policy under test
ACCESS_TOKEN_FILE=./.test-token bash <skill-dir>/scripts/smoke-paymaster.sh http://127.0.0.1:3021 fixtures/allowed.json fixtures/denied.json
```

[smoke-paymaster.sh](scripts/smoke-paymaster.sh) passes only if the allowed request gets 200 with data, the disallowed one gets 403 with a `PAYMASTER_*` code, a negative quantity and a client-chosen key are refused, and an unauthenticated one gets 401. Also run one operation end to end on a testnet, and the same calls on a fork with the real EntryPoint.

## Common Failure Modes & Rollback

- **Paymaster drained:** caps checked by read-then-write, or cost taken from an estimate. Use the maximum cost and an atomic reserve.
- **`AA33`/`AA34` after signing:** validity window or signed fields differ from what the bundler sent.
- **Operation stuck:** same nonce with both fees raised by the bundler's minimum; fallback bundler must support the same EntryPoint.
- **Login broke after 7702:** code assumed EOAs have no code.
- **Rollback:** set `PAYMASTER_ENABLED=false` (users pay gas), revoke session keys (users sign), withdraw the deposit (a person signs). Signed, unexpired sponsorships stay usable until `validUntil`. Source rollback touches only the owned paths.
