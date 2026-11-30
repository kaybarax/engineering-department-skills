# Plugins: maintainer guide

Skills in `skills/` are the source. `node scripts/build-plugins.mjs` copies them, byte for byte, into `plugins/<pack>/` and writes the manifests. `--check` reports drift and writes nothing; the validator, the tests and CI run it.

Pattern: one model, one generator, one small emitter per vendor. Other designs were weighed in [the research](plans/2026-11-29-plugin-distribution-research.md).

## Change something

| Change | Do |
|---|---|
| Add, rename or remove a skill | `npm run sync` |
| Add a department | Add it to one pack in `shared/plugin-packs.json`; the build fails until you do |
| Texts, prompts, keywords | `shared/plugin-packs.json`, `shared/plugin-readme.template.md` |
| Version | `package.json`, then `npm run sync` |
| Icon | Source `shared/plugin-icon.svg`; export to `shared/plugin-icon.png` (square PNG, 512 to 2048 px, under 2 MB), then sync |
| Add a platform | One file in `scripts/lib/plugin-targets/`, one line in its `index.mjs`, one test |
| Drop a platform | Remove both; delete its root file by hand (the build deletes only inside `plugins/`) |

The build refuses: a pack over the listing budget or 512 files, a `plugin:skill` name over 64 characters, a link that leaves the pack, symlinks, and paths outside the pack.

## What reads what

| File | Emitter | Read by |
|---|---|---|
| `plugins/<pack>/plugin.json` (Agent Plugins 1.0.0) | `agent-plugins.mjs`; OpenAI data under `extensions["com.openai"]` from `openai.mjs` | Codex, ChatGPT, Copilot, VS Code |
| `plugins/<pack>/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` | `claude.mjs` | Claude Code, Devin; the marketplace file also Codex, Copilot |
| `plugins/<pack>/.cursor-plugin/plugin.json`, `.cursor-plugin/marketplace.json` | `cursor.mjs` | Cursor |
| `plugins/<pack>/.antigravity-plugin/plugin.json` | `antigravity.mjs` | Antigravity (it ignores the root `plugin.json` then) |

Only what [the evidence](audits/plugin-evidence) and the checklist below record has been observed; the rest is from vendor documentation.

## Archives

`scripts/pack-plugins.sh [--out FOLDER] [PACK ...]` makes `dist/<pack>-<version>.zip`. It stops on drift, links, more than 512 files or 100 MB. The same content gives the same bytes with the same `zip` program. It uploads nothing. Do not upload the blockchain archive to the OpenAI or Anthropic directories.

## Before a public release

Each step is a separate decision of the owner: push, tag, every submission, every publish, every vendor's terms.

1. `npm run check`, the tests, `claude plugin validate . --strict`, per pack `claude plugin validate plugins/<pack> --profile directory --strict` and `agy plugin validate plugins/<pack>`.
2. Icon final: Anthropic sets the listing icon once, at the first submission.
3. Privacy statement and support channel approved and reachable: `PRIVACY.md` on `main`.
4. After the tag: install from the Git source in an empty configuration folder and repeat the evidence checks.
5. Submit the core pack first. Order: [development plan](plans/2026-11-29-plugin-development-plan.md), phases 4 to 8.

Known points:

- `agy plugin validate --strict` exits 1 with one warning: the root `plugin.json` is ignored. Antigravity documents this as expected in repositories for several tools; its documented filter passes, so use `agy plugin validate` without `--strict`.
- The Antigravity marketplace file format differs from the Claude one; a pack folder validates, the marketplace file does not.
- Terms: `TERMS.md`. OpenAI's submission guide (Plugin Creator 0.1.28, `prepare-plugin-submission`) requires website, support, privacy and terms URLs; its web documentation calls them optional for skills only. Cursor's publisher terms expect the plugin's terms and privacy policy to be visible to users.
- Antigravity installs from GitHub without a listing: `agy plugin install https://github.com/kaybarax/engineering-department-skills/tree/<tag>/plugins/eng-dept-core` (tested with 1.5.20, 2026-11-30; the bare repository URL installs all seven packs). Devin: `devin plugins install "kaybarax/engineering-department-skills#plugins/eng-dept-core"` (from its help, not run).
- Devin reads a `logo` and the Claude manifest has `icon`, so a Devin card may have no image.
- The blockchain pack is valid for every format but not meant for the Anthropic and OpenAI directories (their cryptocurrency rules).
- Two plugins installed together list the shared skills twice; an unprefixed skill name then matches several.

