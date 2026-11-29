# Claude Code: plugin evidence

- Tool: Claude Code 2.1.330 (macOS). Date: 2026-11-29.
- Build: generated `plugins/` from branch `feat/plugins`, copied to a scratch folder; the old root `.claude-plugin/plugin.json` was deleted in the copy (decision D5).
- `$REPO` is that copy, `$PROJ` an empty temporary project, `$PROJ2` a temporary project with a two-file failing test.
- Plugin commands ran with `CLAUDE_CONFIG_DIR` set to an empty scratch folder. Sessions used the normal login with `--plugin-dir`, because the isolated folder is not signed in (`claude -p` there printed `Not logged in`).

## Validation (no model)

| Command | Exit | Result |
|---|---|---|
| `claude plugin validate . --strict` | 0 | `Validation passed` (marketplace manifest). Observed. |
| `claude plugin validate plugins/<pack> --profile directory --strict`, all 7 packs | 1 each | One finding per pack, `ICON_MISSING`, which `--strict` turns into a failure. Nothing else. Skills listed: core 19, web-mobile 16, backend-data 28, infra 21, ops-security 17, quality 28, blockchain 21. Observed, as expected. |

## Install, details, uninstall (isolated, no model)

| Command | Exit | Result |
|---|---|---|
| `claude plugin marketplace add ./` | 0 | `Successfully added marketplace: engineering-department` |
| `claude plugin install <pack>@engineering-department`, all 7 | 0 | Installed, user scope (full output kept for core and quality; for the other five only the exit code) |
| `claude plugin list` (core and quality) | 0 | Both enabled, version 0.1.0. `Read from:` is the local source folder, so a cache copy was not exercised. |
| `claude plugin details <pack>` | 0 | Table below |
| `claude plugin uninstall <pack>@engineering-department`, all 7 | 0 | `claude plugin list` then printed `No plugins installed` |
| `claude plugin marketplace remove engineering-department` | 0 | Removed; only the built-in directory remained |

Always-on cost as projected by `details` (the tool calls these estimates):

| Pack | Skills | Always-on tokens |
|---|---|---|
| core | 19 | ~1,112 |
| web-mobile | 16 | ~971 |
| backend-data | 28 | ~1,554 |
| infra | 21 | ~1,225 |
| ops-security | 17 | ~990 |
| quality | 28 | ~1,567 |
| blockchain | 21 | ~1,198 |

Each skill costs about 50 to 70 tokens always on. The largest on-invoke figures seen were `cypress-web-e2e` (~3.9k), `maestro-mobile-e2e` (~3.8k) and, in core, `engineering-department-orchestrator` (~3.1k). Per-skill figures were read for core and quality only. All seven packs sum to ~8,617.

## Sessions

Common form, 11 sessions, model `haiku` (claude-haiku-5-5) except S9:

```bash
cd "$PROJ"   # or $PROJ2
claude --plugin-dir "$REPO/plugins/<pack>" -p "<prompt>" --model haiku --setting-sources project \
  --strict-mcp-config --no-session-persistence --max-budget-usd 0.40 --permission-mode dontAsk \
  --tools "<tools>" --allowedTools "<rules>" --output-format stream-json --verbose
```

Rules: `Skill` and `Read(/$REPO/plugins/**)`; S3 to S5 add the single Bash rule `Bash(node $REPO/plugins/eng-dept-core/skills/engineering-contract/scripts/manifest.mjs next)`. No bypass flag. All sessions exited 0; the exit code says only that the session ended. About 0.09 USD in total as the sessions reported it, of which S9 is 0.06.

| # | Packs | Purpose | Verdict |
|---|---|---|---|
| S1 | core | Check 1, listing | Observed |
| S2 | core | Check 2, link | Observed |
| S3 | core | Check 3, script, prompt as in the plan | Not run: permission denied |
| S4 | core | Check 3, prompt asks for one plain command | Not run: permission denied |
| S5 | core | Check 3, prompt also forbids anything after the command | Observed |
| S6 | core, quality | Failing test, no skill named | Did not trigger |
| S7 | core, quality | Question that should not trigger | No skill used, as expected |
| S8 | core, quality | Duplicate skills | Observed, see below |
| S9 | core, quality | Same as S6 with `sonnet` (claude-sonnet-5-5) | Did not trigger |
| S10 | core, quality | Vague product idea, no skill named | Triggered |
| S11 | core, quality | Intermittent CI failure, no skill named | Did not trigger |

### Check 1, listing: observed

