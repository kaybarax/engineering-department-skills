---
name: blockchain-depin
description: "Use when building a DePIN or IoT reward network: device registration, signed telemetry, replay and spoofing checks, quarantine, and capped per-epoch reward calculation."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm
  last-verified: "2026-11-29"
---

# Blockchain DePIN

## Purpose & When to Use

Build the **off-chain** part of a device reward network: device identity, signed event ingestion, replay protection, plausibility screening, capped reward calculation and a Merkle root for a person to publish.

**Out of scope, stop for a specialist:** secure-element provisioning and attestation chains (hardware security), proof-of-location or proof-of-compute that resists a motivated attacker, token economics and whether the reward token is regulated (counsel), and the distributor contract (audited code via `smart-contract-evm`). Software checks here raise the cost of cheating; they do not prove physical work. A signature proves which key signed, not that the sensor told the truth.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing ingestion, queue and key storage.

**Usually fits here:**

- **Pipes and filters:** signature, time window, challenge, replay, plausibility, scoring. Each stage is replaceable.
- **Idempotent consumer:** `(deviceId, seq)` counts once.
- **Off-chain compute, on-chain commitment:** deterministic rewards, published Merkle root, independent recomputation.
- **Pull payments:** recipients claim against the root.

**Usually wrong here:**

- Rewards computed on chain (cost, and the inputs are off chain anyway); trusting a signature as proof of physical work.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: publishing a root, funding, real payouts.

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

Standalone service (port 3024, `/api/v1`) with an epoch worker; MQTT or HTTP adapter in front. Monorepo module when one exists. Brownfield runs new checks in shadow mode before they affect rewards.

## Handoff Contract

- **Consumes:** SQL database, device public keys from a controlled enrolment, epoch budget approved by a person.
- **Produces:** `POST /api/v1/depin/devices/challenges`, `POST /api/v1/depin/devices`, `POST /api/v1/depin/devices/:id/activation`, `POST /api/v1/depin/events`, `GET /api/v1/depin/rewards/:deviceId?epoch=n`, quarantine queue, epoch report with root and total.
- **Next Recommended Skills:** `smart-contract-evm`, `async-queue-workflow-service`, `load-performance-testing`, `prometheus-metrics-alerting`, `threat-modeling`.

## Prerequisites & Latest-Version Check

Node 22+ (`node:crypto` covers Ed25519 and P-256). For Merkle trees use `@openzeppelin/merkle-tree` at a pinned version; its standard leaf is a double keccak of the ABI-encoded values, checked against viem for the leaf below.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. What is measured, and how a person could cheat it. Write the three cheapest attacks first.
2. Key storage in the device (secure element, TEE or plain software) and who enrols it. Software keys: prototype only, say so.
3. Offline tolerance (sets `maxAgeMs`) and epoch length; the epoch closes after the last allowed late event.
4. Epoch pool, hard cap and per-device maximum, approved by the budget owner.
5. Legal review of rewards, and of location or personal data in telemetry. Required before real payouts.

## Step-by-Step Procedure

### Greenfield Path

1. **Enrolment.** The owner, signed in, asks for a challenge for one `deviceId`; the device signs `enrolmentBytes` (network, device, owner, challenge); `verifyEnrolment` checks it and stores the device as `PENDING`; an operator activates it. Consume the challenge with one atomic delete before verifying. If rewards go to a wallet, the owner also proves that wallet (`blockchain-compliance-identity`).

   | Endpoint | Caller | Rule |
   |---|---|---|
   | `POST devices/challenges`, `POST devices` | signed-in owner | owner = `sub`; response of the first is `{challengeId, challenge, owner}`; body of the second is `{deviceId, publicKeyPem, challengeId, signature}` |
   | `POST devices/:id/activation`, quarantine decisions | person with MFA, role `depin-operator` | not the owner of the device |
   | `POST events` | device | the event signature is the credential |
   | `GET rewards/:deviceId` | owner of the device, operators | |

   Tokens are verified as `engineering-contract` requires (`iss`, `aud`, `exp`, fixed algorithms, JWKS). **The acting person is the `sub` of the verified token.** A body that carries `by`, `requestedBy`, `approvedBy`, `operator`, `owner`, `roles` or a tenant is refused with 400, never ignored. Wrong role 403; another tenant's record 404; no or bad token 401.  Key change or owner change needs both old and new proof or an operator decision, with a log entry.
