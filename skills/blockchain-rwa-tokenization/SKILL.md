---
name: blockchain-rwa-tokenization
description: "Use when tokenizing a real-world asset such as fund shares, debt, real estate or invoices: asset records, document hashes, mint and redemption gates, admin-role checks, ERC-3643."
license: Apache-2.0
metadata:
  department: modern-blockchain-capabilities
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns smart-contract-evm blockchain-compliance-identity blockchain-stablecoin-payments
  last-verified: "2026-11-29"
---

# Blockchain RWA Tokenization

## Purpose & When to Use

Build the **off-chain issuer side** of a tokenized asset: metadata, document hashes, mint and redemption gates, reserve checks and on-chain verification of who holds power over the token.

**Out of scope. Stop and bring in a named specialist:**

| Topic | Who |
|---|---|
| Whether the token is a security, offering terms, exemptions, marketing, holder rights, transfer restrictions | securities counsel per jurisdiction |
| Whether the token legally represents the asset, custody and insolvency structure | counsel and custodian |
| Token contracts and compliance modules | contract engineer using an audited implementation, plus an external audit |
| Valuation and tax | appraiser, auditor, tax adviser |

This skill does not generate token contracts and does not make an issuance "compliant".

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first an audited token implementation.

**Usually fits here:**

- **State machine gate:** every step needs an evidence object; the default is refusal.
- **Ports and adapters:** custodian, identity, payment and contract sit behind interfaces, so a token implementation or provider can be swapped.
- **Separation of duties:** request, approve and sign are different people.
- **Append-only evidence:** added, never merged over a request.

**Usually wrong here:**

- Own token contract (unaudited, and transfer rules are legal rules); one service account that requests and approves.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: issuance, redemption, freezes, role changes; legal sign-off stays required.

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

Standalone issuer service (port 3027, `/api/v1`); a module in an existing repo when one exists. Greenfield runs on testnet until every gate passes. Brownfield is read-only until the role report has been reviewed.

## Handoff Contract

- **Consumes:** a sign-off record for `rwa-offering` (from `blockchain-compliance-identity`), investor decisions, custodian statements, payment finality from `blockchain-stablecoin-payments` or a bank, deployed contract addresses and audit report.
- **Produces:** the API below (`/api/v1/rwa`), validated metadata, append-only evidence, unsigned mint/burn/pause requests, reserve reports, a role-verification report.
- **Next Recommended Skills:** `smart-contract-evm`, `threat-modeling`, `audit-logging-rbac-service`, `object-storage-media-pipeline`.

## Prerequisites & Latest-Version Check

Node 22+. Reference interface: **ERC-3643** (status Final when checked): `IERC3643`, `IIdentityRegistry.isVerified`, `ICompliance.canTransfer`. Read it at eips.ethereum.org. `forcedTransfer` bypasses compliance rules, but the receiver must still be verified. The published T-REX implementation (`@tokenysolutions/t-rex`, GPL-3.0) pins its own Solidity and OpenZeppelin versions: check the licence with the user, obtain the audit report for the exact version, and do not mix versions. ERC-7518 (ERC-1155 based) was in Review, not Final; use it only as an informed choice, not as a default reference.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Keys, signers, money limits, legal sign-offs, named people and production networks have no safe default: ask.

1. **Legal sign-off (required):** approved, in date, conditions met, covering `rwa-offering` in every jurisdiction where the asset or a holder is. No sign-off: design documents and testnet only.
2. Asset class, issuer, custodian, statement cadence and how a statement's signature is verified.
3. Implementation and audit report, with the exact deployed bytecode or commit it covers.
4. Role list: owner, agents, pauser, upgrade admin, identity and compliance registry owners, each with its approved multisig or custody address and threshold.
5. Redemption settlement and who approves and signs.

## Step-by-Step Procedure

### Greenfield Path

1. **Sign-off gate.** Run `check-signoff.mjs` (Verification). Record id, scope and expiry in the asset record. An expired sign-off blocks minting.
2. **Metadata.** Copy [rwa-asset-metadata.schema.json](assets/rwa-asset-metadata.schema.json). Documents stay in encrypted storage; only the SHA-256 goes on chain. A hash of a short or guessable document, or of personal data, can still identify someone: ask the privacy owner before anchoring.
3. **Lifecycle.** Copy [lifecycle.mjs](assets/lifecycle.mjs) and [its tests](assets/lifecycle.test.mjs). Run `mintGate` when requested **and** when a person signs. Reserve pending mints in the same database transaction, or two requests can exceed the backing together.
4. **Contracts.** Deploy with the contract engineer on a testnet, then a fork rehearsal. Required tests: transfer to an unverified wallet reverts; frozen wallet reverts; forced transfer to an unverified wallet reverts; pause stops transfers; DEX pool or other contract address is rejected unless registered.
5. **Admin handover**, in this order; a person signs each transaction:
   1. Grant or transfer to the multisig. For OpenZeppelin `AccessControlDefaultAdminRules`: `beginDefaultAdminTransfer`, wait, `acceptDefaultAdminTransfer`.
   2. Prove the multisig can act (a harmless role transaction executed by it). Skipping this can lock the contract forever.
   3. **The deployer gives up everything:** `renounceRole` for each role, `removeAgent(deployer)`, and upgrade-admin transfer. Granting to the multisig does not remove the deployer.
   4. Run [check-admin-roles.mjs](scripts/check-admin-roles.mjs) on the token and identity registry (`accesscontrol` or `erc3643`), and on compliance, trusted-issuer registry, implementation authority and proxy admin (`ownable`). It rebuilds holders from events, so it also finds roles nobody listed, and for every model reads owner, pending transfers and the proxy admin. Custom permission functions are not seen: list them and check by hand. Start from [expected-roles.example.json](assets/expected-roles.example.json).
   5. Verify the multisig itself: owners and threshold read on chain match the approved list.
