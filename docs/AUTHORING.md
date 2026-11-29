# Authoring standard

## Frontmatter
```yaml
---
name: folder-name
description: "Use when <situations and words a user would actually say>: <what it does>."   # one line, quoted, 60-240 chars, starts with "Use when"
license: Apache-2.0   # added by scripts/sync-license.mjs, with NOTICE
metadata:
  department: <catalog department>
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "YYYY-MM-DD"   # only if technical claims were checked against current docs that day
---
```
Only `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools` are allowed. `metadata` values are strings. `requires` lists hard dependencies; the installer follows it.

## Body
Standard sections: Purpose & When to Use · Architecture & Design Pattern Mandate · Working Rules (generated, between `<!-- working-rules:start -->` and `<!-- working-rules:end -->`; never edit) · Topology & Execution Mode · Handoff Contract · Prerequisites & Latest-Version Check · Inputs to Confirm · Step-by-Step Procedure (`### Greenfield Path`, `### Brownfield Path`) · Owned Files & Environment Contract · Verification & Smoke Tests · Common Failure Modes & Rollback.

Skills with `metadata.kind: process` need only: Purpose & When to Use, Working Rules, Procedure, Verification.

## Content rules
- Keep `SKILL.md` under 250 lines. Put long material in `references/`, runnable helpers in `scripts/`, copyable files in `assets/`. Link with paths relative to the skill folder.
- Ship a working file where an agent would otherwise invent one (script, workflow, Dockerfile, config). Every shipped file must be parsed, linted or run before it is committed. Say in your report what was not run.
- Every command in Verification must exist: a standard CLI, a file this skill ships, or a script this skill creates with its exact definition shown.
- A verification must be able to fail. No `cmd && exit 1 || echo ok`, no `--version` as proof.
- Never hardcode values `engineering-contract` owns differently from it.
- Name other skills only if their folder exists. Put them in backticks.
- Add an approval stop at each destructive, costly, public or production step.
- Rollback names the owned paths.
- No floating `:latest`/`@latest` in files that get committed. Placeholders that must be resolved are written `<verify: latest stable X>`.
- Pin third-party GitHub Actions to a full commit SHA with a version comment. Do not make a SHA up: look it up, or write `<verify: commit SHA of owner/action@vN>`.
- No project-specific names.
- A line the validator flags wrongly may carry `validate-ok: <reason>`. Waivers are reviewed like code; never use one to get a pass.
