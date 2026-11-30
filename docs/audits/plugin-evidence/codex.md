# Codex: plugin evidence

- Tool: codex-cli 0.164.0 (macOS). Date: 2026-11-29.
- Build: same copy as in [claude-code.md](claude-code.md).
- All plugin, prompt and session commands ran with `CODEX_HOME` set to an empty scratch folder. It is not signed in: `codex login status` printed `Not logged in`, exit 1.

## Install (isolated, no model)

| Command | Exit | Result |
|---|---|---|
| `codex plugin marketplace add . --json` | 0 | `"marketplaceName": "engineering-department"`, `"alreadyAdded": false` |
| `codex plugin add eng-dept-core@engineering-department --json` | 0 | Version 0.1.0, `installedPath` `$CODEX_HOME/plugins/cache/engineering-department/eng-dept-core/0.1.0` |
| `codex plugin add eng-dept-quality@engineering-department --json` | 0 | Same form |
| `codex plugin list --json` | 0 | Both `installed` and `enabled` |
| `codex plugin add` for the other five packs | 0 each | JSON not kept |
| `diff -r plugins/eng-dept-core <installedPath>` | 0 | The cache copy is identical |
| `codex plugin remove` for each pack, then `marketplace remove` | 0 | The isolated `config.toml` was empty afterwards (exit codes recorded for six packs and the marketplace; for core the JSON confirmation) |

Does Codex accept `.claude-plugin/marketplace.json` unchanged? Yes, observed: the copy has no `.agents/plugins/marketplace.json`, and the marketplace, list and add commands worked. No extra target is needed for a local source.

## Listing as the model would see it (no model)

`codex debug prompt-input "hello"` renders the model-visible input without a request. Exit 0.

| Packs installed | Skills listed | Skills section, characters | Mean entry length |
|---|---|---|---|
| core | 19 | 7,714 | 284 |
| core, quality | 47 | 15,566 | 277 |
| all seven | 150 | 22,252 | 131 |

- Names carry the prefix `eng-dept-core:` and so on. Paths resolve to the cache through a roots table.
- Check 1 from this input: 19 core names present. This is the rendered input, not a session's answer.
- With one or two packs the sampled descriptions were whole. With seven the two sampled descriptions were cut to about 30 characters (`Use when starting any engineering task`, `Use when an AI agent should turn GitHu`), so the model sees less to choose from. The exact budget was not looked up.
- Duplicates: each pack's copy of a shared skill is listed separately under its own prefix.

## Sessions

`codex exec --ephemeral -s read-only --skip-git-repo-check "Print the names of all skills from eng-dept-core."` with the isolated `CODEX_HOME` failed: `401 Unauthorized: Missing bearer or basic authentication`, after five reconnects. The pipeline's exit code was not captured. No model output.

No mode was found that uses the owner's sign-in without installing into the user folder: `codex exec --help` says authentication uses `CODEX_HOME` even with `--ignore-user-config`, and it lists no plugin folder option. Copying or linking the sign-in file was not allowed and was not tried.

## Verdicts

| Check | Verdict |
|---|---|
| Marketplace add, plugin add, list, remove | Observed |
| `.claude-plugin/marketplace.json` accepted unchanged | Observed |
| 1 Listing, in the rendered model input | Observed |
| 1 Listing, in a session | Not verified: needs the owner's OK to install into `~/.codex` |
| 2 Link | Not verified: same reason |
| 3 Script | Not verified: same reason |
| Automatic use of a skill | Not verified: same reason |
| Install from Git | Not verified: phase 3 |

## Findings

1. With all seven packs, descriptions are cut short. Smallest step: say in `docs/PLUGINS.md` to install the packs a project needs.

## User configuration

`config.toml`, `AGENTS.md`, `plugins`, `plugins/cache` and `skills` in the user's Codex folder: size, modification time and path listing unchanged. Database, log and cache files there changed during the run, while the Codex desktop app and other Codex processes were running. `codex --version` and some `--help` calls ran without the isolated `CODEX_HOME`.

## Addendum: sessions from the public repository (2026-11-29, later)

Supersedes "Sessions" and the matching "not verified" items above. Codex 0.164.0, `eng-dept-core` 0.1.0 installed from GitHub by the owner into their own configuration. `$CACHE` is the plugin's cache folder. Form: `codex exec -m gpt-6.1-terra --ephemeral -s read-only --skip-git-repo-check --json "<prompt>"` in temporary projects. The model was set on the command line because the configured one is not available to the account.

| Check | Prompt | Observed |
|---|---|---|
| 1 listing | List all skills starting with eng-dept-core | 19 names, prefix `eng-dept-core:` |
| 2 link | Load `repository-hygiene`, follow its link | Read `$CACHE/skills/software-engineering-architecture-patterns/SKILL.md`, right heading |
| 3 script | Follow the orchestrator to its first command and run it | `node "$CACHE/skills/engineering-contract/scripts/manifest.mjs" next`, exit 3 as documented. First attempt, not coached |

Automatic choice, no skill named:

| Request | Skill read |
|---|---|
| A test fails and totals are wrong, find out why | `systematic-debugging-workflow`, `agent-working-agreement`; cause found, no file changed |
| Review my uncommitted changes | `code-review-workflow`, `agent-working-agreement` |
| App idea, agree requirements first | `requirements-intake-and-spec` |
| CI fails one run in five, passes locally | `systematic-debugging-workflow`, `agent-working-agreement` |
| Production is down since a deploy | `incident-response-postmortem` |
| What does HTTP 409 mean | none, as intended |
| What does this function return for an empty list | none, as intended |

Five of five and two of two. One run per prompt on one model, so this is not a rate. 10 sessions that reached the model; one earlier attempt failed on the configured model. Only the core pack was installed; other plugins and skills of the owner were present.
