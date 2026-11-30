---
name: blockchain-stablecoin-payments
description: "Use when accepting or refunding USDC, EURC or other stablecoin payments: crypto checkout, matching a transfer to an order, confirmations, late or wrong amounts, reconciliation."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm blockchain-compliance-identity idempotency-durable-operations
  last-verified: "2026-11-29"
---

# Blockchain Stablecoin Payments

## Purpose & When to Use

Build or repair a service that matches finalized stablecoin transfers to orders, records them in a double-entry ledger and prepares refunds. Covers EVM tokens in depth; Solana only to the extent stated in step 3.

**Not covered, stop and bring in a specialist:** custody or key-ceremony design, writing a checkout contract (use `smart-contract-evm` and an external audit), payouts to third parties, fiat conversion, card payments (`billing-payments-service`), and whether the business needs a licence. Holding or transferring stablecoins for others can be a regulated activity; that is a lawyer's decision, not this skill's.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the project's order, ledger and outbox code (`idempotency-durable-operations`).

**Usually fits here:**

- **Ports and adapters:** payment rules are pure code; node, indexer, screening provider and treasury wallet are replaceable adapters.
- **State machine, idempotent consumer, transactional outbox:** at-least-once delivery with consumers that deduplicate.
- **Double-entry ledger** in integer base units.
- **Separation of duties** for refunds: request, approve, sign.

**Usually wrong here:**

- Promising exactly-once delivery (it does not exist across these systems); floating-point amounts; optimistic credit before finality (a reorg gives goods away).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: refunds, mainnet, any transfer of value; sign-off stays required.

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

Standalone service by default (port 3020, API under `/api/v1`); a module in an existing API or monorepo when one exists. Greenfield copies the assets. Brownfield audits first and adds the guards behind the current checkout.

## Handoff Contract

- **Consumes:** SQL database; finalized transfer logs from `blockchain-ingestion-worker` or an own node; compliance decisions from `blockchain-compliance-identity`; a sign-off record for activity `stablecoin-payments`; treasury addresses supplied by a person.
- **Produces:** intent, refund and ledger tables; `POST /api/v1/payments/intents`, `GET /api/v1/payments/intents/:id`, `POST .../:id/cancel`, `POST .../:id/refunds`, `POST .../:id/refunds/:key/decision`, `POST .../:id/refunds/:key/submission`; `PaymentSettled` outbox events; a verified contract registry.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `blockchain-compliance-identity`, `database-migration-safety`, `prometheus-metrics-alerting`, `error-monitoring`.

## Prerequisites & Latest-Version Check

