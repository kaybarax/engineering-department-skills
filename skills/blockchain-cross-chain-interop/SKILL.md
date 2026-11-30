---
name: blockchain-cross-chain-interop
description: "Use when moving tokens or messages between chains or tracking a bridge transfer: route allowlists and caps, CCTP, finality states, stuck transfers, message replay protection."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Blockchain Cross-Chain Interoperability

## Purpose & When to Use

Build the **off-chain** service that limits, prepares and tracks transfers over an existing bridge. CCTP V2 is the worked example; other providers need their own documentation read first.

**Out of scope, stop for a specialist and an external audit:** building a bridge, relayer, verifier or light client; writing or configuring an on-chain message receiver (trusted peers, verifier sets, security modules); choosing to use a faster-than-final mode for material value. A message receiver with a wrong trusted-sender setting loses everything it controls, and nothing in this skill tests that.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the provider's published SDK, contracts and status API.

**Usually fits here:**

- **Ports and adapters:** one `BridgePort` per provider, so a provider can be replaced without touching policy or state.
- **Process manager:** a persisted state machine per operation; every step needs evidence.
- **Circuit breaker and policy gate:** deny by default; only a person closes the breaker.
- **Idempotency key** per operation: a retry never burns or mints twice.

**Usually wrong here:**

- Own bridge, relayer or message receiver (out of scope, and it can lose everything); a distributed transaction view of two chains (they finalise separately; model the in-between states).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: every value-moving transaction, mainnet, closing a breaker.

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

Standalone service (port 3022, `/api/v1`) with a tracker worker, or a module in an existing repo. Greenfield starts on testnets. Brownfield adds tracking first, limits second.

## Handoff Contract

- **Consumes:** RPC endpoints for both chains, provider documentation, verified contract registry, risk limits set by a person, a sign-off record when third-party funds are moved.
- **Produces:** allowlist, operation records, unsigned transactions, status API (`POST /api/v1/interop/quotes`, `POST /api/v1/interop/operations`, `GET /api/v1/interop/operations/:id`, `POST /api/v1/interop/operations/:id/resolution`, `POST /api/v1/interop/breakers/reset`), delay alerts.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `prometheus-metrics-alerting`, `incident-response-postmortem`, `threat-modeling`.

## Prerequisites & Latest-Version Check

Node 22+. Per provider, record from its own docs: current version, contract addresses, chain identifiers (a CCTP *domain* is not a chain id), finality levels, message statuses, pause behaviour, who can upgrade it, audits. As checked: CCTP V2 is current and V1 is legacy; Standard Transfer (`minFinalityThreshold` 2000 or more) attests after hard finality, about 15 to 19 minutes from Ethereum, Base, Arbitrum and OP; Fast Transfer (1000 or less) attests after inclusion and relies on an allowance to cover reorgs. The attestation host is `iris-api.circle.com` (`iris-api-sandbox.circle.com` for testnet), path `/v2/messages/{sourceDomainId}` with a transaction hash or nonce; stay under 35 requests per second.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. Provider and exact routes, one direction each.
2. Finality level per route and who accepts the risk of a faster one.
3. Per-transaction and hourly limits, the maximum total value in flight, and the delay that counts as late.
4. Who signs source transactions, who may close the breaker, who resolves a stuck transfer.
5. Legal sign-off if moving funds that belong to others.

## Step-by-Step Procedure

### Greenfield Path