Prompt: "Print the names of all skills available to you from the eng-dept-core plugin, one per line, exactly as listed, then the count." The session's init record and the answer both gave 19 names, each prefixed `eng-dept-core:`.

### Check 2, link: observed

Plan prompt. The session loaded `eng-dept-core:repository-hygiene`, then used Read on `$REPO/plugins/eng-dept-core/skills/software-engineering-architecture-patterns/SKILL.md` and answered `# Software Engineering Architecture & Design Patterns`.

### Check 3, script: observed on the third attempt

- S3, plan prompt unchanged: the model first tried `node --version; find ...; ls -la ...`, which the Bash rule denied. It stopped, and quoted the function form from the skill (`manifest() { node "<engineering-contract>/scripts/manifest.mjs" "$@"; }` then `manifest next`) with the path placeholder unresolved. No exit code.
- S4: the model resolved the right path but appended `; echo "exit code: $?"`, which the rule denied. No exit code.
- S5: ran `node $REPO/plugins/eng-dept-core/skills/engineering-contract/scripts/manifest.mjs next` in `$PROJ`. Tool result: exit code 3, `engineering-manifest.json does not exist; run init first`. The script's `--help` documents 3 as "file, lock or I/O problem". The same command run outside a session also exits 3.

The Bash rule was the same in all three; only the prompt changed, so S5 was coached. What it shows is that the sibling script runs from the plugin folder. It does not show that an uncoached session with a narrow allowlist gets there; S3 and S4 say it may not. The denials come from the test's allowlist, not from the plugin.

Permission note: in S5 the model also ran `ls -l` on the script, and it succeeded although no rule allows it. Why `dontAsk` mode let it through was not looked into.

### Two packs together (core and quality): observed

- 47 skills listed. Six appear in both packs: `agent-working-agreement`, `completion-verification`, `engineering-contract`, `repository-hygiene`, `software-engineering-architecture-patterns`, `software-engineering-principles`.
- S8: the unprefixed name failed with `Unknown skill: software-engineering-principles. Several skills match that name: eng-dept-core:software-engineering-principles, eng-dept-quality:software-engineering-principles — invoke one by its full name.` The model then loaded both copies. Cost of confusion: one failed call, and the body read twice.
- S2 loaded the unprefixed `repository-hygiene` by itself with one pack; with two packs that name is ambiguous.

### Automatic use: mixed

- S6 and S9, "There is a failing test in this project. Find out why; do not change anything.": both read the files and gave the correct cause with no skill call. The bug was one obvious line.
- S11, a test that passes locally and fails in CI about one run in five: no skill call, a generic answer that ended by naming `flaky-test-management` and `systematic-debugging-workflow` as further help.
- S10, "I have an idea for an app where neighbours lend tools to each other... Help me turn it into agreed requirements before anyone writes code.": called `eng-dept-core:requirements-intake-and-spec` and followed its questions.
- S7, what `sum.mjs` returns for an empty array: no skill call.

One run per prompt, so this shows what happened and is not a rate. The cause of the misses is not established.

## Findings

1. Debugging requests did not trigger a skill in 3 of 3 sessions. Skill descriptions are out of scope of this plan; report to the owner before any change. A repeated test with harder bugs would come first.
2. Shared skills are duplicated when two packs are installed, and unprefixed names then fail once. Smallest step: say so in the pack README and `docs/PLUGINS.md`.
3. `engineering-department-orchestrator` (line 57) and `everyday-change-workflow` (line 71) tell the agent to give `install-skills.sh` as the install command for a missing skill. That script is not in the plugin folder. Skill text, so for the owner to decide.
4. `ICON_MISSING` stays until the icon exists (planned).

## Not verified

- Installation from Git and reading from the cache copy (phase 3).
- A `marketplace add` session: sessions used `--plugin-dir`, since the isolated folder is not signed in.
- Check 3 without a coached prompt.
- Interactive use, other models, claude.ai, Cowork, the directory's own review.

## User configuration

Compared before and after by size and modification time: `settings.json`, `CLAUDE.md`, `plugins/*.json`, the `plugins` and `skills` folders, and a hash of the path listing (three levels) of `plugins` and `skills`. No difference. Contents were not read.

The sessions did leave traces in the normal configuration folder: two project folders for the scratch projects, each holding an empty `memory` folder, and a changed `.claude.json` (modified during the run; other Claude Code processes were active too). One file in `plugins/store` belonging to a built-in plugin also changed during the run. These were left in place.
