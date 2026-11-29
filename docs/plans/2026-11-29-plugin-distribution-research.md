# Plugin distribution research

Date: 2026-11-29. Scope: research only. Nothing was built, installed, published or submitted.

Goal: keep the 115 skills as they are, and generate an "engineering department" plugin from them that each ecosystem's public marketplace can list.

Evidence labels:

- **V**: Verified. I opened the primary source in this session (official page, official repository, or the installed CLI) and checked the text.
- **V\***: Verified by a research sub-agent that opened the primary source in this session. I did not re-open it. Treat as one step weaker than V.
- **R**: Reported. Secondary source only (forum post, inference from code, or an inference I mark as such).
- **U**: Unknown. Not found, or could not be opened.

Source keys such as [C3] point to the list in section 9.

## 1. Summary

| Platform | Public marketplace today? | Feasible? | Plugin format | Reuses artifact from | Who must act | Blocker or main risk |
|---|---|---|---|---|---|---|
| Claude (Code, claude.ai, Cowork) | Yes. Anthropic directory, submitted at claude.ai/directory/manage. Own Git marketplace also works. | Yes | `<plugin>/.claude-plugin/plugin.json`, `skills/`; `.claude-plugin/marketplace.json` at repo root | The generated plugin folder (source of all others) | Kevin: paid Claude plan, connect GitHub, submit, press Publish | Icon is set once at first submit. Directory "does not generally allow cryptocurrency software". Plugins over 512 files are held. |
| OpenAI Codex and ChatGPT | Yes. One "universal plugin directory", ZIP upload at platform.openai.com/plugins. Own Git marketplace also works. | Yes, skills-only is accepted | Root `plugin.json` (Agent Plugins 1.0.0) with `extensions.com.openai`; `skills/` | Same plugin folder, zipped | Kevin: OpenAI Platform organisation, identity verification, upload, Publish | `plugin-name:skill-name` must be 64 characters or fewer, so the plugin name can be at most 21 characters. Codex IDE extension has no plugins. |
| Google Antigravity | Yes, curated. Partner intake form. Any GitHub repo also installs directly. | Direct install: yes. Listing: uncertain | `.antigravity-plugin/plugin.json` or root `plugin.json`; `skills/` | Same folder plus one extra manifest | Kevin: Google form | Form is aimed at partners; criteria, fee and timing unknown. |
| Gemini CLI | Yes, gallery filled by an automatic crawl | Possible, deferred | `gemini-extension.json` at the repository root | Not the plugin folder (needs a root manifest) | Kevin: add a repo topic | Gemini CLI is now enterprise-only for Google accounts; low value. |
| Devin (Windsurf is now Devin Desktop) | Yes. GitHub repo CognitionAI/devin-marketplace, by pull request. Direct install from any repo also works. | Direct install: yes. Listing: uncertain | Reads `.devin-plugin/plugin.json`, then `.claude-plugin/plugin.json`, then root `plugin.json` | Same folder, no extra file | Kevin: PR, App Developer Terms, CLA | No merged independent skills-only collection was found. Repo-root `AGENTS.md` would become an always-on rule, so the plugin root must not be the repo root. |
| GitHub Copilot and VS Code | Yes. awesome-copilot is the built-in marketplace. Own Git marketplace also works. | Own marketplace: yes. awesome-copilot: not today | Root `plugin.json`; also reads `.claude-plugin/` manifests and marketplace | Same folder and the same marketplace file | Nobody for own marketplace | awesome-copilot's lint rejected a submission for a reference that left its skill folder (V\*); 102 skills here have such links, so the same result is expected (R). |
| Cursor | Yes. Cursor Marketplace, form at cursor.com/marketplace/publish, every plugin reviewed by hand | Yes, slow | Root `plugin.json` or `.cursor-plugin/plugin.json`; multi-plugin repo needs `.cursor-plugin/marketplace.json` | Same folder plus one marketplace file | Kevin: sign in, form, Publisher Terms | Terms give Cursor a licence that overrides the open-source licence on conflict. "Usually a couple of weeks" (R). |
| Vendor-neutral (skills.sh, npm) | skills.sh lists repos automatically from install telemetry. npm is a plain registry. | Already works for plain skills | Plain `skills/` | The repository as it is | Nobody | None. npm is not needed. |

Three facts drive the design:

1. A cross-vendor standard now exists: **Agent Plugins 1.0.0** (root `plugin.json` plus `skills/`). Codex and ChatGPT, Copilot, VS Code, Cursor, Antigravity and Devin read it. Claude Code does not, so `.claude-plugin/plugin.json` is still needed. Two manifests in one folder are expected to make the plugin installable in all six ecosystems; the Antigravity and Cursor listings each need one more small file. [X1] [X2]
2. The repository root cannot be the plugin. Reasons: Devin turns a root `AGENTS.md` into an always-on rule [D1]; Claude holds plugins over 512 files for a reviewer [C7] (the repo has 980 tracked files); all 115 skills exceed every listing budget (section 3).
3. Every relative link between skills stays inside the linking skill's own `metadata.requires` closure (measured, section 2). So a plugin built from a set of skills plus their closure keeps every link working with no change to any skill.

## 2. Repository facts (measured on 2026-11-29)

| Fact | Value | How |
|---|---|---|
| Skills | 115, in 15 departments | `catalog.json` |
| Listing text (names + descriptions) | 23,993 characters | script over `catalog.json` |
| Longest description | 230 characters | same |
| Longest skill name | `software-engineering-architecture-patterns`, 42 characters | same |
| Files under `skills/` | 931; largest 105,798 bytes; no symlinks, no binaries, no `.DS_Store` tracked | `find`, `git ls-files` |
| Tracked files in the repo | 980 | `git ls-files` |
| Frontmatter keys in use | `name`, `description`, `license`, `metadata` only | script |
| Relative links to another skill | 117 Markdown links, 10 script path references | script over all text files |
| Links that leave the linking skill's `requires` closure | 0 | script |
| Skills named in backticks that are outside a themed pack | 38 to 95 per pack | script |
| Current plugin manifests | Root `.claude-plugin/plugin.json` (`engineering-department-skills`, all 115 skills) and `marketplace.json` (`engineering-department`) | files |
| `claude plugin validate .` (Claude Code 2.1.330) | Passes. With `--profile directory`: one warning, no icon | ran it, read-only |
| `agy plugin validate .` (Antigravity CLI 1.5.16) | Fails: "no plugin.json found ... This looks like a Claude Code plugin: `plugin install` converts it, but it doesn't load as is" | ran it, read-only |
| Push to the public repo | Worked today at 17:18 CET (`update by push` in the local reflog) | `.git/logs` |

