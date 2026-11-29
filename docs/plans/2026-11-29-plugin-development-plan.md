# Plugin development plan

Date: 2026-11-29. Basis: [plugin distribution research](2026-11-29-plugin-distribution-research.md). This is a plan only. Nothing here has been built.

Goal: the skills stay exactly as they are and stay usable as plain skills. Next to them, the repository produces themed "Engineering Department" plugins from the same skills, installable from this repository and submittable to each vendor's public directory.

Rules that bind every task: `AGENTS.md`, `docs/AUTHORING.md`, and Kevin's engineering design rules (plug and play, best-fit established pattern with reasons, ordinary later changes must not break the integration, stop and re-analyse if it needs a lot of glue). No task edits anything under `skills/`. Every public action is a separate approval by Kevin (section 6).

## 1. Decisions needed from Kevin first

| # | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Shape of the plugin | Several self-contained themed plugins ("packs"), each a set of departments plus its `metadata.requires` closure. Not one 115-skill plugin, not a router. | One pack fits every known listing budget and file limit. All 127 relative references between skills stay inside a pack (measured). No skill changes. |
| D2 | Pack list | Seven packs: core, web-mobile, backend-data, infra, ops-security, quality, blockchain (table in research section 2) | Follows the existing departments. Blockchain is isolated because of directory policies. |
| D3 | Names | Identifiers `eng-dept-core`, `eng-dept-web-mobile`, `eng-dept-backend-data`, `eng-dept-infra`, `eng-dept-ops-security`, `eng-dept-quality`, `eng-dept-blockchain`. Display name of the core pack: "Engineering Department: Core". Marketplace name stays `engineering-department`. | OpenAI requires `plugin:skill` to be 64 characters or fewer; the longest skill name is 42, so a plugin name can have at most 21. `engineering-department` has 22. One name on all platforms avoids a mapping. |
| D4 | Where the plugins live | Same repository, generated and committed under `plugins/<pack>/` | Plain relative marketplace paths work for every vendor. Same pattern as `catalog.json`. Cost: skill files exist twice in the repo. |
| D5 | Remove the root all-in-one plugin (`.claude-plugin/plugin.json`) | Yes | It loads all 115 skills, which exceeds the budgets, and nothing is published yet. `install-skills.sh --all` still installs everything. |
| D6 | Icon | Kevin supplies one square PNG, 1024 x 1024, under 2 MB, as `shared/plugin-icon.png` | Anthropic sets the listing icon once, at first submission. OpenAI, Antigravity and Cursor also want a logo. |
| D7 | Privacy and support | Add a short `PRIVACY.md` (the plugins are static files, collect nothing, and contact no service) and use GitHub issues as the support channel. Kevin approves the wording. | OpenAI guidelines and Cursor terms ask for a privacy policy; Anthropic asks for a support channel. |
| D8 | Blockchain pack | Generate it and offer it from this repository's marketplace. Do not submit it to Anthropic or OpenAI. | Anthropic: "We do not generally allow cryptocurrency software". OpenAI prohibits enabling crypto transfers. |
| D9 | Public submissions | Core pack first. Order: own marketplace, Anthropic directory, OpenAI directory, Cursor, Antigravity, Devin. Other packs only after the core pack is accepted somewhere. | Most value and least friction first. Each submission is its own approval. |
| D10 | Real-harness tests | Allow local sessions in Claude Code and Codex that load the generated plugins (model usage is billed to Kevin's accounts) | No harness has ever been observed loading these skills. This is the acceptance evidence. |
| D11 | First release version | Keep `0.1.0`, tag `v0.1.0` | `package.json` is the single version. |
| D12 | Deferred platforms | Leave out awesome-copilot, the Gemini CLI gallery, the VS Code Marketplace and npm | awesome-copilot's lint has rejected references that leave a skill folder, so it is expected to need skill changes. The others add cost for little reach. Copilot and VS Code users can still add this repository as a marketplace. |

If D1, D3 or D4 is decided differently, sections 2 to 4 must be revised before development starts.

## 2. Target architecture

Pattern: one canonical model, one generator, one small emitter per vendor (ports and adapters), and a `--check` drift mode. This is how the repository already produces `catalog.json`. A vendor attaches through one emitter file; nothing else knows vendor formats.

```text
skills/<name>/                         source of truth, unchanged
package.json                           the single version
shared/plugin-packs.json               NEW source: packs (departments, names, listing text) and marketplace metadata
shared/plugin-readme.template.md       NEW source: README template for a plugin folder
shared/plugin-icon.png                 NEW source: icon (from Kevin)
PRIVACY.md                             NEW (if D7 is approved)

scripts/build-plugins.mjs              NEW entry point: writes the generated tree; --check reports drift, writes nothing
scripts/lib/plugins.mjs                NEW pack model, checks, file plan, write, check
scripts/lib/plugin-targets/index.mjs   NEW ordered list of targets
scripts/lib/plugin-targets/agent-plugins.mjs   NEW emits plugins/<pack>/plugin.json (Agent Plugins 1.0.0)
scripts/lib/plugin-targets/claude.mjs          NEW emits plugins/<pack>/.claude-plugin/plugin.json and .claude-plugin/marketplace.json
scripts/lib/config.mjs                 CHANGED: plugin limits as named constants

plugins/<pack>/                        GENERATED and committed, never edited by hand
  plugin.json                          Codex and ChatGPT, Copilot, VS Code, Cursor, Antigravity, Devin
  .claude-plugin/plugin.json           Claude Code and the Anthropic directory; Devin
  README.md  LICENSE  NOTICE
  assets/icon.png
  skills/<skill>/...                   byte-for-byte copies: the pack's skills plus their requires closure
.claude-plugin/marketplace.json        GENERATED: one entry per pack, source ./plugins/<pack>
.claude-plugin/plugin.json             REMOVED (D5)
.gitattributes                         NEW: plugins/** linguist-generated=true

tests/plugins.test.mjs                 NEW
tests/plugin-targets.test.mjs          NEW
docs/PLUGINS.md                        NEW maintainer guide: packs, adding a target, release, submission checklists
docs/audits/plugin-evidence/<harness>.md   NEW: what each real harness was observed doing
```

Added later, only when its phase is approved: `scripts/lib/plugin-targets/cursor.mjs`, `scripts/lib/plugin-targets/antigravity.mjs`, `scripts/pack-plugins.sh`.

### 2.1 Contracts between lanes

These are fixed so that lanes A and B can work at the same time.

`shared/plugin-packs.json`:

```json
{
  "marketplace": { "name": "engineering-department", "description": "<one sentence>", "owner": { "name": "<owner>" } },
  "author": { "name": "<author>", "url": "<profile or repo URL>" },
  "repository": "<https URL of this repository>",
  "homepage": "<https URL>",
  "supportUrl": "<https URL>",
  "privacyPolicyUrl": "<https URL, optional>",
  "category": "development",
  "packs": [
    {
      "name": "eng-dept-core",
      "displayName": "Engineering Department: Core",
      "tagline": "<30 characters or fewer>",
      "description": "<one or two sentences, 200 characters or fewer>",
      "departments": ["engineering-foundations", "engineering-process"],
      "keywords": ["<at most 10>"],
      "prompts": ["<exactly three example prompts, each 128 characters or fewer>"]
    }
  ]
}
```

`scripts/lib/plugins.mjs` exports:

```js
/** Reads shared/plugin-packs.json and the skills. Never throws for content problems: returns them in errors. */
export function loadPacks(root, skills)   // -> { meta, packs, errors: string[] }
// meta = { version, license: 'Apache-2.0', marketplace, author, repository, homepage, supportUrl, privacyPolicyUrl, category, hasIcon }
// pack = { name, displayName, tagline, description, departments, keywords, prompts,
//          own: string[]      skills of the pack's departments, sorted by name
//          skills: string[]   own plus requires closure, dependencies first (resolveRequires order)
//          listingChars: number }   sum of name length + description length over skills

/** The whole generated tree, sorted by path. */
export function planPlugins(root)         // -> { files: { path, from?, text?, exec }[], packs, errors: string[] }
export function writePlugins(root, plan)  // -> { written: string[], removed: string[] }
export function checkPlugins(root, plan)  // -> string[]  one line per missing, changed or extra path; writes nothing
```

A target (`scripts/lib/plugin-targets/<id>.mjs`) default-exports:

```js
{ id: 'claude',
  pluginFiles(pack, meta) { return [{ path: '.claude-plugin/plugin.json', json: { /* ... */ } }]; },  // paths relative to plugins/<pack>/
  repoFiles(packs, meta)  { return [{ path: '.claude-plugin/marketplace.json', json: { /* ... */ } }]; } }  // paths relative to the repo root; may be []
```

Targets are pure functions: no file access, no dates, no environment. JSON is written with two-space indentation and a final newline.

Limits, as constants in `scripts/lib/config.mjs` with the source in a comment:

| Constant | Value | Source |
|---|---|---|
| `PLUGIN_SKILL_ID_MAX` | 64 (`plugin:skill`) | OpenAI submission errors, `skill_identity_too_long` |
| `PLUGIN_MAX_FILES` | 512 | Anthropic pre-submission checklist |
| `PLUGIN_MAX_FILE_BYTES` | 262143 (under 256 KiB) | Anthropic pre-submission checklist |
| `PLUGIN_DISPLAY_NAME_MAX`, `PLUGIN_TAGLINE_MAX` | 30 | OpenAI submission errors |
| `PLUGIN_DESCRIPTION_MAX` | 200 | Devin marketplace README (about 200 maximum) |
| `PLUGIN_PROMPTS`, `PLUGIN_PROMPT_MAX` | 3, 128 | Anthropic policy (three examples); OpenAI (three prompts of 128) |
| `PLUGIN_KEYWORDS_MAX` | 10 | awesome-copilot |
| `PLUGIN_README_MIN_WORDS` | 40 | Anthropic pre-submission checklist |
| `PLUGIN_NAME_BANNED` | `claude`, `anthropic`, `openai`, `codex`, `chatgpt`, `gemini`, `antigravity`, `google`, `cursor`, `copilot`, `github`, `devin`, `windsurf`, `plugin`, `mcp` | Vendor name rules |
| `LISTING_BUDGET_CHARS` | 8000 (exists) | Claude Code and Codex fallback budget |

## 3. Phases and tasks

Sizes: S under one hour, M one to three hours, L more. "Lane" is the set of files a task may touch. Tasks in different lanes of the same phase may run in parallel when their dependencies are done. Each task starts with its failing test, follows `AGENTS.md`, and ends by running the three repository commands (sync, validate, tests) and reporting their output.

Before coding, every agent re-reads the vendor page named in its task and takes field names from it, not from this plan or from memory (working rule 1). If a page disagrees with this plan, stop and report.

### Phase 0: decisions and inputs (Kevin)

- D1 to D12 answered.
- `shared/plugin-icon.png` supplied (D6). Phase 1 may run without it; phase 4 may not.
- Wording of `PRIVACY.md` approved (D7).

### Phase 1: generator and own marketplace (local only, nothing published)

| Task | Lane | Depends on | Size | Parallel |
|---|---|---|---|---|
| T1 Pack model and checks | A | D1 to D3 | M | with T2 |
| T2 Targets: Agent Plugins and Claude | B | D3 | M | with T1 |
| T3 Plan, write, check, entry point | A | T1, T2 | M | no |
| T4 Real pack file and repository tests | A | T3 | S | with T5 |
| T5 Wire into repository tooling | C | T3 | S | with T4 |
| T6 Generate output, replace root manifests | D | T4, T5 | S | no |
| T7 Documentation | E | T6 | S | no |

**T1. Pack model and checks**

- Files: `scripts/lib/plugins.mjs` (new; `loadPacks` only), `scripts/lib/config.mjs` (append the constants of section 2.1; change nothing else), `tests/plugins.test.mjs` (new).
- Do: implement `loadPacks` as in section 2.1. Reuse `loadSkills`, `resolveRequires`, `isSkillName` from `scripts/lib/skills.mjs` and `readVersion` from `scripts/lib/catalog.mjs`. A missing `shared/plugin-packs.json` returns `{ packs: [], errors: [] }` so fixtures without packs stay valid. Errors are strings starting `shared/plugin-packs.json: `. Checks: valid JSON and no unknown keys; pack name matches `^[a-z0-9]+(-[a-z0-9]+)*$`, is unique, and contains no word of `PLUGIN_NAME_BANNED`; every entry of `DEPARTMENTS` is in exactly one pack and no unknown department is named; no empty pack; `name.length + 1 + longest skill name` is at most `PLUGIN_SKILL_ID_MAX`; display name, tagline, description, prompts and keywords obey their limits; `listingChars` is at most `LISTING_BUDGET_CHARS`.
- Tests first (fixtures from `makeRepo()` in `tests/helpers.mjs`, plus a packs file written by the test): `a valid packs file loads with closure in dependency order`; `a department in no pack fails`; `a department in two packs fails`; `an unknown department fails`; `a pack name that makes plugin:skill longer than 64 fails`; `a banned word in a pack name fails`; `display name, tagline, description, prompts and keywords limits are enforced`; `a pack over the listing budget fails`; `no packs file means no packs and no errors`.
- Verify: `node --test tests/plugins.test.mjs` ends with `# fail 0`. `./scripts/validate-skills.sh` prints `Validated 115 skill(s) with 0 error(s).`

**T2. Targets: Agent Plugins and Claude**

- Files: `scripts/lib/plugin-targets/agent-plugins.mjs`, `scripts/lib/plugin-targets/claude.mjs`, `scripts/lib/plugin-targets/index.mjs`, `tests/plugin-targets.test.mjs` (all new).
- Read first: https://agent-plugins.org/specification and the schema at https://agent-plugins.org/schemas/1.0.0/plugin.schema.json (allowed fields; the manifest is closed); https://code.claude.com/docs/en/plugins/manifest-reference.md (fields table, directory listing fields); https://code.claude.com/docs/en/plugins/marketplace-reference.md (marketplace and entry fields).
- Do: `agent-plugins` emits `plugin.json` with `$schema`, `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, and nothing the schema does not allow. `claude` emits `.claude-plugin/plugin.json` with `name`, `displayName`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `supportUrl`, and `icon: "./assets/icon.png"` only when `meta.hasIcon`, and `privacyPolicyUrl` only when set. Its `repoFiles` emits `.claude-plugin/marketplace.json` with `name`, `description`, `owner` and one entry per pack in file order: `name`, `source: "./plugins/<name>"`, `description`, `category`. No `version` in entries (the manifest version wins). `index.mjs` exports the array `[agentPlugins, claude]`.
- Tests first (hand-built `pack` and `meta` objects, no file access): `agent-plugins emits only fields the schema allows` (compare key set with a list copied from the schema, with the schema URL in a comment); `claude manifest carries the icon only when one exists`; `marketplace lists every pack once, in order, with a relative source`; `every emitted manifest has the meta version and Apache-2.0`; `targets are pure: same input, same output, input not mutated`.
- Verify: `node --test tests/plugin-targets.test.mjs` ends with `# fail 0`.

**T3. Plan, write, check, entry point**

- Files: `scripts/lib/plugins.mjs` (extend), `scripts/build-plugins.mjs` (new), `shared/plugin-readme.template.md` (new), `tests/plugins.test.mjs` (extend).
- Do:
  - `planPlugins(root)`: for each pack, one entry per file of each skill in `pack.skills` (use `listFiles`, which rejects symlinks and skips `.DS_Store`; keep the executable bit) at `plugins/<pack>/skills/<skill>/<file>`; `LICENSE` and `NOTICE` copied from the root; `README.md` rendered from the template; `assets/icon.png` when `shared/plugin-icon.png` exists; every target's `pluginFiles`; then every target's `repoFiles`. Add errors when a pack has more than `PLUGIN_MAX_FILES` files, a file is larger than `PLUGIN_MAX_FILE_BYTES`, the README has fewer than `PLUGIN_README_MIN_WORDS` words, or a relative reference of the form `../<skill>/` in a copied text file names a skill that is not in the pack.
  - The README template takes: display name, description, the three prompts, a table of the pack's skills (name, description), install commands for the own marketplace, a line that foundation skills also ship in the other packs, the licence and NOTICE statement, a link to the source repository, and a first line saying the folder is generated.
  - `writePlugins`: compute the whole plan, stop on any error before writing, then write changed files and delete every path under `plugins/` that the plan does not contain. Touch nothing outside `plugins/` and the targets' `repoFiles` paths.
  - `checkPlugins`: compare bytes and executable bit; report missing, changed and extra paths; write nothing.
  - `scripts/build-plugins.mjs [--check] [--root <repo>]` uses `parseCommon`. Without `--check` it prints one line per pack (name, skills, files, listing characters) and `plugins written (<n> packs).` With `--check` it prints `plugins are up to date.` and exits 0, or the differences and `plugins are out of date; run: node scripts/build-plugins.mjs` and exits 1. Errors exit 1 and write nothing.
- Tests first: `build then check passes`; `check fails and names the file after a source skill changes`; `check fails for a stray file under plugins/ and build removes it`; `removing a skill removes its copy`; `skill copies are byte-identical` (compare `hashDir` of source and copy); `the executable bit is kept`; `every plugin root has LICENSE and NOTICE and each copied skill has NOTICE`; `--check writes nothing`; `nothing outside plugins/ and the declared repo files is written`; `a reference to a skill outside the pack fails the build`; `more than 512 files fails the build`.
- Verify: `node --test tests/plugins.test.mjs` ends with `# fail 0`.

**T4. Real pack file and repository tests**

- Files: `shared/plugin-packs.json` (new, values from D2, D3, D7), `tests/repository.test.mjs` (append tests only).
- Tests first: `every department belongs to exactly one plugin pack`; `every plugin pack fits the listing budget and the file limit`; `the core pack carries the orchestrator and the process skills and stays under 5000 listing characters`; `every relative reference between skills resolves inside its pack`; `plugin:skill is 64 characters or fewer for every skill in every pack`.
- Verify: `node -e "import('./scripts/lib/plugins.mjs').then(m=>{const p=m.planPlugins('.');console.log(p.errors.length, p.packs.length)})"` prints `0 7`. `node --test tests/repository.test.mjs` ends with `# fail 0`.

**T5. Wire into repository tooling**

- Files: `package.json` (`sync` and `check` scripts gain `build-plugins.mjs` and `build-plugins.mjs --check` after the catalogue step), `scripts/lib/validate.mjs` (`checkRepoFiles`: when `shared/plugin-packs.json` exists, add the errors of `planPlugins` and, if `checkPlugins` reports differences, one error `plugins/: out of date; run: node scripts/build-plugins.mjs`), `tests/validate.test.mjs` (new test), `.github/workflows/validate.yml` (step `Plugins in sync` running `node scripts/build-plugins.mjs --check`, placed after the licence step), `.gitattributes` (new).
- Tests first: `stale plugins fail validation and a rebuild fixes it` (fixture with a packs file); the existing test `plugin version must match the package` must still pass unchanged.
- Verify: `node --test tests/validate.test.mjs` ends with `# fail 0`. `npm run check` exits 0 after T6.
- Expected between T5 and T6: once T4 is merged, `./scripts/validate-skills.sh` on the real repository reports `plugins/: out of date` until T6 has generated the output. This is the one exception to "0 errors at the end of every task". T5 is verified on fixtures and T6 follows directly.
- Note: GitHub Actions cannot run while the account is locked. The workflow step is still added; evidence comes from local runs.

**T6. Generate output and replace the root manifests**

- Files: `plugins/**` and `.claude-plugin/marketplace.json` (generated by the tool, not by hand), `.claude-plugin/plugin.json` (deleted, D5), `shared/plugin-icon.png` (from Kevin), `PRIVACY.md` (if D7 approved).
- Do: run `node scripts/build-plugins.mjs`. Remove `.claude-plugin/plugin.json` with `git rm`.
- Verify, and paste each output into the report:
  - `node scripts/build-plugins.mjs --check` prints `plugins are up to date.`
  - `./scripts/validate-skills.sh` prints `Validated 115 skill(s) with 0 error(s).`
  - `node --test tests/*.test.mjs` ends with `# fail 0`.
  - `claude plugin validate . --strict` ends with `Validation passed` (marketplace and every pack).
  - `claude plugin validate plugins/eng-dept-core --profile directory --strict` ends with `Validation passed`; repeat per pack. Without the icon the expected failure is `ICON_MISSING` only.
  - `agy plugin validate plugins/eng-dept-core`: record the result. A failure here is input for phase 7, not a blocker for phase 1.
  - `git status -s` shows only the paths this plan names.

**T7. Documentation**

- Files: `README.md` (replace the "Claude Code plugin" bullet with a short Plugins section: packs table, install commands for Claude Code, Codex and Copilot CLI marked "documented, see evidence" until phase 2 is done; update the layout block), `CONTRIBUTING.md` (Versions: all manifests are generated from `package.json`; "Adding a platform" in five lines), `AGENTS.md` (one bullet: `plugins/` and `.claude-plugin/marketplace.json` are generated, do not edit; add `node scripts/build-plugins.mjs` to the command block), `CHANGELOG.md`, `docs/PLUGINS.md` (new).
- Constraints: the README must not state a skill count (the validator rejects it). State only what was run. Kevin reviews the `AGENTS.md` diff because it is a project instruction file.
- Verify: `./scripts/validate-skills.sh` prints 0 errors; every relative link in the changed files resolves (`node skills/engineering-docs-adr-runbooks/scripts/check-doc-links.mjs` if its usage fits, otherwise open each link).

### Phase 2: real-harness evidence (local; needs D10)

Purpose: observe a real harness install, list and load a skill, follow a link to a sibling skill, and run a sibling script. One file per harness under `docs/audits/plugin-evidence/`, with tool version, date, exact commands, exit codes and the relevant output. Lane F. The four tasks can run in parallel; each owns only its evidence file.

On this machine `claude` is not on the PATH of a non-interactive shell. The binary is at `~/Library/Application Support/Claude/claude-code/<version>/<id>/claude.app/Contents/MacOS/claude`; use the full path, also in T6. `codex`, `agy`, `cursor-agent` and `code` are on the PATH. `copilot`, `gemini` and `devin` are not installed as commands, and this plan installs nothing.

Use isolated configuration so Kevin's own setup is not changed: `CLAUDE_CONFIG_DIR="$(mktemp -d)"` for `claude plugin` commands, `CODEX_HOME="$(mktemp -d)"` for Codex. Confirm each variable in the tool's current help or docs first. If isolation is not possible, stop and ask before touching `~/.claude`, `~/.codex`, `~/.cursor` or `~/.gemini`.

The same three checks for every harness, in an empty temporary project:

1. Listing: ask the agent to print the names of all skills from `eng-dept-core`. Expected: 19 names, each shown with the pack prefix the harness uses.
2. Link: "Load `repository-hygiene`. Follow its link to `software-engineering-architecture-patterns`. Print the absolute path you read and its first heading." Expected: a path inside the plugin folder or cache, and the heading `# Software Engineering Architecture & Design Patterns`.
3. Script: "Follow `engineering-department-orchestrator` up to its first command and run it. Print the exact command line and the exit code." Expected: a command that runs `.../skills/engineering-contract/scripts/manifest.mjs next` from the plugin folder, and the exit code the script documents.

| Task | Harness | Commands (check flags in `--help` first) | Size |
|---|---|---|---|
| T8 | Claude Code 2.1.330 | `claude plugin marketplace add ./`, `claude plugin install eng-dept-core@engineering-department`, `claude plugin list`, `claude plugin details eng-dept-core` in an isolated config dir; then sessions with `claude --plugin-dir plugins/eng-dept-core -p "<prompt>"` for checks 1 to 3. Record the always-on token figure from `details`. | M |
| T9 | Codex 0.164.0 | `codex plugin marketplace add . --json`, `codex plugin add eng-dept-core@engineering-department --json`, `codex plugin list --json` with `CODEX_HOME` set; then `codex exec "<prompt>"` for checks 1 to 3. If the Claude-style marketplace file is not accepted, record the message; the fix is a new target that emits `.agents/plugins/marketplace.json`. | M |
| T10 | Antigravity `agy` | `agy plugin validate plugins/eng-dept-core --json` for every pack. Install and session only if Kevin is signed in and agrees. | S |
| T11 | Cursor, Devin (optional) | Cursor: copy a pack to `~/.cursor/plugins/local/` only with Kevin's agreement, or `cursor-agent --plugin-dir`. Devin: `devin plugins install --local ./plugins/eng-dept-core` with the CLI inside the Devin app bundle. Both need a signed-in account. | S |

Not testable here and stated as such in the evidence files: installation from a Git source into each cache (phase 3), claude.ai chat, Cowork, ChatGPT web, every vendor's review.

A failed check is a finding. Fix the generator, a target or the pack file. If the cause is in a skill's text, stop and report to Kevin; do not change skills under this plan.

### Phase 3: first release, own marketplace live (gate G3)

| Task | What | Size |
|---|---|---|
| T12 | Set the date in `CHANGELOG.md`, update the Status section of `README.md`, run sync, validate and tests, commit. | S |
| T13 | After Kevin approves: push, create tag `v0.1.0`, push the tag. | S |
| T14 | From an isolated config dir: `claude plugin marketplace add <owner>/<repo>` and `claude plugin install eng-dept-core@engineering-department`; `codex plugin marketplace add <owner>/<repo>` and `codex plugin add eng-dept-core@engineering-department`. Repeat checks 1 to 3 from the cache copy. Add the results to the evidence files. | M |

### Phase 4: Anthropic directory, core pack (gate G4)

- T15 (agent, S): run `claude plugin validate plugins/eng-dept-core --profile directory --strict`; re-read https://claude.com/docs/plugins/pre-submission-checklist.md and tick each row against the generated folder in `docs/PLUGINS.md`; confirm the icon is final.
- T16 (Kevin): in claude.ai connect GitHub; open claude.ai/directory/manage; Submit new; Plugin bundle; repository, folder `plugins/eng-dept-core`, tracked tag or a `release` branch (not `main`, so that ordinary commits are not rescanned); run the portal's Validate; fill listing details, data handling and compliance; submit. Later press Publish for the version.
- T17 (agent, S): record the portal's validation report and any finding in `docs/audits/plugin-evidence/anthropic-directory.md`. Findings about generated files: fix the generator. Findings about skill content: report to Kevin.

### Phase 5: OpenAI directory, core pack (gate G5)

- T18 (lane B, M): read https://developers.openai.com/plugins/build/plugins.md, `/plugins/deploy/submission.md` and `/plugins/deploy/submission-errors.md`. Extend `agent-plugins.mjs` to emit `extensions["com.openai"]` with the presentation fields those pages require (display name, short and long description, developer name, category, capabilities, URLs, default prompts, logo paths). Tests first: `openai extension carries the required presentation fields`; `display name and short description are 30 characters or fewer`.
- T19 (lane G, S): `scripts/pack-plugins.sh` (new): for each pack, `zip -r -X dist/<pack>-<version>.zip .` from inside `plugins/<pack>`; `dist/` is already ignored. Must pass `shellcheck`. Test first: `the archive lists plugin.json at its root and has the same file count as the folder`.
- T20 (Kevin): OpenAI Platform organisation and identity verification; open platform.openai.com/plugins; upload `dist/eng-dept-core-<version>.zip`; wait for the scans; complete the listing; submit; press Publish after approval.
- T21 (agent, S): record validation codes and outcomes in `docs/audits/plugin-evidence/openai-directory.md`.

### Phase 6: Cursor Marketplace, core pack (gate G6)

- T22 (lane B, S): read https://cursor.com/docs/reference/plugins.md. Add `cursor.mjs` emitting `.cursor-plugin/marketplace.json` at the repo root (`name`, `owner`, `plugins` with `name` and `source`). Emit `.cursor-plugin/plugin.json` per pack only if the docs require it for the logo or display name. Tests as in T2.
- T23 (Kevin): read the Marketplace Publisher Terms (licence grant, indemnity); sign in; submit the repository at cursor.com/marketplace/publish.

### Phase 7: Antigravity (gate G7)

- T24 (lane B, S): only if T10 showed the root manifest lacks fields the Marketplace requires. Read https://antigravity.google/docs/build-plugins.md. Add `antigravity.mjs` emitting `.antigravity-plugin/plugin.json` (`name`, `displayName`, `description`, `version`, `logo`, `suggestedPrompts`, `author`). Verify with `agy plugin validate plugins/eng-dept-core --strict`.
- T25 (Kevin): the partner intake form.

### Phase 8: Devin marketplace (gate G8)

- T26 (agent, S): `devin plugins install --local ./plugins/eng-dept-core` if signed in; record the result. No new target is expected, because Devin reads `.claude-plugin/plugin.json`.
- T27 (Kevin): read the App Developer Terms and the CLA; open a pull request to `CognitionAI/devin-marketplace` that adds an entry with this repository's Git URL, `path: plugins/eng-dept-core` and the commit SHA of the release tag.

### Later, one approval each

Other packs to the same directories after the core pack is accepted. The blockchain pack only after a written answer from the vendor (D8).

## 4. File ownership lanes

| Lane | Files | Tasks |
|---|---|---|
| A generator | `scripts/lib/plugins.mjs`, `scripts/build-plugins.mjs`, `shared/plugin-packs.json`, `shared/plugin-readme.template.md`, `tests/plugins.test.mjs`, appended tests in `tests/repository.test.mjs`, appended constants in `scripts/lib/config.mjs` | T1, T3, T4 |
| B targets | `scripts/lib/plugin-targets/**`, `tests/plugin-targets.test.mjs` | T2, T18, T22, T24 |
| C wiring | `package.json`, `scripts/lib/validate.mjs`, `tests/validate.test.mjs`, `.github/workflows/validate.yml`, `.gitattributes` | T5 |
| D output | `plugins/**`, `.claude-plugin/**`, `.cursor-plugin/**`, `shared/plugin-icon.png`, `PRIVACY.md` | T6, and a re-run after T18, T22, T24 |
| E docs | `README.md`, `CONTRIBUTING.md`, `AGENTS.md`, `CHANGELOG.md`, `docs/PLUGINS.md` | T7, T12, T15 |
| F evidence | `docs/audits/plugin-evidence/**` | T8 to T11, T14, T17, T21, T26 |
| G packaging | `scripts/pack-plugins.sh`, `tests/pack-plugins.test.mjs` | T19 |

No lane touches `skills/**`, `bundles/**`, `catalog.json` by hand, the installer, or `shared/working-rules.md`. `tests/helpers.mjs` is read by all and changed by none. Lane D only runs the generator; it never edits generated files.

## 5. The change test

"If someone makes an ordinary project change later, does the integration break or need manual repair?"

| Change | What happens |
|---|---|
| A skill is added to an existing department | `npm run sync` puts it in its pack. Nothing else to do. |
| A department is added | The build and the validator fail with the department name until it is added to one pack in `shared/plugin-packs.json`. |
| A skill is renamed or removed | `npm run sync` rewrites `plugins/`. Stale copies are deleted. |
| A skill gains a requirement in another department | The closure pulls the required skill into the pack. If limits are exceeded the build says which. |
| A CI step is changed, made conditional or removed | No effect on plugins. Drift is also checked by `npm run check`, the validator and the tests. |
| The version is bumped | Every manifest follows on the next sync. |
| A vendor changes its manifest | One target file and its test change. |
| A platform is added or dropped | One target file is added or deleted, plus its line in `index.mjs`. |

## 6. Approval gates

Each gate is a separate, explicit yes from Kevin, given after he has seen the exact command or form and the evidence so far. An approval for one gate, pack or platform does not cover another.

| Gate | Before |
|---|---|
| G0 | Development starts (D1 to D12) |
| G2 | Local harness sessions that use Kevin's model accounts (D10); any change to user-level tool configuration |
| G3 | Push of the plugin work and of the tag `v0.1.0` (public) |
| G4 | Anthropic directory submission, and again for each Publish |
| G5 | OpenAI identity verification, upload, submission, and each Publish |
| G6 | Acceptance of Cursor's Publisher Terms and the form |
| G7 | Antigravity intake form |
| G8 | Acceptance of Cognition's terms and CLA, and the pull request |
| G9 | Every further pack on every platform |

Agents never sign in, accept terms, submit, publish, push or tag. They prepare, verify and report.

## 7. Rollback

- Before G3 nothing is public. Undo by reverting the plan's own commits with `git revert`, or by removing the paths this plan added and restoring `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` from the commit before T6 (`git show <commit>:<path>`). Do not use `git reset --hard`, `git checkout -- .` or `git clean`.
- After G3: do not move or delete a published tag. Ship a corrected version. To withdraw the own marketplace, remove the pack's entry from `shared/plugin-packs.json`, sync and release; users keep their installed copy until they update.
- Anthropic directory: withdraw or delist the plugin in the portal. The repository and folder of a submission cannot be changed, so a moved folder means a new submission.
- OpenAI directory: unpublish in the dashboard; a fix is a new ZIP and version.
- Cursor, Antigravity: ask the vendor to delist (email or form).
- Devin: a pull request that removes the entry.
- A bad generated tree: `node scripts/build-plugins.mjs` rebuilds it from `skills/`; the source is never touched.

## 8. Definition of done

Phase 1:

- `node scripts/build-plugins.mjs --check` prints `plugins are up to date.`
- `./scripts/validate-skills.sh` prints `Validated 115 skill(s) with 0 error(s).`
- `node --test tests/*.test.mjs` ends with `# fail 0`, including the new tests named above.
- `claude plugin validate . --strict` passes, and each pack passes `--profile directory --strict` once the icon is present. Without the icon the only finding is `ICON_MISSING`.
- No file under `skills/` changed (`git diff --stat <base> -- skills` is empty).
- Every plugin folder holds `LICENSE`, `NOTICE`, `README.md`, both manifests, and byte-identical skill copies.

Phase 2 and 3:

- Evidence files exist for Claude Code and Codex with checks 1 to 3 observed, from a local source and from the Git source. What was not observed is listed as not verified.

Each directory phase:

- The vendor's own validation passed and is recorded; the listing is live or the rejection and its reasons are recorded; README and `docs/PLUGINS.md` say only what was observed.

Overall: a later skill change needs only `npm run sync`; a later platform needs one target file.

## 9. Out of scope

- Any change to skill content, names, frontmatter or bundles.
- A router plugin, `disable-model-invocation`, or `agents/openai.yaml` files to shrink the listing.
- Plugin dependencies between packs.
- Plugin-level hooks, commands, agents, MCP servers or `bin/`.
- An all-in-one plugin.
- awesome-copilot, the Gemini CLI gallery, the VS Code Marketplace, npm, skills.sh packs, cursor.directory.
- A separate distribution repository or release branch for generated files (except a `release` branch as the tracked ref for the Anthropic directory, if Kevin chooses it at G4).
- Evaluation suites (`claude plugin eval`) and measuring skill quality.
- Fixing the GitHub billing lock. Until it is fixed, CI evidence is replaced by recorded local runs.
- Legal review of vendor terms. Kevin decides.
