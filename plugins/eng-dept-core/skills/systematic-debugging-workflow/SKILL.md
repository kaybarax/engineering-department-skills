---
name: systematic-debugging-workflow
description: "Use when something is broken, failing, flaky, slow or 'works on my machine': reproduce it, find the cause with evidence, fix the cause with a regression test, and stop guessing after three failed attempts."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Systematic Debugging Workflow

## Purpose & When to Use

Any wrong behaviour: failing test, error, wrong output, performance drop, broken build. If users are affected in production now, start with `incident-response-postmortem` (reduce harm first), then return here.

**No fix before the cause is shown by evidence.** Not knowing is an acceptable report; a guess presented as a cause is not.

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

1. **Reproduce.** Exact command, input, environment, full error. Run it twice. Not reproducible: collect more (logs, versions, timing), do not patch. Sometimes failing: run it 20 times and record the rate.
2. **Read** the whole error and stack from the first failure, not the last. Open each of your own frames in the source.
3. **What changed?** `git log --oneline -15 -- <path>`, lockfile, configuration, data, environment. A good commit exists and the check is scripted:
   ```bash
   git bisect start <bad> <good> && git bisect run <command>   # exit 0 good, 1-124 bad, 125 skip
   git bisect reset
   ```
   Run bisect on a clean tree or in a separate worktree.
4. **Narrow.** At each boundary (client, gateway, service, database, external call) compare what went in and what came out, until one step has good input and bad output. Compare with a similar case that works.
5. **One hypothesis**, written: "X causes this because Y; if so, Z will be visible." Test Z with one change or one log line. Wrong: undo the change and write the next one.

   | Attempt | Hypothesis | Test | Result |
   |---|---|---|---|

6. **After three wrong hypotheses, stop.** Report the table, what is ruled out, and what access or information would help; do not ship a guess. Question the design, not only the line.
7. **Fix the cause** where the bad value is created, not where it is noticed. Failing regression test first (`test-first-development`). State why the fix belongs there and what it follows or reuses; no answer is awaited for a local, reversible fix. One fix, no extra refactoring. Search for the same mistake elsewhere and list the hits.
8. **Remove** debug logs, temporary flags and test data.

**Not fixes:** a retry or longer timeout without a known cause, catching and ignoring, a sleep, a null check that hides the missing value, skipping the test, clearing a cache with no explanation, pinning an old version without naming the defect.

## Verification

- The reproduction from step 1 now passes; for a sometimes-failing case run it at least three times as often as it took to fail before, and give both rates.
- The regression test is proved with `prove-red.sh` from `test-first-development`.
- The full suite matches or improves on the baseline.

Report: symptom, cause with evidence, fix, regression test, same mistake elsewhere, anything still unexplained.
