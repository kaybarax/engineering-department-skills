---
name: dns-domain-cutover
description: "Use when pointing a domain at a new server or provider, moving name servers, switching DNS records, going live on a custom domain, or planning a migration with no downtime and a way back."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# DNS & Domain Cutover

## Purpose & When to Use

Moves traffic for a hostname to a new target with proof before and after, and a tested way back. Covers web records, certificates and the mail and verification records that get lost in zone moves.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the zone's existing records-as-code and provider export.

**Usually fits here:**

- **Blue/green cutover**: old and new targets both serve for the whole window; DNS decides. Cost: two stacks for a few days, and shared state must tolerate both writing.
- **Infrastructure as code** (`terraform-terragrunt-iac`) when the provider supports it, so the change is reviewed as a diff.
- **Canary hostname**: the least important one moves first.

**Usually wrong here:**

- Big-bang zone move (mail and verification records get lost); DNS as fast failover (some clients ignore TTL).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: every record change, TTL change, cutover and decommissioning.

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

Same for **standalone** and **monorepo**: DNS is per domain. **greenfield**: new hostname, no traffic to lose. **brownfield**: existing traffic; every step below applies.

## Handoff Contract

- **Consumes**: `edge` and domain from the manifest, new target address, DNS provider access held by a person.
- **Produces**: updated records, evidence from the check script, rollback values, manifest update.
- **Next Recommended Skills**: `self-managed-vps-cloud`, `nginx-reverse-proxy`, `error-monitoring`, `everyday-change-workflow`.

## Prerequisites & Latest-Version Check

`dig`, `curl`, `openssl`. Look up the provider's current record limits (apex CNAME flattening or ALIAS, proxy mode, minimum TTL) in its own documentation.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Hostnames, current target, new target (IPv4 and IPv6), DNS provider and who can change it.
2. Is a proxy or CDN in front? Then public answers show the proxy, and the origin is what moves.
3. Does both-stacks-live hold for data? If the database moves too, the write freeze is the real downtime; plan it with `database-migration-safety`.
4. Change window and who is watching errors.

## Step-by-Step Procedure

### Greenfield Path

1. Deploy the target and check it: `dns-check.sh target <host> <new-ip>`. Certificates that use HTTP validation cannot exist yet; use DNS validation or the CA's staging endpoint until the record exists.
2. **Approval stop**: show the exact record (name, type, value, TTL). A person, or Terraform after approval, creates it.
3. Run `after`.

### Brownfield Path

1. **Inventory.** Save every record before touching anything. Public queries only find names you ask for, so export the zone from the provider.
   ```bash
   for t in SOA NS A AAAA CNAME MX TXT CAA; do dig +noall +answer "$t" example.com; done | tee dns-before.txt
   dig +noall +answer TXT _dmarc.example.com
   bash <skill-dir>/scripts/dns-check.sh before app.example.com <current-ip>
   ```
   If DNSSEC is on (`dig +short DS example.com`), moving name servers needs the provider's DNSSEC transfer steps. A stale DS record takes the whole domain offline.
2. **Lower TTL** to 300 (**approval stop**), then wait for the *old* TTL to pass. Re-run `before` until it passes.
3. **Prove the new target under the real name**: `dns-check.sh target app.example.com <new-ip>`. Also sign in and run the main flow with `curl --resolve` or a hosts-file entry.
4. **Write the rollback** as the exact old records, and agree the trigger (for example error rate above X for 5 minutes) and who decides.
5. **Cut over** (**approval stop**: show old record, new record, rollback). Change one hostname first, the least important one.
6. **Watch**: `dns-check.sh after ...` until every authoritative server and resolver agrees, plus error rate and request count on both targets. Some clients ignore TTL; keep the old target serving until its request count is near zero, at least 48 hours.
7. **Finish** after approval: raise TTL, then decommission the old target (destructive; separate approval, backup first).

### Moving name servers

Create the complete zone at the new provider, compare answers server by server (`dig @<new-ns> ... | diff - ...`) for every record from the export including MX, SPF, DKIM, DMARC, CAA and verification TXT, then change NS at the registrar. Parent NS records are often cached for up to 48 hours, so keep both zones identical until then.

### Day to day

Certificate expiry and wrong answers: run `after <host> <current-ip>` on a schedule; it fails when fewer than 14 days remain.

## Owned Files & Environment Contract

`dns-before.txt` (evidence, project docs) and DNS entries in IaC when used. No environment variables; provider tokens stay with a person or CI.

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/dns-check.sh before app.example.com <current-ip>
bash <skill-dir>/scripts/dns-check.sh target app.example.com <new-ip> /health/ready
bash <skill-dir>/scripts/dns-check.sh after  app.example.com <new-ip> /health/ready
```

Exit 0 only when every check passes. It assumes one address per name and type; with round-robin or a proxy, compare by hand and say so. See [dns-check.sh](scripts/dns-check.sh).

## Common Failure Modes & Rollback

- **Half the users still on the old server**: an AAAA record was not moved, or TTL was lowered too late.
- **Certificate will not issue**: CAA, DNS not yet visible to the CA, or port 80 closed.
- **Mail stopped**: MX, SPF or DKIM missed in a zone move.
- **HSTS**: after browsers have seen a long `max-age`, HTTP is not a fallback. Keep it short during the window.
- **Rollback**: set the saved records back (approval already agreed in step 4), run `after` with the old address. Data written to the new stack does not come back with DNS; state what is lost first.