2. **Ingestion.** Copy [depin.mjs](assets/depin.mjs) and [its tests](assets/depin.test.mjs). Firmware must sign exactly the bytes of `signedBytes` (length-prefixed, includes network and challenge). Ship a fixed test vector to the firmware team. P-256 signatures are 64-byte r||s; a library that emits DER must convert.
3. **Replay store.** SQL `UNIQUE (device_id, seq)` with the content hash. Keep rows for `maxAgeMs + maxFutureMs` after receipt (`retentionMs`); with `maxAgeMs` alone an event dated ahead can be replayed after pruning. Same hash: duplicate, return success without counting, also when its challenge is already consumed. Different hash: `CONFLICT`, quarantine, key may be cloned. Consume challenges with one atomic delete. Out-of-order uploads inside the window are normal; do not require strictly increasing sequence numbers.
4. **Screening.** Speed between fixes, duplicate fixes, shared network or enrolment clusters, uptime that is too perfect. Output is *quarantine with a reason*, reviewed by a person, with an appeal path. Thresholds start in shadow mode.
5. **Rewards.** `epochRewards`: integer pro-rata, rounded down, capped. Freeze inputs, store their hash, and have a second run on separate infrastructure reproduce the total and the root.
6. **Root.** Leaf: `[chainId uint256, distributor address, epoch uint256, index uint256, account address, amount uint256]`. Binding chain, contract and epoch stops a proof being reused elsewhere. The contract must enforce claimed-once per index and the epoch total.
7. **Stop: publication approval.** Show the epoch, recipients count, total against cap, quarantine count and both roots. A person signs the root and funding transactions after `verify-addresses.mjs` (in `smart-contract-evm`) on the token and distributor. Leave a dispute period before claims open.

### Brownfield Path

1. Read only:
   ```bash
   rg -n -i "api[_-]?key|device.*secret|hmac" --glob '!node_modules'
   rg -n "seq|nonce|timestamp|replay|signature" --glob '*{ingest,telemetry,device}*'
   rg -n "reward|emission|payout|parseFloat" --glob '!node_modules'
   ```
2. Report shared keys, unsigned events, no uniqueness constraint, float rewards, no cap, hot payout keys.
3. Add the unique constraint, then per-device signatures with a dated cut-over, then shadow quarantine, then capped epochs. Compare the old and new reward totals for at least one epoch.

### Day-to-day changes

New event version: new prefix in `signedBytes`, accept both for a dated period. Revoked device: status change takes effect before the next event. Scoring change: never retroactive to a closed epoch.

## Owned Files & Environment Contract

`src/depin/**`, the devices/events/epochs migration, `scripts/verify.d/60-depin.sh`. Env: `PORT=3024`, `DATABASE_URL`, `RPC_URL_<chainId>`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `DEPIN_NETWORK`, `EVENT_MAX_AGE_MS`, `EVENT_MAX_FUTURE_MS`, `EPOCH_CAP_MINOR`. No payout key.

## Verification & Smoke Tests

```bash
set -euo pipefail   # run as a bash script: any failing line is a failure
node --test src/depin/depin.test.mjs        # replay, tamper, curve, window, challenge, cap
# running service; make-events.mjs (copied from assets/) enrols a throwaway device and signs fresh events.
# Token files hold tokens of two different test users from the test issuer: an owner and a depin-operator.
D=http://127.0.0.1:3024/api/v1/depin; U=$D/events; post() { curl -s -X POST $U -H 'Content-Type: application/json' -d @"$1" | jq -er .result; }
for path in devices/challenges devices devices/x/activation; do test "$(curl -s -o /dev/null -w '%{http_code}' -X POST $D/$path -H 'Content-Type: application/json' -d '{}')" = 401; done
test "$(curl -s -o /dev/null -w '%{http_code}' -X POST $D/devices/x/activation -H "Authorization: Bearer $(<.tokens/owner)" -H 'Content-Type: application/json' -d '{}')" = 403
F=$(mktemp -d); OWNER_TOKEN_FILE=.tokens/owner OPERATOR_TOKEN_FILE=.tokens/operator node src/depin/make-events.mjs $D "$DEPIN_NETWORK" "$F"
test "$(post "$F/event.json")" = ACCEPTED
test "$(post "$F/event.json")" = DUPLICATE
test "$(post "$F/tampered.json")" = BAD_SIGNATURE
# ten parallel copies of a second new event must count once
seq 10 | xargs -P10 -I{} curl -s -X POST $U -H 'Content-Type: application/json' -d @"$F/event2.json" -o "$F/r{}.json"
jq -s -e '([.[]|select(.result=="ACCEPTED")]|length==1) and ([.[]|select(.result=="DUPLICATE")]|length==9)' "$F"/r*.json
```

## Common Failure Modes & Rollback

- **Clock drift:** device is rejected as `FUTURE` or `TOO_OLD`; alert on the rate per firmware version.
- **Wrong root published:** nobody claims yet: replace through the contract's own procedure, signed by a person. Already claimed: that money is gone; correct in a later epoch.
- **Farming discovered after closing:** pay nothing further to those devices; do not edit a closed epoch.
- **Rollback:** stop epoch publication, keep ingestion running so evidence is not lost, redeploy the previous version of the owned files.