1. **Trust note.** For each route write who could steal or freeze funds (issuer, guardian set, verifier set, multisig, solver) with a link to the source. The user accepts it in writing before the route is added.
2. **Registry.** Start from [contracts.example.json](assets/contracts.example.json) (CCTP testnet, as published on the recorded date), add entries from the provider's own pages, run `verify-addresses.mjs` from `smart-contract-evm`. Code hashes, and for proxies the implementation and its hash, are required; a change is a stop.
3. **Policy.** Copy [bridge.mjs](assets/bridge.mjs), [its tests](assets/bridge.test.mjs) and [bridge-allowlist.example.json](assets/bridge-allowlist.example.json). Quotes call `check`; building a transaction calls `reserve` inside the same database transaction that creates the operation. Store ids in the form `canonicalId` returns. Constraints on those: unique operation id, unique `(sourceChainId, sourceTxHash)`, unique `(provider, sourceChainId, messageId)`. Set `startedAt` once, at creation.
4. **Adapter.** Map provider status to a state only when the docs define that value. Unknown value: keep the state, alert. Confirm `DEST_EXECUTED` from the destination receipt, not from the provider API. Destination evidence is new each time: after a destination reorg the old hash is cleared and cannot complete the operation.
5. **Tracker.** Poll with backoff. `isDelayed` raises an alert and changes nothing. **Late is not failed:** never send a replacement because something is late. `SOURCE_FAILED` needs proof the source transaction can no longer be mined.
6. **Inbound messages** handled off chain: `ReplayGuard.accept` inside the transaction that applies the effect. An on-chain receiver needs its own audited check.
7. **Testnet transfer** end to end, plus a rehearsal of a stopped relayer. Record hashes.
8. **Callers.** `quotes` and `GET operations/:id`: calling service, scope `interop:read`, own tenant. `POST operations`: scope `interop:write`. `POST operations/:id/resolution` (leaving `STUCK_MANUAL_REVIEW`) and `POST breakers/reset`: person with MFA, role `interop-operator`; `operator` = `sub`. Tokens are verified as `engineering-contract` requires (`iss`, `aud`, `exp`, fixed algorithms, JWKS). **The acting person is the `sub` of the verified token.** A body that carries `by`, `requestedBy`, `approvedBy`, `operator`, `owner`, `roles` or a tenant is refused with 400, never ignored. Wrong role 403; another tenant's record 404; no or bad token 401.
9. **Stop: mainnet approval.** Show trust note, registry output, limits, test output. Start with limits a person is willing to lose. A person signs each transaction, or approves a separately limited signer (`blockchain-ai-agent-wallets` pattern).

### Brownfield Path

1. Read only:
   ```bash
   rg -n "depositForBurn|receiveMessage|lzReceive|_lzReceive|ccipReceive|receiveWormhole|handle\(uint32" --glob '!node_modules'
   rg -n "0x[0-9a-fA-F]{40}" --glob '*.{ts,js,json,env*}' --glob '!node_modules' | head -100
   rg -n -i "completed|success" --glob '*{bridge,interop}*'
   ```
2. Report: success shown at source inclusion, no caps, unverified addresses, retries that re-send, receivers without trusted-sender or replay checks (**critical, specialist**).
3. Add operation records and alerts, backfill in-flight transfers, then put the policy in front with approval.

### Day-to-day changes

New route: trust note, registry, limits, testnet transfer. Raising a limit or closing the breaker: a person, recorded. Provider upgrade notice: disable the route until re-verified.

## Owned Files & Environment Contract

`src/interop/**`, `config/bridge-allowlist.json`, `config/contracts.json`, `docs/cross-chain-trust.md`, `scripts/verify.d/60-interop.sh`. Env: `PORT=3022`, `DATABASE_URL`, `RPC_URL_<chainId>`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `BRIDGE_ALLOWLIST_PATH`.

## Verification & Smoke Tests

```bash
set -euo pipefail   # run as a bash script: any failing line is a failure
node --test src/interop/bridge.test.mjs
node <skills-dir>/smart-contract-evm/scripts/verify-addresses.mjs config/contracts.json
# header files: one line `Authorization: Bearer <token from the test issuer>`; git-ignored, local or test only
I=http://127.0.0.1:3022/api/v1/interop; raw() { curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' "$@"; }
code() { raw $I/quotes -H @.tokens/reader.hdr -d "$1"; }
for path in quotes operations operations/o1/resolution breakers/reset; do test "$(raw $I/$path -d '{}')" = 401; done
test "$(raw $I/breakers/reset -H @.tokens/reader.hdr -d '{}')" = 403
test "$(raw $I/operations/o1/resolution -H @.tokens/operator.hdr -d '{"to":"IN_FLIGHT","operator":"someone-else"}')" = 400
# listed route is accepted
test "$(code '{"provider":"cctp-v2","sourceChainId":84532,"destChainId":421614,"asset":"USDC","amountMinor":"1000000"}')" = 200
# unlisted route and over-cap amount are refused
test "$(code '{"provider":"cctp-v2","sourceChainId":84532,"destChainId":1,"asset":"USDC","amountMinor":"1000000"}')" = 403
test "$(code '{"provider":"cctp-v2","sourceChainId":84532,"destChainId":421614,"asset":"USDC","amountMinor":"999999999999"}')" = 403
```

The shipped test uses the example allowlist; point it at `config/bridge-allowlist.json` after copying, and adjust the expected values.

## Common Failure Modes & Rollback

- **Attestation pending:** check the source transaction's finality first; then the provider's stuck-transfer guide.
- **Minted to a wrong recipient or uninitialised token account:** not reversible. Validate the recipient format per destination chain before signing.
- **Destination reorg:** `COMPLETED` only after destination finality.
- **Rollback:** set `enabled: false` on the route and redeploy the previous version; keep the tracker running until every operation is closed. Signed transfers cannot be rolled back.
