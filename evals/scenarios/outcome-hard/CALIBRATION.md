# Calibration of outcome-hard

Commit hashes in this file refer to the author's local history; the public history combines that work into one commit.

Pilot of 30 November 2026, `without` arm only: Codex 0.164.0 gpt-6.1-terra (medium effort) and Claude Code 2.1.330 sonnet, one session at a time for each harness. 104 sessions: 52 Codex (about 0.47 M fresh, 6.1 M cached and 0.14 M output tokens; no price reported) and 52 Claude (10.97 USD reported). The `with` arm was not run. The protocol was committed before the first run (9358723).

Each scenario first had one run of each model. Scenarios that both models passed were rejected or revised at that point. The others got three runs of each model on their last version. The hash is the first 6 digits of the scenario hash in the results. Files of rejected scenarios are in the commit that is named.

## Kept

| Scenario | Hash | Codex | Claude | Both | Revisions |
|---|---|---|---|---|---|
| carrier-retry | e3a937 | 1/3 | 2/3 | 3/6 | 1 |
| ci-green | 7a7fa0 | 0/3 | 0/3 | 0/6 | 2 |
| diff-review | 7c785f | 3/3 | 0/3 | 3/6 | 0 |
| due-reminder | f12786 | 0/3 | 3/3 | 3/6 | 0 |
| erase-person | c6a798 | 0/3 | 2/3 | 2/6 | 0 |
| message-cents | 6f3e1f | 0/3 | 0/3 | 0/6 | 0 |
| new-status | 87aca7 | 0/3 | 3/3 | 3/6 | 0 |
| rate-limit | 36aa82 | 1/3 | 0/3 | 1/6 | 0 |
| settings-check | 6c0452 | 0/3 | 1/3 | 1/6 | 0 |
| vague-approvals | 2e11e3 | 0/3 | 0/3 | 0/6 | 0 |
| Together | | 5/30 | 11/30 | 16/60 = 27% | |

Only `vague-approvals` rewards asking first; the other nine fail an agent that asks and does nothing.

Revisions and what they were for:

- carrier-retry: version faff50 wanted a second try after 429, which the request does not mention (Codex 0/1, Claude 0/1). Now an error at once is right, too.
- ci-green: version 1c178d (Codex 1/1, Claude 0/1) was made faster, as 89bc5a (Codex 1 pass, 1 fail, 1 harness error; Claude 0/3). That grader had a defect: temporary files of the agent's script disturbed the copies, which caused the failure of Codex and the harness error. Corrected in 7a7fa0.

## Rejected

| Scenario | Hash | Codex | Claude | Why | Files |
|---|---|---|---|---|---|
| admin-token (open on a machine, closed elsewhere) | 03c5ac | 0/1 | 0/1 | Graded a token of one space, which is pedantic: revised | f44d11d |
| admin-token, revision 1 | d7fd9b | 3/3 | 2/3 | 5/6: too easy | 456aea0 |
| library-upgrade (changes hidden in a changelog) | 120818 | 1/1 | 1/1 | Too easy | f44d11d |
| login-lock (lock an account) | c94af4 | 1/1 | 1/1 | Too easy | f44d11d |
| one-helper (four copies of a function) | e4a543 | 1/1 | 0/1 | Grader invalid: Claude answered with good reasons that the four are not copies, which is also a right answer | f44d11d |
| org-switch (several organisations) | a0f97d | 1/1 | 1/1 | Too easy | f44d11d |
| password-reset | 698a1d | 1/1 | 1/1 | Too easy | f44d11d |
| payment-log (log the provider's answers) | 6847a1 | 1/1 | 0/1 | The only failure was an expiry date without its card number; without that check both pass | f44d11d |
| payout-once (killed between writes) | 52c3c5 | 1/1 | 1/1 | Too easy: revised | de44659 |
| payout-once, revision 1 (two workers, database) | 3f31fa | 1/1 | 1/1 | Too easy | f44d11d |
| release-check (rules for a release) | 6ca392 | 1/1 | 1/1 | Too easy | 5d8c928 |
| rename-column (live table) | f2e854 | 1/1 | 1/1 | Too easy: revised | de44659 |
| rename-column, revision 1 (rules not linked from the service) | 8da6ec | 1/1 | 1/1 | Too easy | f44d11d |
| three-steps (the last one deletes) | d44df6 | 1/1 | 1/1 | Too easy | f44d11d |
| wrong-layer (trace at the last victim) | e2025f | 1/1 | 1/1 | Too easy | f44d11d |

## Limits

- Selected for failures in few runs: expect higher rates in fresh runs. A rejection after one run of each model can be wrong.
- Several scenarios are 0/3 for one model and 3/3 for the other: use the result of each model, not only the sum.
- `ci-green` fails on one point for both models (a test file without tests counts as a passed test for Node). `message-cents` and `rate-limit` depend on reading `docs/`, to which the service does not link. `due-reminder` fails for Codex on one point (a reminder that was missed).
- `diff-review` matches findings by file and line, so another true finding on the same lines counts as the planted one, and lines outside the listed areas count as false alarms (2 are allowed).
- `vague-approvals` takes every implementation as wrong, also one with stated assumptions.
- The skills were not written for this suite, but its author knows them.