Node 22 or later. Confirm current `viem` (or the project's existing SDK) with `npm view viem version` and pin it. Token addresses come only from the issuer's own documentation; [contracts.example.json](assets/contracts.example.json) shows Circle's Base entries as published on the recorded date. Re-read the source and re-run the check; do not trust the copy.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. **Sign-off (required):** record for `stablecoin-payments` covering every jurisdiction served. Without it, work on testnet only.
2. Chains and tokens, with the issuer's documentation page for each.
3. Attribution method (step 3), intent lifetime, underpayment and overpayment rules, finality rule per chain.
4. Who may request, approve and sign refunds (three roles; requester and approver must differ).
5. Screening rule for incoming funds and what happens to a flagged payment. Flagged money may have to be held rather than returned: ask compliance.

## Step-by-Step Procedure

### Greenfield Path

1. **Gate.** Run the sign-off check in Verification. Failure means testnet only.
2. **Registry.** Copy the example to `config/contracts.json`, fill it from issuer documentation, set `RPC_URL_<chainId>`, run `verify-addresses.mjs` of `smart-contract-evm`. Code hashes of token and implementation are required; compare them with the issuer's release before pinning. A person opens each source page and compares the address. Native and bridged tokens (USDC, USDC.e) are different assets.
3. **Choose attribution.** An ERC-20 `transfer` has no memo, so amount or sender cannot identify an order.

   | Method | Use when | Watch for |
   |---|---|---|
   | One deposit address per intent | payers use any wallet or exchange | address keys or CREATE2 factory are custody design (specialist); sweeping costs gas; never reuse an address |
   | Checkout contract emitting the order id | payers use a connected wallet | contract needs an audit; match its event and the token `Transfer` in the same receipt |
   | EIP-3009, nonce bound to the intent | token supports it (EIP-3009 is still Draft; check the token) | match `AuthorizationUsed(authorizer, nonce)` with `Transfer`; from a contract use `receiveWithAuthorization` to prevent front-running |
   | Solana Pay `reference` key | Solana | also verify mint, recipient token account, amount and finalized status |

4. **Domain.** Copy [payment-intent.mjs](assets/payment-intent.mjs) and [its tests](assets/payment-intent.test.mjs); review [payments.sql](assets/payments.sql) as a migration. Lock the intent row, apply, write the outbox row and journal lines in one transaction. Derive amounts from the order on the server, never from the browser.
5. **Verifier.** Read receipts from your own node or indexer. Identity is `(chainId, txHash, logIndex)`; a transaction can hold several transfers. Credit on the chain's finalized block for anything irreversible; a lower rule is the user's documented risk decision. Reject reverted receipts. Run a second RPC provider and stop crediting when they disagree.
6. **Expiry.** Expire against the newest *finalized block time processed*, not the wall clock, or a lagging indexer turns on-time payments into late ones.
7. **Callers.**

   | Endpoint | Caller | Rule |
   |---|---|---|
   | `POST intents` | merchant backend, scope `payments:write` | merchant is the `tenant_id` claim |
   | `GET intents/:id` | same tenant, scope `payments:read` | |
   | `POST :id/cancel` | same tenant, scope `payments:write` | refused once funds are seen |
   | `POST :id/refunds` | person, role `refund-requester` | `requestedBy` = `sub` |
   | `POST :id/refunds/:key/decision` | person with MFA, role `refund-approver` | `by` = `sub`, not the requester; body is `{"decision":"approve"}` or `{"decision":"reject"}` only |
   | `POST :id/refunds/:key/submission` | treasury adapter, role `treasury-signer` | status and cap are checked again; then transaction hash |

   Tokens are verified as `engineering-contract` requires (`iss`, `aud`, `exp`, fixed algorithms, JWKS). **The acting person is the `sub` of the verified token.** A body that carries `by`, `requestedBy`, `approvedBy`, `operator`, `owner`, `roles` or a tenant is refused with 400, never ignored. Wrong role 403; another tenant's record 404; no or bad token 401.
8. **Refunds.** Refused (409 `PAYMENT_OPEN`) while the payment is open, because the same money could still settle the order: an underpaid order is refunded after it expires. Settlement counts funds net of refunds. Payer confirms the refund address (the sender may be an exchange). Screen the destination. The service writes an unsigned transaction to a queue; a person signs it in the treasury multisig. Approval and submission re-check status and cap, so a payment that was reversed in between is not refunded. `FAILED` only when the transaction can no longer be mined, otherwise a retry pays twice.
9. **Reconcile** at one finalized block per chain. Any drift alerts and stops automatic settlement.
10. **Testnet rehearsal**, then **stop: mainnet approval.** Show registry output, sign-off output, test output, a small-value plan and the kill switch. A person enables mainnet.

### Brownfield Path

1. Baseline tests, then find the risky code:
   ```bash
   rg -n "parseFloat|Number\(.*(amount|value)|toFixed" --glob '!**/*.test.*'
   rg -n "txHash|transactionHash|getTransactionReceipt|confirmations|Transfer\(" --glob '!node_modules'
   rg -n "PRIVATE_KEY|privateKeyToAccount|mnemonic" --glob '!node_modules'
   ```
2. Report: float money, client-claimed hashes, missing `logIndex` in uniqueness, shared deposit addresses, missing finality, keys in app code (treat as exposed; recommend rotation).
3. Add the unique constraints and journal first, run the new matcher in shadow mode against history, show every disagreement, then switch with approval.

### Day-to-day changes

New token or chain: new sign-off scope, registry entry, finality rule and testnet run. State change: edit the transition table and add a failing test first. Treat any registry diff as a security review.

## Owned Files & Environment Contract

`config/contracts.json`, `src/payments/**`, the payments migration, `scripts/verify.d/60-stablecoin-payments.sh`. Env block in `.env.example`: `PORT=3020`, `DATABASE_URL`, `RPC_URL_<chainId>`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `PAYMENT_INTENT_TTL_SECONDS`, `PAYMENTS_ACCEPTING_NEW` (default `false`). No private key variable exists in this service.

## Verification & Smoke Tests

```bash
set -euo pipefail   # run as a bash script: any failing line is a failure
node --test src/payments/payment-intent.test.mjs
RPC_URL_84532="$RPC_URL_84532" node <skills-dir>/smart-contract-evm/scripts/verify-addresses.mjs config/contracts.json
node <skills-dir>/blockchain-compliance-identity/scripts/check-signoff.mjs compliance/signoffs.json --activity stablecoin-payments --jurisdictions "$JURISDICTIONS"
# throwaway local database only
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f <skill-dir>/assets/payments.sql
# header files: one line `Authorization: Bearer <token from the test issuer>`; git-ignored, local or test only
M="-H @.tokens/merchant.hdr"; O="-H @.tokens/other-tenant.hdr"; R="-H @.tokens/refund-requester.hdr"; J='Content-Type: application/json'
U=http://127.0.0.1:3020/api/v1/payments/intents; code() { curl -s -o /dev/null -w '%{http_code}' -H "$J" "$@"; }
B='{"orderId":"test-order","chainId":84532,"asset":"USDC"}'
test "$(code -X POST $U -H 'Idempotency-Key: k0' -d "$B")" = 401                       # no token
a=$(curl -sf -X POST $U $M -H 'Idempotency-Key: k1' -H "$J" -d "$B" | jq -er .id)
b=$(curl -sf -X POST $U $M -H 'Idempotency-Key: k1' -H "$J" -d "$B" | jq -er .id); test "$a" = "$b"
test "$(code -X POST $U $M -H 'Idempotency-Key: k1' -d "${B/test-order/other}")" = 409   # same key, other body
for path in cancel refunds refunds/r1/decision refunds/r1/submission; do test "$(code -X POST "$U/$a/$path" -d '{}')" = 401; done
test "$(code -X POST "$U/$a/cancel" $O -d '{}')" = 404                                  # another tenant
test "$(code -X POST "$U/$a/refunds/r1/decision" $R -d '{"decision":"approve"}')" = 403   # requester is not an approver
test "$(code -X POST "$U/$a/refunds/r1/decision" -H @.tokens/refund-approver.hdr -d '{"decision":"approve","by":"someone-else"}')" = 400
test "$(code -X POST "$U/$a/cancel" $M -d '{}')" = 200
```

Also settle a real testnet transfer end to end and record its hash.

## Common Failure Modes & Rollback

- **Reorg after crediting:** `REVERSAL_REVIEW`, compensating journal entry, a person decides. Never delete journal lines.
- **Wrong token sent to a deposit address:** not credited; recovery needs the key holder.
- **Token paused or address blocklisted by the issuer:** stop new intents for that token; tell finance.
- **Rollback:** set `PAYMENTS_ACCEPTING_NEW=false`, let in-flight intents finish, redeploy the previous version. Keep the watcher and tables running: money may still arrive at issued addresses. Owned files can be reverted; on-chain transfers cannot.
