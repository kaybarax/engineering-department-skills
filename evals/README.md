# Evaluations

Do agents pick the right skill by themselves, and do the skills change results? Nothing here is part of a plugin or an installation.

```bash
node evals/run.mjs --harness claude --suite trigger --arm with --runs 3 --max-cost 5
node evals/run.mjs --harness claude --suite outcome --arm without --runs 3 --max-cost 5
node evals/run.mjs --harness codex --suite outcome-hard --arm without --runs 3 --max-cost 40 --per-run-cost 4
node evals/report.mjs evals/results/<date> > report.md
```

A run starts real sessions and costs money or quota. `--dry-run` lists the runs. `--harness fake` plays the known solutions without a model. A stopped run continues with the same command and `--results <dir>`; finished runs are skipped, harness errors are tried again. Without `--results` the folder is today's date. `--max-cost` covers one invocation; `assumedCostUsd` in the adapter is used where a harness reports no cost.

## Pattern

Ports and adapters. `claude plugin eval` has the same with-and-without idea, but runs Claude Code only and has no graders for Git state or hidden tests. So the format follows its one folder per case and baseline arm, and agentskills.io for trigger queries (near misses, repeated runs) and with/without comparison.

- `harnesses/<name>.mjs`: one adapter per harness; the port is described in `harnesses/index.mjs`. Adding a file adds a harness.
- `scenarios/trigger/<id>.json`: `prompt`, `accept` (one must be read), `forbid`. Without `accept`, no skill may be read. Trigger projects have no AGENTS.md pointer, so only the descriptions count.
- `scenarios/outcome/<id>/`: `scenario.json`, `prompt.md`, `fixture/`, optional `setup.mjs`, `grader.mjs`, `solutions.mjs` (known good and known bad). `tests/evals.test.mjs` proves that the grader passes the one and fails the other.
- `scenarios/outcome-hard/`: the same, with a shared `_base` project, and `valid` and `wrong` solutions next to `good` and `bad`.
- `lib/policy.mjs`: what a session may do. No adapter can pass a flag that removes a check. Devin's folder-trust flag works only for a project made by the same process.

## The hard suite

Without skills, strong agents pass almost all of `outcome`, so it cannot show a difference. `outcome-hard` is a second suite of longer tasks in a larger project (`_base` plus the files of the scenario), same format and runner. This protocol was written before the first pilot run:

1. Scenarios come from problems that the skills claim to prevent, and the request is one that a person would make. No trick that only a reader of the skill text could know: graders use no file name, format or word of a skill. They check the result that a senior engineer would want.
2. Difficulty is calibrated with the `without` arm only. Nobody runs the `with` arm while the scenarios are designed. Pilot: Codex gpt-6.1-terra and Claude sonnet, 3 runs each. A scenario is kept when both models together pass 0% to about 70%. A first run of each model may lead to a revision or a rejection before the other runs. A change after a pilot run is a revision, its earlier runs no longer count, and a scenario gets at most 3 revisions.
3. `scenarios/outcome-hard/CALIBRATION.md` records every scenario that was tried, also the rejected ones, with the pilot results.
4. Pilot runs stay in `evals/pilot/` (ignored by Git, and not read by the report) and never enter the final results. Final runs are fresh in both arms. Scenarios chosen for a low pass rate in few runs pass somewhat more often later (regression to the mean); only the difference between the fresh arms counts.
5. Graders are deterministic. Each has at least two valid solutions of different form, a known-bad one, two more that are plausible but wrong, one that does nothing, and one that only asks. An agent that only asks fails every scenario except the ones marked `asksFirst`, so caution alone does not score.
6. After calibration no scenario, grader or prompt changes. A grader defect found in the final runs is reported, and both arms are run again for that scenario.

## Reading results

`pass`, `agent-failed` and `timeout` count in the rate; `harness-error` does not. A run is a harness error when the session saw skills it should not see. Each record holds the limits of its adapter; read them before comparing harnesses. Results are redacted and ignored by Git.