## Anthropic checklist for eng-dept-core

From https://claude.com/docs/plugins/pre-submission-checklist.md, read 2026-11-29, against the generated folder. `[x]` checked here, `[ ]` fails, `[?]` only the portal or the owner can tell.

**Not accepted as it is (portal validation of `v0.1.0`, 2026-11-30; nothing was submitted).** The directory takes scripts, programs and other restricted files only from Verified organizations. `claude plugin validate --profile directory --strict` does not test this rule, so its pass is not a sign of readiness; validate in the portal.

| Result | Finding | Cause | What we do |
|---|---|---|---|
| Blocking | `LOCAL_CODE_FILE_TYPE` | scripts and some templates: by our count 33 files in 13 of the 19 core skills; by file type, not checked one by one | Verified status, or a separate edition without those files. Do not rename scripts to an allowed type. |
| Will be refused (5) | `UNREAD_ASSET_REFERENCED` | `02-hygiene.sh` reads every tracked file to check its size, so the validator links it to `assets/icon.png` and to the four manifests that name the icon | Nothing to fix: the check must read all files. Appeal. |
| Will be refused (1) | `MCP_FORWARDS_CREDENTIAL_ENV` | `git-changes.mjs` passes the environment to `git` and held an escaped Git LFS address in a pattern | 0.1.1 writes the address plainly; not validated again. Nothing is sent. Appeal if it remains. |
| Warning | `RUNTIME_FETCH_EXEC` | `toolchain-version-pinning/SKILL.md`: `curl` piped to `jq` for version lookups; nothing downloaded is run | Keep. |
| Warning | fields `icon`, `supportUrl`, `privacyPolicyUrl` | read by the directory only | Keep. |

Verified status: the portal asks for a paid plan and a proven domain, then a person checks that the legal name and website match. Custom icons are listed as a Verified benefit. Until then, install from GitHub; that route is unaffected.

Repository and layout

- [x] `.claude-plugin/plugin.json` in the folder; one folder per submission.
- [x] No component path in the manifest, no hook, no MCP server; the build refuses a link that leaves the pack.
- [x] No links or submodules (`git ls-files -s`: no mode 120000 or 160000), no Git LFS.
- [x] No system files; the validator and the build report them.
- [x] File and folder names valid on Windows and macOS (`isPlainPath`, and no two names that differ only by case).
- [x] `.gitattributes` holds only `linguist-generated`.
- [x] Repository: about 2,480 files and 1,250 folders; 3.4 MB archive, 12.5 MB unpacked.

Manifest, README, licence, files

- [x] `name` lowercase, 13 characters; `displayName`, `author.name` ASCII; `description`, `author`, `version` set; no component keys.
- [?] Name free, and not "made only of generic words" (a hold).
- [x] README above 40 words (build limit); `LICENSE`, `NOTICE` and `license` present.
- [x] 93 files, largest under 256 KiB; text and one PNG; the README has no bundled image.

What it runs and connects to

- [x] Launchers pinned: see the next table.
- [x] No package-manager configuration file.
- [?] No real credentials. Synthetic values exist in a test and as detection patterns: `engineering-contract/scripts/manifest.mjs` and `manifest.test.mjs` (a fake database URL). A scanner may report them.
- [x] No credential of the user's environment is sent to a server (no such variable beside a request).
- [x] No MCP server, hook, agent, command or LSP server; no lockfile; no dynamic-context line. The "reviewer always checks" items for hooks and servers do not apply.
- [x] Skill front matter: validator and `claude plugin validate plugins/eng-dept-core --profile directory --strict` (2.1.330, exit 0, "These checks found nothing to report", 2026-11-29). It does not cover the file-type rule above.

