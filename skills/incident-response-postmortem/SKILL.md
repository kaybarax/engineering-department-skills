---
name: incident-response-postmortem
description: "Use when production is down, degraded, leaking data or losing money, an alert fires, or a postmortem is needed: reduce harm first, keep a timeline, communicate, then write a blameless review with tracked actions."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Incident Response and Postmortem

## Purpose & When to Use

Users are, or may be, affected now; or an incident just ended. A defect with no user impact goes to `systematic-debugging-workflow`.

**An agent investigates read-only and proposes. Every change to production, every customer or public message and every credential rotation needs a named person's yes, with the exact command shown.** If no person answers and a runbook pre-authorises an action, do only that action and log it.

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

## Procedure

1. **Declare** (first 5 minutes). Person in command, severity, one channel, start of the timeline in UTC.

   | Severity | Means | Updates |
   |---|---|---|
   | 1 | outage, data loss, breach, money lost | every 30 min |
   | 2 | major function broken or many users slow | every 60 min |
   | 3 | limited impact, workaround exists | daily |

   Unsure: choose the higher one. Project runbook or agreed levels take precedence.
2. **Facts, read-only:** what users see, since when, how many; last deploy, config, flag, migration, certificate and provider changes; `/health/ready`, error rate, latency, saturation. Use dashboards and logs; runbooks are in `docs/runbooks/`.
3. **Reduce harm before finding the cause.** Prefer the fastest reversible step: turn off the flag, roll back to the previous verified digest, shed load, fail over, stop the failing job. Before acting state: command, target, expected effect, how to undo, how you will know. After a schema or data change, check that the old version can run against the current data **before** rolling back.
4. **Preserve evidence** before restarting or replacing: logs, metrics, dumps, versions. Keep secrets and personal data out of tickets and chat.
5. **Confirm recovery** from the user's side (a real request, error rate back to normal for an agreed period), not from "deployed".
6. **Communicate** facts, impact, next update time. No guesses about cause. Suspected breach or personal data: bring in the security and legal owners at once, do not delete anything, and do not publish; notification deadlines may already run.
7. **Security incident:** contain (revoke sessions and keys, isolate the host), rotate every secret it could reach, look for persistence, keep a chain of evidence. Assume an exposed secret was used.
8. **Close** with an owner and a date for the review.

### Postmortem (within 5 working days for severity 1 and 2)

1. Copy [postmortem-template.md](assets/postmortem-template.md) to `docs/incidents/YYYY-MM-DD-<slug>.md`. Timeline entries cite logs, deploys or messages.
2. Find the cause with `systematic-debugging-workflow`. Then ask: why possible, why not noticed earlier, why recovery took as long as it did, where luck helped.
3. Blameless: describe actions and the information available then. "Human error" is not a cause.
4. Actions: each has an owner, a date, a tracked ticket, a type (prevent, detect, recover) and a check that proves it works. At least one changes a system; "be careful" and "train" do not count alone.
5. Regression test or alert for this failure, proved by triggering it in a test environment. Update the runbook that was missing or wrong.

## Verification

```bash
f=docs/incidents/<file>.md
for h in Impact Timeline Cause Detection Recovery Actions; do grep -q "^## $h$" "$f" || { echo "missing: $h"; exit 1; }; done
if grep -nE '<[^>]+>|TBD|TODO' "$f"; then echo "placeholders left"; exit 1; fi
grep -qE '^\| (prevent|detect|recover) \|' "$f" || { echo "no action"; exit 1; }
```

Run in a script or subshell. Each action's ticket exists and each closed action shows the check that proved it.
