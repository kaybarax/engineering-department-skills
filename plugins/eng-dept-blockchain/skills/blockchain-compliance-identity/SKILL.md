---
name: blockchain-compliance-identity
description: "Use when adding wallet sign-in (SIWE), KYC or KYB provider webhooks, sanctions screening, travel-rule hooks, credential checks, or a legal sign-off gate to a blockchain product."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Blockchain Compliance & Identity

## Purpose & When to Use

Provide the **technical controls** a compliance owner asks for: wallet ownership proof, provider adapters, a fail-closed decision point, webhook safety, evidence, and a gate that checks a recorded legal sign-off.

**It does not make a product compliant.** It contains no legal rules. Which jurisdictions, customers, lists, thresholds, credentials, retention periods and reports apply is decided by qualified counsel and the compliance officer.

**Required specialists (stop if not named):** counsel per jurisdiction; a compliance officer (or equivalent) who owns policy and manual review; a privacy owner; the screening and travel-rule vendors. Building a screening list, a travel-rule protocol, or a zero-knowledge identity scheme (`blockchain-zk-privacy` plus a cryptography audit) is out of scope.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first vendor APIs and the project's identity provider.

**Usually fits here:**

- **Policy decision point:** rules are data with a version and a sign-off id; code only evaluates them.
- **Ports and adapters:** `KycProviderPort`, `ScreeningPort`, `TravelRulePort`; vendors can be swapped.
- **Data minimisation:** personal data stays with the provider or in one encrypted store; everything else uses an opaque subject id.
- **Fail closed:** a vendor outage or stale result is never a pass.

**Usually wrong here:**

- Anything personal on chain, including hashes of it (cannot be erased); thresholds or legal rules in code (they change and belong to counsel).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: sign-offs, production use, deleting or redacting data.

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

Standalone service (port 3026, `/api/v1`) called by payments, RWA and gateways; a module when one exists. Greenfield runs on provider sandboxes. Brownfield runs decisions in shadow mode before enforcing.

## Handoff Contract

- **Consumes:** signed policy file, sign-off records, vendor contracts and sandbox credentials, database, Redis.
- **Produces:** `POST /api/v1/identity/challenges`, `POST /api/v1/identity/verifications`, `POST /api/v1/compliance/decisions`, `POST /api/v1/compliance/webhooks/:provider`, `POST /api/v1/compliance/reviews/:id/decision`, an append-only decision log, a manual-review queue, and `check-signoff.mjs` used by `blockchain-stablecoin-payments` and `blockchain-rwa-tokenization`.
- **Next Recommended Skills:** `identity-provider-auth-contract`, `audit-logging-rbac-service`, `threat-modeling`, `backup-restore-disaster-recovery`.

## Prerequisites & Latest-Version Check

Node 22+. Checked facts: ERC-4361 (SIWE) is Final; viem's public-client `verifyMessage` covers EOAs, ERC-1271, ERC-6492 and ERC-8010; viem's `verifySiweMessage` takes `domain` and `nonce` as optional, so **pass them and the address every time**; VC Data Model 2.0 and Bitstring Status List 1.0 are W3C Recommendations. Pin `viem` and any credential library; read each vendor's webhook-signature page.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

All from named people, recorded with a source:

1. Sign-off record per activity and jurisdiction (format below).
2. Policy: jurisdictions, required credentials, screening vendor and maximum age, travel-rule mode, review owner and time limit.
3. Which parties are screened (customer, counterparty wallet, beneficial owner) and when rescreening happens.
4. What to do with a hit: block, freeze, report, who files. Do not tell the customer why unless counsel approves the text.
5. Retention and deletion rules, data residency.

## Step-by-Step Procedure

### Greenfield Path

1. **Sign-off gate.** Store `compliance/signoffs.json` and the documents; run [check-signoff.mjs](scripts/check-signoff.mjs). Record: `id, activities[], jurisdictions[], decision, approverName, approverRole, organisation, issuedAt, expiresAt, document, documentSha256, conditions[{text,status}]`. The latest record per activity and jurisdiction decides, so a newer rejection, draft or expired record stops the gate. It proves a record exists and matches the document; a person confirms with the approver that it is real. The agent never writes or edits `decision`, approver fields or condition status.
2. **Wallet ownership.** Nonce from the server, bound to address, domain and chain, five minutes, single use, consumed *before* signature verification with one atomic operation. Verify on the stated chain; contract signatures can change, so re-verify for sensitive actions. Owning a wallet proves nothing about identity.
3. **Decision point.** Copy [compliance.mjs](assets/compliance.mjs) and [its tests](assets/compliance.test.mjs). It evaluates only the enumerated `KINDS` and refuses an incomplete policy; every kind that moves value needs travel-rule evidence. A new kind is a code change with tests and a new sign-off scope. Only `ALLOW` proceeds; `MANUAL_REVIEW` holds. Every response carries policy version, reason and time; log it append-only. Decide again at execution time.
4. **Screening.** A published list of sanctioned addresses is **not** screening: OFAC says its digital-currency address listings are not likely to be exhaustive (FAQ 562). Use a vendor for names *and* wallet exposure, rescreen on list updates, and treat timeout, stale or unknown as review. A local list may only add denials, never clear anyone.
5. **Travel rule.** For transfers, collect and exchange originator and beneficiary data through a vendor or agreed protocol when the policy owner says it applies. Thresholds and scope differ by country and are changing (FATF revised Recommendation 16 in 2025, with later national adoption); never hardcode them. `NOT_REQUIRED` needs a reference to the sign-off clause. Unhosted-wallet handling is a policy input.
6. **Webhooks.** Keep the raw body, vendor signature scheme, age limit, constant-time compare, event id from the signed body with a unique constraint. Out-of-order events: fetch the current state from the vendor.
7. **Credentials.** Check issuer, proof, expiry, status list and wallet binding on each use. An unreachable status list is not "valid".
8. **Callers.**

   | Endpoint | Caller | Rule |
   |---|---|---|
   | `POST identity/challenges`, `identity/verifications` | anonymous | rate limited per address and IP; body `{address, chainId}`, then `{message, signature}` |
   | `POST compliance/decisions` | calling service, scope `compliance:decide` | body names the kind and party ids; screening, credentials and denylist state are loaded by the service, never taken from the body |
   | `POST compliance/webhooks/:provider` | provider | vendor signature over the raw body |
   | `POST compliance/reviews/:id/decision` | person with MFA, role `compliance-reviewer` | reviewer = `sub`, not the requester; reason required |

   Tokens are verified as `engineering-contract` requires (`iss`, `aud`, `exp`, fixed algorithms, JWKS). **The acting person is the `sub` of the verified token.** A body that carries `by`, `requestedBy`, `approvedBy`, `operator`, `owner`, `roles` or a tenant is refused with 400, never ignored. Wrong role 403; another tenant's record 404; no or bad token 401.