Scan and behavior

- [?] Security scan; Software Directory Policy; review.
- [x] README describes what the plugin runs, sends or fetches, and names the hosts skills may tell the agent to read.
- [?] Output compared with and without the plugin; every surface loaded (claude.ai chat and Cowork are not tested).

Launcher rule. Exact wording: "Pin every package that a launcher runs to an exact version", not a range or `@latest`, and "Run `uv run` with `--locked` or `--frozen`." A violation blocks. All lines in the pack that name a launcher:

| File under `plugins/eng-dept-core/skills/` | Text | Judgement |
|---|---|---|
| `engineering-docs-adr-runbooks/SKILL.md:94` | `npx --yes @mermaid-js/mermaid-cli@12.2.0 ...` | Passes: exact version |
| `toolchain-version-pinning/SKILL.md:104` | `uv run --locked python --version` | Passes |
| `package-manager-migration/SKILL.md:67` | `git grep -nE '...(npm\|npx\|...bunx?) '` | Passes: a search pattern, runs no launcher |

The page does not say whether text in `SKILL.md` counts; only the neighbouring rule about unreadable programs exempts it. The other packs still hold unpinned launchers; fix those before submitting them.

## What the owner clicks

Agents do none of this. Common fields, from `shared/plugin-packs.json`:

- Repository `https://github.com/kaybarax/engineering-department-skills`, folder `plugins/eng-dept-core`, ref: the release tag (`v0.1.2`).
- Name `eng-dept-core`; display name `Engineering Department: Core`; short description `Process for software work`; description: "Engineering process skills: specification, planning, test-first work, debugging, review, completion checks and shared project contracts."
- Prompts: "Use the engineering department orchestrator to plan the next step in this project"; "Find the root cause of this failing test before changing any code"; "Review my uncommitted changes and list the problems by severity".
- Support `https://github.com/kaybarax/engineering-department-skills/issues`; privacy `https://github.com/kaybarax/engineering-department-skills/blob/main/PRIVACY.md`; website `https://ai.kibora.org/engineering-department`; licence Apache-2.0; author Kevin Barasa.

| Vendor | URL | Steps and fields | Asks the owner to accept |
|---|---|---|---|
| Claude | https://claude.ai/directory/manage | Paid plan; connect GitHub (push access). Submit new, Plugin bundle. Repository, Plugin path, Branch or tag; Validate. Listing details are read from the files. Data handling: reads or stores personal data, sends data to other services, retention, intended for people under 18. Contact email. Choose webhook or scheduled check. Submit for review, later Publish. | Four acknowledgements; Software Directory Terms and Policy |
| OpenAI | https://platform.openai.com/plugins | Verify the individual or business identity; Upload new or existing plugin; choose the developer identity; upload `dist/eng-dept-core-<version>.zip`. Listing text, category `Developer Tools`, capabilities `Read`, `Write`, URLs, prompts and icon come from the archive and are read-only. Wait for the metadata and skill scans (up to 2 hours). Submit for review; after approval, Publish plugin. No review cases, video or terms URL for skills only. | Policy attestations; plugin guidelines |
| Cursor | https://cursor.com/marketplace/publish | Sign in; repository link. Other fields appear after sign-in (not known). | Terms at https://cursor.com/marketplace-publisher-terms: licence grant, indemnity, privacy policy |
| Antigravity | https://forms.gle/2EX5RFYPoJe1UgxR9 | Partner intake form. First page: email; later pages not seen. | Not shown on the first page |
| Devin | https://github.com/CognitionAI/devin-marketplace | Pull request to `.devin-plugin/plugin.json`, in `optionalPlugins`, sorted: `{ "source": "git-subdir", "url": "https://github.com/kaybarax/engineering-department-skills.git", "path": "plugins/eng-dept-core", "sha": "<40-hex commit of the tag>" }`. No display metadata. Run its `scripts/validate.py --fix` and `--fetch`. | App Developer Terms (https://cognition.com/legal/app-terms), by the checklist and by opening the request; includes an indemnity |
