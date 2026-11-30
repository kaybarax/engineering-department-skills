# Working with engineering-manifest.json

Define this first; a function works in Bash and zsh, a variable holding two words does not in zsh. Run from the project root, or pass `--file`.

```bash
manifest() { node "<skill-dir>/scripts/manifest.mjs" "$@"; }
```

| Moment | Command |
|---|---|
| New project | `manifest init --project acme --lifecycle greenfield --topology standalone` |
| Existing project without a manifest | `manifest init --project acme --lifecycle brownfield`, then record what exists |
| Start or resume a session | `manifest next` |
| After hand-editing, and in CI | `manifest validate` |
| A service exists or changes | `manifest record service api --status active --port 3001 --live /health/live --ready /health/ready --env DATABASE_URL` |
| A skill finishes | `manifest record skill <name> --files a,b --run "bash scripts/verify.sh" --summary "<result in one line>"` |
| A stage is done | `manifest record stage walking-slice --run "bash scripts/verify.sh" --summary "<result>" --status passed` |
| A design stage is done: your choice, why, what you assume | `manifest record stage requirements --document docs/spec.md --summary "<one line>" --rationale "<choice and why>" --assumptions "<a>;<b>" --status passed` |
| A decision was made | `manifest record decision <id> --title "<text>" --alternatives "a;b" --rationale "<why>" --assumptions "<a>;<b>" --status accepted` |
| The user asks to approve a stage | `manifest record stage <id> --approval-required true` |
| An older manifest still asks approval for a design stage and the user did not ask to approve it | the stage command above with `--approval-required false` |
| The user approved a document | `manifest record stage requirements --document docs/spec.md --summary "<one line>" --approved-by <name> --approval "<their words, naming the stage or document>" --decision approved --status passed` |
| The user said no, or withdrew an approval | `manifest record stage requirements --approved-by <name> --approval "<their words, naming it>" --decision rejected` |
| Tests already fail and the user agrees to go on | `manifest record known-failures --run "npm test" --tap --summary "<result>" --approved-by <name> --approval "<their words, saying known failures>" --decision approved` |
| A capability is added | `manifest record stage billing --title "Billing" --kind build --depends-on walking-slice --required-by breadth` |

Rules the tool enforces:
- `passed` needs passed (or approved-as-skipped) dependencies, recorded approval where required, evidence of the right kind, and exit 0 on the latest run of every recorded command.
- A failing `--run` is kept as evidence and the stage stays open. A failure on a passed stage reopens it.
- Commands that cannot fail (`true`, `echo`, `|| true`, `--version`) and values that look like secrets are refused.
- `--run` uses `bash -o pipefail`, so `npm test | tail -5` fails when the tests fail; without bash nothing is recorded. `;`, line breaks, `&`, `|| <another command>` and an inner `sh -c` with a pipe are refused, because they can hide a failure: join checks with `&&` or put them in a script.
- Recorded commands that could hide a failure (older evidence) are listed by `validate`; run them again.
- **Rationale** (`--rationale` with `--assumptions`, `none` if none) is the agent's own reason. It passes design stages and any stage with `--rationale-required true`; a recorded approval passes them too. It holds no name and never counts as an approval. `validate` lists assumptions the user has not confirmed.
- **Kind**, required for a new stage, decides the gate: `design` (a choice; rationale), `build` (local work; evidence), `release` (leaves this machine or changes a shared system; approval), `other` (approval). It can only be tightened to `release`.
- **Approval** cannot be switched off for kind `release` and `other`, for a release-like id whatever its kind (deploy, ship, prod, launch, rollout, publish, cutover, migration, dns and their forms; not `release-notes`, `deploy-plan` and the like), or when the user asked (`approvalRequestedBy`). Only an approval that an older `init` put on `requirements`, `architecture` or `adoption-plan` may become a rationale.
- The title of a stage that needs approval is fixed, and `--title` is refused together with an approval.
- If a document changes, its rationale is removed: state it again with the new version. A rejection stays until the user answers again.
- Skipping a stage needs a reason and the user's words.
- An approval must name the stage id, its title or the document. "Yes" or an approval of something else is refused: ask again, naming it. Never complete the user's words yourself.
- `--decision approved|rejected` is what the user decided; the words alone approve nothing. Unclear answer: ask, do not choose. Words that read like a refusal cannot be recorded as approved. A rejection reopens a passed stage and blocks it until a new approval. An approval from before `--decision` existed warns and passes no stage: ask again.
- `breadth` and `increments` pass only with at least one passed stage of their own, and when no task of the recorded plan is open. `next` lists the open tasks and the command to re-run.
- `--needs-env A,B` records the names of variables a command needs to run again. Values never go in the manifest.
- If an approved document changes, `validate` warns; recording the new version removes the approval and the rationale.
- Changing only `- Status:` lines of a plan is not a change of the document.
- Writes are locked and atomic. An invalid result is never written.

## Versions

`init` writes `schemaVersion` 2. A version 1 file stays 1 until something new is recorded (a kind, a rationale, a user-requested approval); then it becomes 2, every stage gets a kind, and the tool says so. Copies of the tool from before version 2 refuse such a file with "newer than this tool understands": update `engineering-contract` in every place it is installed (project skill folders, user folders, plugins) at the same time, and in CI. A release-like stage that an older tool passed without approval makes `validate` fail; any `record` reopens it, and it passes with the user's approval.

## Known failures

For a project whose tests fail before you start. Show the user each failing test; only their yes creates the record.

- It belongs to one exact command, without `&&`, `;` or `|` and not `verify.sh`: in a chain, a failing test hides the checks after it. Record lint, types and build as separate evidence.
- Results come from a JUnit report (`--junit <ignored path>`, must be written by that run) or TAP on standard output (`--tap`; Node: `node --test --test-reporter=tap`). Without readable results nothing counts.
- A later `--run` of the same command counts only if every failing test is in the set, the exit code is the same, no fewer tests ran and no more were skipped. A test is identified by file or class and name, so renaming a failing test counts as new.
- When a test is fixed or added, the set tightens by itself and is printed. A fixed test may not fail again.
- Anything worse needs `--replace` and a new approval. `validate` and `next` print the accepted failures every time.
- Report it as "N known failures, unchanged", never as "tests pass".

Use `--run` (captured). `--command` with `--exit-code` (reported) is only for checks this machine cannot run, and `validate` says so.

`extensions.<skill-name>` holds anything else a skill must share; edit it by hand, then `validate`.

Not a security boundary: anyone who can edit the file can write false evidence. Reviewers re-run the recorded command.

Tests for the tool: `node --test <skill-dir>/scripts/manifest.test.mjs`.
