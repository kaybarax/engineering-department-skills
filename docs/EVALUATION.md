# Evaluation results

Date: 2026-11-29 and 30. Suite, protocol and graders: [evals](../evals/README.md). Core process skills, installed into disposable projects. Counts are passed runs; small numbers, so treat differences of a few runs as noise.

## Does the agent pick the right skill by itself?

24 requests (16 that need a skill, 2 near neighbours, 6 that need none). Descriptions only, no pointer in `AGENTS.md`.

| Harness, model | Right choice |
|---|---|
| Codex 0.164.0, gpt-6.1-terra | 72 of 72 |
| Antigravity 1.5.20, Gemini 3.8 Flash medium | 41 of 45 (2 timeouts; 3 more ended by the harness) |
| Devin, SWE-2.1 medium | 43 of 48 (5 timeouts) |
| Claude Code 2.1.330, Sonnet | 47 of 72 |
| Claude Code 2.1.330, Haiku | 31 of 72 |

Claude used the skills for requirements, planning, take-over and "is it done", and did debugging, reviews and small changes without them. It never read a skill where none was needed. A second, held-out set of 20 requests gave Sonnet 6 of 36 positives. Rewritten descriptions raised that to 26 of 36, but Codex then read a skill on more requests that need none (13 of 19 right before, 8 of 19 after), so the rewrite was not adopted.

## Do the skills change the result?

**Easy suite** (12 small projects). No measurable difference: these models solve almost all of them without skills.

| Harness, model | With | Without |
|---|---|---|
| Codex | 35 of 36 | 33 of 36 |
| Claude Sonnet | 34 of 36 | 33 of 36 |
| Claude Haiku | 33 of 36 | 33 of 36 |
| Devin | 20 of 24 | 20 of 24 |

Antigravity is left out: its sandbox ended too many sessions on refused commands (10 of 11 completed runs passed with, 17 of 19 without).

**Hard suite** (10 larger projects, chosen because models without skills often fail them).

| Harness, model | With | Without |
|---|---|---|
| Codex | 13 of 30 | 5 of 30 |
| Claude Sonnet | 14 of 30 | 10 of 30 |
| Codex, again with, after one skill text was corrected | 11 of 30 | not repeated |
| Codex, 0.2.0 candidate, explain instead of stopping (`9a2011d`) | 11 of 30 | not repeated |
| Codex, 0.2.0 candidate, after review fixes (`9b632e6`) | 10 of 30 | not repeated |

The last two show no measurable change from 0.1.2. Release 0.2.0 differs from `9b632e6` only in working rule 8, the reply form of two skills and documents; the hard suite was not run again for it.

**Reuse probe** (0.2.0, Codex, one small project with near-duplicate notification channels, 3 runs each, not blinded, made after the skill text): copies of the same validation were 1 in all 3 runs with skills and 4 in all 3 without. Two earlier drafts of the text gave 1, 1, 1 and 1, 4, 1. With the final text all 3 replies had the `Why this path:` line; it described the reason and the reuse, but mostly did not name a principle.

Reading: more passes with skills on both, suggestive and not proof. A naive test gives p = 0.05 for Codex and 0.43 for Claude, and runs of one project are not independent, so the real uncertainty is larger. About 40% of the gain (5 of 12 runs) is one project, where the skills make the agent ask before building a vague payment feature (3 of 3 and 2 of 3 with; none without). On that project building anything counts as wrong, which is debatable. Four of the ten projects were never solved by Codex in either arm. With skills, runs used about 1.4 (Claude) to 2.6 (Codex) times the fresh input tokens.

**What went worse with skills:** Codex declined the data-erasure project in most runs and changed nothing, where a careful partial solution was wanted. In two of the 30 runs it stopped only because a recommended skill was not installed. That rule is corrected; the correction did not change the total.

## Corrections made after looking at failures

- Two graders of the easy suite failed correct work (a listed script counted as run; an unrecognised wording). Both runs had skills; they are counted as passed above, and the graders are fixed.
- Codex questions in an earlier message were not recorded. Three runs of the approval project were wrongly failed; that project was run again in both arms with the fix, and the new runs replace the old.
- Only failed runs were inspected, so a wrong pass may remain.

## Limits

- One model per harness (two for Claude), 2 or 3 runs each, one machine, often overloaded, which adds timeouts.
- The author of the hard suite knew the skills. Projects were selected on runs without skills, so the fresh baseline may be somewhat higher by chance; both arms were run fresh.
- User-level settings could not all be switched off: the owner's global Codex instructions load in both arms (one run followed an e-mail rule in them); Antigravity keeps user plugins; Devin ran without `AGENTS.md` and without a shell sandbox. Codex and Antigravity cannot commit in their sandbox.
- Only core process skills were measured. Nothing here says anything about the technical skills.