6. **Callers.**

   | Endpoint under `/api/v1/rwa` | Caller | Rule |
   |---|---|---|
   | `POST assets/:id/transitions` | role `rwa-issuer`; unfreeze needs a second person with `rwa-approver` | evidence is loaded by the service; a person cannot approve their own request |
   | `POST assets/:id/mints` | role `rwa-issuer` | runs `mintGate`; returns an unsigned request |
   | `POST redemptions` | the holder | `requestedBy` = `sub`; amount only, payout is computed by the server |
   | `POST redemptions/:id/decision` | person with MFA, role `rwa-approver` | `approvedBy` = `sub`, not the requester |
   | `POST redemptions/:id/evidence` | chain or payment adapter | only the fields of `REDEMPTION_EVIDENCE` for that step |

   Tokens are verified as `engineering-contract` requires (`iss`, `aud`, `exp`, fixed algorithms, JWKS). **The acting person is the `sub` of the verified token.** A body that carries `by`, `requestedBy`, `approvedBy`, `operator`, `owner`, `roles` or a tenant is refused with 400, never ignored. Wrong role 403; another tenant's record 404; no or bad token 401.
7. **Stop: issuance approval.** Show sign-off, audit, role reports and reserve check. A person approves in writing and signs the first mint.
8. **Redemption:** escrow, second-person approval with a fresh holder decision, payment final, burn. Evidence is added, never merged over the request: unknown fields are refused. Rejected requests return the tokens.
9. **Reserve check** on a schedule. Stale or short means a pause *request*, alert and frozen minting off chain. Automatic pausing needs a key in the service: only with the user's explicit decision, for a role that can pause and nothing else.

### Brownfield Path

1. Read only. Find contracts and roles, then write the expected-role file *from the approval records, not from the chain*, and run the role check:
   ```bash
   rg -n "onlyOwner|onlyAgent|grantRole|AccessControl|UUPSUpgradeable|ProxyAdmin" contracts src --glob '*.sol'
   rg -n "forcedTransfer|setCompliance|setIdentityRegistry|_update|_beforeTokenTransfer" --glob '*.sol'
   ```
2. Report single-key admins, remaining deployer roles, unrestricted transfers, mutable unhashed documents, no reserve check. An unrestricted live token is a legal question first: stop for counsel.
3. Add the off-chain gates in shadow mode, compare against history, then enforce. Moving holders to a new token is a separate project with counsel.

### Day-to-day changes

New jurisdiction, investor class or document version: new sign-off scope first. Forced transfer or wallet recovery: court or recovery record, two approvers, identity re-verified, person signs, evidence stored. Re-run the role check after every admin transaction and on a schedule.

## Owned Files & Environment Contract

`src/rwa/**`, `schemas/rwa-asset-metadata.schema.json`, `config/expected-roles.*.json`, `compliance/signoffs.json` (shared with `blockchain-compliance-identity`), `scripts/verify.d/60-rwa.sh`. Env: `PORT=3027`, `DATABASE_URL`, `RPC_URL_<chainId>` (one chain: `EVM_RPC_URL`), `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `S3_*` per the contract. No signing key in the service.

## Verification & Smoke Tests

```bash
set -euo pipefail   # run as a bash script: any failing line is a failure
node --test src/rwa/lifecycle.test.mjs
node <skills-dir>/blockchain-compliance-identity/scripts/check-signoff.mjs compliance/signoffs.json --activity rwa-offering --jurisdictions "$JURISDICTIONS"
node <skills-dir>/smart-contract-evm/scripts/verify-addresses.mjs config/contracts.json
for f in config/expected-roles.*.json; do node <skill-dir>/scripts/check-admin-roles.mjs "$f" || exit 1; done
node --test <skill-dir>/scripts/check-admin-roles.test.mjs
# ajv and ajv-formats pinned as dev dependencies; $META is the metadata file (start from assets/rwa-asset-metadata.example.json)
META="$META" node --input-type=module -e 'import Ajv from "ajv/dist/2020.js"; import f from "ajv-formats"; import {readFileSync as r} from "node:fs"; const a=new Ajv(); (f.default??f)(a); const v=a.compile(JSON.parse(r("schemas/rwa-asset-metadata.schema.json"))); if(!v(JSON.parse(r(process.env.META)))){console.error(v.errors);process.exit(1)}'
# header files: one line `Authorization: Bearer <token from the test issuer>`; git-ignored, local or test only
U=http://127.0.0.1:3027/api/v1/rwa; code() { curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' "$@"; }
for path in assets/a1/transitions assets/a1/mints redemptions redemptions/r1/decision redemptions/r1/evidence; do test "$(code "$U/$path" -d '{}')" = 401; done
test "$(code $U/redemptions/r1/decision -H @.tokens/holder.hdr -d '{"decision":"approve"}')" = 403
test "$(code $U/redemptions/r1/decision -H @.tokens/approver.hdr -d '{"decision":"approve","approvedBy":"someone-else"}')" = 400
```

Show the role check failing once by removing an expected holder from a copy of the file.

## Common Failure Modes & Rollback

- **Deployer still admin:** the role check prints `deployer still holds it`. Fix before any mint.
- **Public RPC limits log ranges:** lower `LOG_STEP`, or use an archive provider. A partial log scan is a failure, not a pass.
- **Supply above attested backing:** freeze minting, request pause, tell issuer and counsel. Do not "fix" the statement.
- **Rollback:** revert owned service files and redeploy. Mints, transfers, burns and renounced roles cannot be undone by the service. Keep evidence records.