9. **Review queue.** Decisions by named people with reasons; the requester cannot decide their own case.
10. **Stop: production approval.** Sign-off output, policy diff signed by the compliance officer, sandbox evidence, outage drill.

### Brownfield Path

1. Read only:
   ```bash
   rg -n -i "passport|date_of_birth|dob|ssn|national_id|full_name" --glob '*.{sql,prisma,ts,py,sol}' --glob '!node_modules'
   rg -n "verifyMessage|verifySiweMessage|ecrecover|nonce" --glob '!node_modules'
   rg -n -i "webhook|ofac|sanction|blocklist|allowlist" --glob '!node_modules'
   ```
2. Report personal data in events, logs or chain; nonce not consumed; unsigned webhooks; list-only screening; allow on timeout; rules without an owner. Personal data already on chain cannot be removed: tell the privacy owner at once.
3. Shadow the decision point, review differences with the compliance officer, enforce per flow. Deleting or redacting data needs approval; there may be a legal hold.

### Day-to-day changes

A jurisdiction, threshold or vendor change is a policy version with a new sign-off, not a code edit. Alert 60 days before a sign-off expires.

## Owned Files & Environment Contract

`src/compliance/**`, `config/compliance-policy.json`, `compliance/signoffs.json` and documents (restricted access; not in a public repo), `scripts/verify.d/60-compliance.sh`. Env: `PORT=3026`, `DATABASE_URL`, `REDIS_URL`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `SIWE_DOMAIN`, `SIWE_NONCE_TTL_SECONDS=300`, `KYC_PROVIDER`, `SCREENING_PROVIDER`, secrets through `<NAME>_FILE`. There is no fail-open switch.

## Verification & Smoke Tests

```bash
set -euo pipefail   # run as a bash script: any failing line is a failure
node --test src/compliance/compliance.test.mjs    # copy scripts/check-signoff.mjs to src/scripts/ or fix the import path
node <skill-dir>/scripts/check-signoff.mjs compliance/signoffs.json --activity "$ACTIVITY" --jurisdictions "$JURISDICTIONS"
B=http://127.0.0.1:3026/api/v1; code() { curl -s -o /dev/null -w '%{http_code}' -X POST "$@" -H 'Content-Type: application/json'; }
# unsigned webhook is refused
test "$(code $B/compliance/webhooks/sandbox -d '{"id":"e1","status":"approved"}')" = 401
# a verification replayed with the same nonce is refused; verify.json is signed by a throwaway wallet
node src/compliance/make-siwe-fixture.mjs $B "$SIWE_DOMAIN" 84532 verify.json     # copied from assets/
test "$(code $B/identity/verifications -d @verify.json)" = 200
test "$(code $B/identity/verifications -d @verify.json)" = 401
# header files: one line `Authorization: Bearer <token from the test issuer>`; git-ignored, local or test only
# decision.json: copy of assets/decision.example.json; the party is a seeded test party
test "$(code $B/compliance/decisions -d @decision.json)" = 401
test "$(code $B/compliance/decisions -H @.tokens/no-scope.hdr -d @decision.json)" = 403
test "$(code $B/compliance/decisions -H @.tokens/caller.hdr -d '{"kind":"TRANSFER","parties":[{"partyId":"smoke-party-1","screening":{"status":"CLEAR"}}]}')" = 400   # evidence in the body
test "$(code $B/compliance/reviews/r1/decision -H @.tokens/caller.hdr -d '{"decision":"ALLOW"}')" = 403
curl -s -X POST $B/compliance/decisions -H @.tokens/caller.hdr -H 'Content-Type: application/json' -d '{"kind":"transfer-all","parties":[{"partyId":"smoke-party-1"}]}' | jq -e '.reason == "UNKNOWN_KIND"'
# with the screening sandbox stopped, nothing is allowed
curl -s -X POST $B/compliance/decisions -H @.tokens/caller.hdr -H 'Content-Type: application/json' -d @decision.json | jq -e '.decision != "ALLOW" and .reason == "SCREENING_UNAVAILABLE_OR_STALE"'
```

## Common Failure Modes & Rollback

- **Screening outage:** review queue grows; do not lower the policy. Tell the compliance officer.
- **Sign-off expired:** decisions become `DENY`. Renew; do not extend the date.
- **Vendor change:** run both, compare, switch.
- **Rollback:** redeploy the previous owned files and *stricter* of the two policy versions. Never roll back to a version without the gate. Keep decision logs.