Candidate themed packs, each with its `requires` closure (computed with the repo's own `resolveRequires`):

| Pack (departments) | Own skills | With closure | Listing characters | Files |
|---|---|---|---|---|
| core (engineering-foundations, engineering-process) | 19 | 19 | 4,163 | 85 |
| web-mobile (web-frontends, mobile-frontends, design-system-ui) | 10 | 15 | 3,306 | 147 |
| backend-data (backend-apis-gateway, data-databases-workers, ai-agent-platform-services) | 23 | 27 | 5,330 | 281 |
| infra (infrastructure-deployment) | 17 | 21 | 4,562 | 161 |
| ops-security (observability-security) | 11 | 16 | 3,329 | 111 |
| quality (qa-testing-cicd, node-ts-code-quality, workspace-topologies) | 19 | 26 | 5,325 | 202 |
| blockchain (smart-contracts-networks, modern-blockchain-capabilities) | 16 | 21 | 4,352 | 152 |

Every pack is under 8,000 listing characters and under 512 files. The closure adds the same four foundation skills to each non-core pack (`agent-working-agreement`, `engineering-contract`, `software-engineering-principles`, `software-engineering-architecture-patterns`), plus one to three others.

## 3. Listing budgets

| Harness | Budget | Beyond the budget | Status |
|---|---|---|---|
| Claude Code | 1% of the context window, fallback 8,000 characters. Each skill capped at 1,536 characters. | All names stay. Descriptions are dropped, least-invoked skills first. | V [C5] [C6] |
| Codex | 2% of the context window, or 8,000 characters when unknown. List includes each skill's file path. | Descriptions shortened first; some skills may be omitted with a warning. `skills.max_context_tokens` changes it. Plugin skills count. | V [O5]; plugin skills count: V\* (Codex source) |
| Cursor | 2% of the agent token limit (default 200k, so 4,000 tokens) | Shorten, then drop descriptions, then omit skills. Not documented. | V\* (installed 3.17.8 bundle and staff forum post) |
| VS Code | 15,000 characters for descriptions, 5,000 for leftover names | Later skills appear by name only | V\* (VS Code 1.148.0 source) |
| Copilot CLI | Unknown number. Skills over the limit stay invocable by name. | | V\* changelog; number U |
| Antigravity | A "customization budget" exists; size not published | | V\*; size U |
| Gemini CLI | No truncation seen in the prompt renderer | | V\* (source, not exhaustive) |
| Devin | Not documented | | U |

All 115 skills (23,993 characters) are about three times Claude Code's fallback budget. One themed pack fits everywhere. Core plus one pack is between 7,500 and 9,500 characters. That is inside VS Code's 15,000 and is expected to fit Codex's 2% on current context windows (not measured; Codex also counts file paths). On a 200k-token Claude model the larger combinations exceed 8,000 and a few least-used descriptions may be dropped.

Claude Code's `skillOverrides` setting does not apply to plugin skills, so a user cannot trim a plugin's listing themselves (V\* [C5]). `disable-model-invocation: true` removes a skill from the listing in Claude Code, Cursor and Antigravity (V\*), and Codex has `agents/openai.yaml` with `policy.allow_implicit_invocation: false` (V [O5]). The repo uses none of these today.

## 4. Per-platform findings

### 4.1 Claude (Claude Code, claude.ai, Cowork, desktop)

Marketplaces:

- **Anthropic directory** (claude.ai/directory). One listing reaches claude.ai, Cowork and Claude Code. Submission is in the developer portal at claude.ai/directory/manage: Submit new, Plugin bundle. V [C4] [C8]
- **claude-plugins-official** (GitHub `anthropics/claude-plugins-official`): added automatically in Claude Code. Its README says third-party plugins are submitted at claude.ai/directory/manage, pull requests are not monitored, and `marketplace.json` "is being phased out for third-party plugins". V [C12]. The docs page for publishing says the same portal. V [C4]
- **claude-community** (GitHub `anthropics/claude-plugins-community`): not added automatically. V [C10]. It is a read-only mirror and pull requests are closed automatically (V\*). Whether directory acceptance also lists a plugin there: U.
- **Own marketplace**: any Git repo with `.claude-plugin/marketplace.json`. Users run `claude plugin marketplace add <owner>/<repo>` then `claude plugin install <plugin>@<marketplace>`. No review. V [C2] [C3]

Who may submit and what is required (directory):

- Plan: Pro, Max, Ultra, Team or Enterprise. Free accounts cannot submit. No fee is stated beyond the plan. V [C9]
- A GitHub account connected to claude.ai with push access to the repository. Source is a github.com repository and a folder. The repository may be private while validating and must be public before the listing goes live. Repository and folder cannot be changed after submission; the tracked branch or tag can. V [C8]
- `plugin.json` should set `description`, `author`, `version` (warning if missing). A README and a licence are required. Icon is optional; a square PNG or JPEG, 512 to 2048 px, under 2 MB, and "may become the listing icon only once: the first time the plugin is saved or submitted". V [C7] and local `claude plugin validate --profile directory`
- Limits: plugin held for a reviewer above 512 files; non-image files of 256 KiB or more are held; repository under 50 MiB archived and under 10,000 entries; no symlinks, submodules, LFS pointers or `.DS_Store` in the plugin folder; other binary files are held. V [C7]
- A path in a command or script that climbs out of the plugin folder with `..` blocks the submission. V [C7]. How the validator treats `node ../smart-contract-evm/scripts/chain-check.mjs` inside a skill's code block (it stays inside the plugin): U.
- Name: must not be used by another organisation; look-alikes and names made only of generic words are held for a reviewer. V [C7]. Reserved in Claude Code: names starting `claude-`, `anthropic-`, `anthropics-`, `cc-plugin-`. V [C1]
- Policy: privacy policy link is required only if the software collects user data or connects to a remote service; at least three working example prompts; support channel; no hidden or encoded instructions; instructional software must not tell Claude to "dynamically pull behavioral instructions from external sources". "We do not generally allow cryptocurrency software in our directory." V [C11]
- Review: automatic validation and security scan on every version; by default an Anthropic reviewer publishes each version after the author presses Publish; Anthropic may grant auto-publish. Up to 10 submissions per 24 hours. V [C8]. Time to review: U (not stated).

Format: manifest at `<plugin>/.claude-plugin/plugin.json`, only `name` required. Skills in `<plugin>/skills/<name>/SKILL.md`. Skills, commands, agents, hooks, MCP servers, LSP servers, output styles, workflows and `bin/` executables may be bundled; a top-level `bin/` makes claude.ai and Cowork refuse the plugin. Every component is namespaced `plugin-name:component`. V [C1]. On claude.ai chat only skills, commands and remote MCP load; Cowork adds agents, hooks and local MCP. Limits there: 5,000 files and 200 MB per plugin. V [C13]

Cache and links: installed plugins are copied to `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`. V [C14]. The copied unit is the plugin directory, so sibling skill folders stay siblings (R: inference; the docs do not mention `../other-skill` links). Plugins from a marketplace added by local path load in place and are not copied. V [C14]. `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_SKILL_DIR}` are substituted in skill text. V [C5]. On claude.ai chat each skill's own folder is copied into a sandbox; whether sibling skills are reachable there: U (V\*).

Dependencies: `dependencies` in `plugin.json` (`"name"`, `"name@marketplace"`, or an object with a semver `version`), installed and enabled automatically; cross-marketplace needs `allowCrossMarketplaceDependenciesOn`. V [C1] [C15]. Chat and Cowork skip dependencies (V\*).

Versions and updates: resolved from `plugin.json` `version`, then the marketplace entry, then the commit SHA. An unchanged version means no update for users. Auto-update is on only for official marketplaces; for an own marketplace the user turns it on. `claude plugin tag` creates `{name}--v{version}` tags. V [C3] [C14] and local `--help`

Subset entries: a marketplace entry with `source: "./"`, `strict: false` and a `skills` array loads only those skill folders from a shared `skills/` directory. `anthropics/skills` does this. It fails if the root also has a `plugin.json` and the entry declares components. V [C16], precedent V\*. It serves only Claude-style marketplaces and not the directory, which takes one folder with a `plugin.json` per submission.

Local, unattended: `claude plugin validate <path> [--strict] [--json] [--profile directory]`, `claude --plugin-dir <path>`, `claude plugin marketplace add ./`, `claude plugin install`, `claude plugin details` (token cost), `claude plugin eval`. V (local `--help`, Claude Code 2.1.330). The docs pages do not mention `--profile`; the installed CLI has it (conflict noted).

Name collision: Anthropic's own `engineering` plugin (v1.2.0, marketplace `knowledge-work-plugins`) exists and is installed on this machine. `engineering-department` is in none of the official, community or knowledge-work catalogues (V\*). The directory itself could not be searched (login). A name next to `engineering` may be held as a look-alike (R).

### 4.2 OpenAI Codex and ChatGPT

Marketplaces:

- **Universal plugin directory**, shared by ChatGPT and Codex. V [O4]. Submission is a ZIP upload at platform.openai.com/plugins, not a pull request. V [O2]. `openai/plugins` on GitHub has issues disabled and no contribution guide (V\*).
- **Own marketplace**: Codex reads `.agents/plugins/marketplace.json` and "a legacy-compatible marketplace at `.claude-plugin/marketplace.json`". V [O1]. `codex plugin marketplace add <owner/repo | path | git URL> [--ref] [--sparse]`, then `codex plugin add <plugin>@<marketplace>`. V (local `--help`, Codex 0.164.0)

Who may submit and what is required:

- Organisation owners, or members with "Apps Management Write". Individual or business identity verification is required: "All plugin submissions must come from verified individuals or organizations." V [O2] [O3]
- Skills-only plugins are allowed and "don't need MCP app review cases or a demo recording". Website, support, privacy and terms URLs are optional for skills-only ZIP uploads. V [O2] [O6]. The guidelines also say plugins need a published privacy policy (conflict; supplying one is safest).
- Plugins with app references or lifecycle hooks "cannot currently be submitted". V [O2]
- Limits: ZIP 100 MB, 5,000 entries, 512 MiB extracted; skill description 1,024 characters; each skill folder an immediate child of `skills/`. V [O6]
- **`skill_identity_too_long`: "The combined plugin and skill name (`plugin-name:skill-name`) must be 64 characters or fewer."** V [O6]. With the 42-character skill name, the plugin name can be at most 21 characters. `engineering-department` (22) fails by one.
- Names: lowercase letters, numbers, single hyphens; avoid "overly generic names"; do not append "MCP", "MCP Server" or "Plugin". V [O2] [O3]
- Guidelines prohibit plugins that enable "Execution of money transfers, crypto transfers, or investment trades" and "Crypto or NFT offerings involving speculation". Skills-only plugins "may be subject to additional Directory eligibility requirements" (not specified). V [O3]
- Review: safety and security scans for every bundled skill, "up to 2 hours"; then review; the author presses Publish. V [O6]. Review time: U. Fee: U (none stated).

Format: preferred manifest is root `plugin.json` with `$schema` `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`; OpenAI presentation fields go under `extensions.com.openai`; `.codex-plugin/plugin.json` remains "a compatibility fallback". V [O1]. The local snapshot of `openai/plugins` (dated 8 July 2026, stale) shows 180 plugins, all still on `.codex-plugin/plugin.json` with an `interface` block (display name, descriptions, developer name, category, capabilities, URLs, default prompts, logo). V (local files). Display name and short description are at most 30 characters each (V\* [O6]).

Largest plugins in OpenAI's own catalogue ship about 55 skills (V\*). 115 in one plugin would be the largest by far.

Cache and links: installed to `~/.codex/plugins/cache/<marketplace>/<plugin>/<version>/`. V [O1]. The whole folder is copied; an installed plugin on this machine links `../google-docs/SKILL.md` from the cache, so sibling links work locally (V\*). In ChatGPT cloud sessions: U.

Dependencies between plugins: none in the manifest or the standard (V\*). Updates: a new public release needs a new ZIP and version (V\*); Git marketplaces refresh with `codex plugin marketplace upgrade`. V (local `--help`)

Surfaces: ChatGPT web, desktop, mobile and Codex in the desktop app; Codex CLI has a plugin browser; "The IDE extension doesn't support plugins." With API-key sign-in only OpenAI-curated plugins are available. V [O4]. The IDE extension still reads plain skills.

Local, unattended: add a local marketplace path and install with `--json`. There is no `codex plugin validate` command in 0.164.0. V (local `--help`)

### 4.3 Google Antigravity, and Gemini CLI

Antigravity:

- A curated Marketplace exists (two catalogues: Google and partners; `superpowers` is in the partner one). V\* [G3]. Submission: "submit it through the Antigravity Marketplace partner intake form". V [G1]. Eligibility of an individual, review criteria, fee and timing: U.
- No listing is needed to install: `agy plugin install https://github.com/<owner>/<repo>` or a local folder. V [G2]. Whether install accepts a subfolder URL: U (validate does: V, local `--help`).
- Manifest: `<plugin-root>/plugin.json` or `<plugin-root>/.antigravity-plugin/plugin.json`. Marketplace submission needs `name`, `displayName`, `description`, `version`, `logo`, `suggestedPrompts`, `author`, a `README.md` and a bundled logo. `displayName` must not carry "Plugin" or "MCP" suffixes or an "Antigravity", "Gemini", "Claude" or "Cursor" prefix. V [G1]
- Skills: `name` 1 to 64 characters matching the folder, `description` 1 to 1,024, optional `disable-model-invocation`. V [G1]. Plugin skills are named `<plugin>:<skill>` (V\*).
- Claude plugins: `agy plugin import claude` migrates them. V [G2]. The local validator says a Claude-format folder "doesn't load as is" but `plugin install` converts it. V (local run)
- Antigravity is listed as an Agent Plugins client. V [X2]

Gemini CLI:

- Manifest `gemini-extension.json` in the extension root; an extension can bundle `skills/` (V\*).
- Gallery: public repo, topic `gemini-cli-extension`, manifest "in the absolute root of the repository or the release archive"; a crawler indexes daily; no submission. V [G4]
- The README says Google-account users were moved to Antigravity CLI in June 2026 and no free tier remains (V\*). Extension skills are not prefixed with the extension name (V\*).

### 4.4 Devin (Cognition), including Windsurf

- Windsurf was renamed Devin Desktop on 2 June 2026 (V\*). Skills paths include `.agents/skills`, `.devin/skills`, legacy `.windsurf/skills`, and many other tools' folders (V\*).
- Devin has plugins. "The plugin is the unit of installation." Manifest precedence: `.devin-plugin/plugin.json`, then `.claude-plugin/plugin.json`, then root `plugin.json`. V [D1]
- "An `AGENTS.md` at the plugin root is injected as an always-on rule in every session." V [D1]. This repo's root `AGENTS.md` is contributor guidance, so the repo root must not be the plugin root.
- Install without a listing: `devin plugins install <owner>/<repo>#<path>`, any Git host, or `--local ./folder`. V [D1]. All `devin plugins` commands need a signed-in account (V\*).
- Marketplace: the Plugins tab combines the Devin marketplace, sourced from GitHub `CognitionAI/devin-marketplace`. V [D2] [D3]. Third parties open a pull request adding an entry with a Git URL, optional path and a full commit SHA; each update needs a new pull request; CI validates; the checklist requires the App Developer Terms and a CLA (V\*).
- Acceptance in practice: merged outside entries are vendors; a 20-skill individual collection has been open since September 2026; no merged independent skills-only collection was found (V\*, GitHub API). Listing is possible but not dependable.
- Devin manifests support `requiredPlugins`. V [D1]. Not needed here.
- Listing budget and skill count limits: U.

### 4.5 GitHub Copilot and VS Code

- Copilot CLI finds a manifest at the plugin root; "A root plugin.json that targets Agent Plugins takes precedence over .plugin/plugin.json and .claude-plugin/plugin.json". V [H1]. Legacy locations include `.claude-plugin/plugin.json`, and marketplaces are read from `marketplace.json`, `.plugin/`, `.github/plugin/` or `.claude-plugin/marketplace.json` (V\* [H1]).
- VS Code "also supports existing Copilot, Claude, and legacy OpenPlugin formats". Extra marketplaces go in the `chat.plugins.marketplaces` setting (experimental). V [H2]
- Default marketplace: awesome-copilot (V\*). Install: `copilot plugin marketplace add OWNER/REPO`, `copilot plugin install PLUGIN@MARKETPLACE`, or a local path (V\*). Installed to `~/.copilot/installed-plugins/MARKETPLACE/PLUGIN-NAME`. V [H1]. Auto-update is on by default only for awesome-copilot (V\*).
- Copilot cloud agent uses plugins through `.github/copilot/settings.json` and also reads repository skills (V\*).
- awesome-copilot external listing: submitted by an issue form, not a pull request; the plugin must live in a public GitHub repository; a path inside the repository is allowed; gates include "`vally lint` ... including Agent Skills spec compliance and valid file references for bundled skills" and an install smoke test; a human maintainer approves. V [H3]. The lint rejected a submission on 13 November 2026 for a reference outside the skill folder (V\*, issue 6417). 102 of the 115 skills link to `../other-skill/`. So this route is expected to need skill changes (R) and is out of scope.
- Content copied into awesome-copilot is relicensed MIT. V [H3]. External listings keep their licence (V\*).
- VS Code Marketplace: a `chatSkills` contribution point exists, so a skills-only extension is possible, with a publisher account and a second release pipeline (V\*). Not recommended.
- GitHub App based Copilot Extensions were deprecated in November 2025 (V\*). Not relevant.
- `gh skill` exists in the installed GitHub CLI (V\*). Installing one skill copies only that skill, so sibling links need `--all` (R).

### 4.6 Cursor

- "Every plugin is manually reviewed before it's listed." V [K2]. Submit the repository link at cursor.com/marketplace/publish (sign-in needed; form fields U). V [K1]
- "Push your plugin to a public Git repository. Commit your logo to the repo (optional but recommended)." V [K1]
- Two formats: Agent Plugins (root `plugin.json`: skills and MCP servers) and Cursor Plugins (`.cursor-plugin/plugin.json`: also rules, agents, commands, hooks). A multi-plugin repository needs `.cursor-plugin/marketplace.json` at the root. V [K1]
- Publisher Terms (6 May 2026): free of charge; permissive licences only (MIT, BSD, Apache 2.0 named); Cursor may reject for any reason; the terms grant Cursor a licence that prevails over the open-source licence on conflict; publisher must make terms and a privacy policy available; publisher indemnifies Cursor; names must not use "Cursor AI" or variations (V\*).
- Security page: all marketplace plugins must be open source; no binaries; every update is reviewed (V\*). Updates are requested by a re-index; staff say to email (R).
- Timing: "usually a couple of weeks, sometimes longer" (R, staff forum post).
- Cursor loads skills from `.agents/skills`, `.claude/skills`, `.codex/skills` and the home equivalents. V [K3]. The installed app also accepts `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` (V\*, read from the app bundle; not documented, do not rely on it).
- Cache: `~/.cursor/plugins/cache/<source>/<plugin>/<sha>/skills/` keeps sibling folders; an installed plugin links `../figma-use/SKILL.md` (V\*, local files).
- Local testing: `~/.cursor/plugins/local/<plugin>`. V [K2]. `cursor-agent --plugin-dir <path>` exists (V\*). No plugin dependencies field (V\*).
- cursor.directory is a separate community listing (R).

### 4.7 Vendor-neutral distribution

- **Agent Skills spec** (agentskills.io): no section on plugins, registries, namespacing or dependencies. `metadata` is a string-to-string map, so `metadata.requires` is legal. Dependencies are open proposals only (V\*).
- **skills.sh / `npx skills`**: finds `skills/` and also skills declared in `.claude-plugin/marketplace.json` or `plugin.json`; installs by symlink or copy into agent folders; no dependency support; listing on skills.sh happens "automatically through anonymous telemetry when users run `npx skills add`"; a `skills.sh.json` file can set groupings and paths (V\*). The CLI collects anonymous telemetry. V [N1]
- **npm**: Claude, Codex and VS Code marketplaces accept an `npm` plugin source (V [C16] for Claude; others V\*). Publishing needs an npm account with 2FA; provenance and trusted publishing need a cloud CI runner such as GitHub Actions (V\*). The names `engineering-department-skills` and `engineering-department` are free on npm today (V\*). npm adds nothing a Git marketplace does not already give.

## 5. Cross-platform compatibility

| File | Read by (status) |
|---|---|
| Root `plugin.json` with the Agent Plugins `$schema` | Codex and ChatGPT (V [O1]); Copilot CLI (V [H1]); Cursor (V [K1]); Antigravity and Devin listed as clients (V [X2]); VS Code and others on the same list (V\*). Claude Code and Gemini CLI are not on the list (V\*). |
| `.claude-plugin/plugin.json` | Claude Code (V [C1]); Devin, second in precedence (V [D1]); Copilot CLI legacy location (V\*); VS Code (V [H2]); Codex fallback (V\*, source); Cursor (V\*, undocumented); Antigravity converts on install (V, local run) |
| `.claude-plugin/marketplace.json` | Claude Code (V [C2]); Codex, "legacy-compatible" (V [O1]); Copilot CLI (V\*); `npx skills` (V\*); Cursor (V\*, undocumented) |
| `.agents/plugins/marketplace.json` | Codex (V [O1]) |
| `.cursor-plugin/plugin.json`, `.cursor-plugin/marketplace.json` | Cursor (V [K1]); Codex (V\*, source) |
| `.antigravity-plugin/plugin.json` | Antigravity; overrides root `plugin.json` (V [G1]) |
| `.devin-plugin/plugin.json` | Devin, first in precedence (V [D1]) |
| `gemini-extension.json` | Gemini CLI (V [G4]) |

Agent Plugins 1.0.0 rules that matter here: status "Published"; the manifest is closed and vendor data goes under `extensions`; "The fixed discovery location is skills/" with immediate children only; every path "MUST remain within the filesystem-resolved plugin root"; no plugin dependencies. V [X1]. So one plugin root exposes all of its `skills/`, and themed subsets need separate roots.

Conclusion: one plugin folder with **two manifests** (root `plugin.json` and `.claude-plugin/plugin.json`) plus **one marketplace file** (`.claude-plugin/marketplace.json`) is expected to serve Claude Code, Codex, Copilot CLI, VS Code and Devin. Antigravity and Cursor listings each need one more small generated file. None of this has been observed in a real harness yet.

Precedents (V\*): `obra/superpowers` and `vercel/vercel-plugin` keep several vendor manifests side by side in one plugin and fail a check when versions differ. `expo/skills` ships root `plugin.json` plus `.claude-plugin/plugin.json` per plugin. `wshobson/agents` generates outputs from one source with a generated-output validator. `anthropics/skills` builds themed plugins from one `skills/` folder with subset entries.

## 6. Design recommendation

### 6.1 Shape: several self-contained themed plugins

Options weighed:

| Option | For | Against |
|---|---|---|
| A. One plugin, 115 skills | One listing. All links work. | Three times Claude's fallback budget; over Cursor's and VS Code's. Twice the size of the largest plugin in OpenAI's catalogue. 931 files, held at Anthropic. One policy problem (blockchain) blocks everything. |
| B. Themed plugins, each a set of departments plus its `requires` closure | Each fits every known budget and file limit. All 127 relative references keep working (measured). Policy risk is isolated in one pack. Matches how the installer already works. | Four foundation skills are duplicated in every pack. More listings to submit. |
| C. One plugin with a router: most skills marked not model-invocable | One listing, small listing text. The orchestrator's routing table already exists. | Needs a per-platform change to every generated skill (frontmatter flag for Claude, Cursor, Antigravity; a new `agents/openai.yaml` per skill for Codex). Skills stop being picked automatically. Still 931 files and one policy surface. More glue, weaker behaviour. |

Recommendation: **B**. Reasons: it needs no change to any skill and no per-platform transformation of skill content; the closure rule is already implemented and tested (`resolveRequires`); the measured link check shows it is complete.

Cross-skill links and namespacing:

- Relative links (`../other-skill/SKILL.md`) and sibling scripts (`../smart-contract-evm/scripts/...`, `<engineering-contract>/scripts/manifest.mjs`) resolve inside one plugin folder because the plugin is copied as a unit (Codex and Cursor: V\* from local caches; Claude: R). They would break across plugins, because each plugin gets its own cache directory. Therefore every pack carries its own closure, and Claude's `dependencies` field is not used.
- Backticked skill names: in a plugin the skill appears as `pack:skill-name`. A bare name in the text still identifies it for the model. Names of skills in other packs are already handled by the orchestrator rule ("A named skill is not installed: say which"). Not yet observed in a harness.
- If a user installs two packs, the four foundation skills appear twice under different prefixes. Cost: about 850 listing characters per extra pack. Accepted, and stated in each README.

### 6.2 Location: same repository, generated and committed under `plugins/`

| Option | For | Against |
|---|---|---|
| Same repo, `plugins/<pack>/` committed | Marketplace entries are plain relative paths, which every vendor supports. Tests and vendor validators run on the committed tree. Same pattern as `catalog.json`. A tag gives an immutable ref for Devin, Cursor and the Anthropic directory. | Skill files exist twice in the repo; pull request diffs grow (mitigate with `linguist-generated`). |
| Same repo, built only on a release branch | `main` stays free of copies. | Marketplace on `main` must point at another ref; local testing needs a temporary build; a two-branch release script. More glue. |
| Separate repository | Clean listing page. | Second repository, cross-repo push at release, and CI cannot run on this account today. |

Recommendation: **same repository, committed**. The Anthropic directory takes "repository + folder + tracked branch or tag", Devin takes "Git URL + path + SHA", Cursor and Antigravity take a repository link, OpenAI takes a ZIP of the folder. One committed folder satisfies all of them.

How each marketplace entry points at it:

| Marketplace | Pointer |
|---|---|
| Own (Claude Code, Codex, Copilot CLI, VS Code) | `.claude-plugin/marketplace.json` at the repo root, entries `"source": "./plugins/<pack>"` |
| Anthropic directory | repository, folder `plugins/<pack>`, tracked tag or a `release` branch |
| OpenAI directory | ZIP of `plugins/<pack>` |
| Devin marketplace | Git URL, `path: plugins/<pack>`, commit SHA of the release tag |
| Cursor | repository link; `.cursor-plugin/marketplace.json` at the root |
| Antigravity | repository link or subfolder URL; `.antigravity-plugin/plugin.json` in the folder |

The current root `.claude-plugin/plugin.json` (all 115 skills as one plugin) should be removed. It exceeds the budget, and a root `plugin.json` conflicts with subset or sub-folder entries.

### 6.3 Pattern: single source, generated artifacts, drift check

Pattern: **one canonical model, one generator, one small emitter per target (ports and adapters), with a `--check` drift mode**. It is the pattern this repo already uses for `catalog.json`, working rules and licence files, and the one `wshobson/agents`, `superpowers` and `vercel-plugin` use for multi-vendor manifests. Alternatives rejected: hand-kept manifests per vendor (drift, shown by the precedents needing version-sync scripts); symlinks from `plugins/` to `skills/` (rejected by Anthropic's checklist, skipped by Codex, refused by Antigravity); a vendor conversion tool at install time (works only where the vendor offers it).

- Source: `skills/`, `package.json` version, one new file that maps departments to packs and holds listing text, one icon.
- Generator: copies skill folders byte for byte, writes manifests through emitters, copies `LICENSE`, `NOTICE`, a generated `README.md` and the icon into every plugin folder.
- Attachment point per vendor: one emitter file. Adding or removing a platform touches one file and one test.
- Versioning: the `package.json` version is the only version (already the rule in CONTRIBUTING). Every manifest gets it. Release is one tag `v<version>`.
- Drift: `build-plugins --check` in `npm run check`, in the validator, in the tests and in the CI workflow.

The common-sense test:

| Later change | Result |
|---|---|
| Add a skill in an existing department | `npm run sync` regenerates. No other edit. |
| Add a department | The build fails with "department X is in no pack" until one line is added. |
| Rename or remove a skill | `npm run sync` rewrites the output; stale folders are removed. |
| Change, add or remove a CI step | No effect. The drift check also runs in `npm run check` and the tests. |
| A vendor changes its manifest | One emitter and its test change. |
| Add or drop a platform | Add or delete one emitter file. |

### 6.4 Naming

Constraints found: lowercase kebab-case everywhere; at most 21 characters (OpenAI rule with the 42-character skill); no vendor names (Anthropic validator, Antigravity docs, Cursor terms, OpenAI brand rule against implying endorsement); no "Plugin" or "MCP" suffix (OpenAI, Antigravity); not only generic words (Anthropic hold, OpenAI guideline); not a look-alike of Anthropic's `engineering`.

No listed plugin named `engineering-department` was found in the Anthropic catalogues, OpenAI's repository snapshot, both Antigravity catalogues, the Gemini feed, both Copilot marketplaces, or Cursor's catalogue (V\*). Near names: `engineering` (Anthropic), `engineering-team` and `software-engineering-handbook` (Antigravity), `software-engineering-team` (awesome-copilot), `compound-engineering` (Cursor). A GitHub project `ai-engineering-department` for Claude Code exists (V\*).

Proposal: one identifier per pack on every platform, prefix `eng-dept-`. Marketplace name stays `engineering-department`.

| Pack | Identifier (length) | Display name (30 or fewer) |
|---|---|---|
| core | `eng-dept-core` (13) | Engineering Department: Core |
| web-mobile | `eng-dept-web-mobile` (19) | Eng Department: Web and Mobile |
| backend-data | `eng-dept-backend-data` (21) | Eng Department: Backend, Data |
| infra | `eng-dept-infra` (14) | Eng Department: Infrastructure |
| ops-security | `eng-dept-ops-security` (21) | Eng Department: Ops, Security |
| quality | `eng-dept-quality` (16) | Eng Department: Quality and CI |
| blockchain | `eng-dept-blockchain` (19) | Eng Department: Blockchain |

`engineering-department` itself can be the plugin name everywhere except OpenAI. A name that differs per platform would need a mapping and is not worth it.

### 6.5 Attribution and licence

Apache-2.0 section 4 requires a copy of the licence and, where a NOTICE file exists, "a readable copy of the attribution notices contained within such NOTICE file" in derivative works (V\* [N2]). Every skill folder already carries NOTICE. The generator must also put `LICENSE` and `NOTICE` in every plugin root, set `license: "Apache-2.0"` and the author in every manifest, and a test must fail when either file is missing. Anthropic and Antigravity also require a README in the plugin folder.

Cursor's Publisher Terms and Cognition's App Developer Terms add licence grants and indemnities on top of Apache-2.0. Kevin should read them before accepting; this report does not judge them.

### 6.6 What needs Kevin personally

| Item | Needed for |
|---|---|
| Decisions listed in the development plan | Everything |
| One square PNG icon, final before first Anthropic submission | Anthropic, OpenAI, Antigravity, Cursor |
| Paid Claude plan; connect GitHub in claude.ai; accept Software Directory Terms; submit; press Publish for each version | Anthropic directory |
| OpenAI Platform organisation; identity verification; policy attestations; upload; Publish | OpenAI directory |
| Cursor account; Publisher Terms; form | Cursor Marketplace |
| Google account; intake form | Antigravity Marketplace |
| Pull request; App Developer Terms; CLA | Devin marketplace |
| Approval of a privacy statement and a support channel | OpenAI guideline, Cursor terms, Anthropic policy |
| Explicit approval of every push, tag, submission and publish | All |

GitHub billing lock (Actions cannot run): GitHub's page says paid features are locked and a failed hold can "block GitHub Actions or other free-tier access" (V\*). It does not say whether pushes, pull requests or releases are affected (U). A push to the public repo worked today. No submission route found needs this repo's Actions: Anthropic and OpenAI scan on their side, Devin and awesome-copilot run checks in their own repositories, Cursor reviews by hand. Effects: no CI evidence on pull requests (checks must be run locally and recorded), no push-triggered automation, and npm trusted publishing would be unavailable (npm is out of scope).

### 6.7 Testing per platform

No harness has been observed installing, listing or loading these skills. Acceptance evidence per harness is: install from the marketplace file, see the namespaced skills listed, load one skill, follow one relative link to a sibling skill, and run one sibling script.

| Platform | Can be checked locally | Cannot be checked locally |
|---|---|---|
| Claude Code (2.1.330 installed) | `claude plugin validate` (also `--profile directory`), local marketplace install, `claude plugin details`, a session with `--plugin-dir` | Cache copy from a Git source (needs a pushed ref); portal validation; safety scan; review; claude.ai chat and Cowork behaviour |
| Codex (0.164.0 installed) | Local marketplace add and install with `--json`; a session that loads a skill | Portal ZIP validation and scan; ChatGPT web behaviour |
| Antigravity (`agy` 1.5.16 installed) | `agy plugin validate <folder>`; local install (needs sign-in) | Marketplace review |
| Cursor (app and `cursor-agent` installed) | `~/.cursor/plugins/local/`, `cursor-agent --plugin-dir` (needs sign-in) | Marketplace review and listing |
| Devin (app 3.14 installed, CLI inside the bundle) | `devin plugins install --local` (needs sign-in) | Marketplace pull request checks |
| Copilot CLI (not installed), VS Code 1.148.0 | VS Code `chat.pluginLocations`; Copilot CLI only after installing it | awesome-copilot gates |

### 6.8 Security

- Every vendor warns that plugins run with the user's privileges and that listing is not a security guarantee (V [C3], V\* others).
- What reviewers and scanners check: Anthropic scans every version and blocks paths that climb out of the plugin, system files, symlinks, hidden or encoded instructions and instructions pulled from external sources (V [C7] [C11]). OpenAI scans every skill and forbids lifecycle hooks in submissions (V [O2] [O6]). Cursor reviews security, data handling and quality by hand and ships no binaries (V\*). awesome-copilot rates bundled scripts as high risk (V\*).
- This repo ships no plugin-level hooks, MCP servers, `bin/` or binaries. That is the lowest-risk plugin shape.
- Content that may draw a hold or rejection: 99 shell scripts and 138 `.mjs` files inside skills; files that mention `sudo` (5), `rm -rf` (26), `eval` (10), private keys or mnemonics (17), transaction broadcast commands (4), `npx` (39). No `curl | sh` pattern, no prompt-override text. Git hook assets (`husky-security-hooks`) are project files, not plugin lifecycle hooks, but a scanner may not tell the difference.
- The blockchain pack touches both Anthropic's cryptocurrency rule and OpenAI's crypto-transfer rule. Keep it in its own pack and do not submit it there without asking the vendor.
- Working rule 1 tells the agent to read current official documentation. That is reference lookup, not fetching behavioural instructions, but Anthropic's rule 2.F is close; a reviewer could ask.

## 7. Risks

| Risk | Likelihood | Effect | Response |
|---|---|---|---|
| Harness behaviour differs from the docs (links, namespaced names, sibling scripts) | Medium | Skills load but cross-references fail | Phase of real-harness evidence before any release |
| Directory reviewers hold or reject for scripts or for "generic" content | Medium | Delay | Submit the core pack first; answer findings; do not weaken skills |
| Blockchain pack rejected on policy | High at Anthropic and OpenAI | That pack not listed there | Own marketplace only for that pack |
| claude.ai chat or ChatGPT web cannot read sibling skills | Unknown | Links fail on those surfaces | Test; state supported surfaces in the README |
| Duplicate foundation skills when two packs are installed | Certain | About 850 extra listing characters, mild confusion | Document; revisit only if users complain |
| Vendor formats change (all are under a year old) | High over a year | One emitter needs an update | One emitter per vendor; verification checklist per release |
| Icon fixed at first Anthropic submission | Certain | Cannot change later | Final icon before submitting |
| Terms with licence grants and indemnity (Cursor, Cognition) | Certain | Legal exposure | Kevin reads and decides per platform |
| No CI while Actions is locked | Certain | Drift or failures reach `main` unnoticed | Local `npm run check` and tests, output recorded in each change |
| Generated copies edited by hand | Low | Drift | `--check`, a generated-file header in each README, `linguist-generated` |

## 8. Unknowns

1. Review time at Anthropic, OpenAI and Antigravity. Fees at OpenAI and Antigravity (none stated).
2. Whether Anthropic's validator flags `..` inside skill code blocks that stay within the plugin.
3. Whether Anthropic's directory treats `eng-dept-*` or "Engineering Department" as a look-alike of `engineering`.
4. Whether smart-contract guidance counts as "cryptocurrency software" for Anthropic.
5. Whether sibling skills are reachable in claude.ai chat sandboxes and in ChatGPT cloud sessions.
6. Whether a new version at Anthropic is defined by commit or by `plugin.json` version.
7. Listing budgets for Devin, Antigravity, Copilot CLI and ChatGPT web.
8. Whether Codex and Copilot CLI accept this repo's `.claude-plugin/marketplace.json` unchanged (documented as supported, not run).
9. Whether Antigravity accepts individuals in its partner Marketplace, and whether `agy plugin install` accepts a subfolder URL.
10. Whether Cursor requires verified-publisher status.
11. What a GitHub billing lock restricts besides Actions.
12. Whether `npx skills` lists skills twice once `plugins/` exists.
13. The form fields of the Cursor and Antigravity submissions, and the screens of both developer portals.

Sources that conflict:

- Anthropic: the publish docs and the official repo README both send third parties to the portal, but word the status of `claude-plugins-official` differently.
- Anthropic: `--profile directory` is in the installed CLI but not in the docs pages read.
- OpenAI: guidelines require a privacy policy; the submission pages make the URL optional for skills-only ZIP uploads.
- OpenAI: the plugin-creator skill scaffolds `.codex-plugin/`; the build page prefers root `plugin.json`.
- Cursor: a staff post in July 2026 said submissions were closed; later posts and the current docs name the form as the path.
- Copilot: CLI and VS Code order legacy manifests differently; skill invocation is `/plugin:skill` in VS Code and `/plugin/skill` in the CLI.
- Antigravity: docs say kebab-case names; the live schema allows more.

## 9. Sources

Opened by me (V). URL, then what it supports.

| Key | URL | Supports |
|---|---|---|
| C1 | https://code.claude.com/docs/en/plugins/manifest-reference (fetched through /plugins-reference) | `plugin.json` fields, name rules, path rules, variables, layout, `bin/`, strict mode |
| C2 | https://code.claude.com/docs/en/plugins/create-marketplace (fetched through /plugin-marketplaces) | Marketplace file, relative sources, validate and install loop |
| C3 | https://code.claude.com/docs/en/plugins/install (fetched through /discover-plugins) and https://code.claude.com/docs/en/plugins | Install, scopes, auto-update defaults, synced plugins, trust warning |
| C4 | https://code.claude.com/docs/en/plugins/publish.md | Directory reaches claude.ai, Cowork, Claude Code; portal URL |
| C5 | https://code.claude.com/docs/en/skills.md | Listing budget text, 1,536 cap, substitutions |
| C6 | https://code.claude.com/docs/en/env-vars.md | `SLASH_COMMAND_TOOL_CHAR_BUDGET`, 1% and 8,000 fallback |
| C7 | https://claude.com/docs/plugins/pre-submission-checklist.md | 512 files, 256 KiB, `..` rule, names, README and licence, symlinks |
| C8 | https://claude.com/docs/plugins/submit.md | Portal steps, GitHub access, repository and folder fixed, tracked branch or tag, publish flow, 10 per day |
| C9 | https://claude.com/docs/directory/publish.md | Plans and roles, Verified status |
| C10 | https://code.claude.com/docs/en/plugins/anthropic-marketplaces.md | Official, community and topic marketplaces |
| C11 | https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy | Cryptocurrency, privacy policy, examples, external instructions |
| C12 | Local `~/.claude/plugins/marketplaces/claude-plugins-official/README.md` and `marketplace.json` (synced 26 Nov 2026) | Submissions moved to the portal; 317 entries; source kinds |
| C13 | https://claude.com/docs/plugins/platform-support.md | Components per app, `bin/`, 5,000 files and 200 MB |
| C14 | https://code.claude.com/docs/en/plugins/loading.md | Cache path, in-place loading, version resolution |
| C15 | https://code.claude.com/docs/en/plugins/dependencies.md | Cross-marketplace dependency allowlist |
| C16 | https://code.claude.com/docs/en/plugins/marketplace-reference.md | Source types incl. `git-subdir` and `npm`, strict table, reserved names |
| C17 | Local CLI: Claude Code 2.1.330 `claude plugin --help`, `validate --help`, `install --help`, `tag --help`, `marketplace add --help`, and `claude plugin validate . [--profile directory]` | Commands, flags, validation result, icon rule |
| O1 | https://developers.openai.com/plugins/build/plugins.md | Root `plugin.json`, `extensions.com.openai`, fallback, marketplace paths, cache path, `git-subdir` |
| O2 | https://developers.openai.com/plugins/deploy/submission.md | Who submits, portal URL, hooks and apps not accepted, skills-only exemption, name rule |
| O3 | https://developers.openai.com/plugins/plugin-guidelines.md | Verification, prohibited categories, naming, skills-only eligibility |
| O4 | https://learn.chatgpt.com/docs/plugins.md | Universal directory, surfaces, IDE extension, API-key limits |
| O5 | https://learn.chatgpt.com/docs/build-skills.md | 2% and 8,000 budget, overflow, `allow_implicit_invocation` |
| O6 | https://developers.openai.com/plugins/deploy/submission-errors.md | 64-character combined name, ZIP limits, nested skills, optional URLs, scan time |
| O7 | Local CLI: Codex 0.164.0 `codex plugin --help` and subcommands, `codex plugin marketplace list`; local `~/.codex/.tmp/plugins` (snapshot of 8 Jul 2026) | Commands; curated marketplace layout and manifests |
| G1 | https://antigravity.google/docs/build-plugins.md | Manifest paths, required listing fields, intake form, name rules, skill fields |
| G2 | https://antigravity.google/docs/plugins.md | Install from GitHub or folder, import from Claude or Gemini |
| G4 | https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/extensions/releasing.md | Gallery crawl, topic, root manifest |
| G5 | Local CLI: `agy plugin validate --help` and `agy plugin validate .` (1.5.16) | Validate targets; Claude-format result |
| D1 | https://docs.devin.ai/cli/extensibility/plugins/overview.md | Manifest precedence, `AGENTS.md` rule, install commands, `requiredPlugins` |
| D2 | https://docs.devin.ai/product-guides/plugins.md | Customize page, marketplace list |
| D3 | https://raw.githubusercontent.com/CognitionAI/devin-marketplace/main/README.md | Marketplace repo, contribution pointer |
| H1 | https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference | Manifest precedence, install paths |
| H2 | https://raw.githubusercontent.com/microsoft/vscode-docs/main/docs/agent-customization/agent-plugins.md | Formats supported, marketplaces setting |
| H3 | https://raw.githubusercontent.com/github/awesome-copilot/main/CONTRIBUTING.md | External plugin workflow, gates, MIT clause, rejection policy |
| K1 | https://cursor.com/docs/reference/plugins.md | Formats, submission, multi-plugin marketplace file |
| K2 | https://cursor.com/docs/plugins.md | Manual review, local plugin folder |
| K3 | https://cursor.com/docs/skills.md | Skill folders read, GitHub import needs marketplace file |
| X1 | https://agent-plugins.org/specification | Status, fixed `skills/`, containment |
| X2 | https://agent-plugins.org/compatible-clients | Client list |
| N1 | https://raw.githubusercontent.com/vercel-labs/skills/main/README.md | Telemetry |

Opened by research sub-agents only (V\*), not re-opened by me:

- Claude: `code.claude.com/docs/en/plugins/{security,host-marketplace,components,measure,cli-reference}.md`, `claude.com/docs/plugins/{overview,build}`, `claude.com/docs/skills/how-to`, `github.com/anthropics/{claude-plugins-community,knowledge-work-plugins,skills}`, `claude.com/marketplace/plugins/engineering`.
- OpenAI: `developers.openai.com/plugins/llms-full.txt`, `/plugins/guides/submit-claude-plugin.md`, `/plugins/deploy/desktop-only.md`, `github.com/openai/codex` at `rust-v0.164.0` (marketplace, store and skills source), `github.com/openai/plugins`, `help.openai.com/en/articles/20001256`, `openai.com/brand`.
- Google: `antigravity.google/blog/plugin-marketplace-in-antigravity/`, `antigravity.google/docs/{skills,rules,customization-discovery}.md`, both gstatic marketplace catalogues, `agy changelog`, `github.com/google-gemini/gemini-cli` docs and source (G3).
- Devin: `docs.devin.ai` skills, CLI reference, desktop and Windsurf pages; `github.com/CognitionAI/devin-marketplace` contribution skill, validator and pull request list; `cognition.com/legal/app-terms`.
- GitHub and VS Code: `docs.github.com` plugin concepts, marketplace how-to, cloud agent settings, locked account page; `microsoft/vscode` 1.148.0 source; `microsoft/vscode-docs` references; `github/copilot-plugins`; `github/copilot-cli` changelog; awesome-copilot issues 5128, 5582, 6417; VS Code publishing and contribution-point pages.
- Cursor: `cursor.com/marketplace-publisher-terms`, marketplace security help page, CLI changelog, forum threads 163761, 164946, 170458, 172489, 176372; `github.com/cursor/plugins` schemas; `github.com/cursor/plugin-template`; the installed Cursor 3.17.8 bundle.
- Cross-vendor: `agentskills.io/specification`, `github.com/agentskills/agentskills` issues, `github.com/vercel-labs/skills` docs, `skills.sh` docs, `apache.org/licenses/LICENSE-2.0` (N2), npm registry lookups, `github.com/obra/superpowers`, `vercel/vercel-plugin`, `expo/skills`, `wshobson/agents`, `NVIDIA/skills`, brand pages of Anthropic, OpenAI, GitHub, Google and Cursor.

Could not be opened:

- https://claude.ai/directory/manage and https://claude.ai/directory (HTTP 403 without sign-in).
- https://platform.openai.com/plugins (needs sign-in; not attempted).
- https://cursor.com/marketplace/publish form body (needs sign-in).
- Antigravity intake form after page 1 (asks for an email; nothing was submitted).
- app.devin.ai (needs sign-in); `devin.ai/marketplace` and Devin acceptable-use policy (404, guessed URLs).
- `antigravity.google/docs/cli/plugins.md`, `/security`, `/plugin-security`, `/admin-controls` (404).
- `cursor.com/docs/plugins/building.md`, `cursor/plugins` CONTRIBUTING (404); cursor.directory (HTTP 429).
- `github.com/openai/plugins` CONTRIBUTING (404; the file does not exist).
- `github.com/vercel-labs/plugins`, `kiro.dev/docs/plugins/` (404); Microsoft trademark page (403).
