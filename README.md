# Engineering Department Skills

Agent Skills covering the work of a software engineering department: process, backend, web, mobile, data, infrastructure, security, testing and blockchain. Each skill is a folder with a `SKILL.md` that follows the [Agent Skills specification](https://agentskills.io/specification).

Every skill carries the same working rules (evidence, no invention, approval before risky actions, test integrity) and the same shared contract for ports, health paths, env names, auth and file ownership. Design goes through one architecture-and-patterns skill, and code quality through one engineering-principles skill (SOLID, KISS, DRY, YAGNI and others). Skills default to standalone services; monorepo is optional. They are not tied to one cloud.

[catalog.json](catalog.json) lists every skill with its department, description, requirements and bundles. It is generated.

## Status

- Version 0.1.0. Not yet released or published to any registry or marketplace.
- Instructions, not a framework: an agent still has to read, decide and verify. Expect to review its work.
- Structure, links, names and contract values are checked by a validator in CI. That does not prove every technical claim. A skill with `lastVerified` in the catalogue had claims checked against current documentation on that date, though not every claim; one without it had no recorded check. Where a skill names something as not verified, take that literally.
- The skills have not been measured with an evaluation suite on any harness.
- **Licence:** [Apache-2.0](LICENSE), copyright Kevin Barasa. If you redistribute this project or work derived from it, keep the licence, the copyright notices and the attribution in [NOTICE](NOTICE). Each skill folder carries its own copy of NOTICE.

## Install

Needs Node.js 20 or newer and Bash. No packages are installed, and the target project does not need a `package.json`.

### Existing project

Start small. Preview, then install the adoption bundle, and ask your agent to read `agent-working-agreement` and record the project's current values before changing anything.

```bash
./scripts/install-skills.sh --target /path/to/project --bundle brownfield-adoption --dry-run
./scripts/install-skills.sh --target /path/to/project --bundle brownfield-adoption
```

The installer never overwrites a skill folder you edited or created yourself (use `--force` to replace it; a backup is kept in `.engineering-skills-backup/`, which Git ignores). It writes only the skill folders, `.engineering-skills.lock.json`, and one marked block in `AGENTS.md` (plus an `@AGENTS.md` import in `CLAUDE.md` or `GEMINI.md` for those agents).

### New project

```bash
mkdir my-service && git -C my-service init
./scripts/install-skills.sh --target my-service --bundle core-process --bundle python-service
```

Then ask your agent to run `engineering-department-orchestrator`.

### Choosing what to install

```bash
./scripts/install-skills.sh --target <dir> --skill eslint-typescript-setup   # plus what it requires
./scripts/install-skills.sh --target <dir> --bundle node-ts-quality          # repeatable
./scripts/install-skills.sh update    --target <dir>
./scripts/install-skills.sh uninstall --target <dir> --skill eslint-typescript-setup   # --force moves edited skills to the backup
./scripts/install-skills.sh --help
```

Bundles are the files in [bundles/](bundles). Install one or two, not everything: harnesses list all names and descriptions within a budget (Claude Code 1% of the context window; Codex 2%, or 8,000 characters when the window is unknown) and shorten or drop descriptions beyond it, so skills stop being picked automatically. The installer warns when a folder exceeds about 8,000 characters.

### By harness

| Harness | Option | Folder |
|---|---|---|
| Codex, Antigravity, Cursor, Devin, Windsurf, Gemini CLI, OpenCode | none, or `--agent <name>` | `.agents/skills/` |
| Claude Code | `--agent claude` | `.claude/skills/` (its documentation does not list `.agents/skills`) |
| GitHub Copilot in VS Code | `--agent copilot` | `.github/skills/` |
| Any other folder | `--dest <subdir>` | as given |

`--agent` can be repeated; `--agent all` fills all three folders. Some harnesses read more than one of them, so prefer only the agents you use. DeepSeek and similar are models; choose the harness you run them in. Harnesses do not promise that one skill can load another, so the installer copies required skills next to each other and lists them in `AGENTS.md`.

Other installers, checked against a local checkout of this repository:

- **Claude Code plugin**: `claude plugin marketplace add ./` then `claude plugin install engineering-department-skills@engineering-department`. Once this repository is hosted, use `/plugin install engineering-department-skills --marketplace <owner>/<repo>`. The plugin loads every skill, which exceeds the default listing budget; the installer with a bundle is the better choice. Only `claude plugin validate` has been run, not a full install.
- **`npx skills add <owner>/<repo> --skill <name>`** ([vercel-labs/skills](https://github.com/vercel-labs/skills)) finds the `skills/` layout. It does not follow `metadata.requires`, so also name the required skills. Only `--list` has been run.

## Repository layout

```text
skills/<name>/SKILL.md   the skills, with optional references/, scripts/ and assets/
shared/working-rules.md  source of the block copied into every skill
bundles/*.json           named sets of skills
catalog.json             generated index
scripts/                 validate, install, sync and catalogue tools (no dependencies)
tests/                   tests of those tools
docs/                    authoring standard and audits
.claude-plugin/          Claude Code plugin and marketplace manifests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to change or add a skill.
