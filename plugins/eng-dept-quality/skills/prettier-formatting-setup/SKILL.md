---
name: prettier-formatting-setup
description: "Use when code formatting is inconsistent or diffs are noisy: sets up Prettier with a CI check, plugins for Tailwind or Solidity, and a safe way to reformat an existing repository."
license: Apache-2.0
metadata:
  department: node-ts-code-quality
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns repository-hygiene
  last-verified: "2026-11-29"
---

# Prettier Formatting Setup

## Purpose & When to Use

One formatter for TypeScript, JSON, YAML, Markdown and CSS, checked in CI. ESLint owns correctness; Prettier owns layout. `.editorconfig` and `.gitattributes` come from `repository-hygiene`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:** **single source of truth** (DRY): one config for editors, hooks and CI. Trade-off: no per-folder taste. **Convention over new taste**: keep the measured existing style, so the diff stays small.

**Usually wrong here:** a second formatter beside Biome or dprint; formatting mixed with behaviour changes in one commit.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, and continue. Working rule 3, `agent-working-agreement` Approval and every stop named in this skill still need a yes first.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before any action that is destructive, costly, public, aimed at a shared or production system, moves money, weakens security, or cannot be undone, and at every stop this skill names. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` and `software-engineering-principles`, and look for existing code to reuse. About to write a third copy of the same logic: extract it and reuse it instead. The final reply of every task that changed something contains this line, with real names:
   `Why this path: <architecture or pattern> + <principle>, because <reason>; reuses <what>; assumes <what>`
   "No pattern needed, because ..." is valid. Order: correct and safe, then simplest (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Topology & Execution Mode

- **Standalone and monorepo:** one root `.prettierrc.json` and `.prettierignore`.
- **Greenfield:** format everything. **Brownfield:** only touched files, or one formatting-only commit.

## Handoff Contract

- **Consumes:** languages in the repository, `.editorconfig`.
- **Produces:** `.prettierrc.json`, `.prettierignore`, `scripts/verify.d/10-format.sh`, `format` and `format:check` scripts.
- **Next:** `eslint-typescript-setup`, `husky-security-hooks`, `repository-hygiene`.

## Prerequisites & Latest-Version Check

```bash
npm view prettier version; npm view prettier-plugin-tailwindcss version; npm view prettier-plugin-solidity version
```

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Existing style to keep (measure it first, see below)? Defaults: width 120, single quotes, trailing commas.
2. Plugins: Tailwind, Solidity?
3. Existing project: format on touch (default) or one big commit?

## Step-by-Step Procedure

### Greenfield Path

1. `pnpm add -D prettier` (or the project's package manager) and the chosen plugins.
2. Copy [assets/prettierrc.json](assets/prettierrc.json) to `.prettierrc.json`, [assets/prettierignore](assets/prettierignore) to `.prettierignore`, [assets/verify.d/10-format.sh](assets/verify.d/10-format.sh) to `scripts/verify.d/`. If skills are installed in the project, copy the two installed-skills scripts (`repository-hygiene` step 2). Then, **before the first `--write`** and after every skill that copies files into the project, keep the formatter off those copies; their bytes prove they are unchanged to `check-integrity.mjs` and to skill updates:
   ```bash
   node scripts/list-installed-skills.mjs --copies | while IFS= read -r f; do grep -qxF -- "$f" .prettierignore || printf '%s\n' "$f" >> .prettierignore; done
   ```
   A copy that was already formatted is not listed: copy it again from the skill first. Once the project edits a copy on purpose it is project code: remove its line.
   Approved documents: `.prettierignore` names the paths that the skills use. For any other document recorded in the manifest, also before the first `--write` and after each `record ... --document`:
   ```bash
   jq -r '.stages[].evidence[]? | select(.kind == "document") | "/" + .path' engineering-manifest.json | while IFS= read -r f; do grep -qxF -- "$f" .prettierignore || printf '%s\n' "$f" >> .prettierignore; done
   ```
   An existing `.prettierignore` gets these lines added; show the diff.
3. Plugins: list in `"plugins"`; `prettier-plugin-tailwindcss` must be last. Solidity needs an `overrides` entry for `*.sol`.
4. Add missing keys: `"format": "prettier --write ."`, `"format:check": "prettier --check ."`.
5. `eslint-config-prettier` goes last in `eslint.config.mjs`.

### Brownfield Path

1. Discover, without writing:
   ```bash
   ls -a | grep -E 'prettier|editorconfig|biome|dprint'; grep -n '"prettier"' package.json
   npx prettier --list-different . | wc -l      # how many files would change
   ```
   If another formatter (Biome, dprint) is in use, keep it, do not add a second one, and say so.
2. Choose options that minimise that count, and report it.
3. Default: format touched files through `husky-security-hooks`; run `prettier --check` in CI only on changed files until the repository is clean.
4. Whole-repository format: only when the request covers it; state the file count and the open pull requests that will conflict. Needs a clean working tree, its own commit with nothing else in it, and the tests run before and after. After it merges, add its SHA to `.git-blame-ignore-revs` (the SHA changes on squash merge, so record the merged one).

## Owned Files & Environment Contract

`.prettierrc.json`, `.prettierignore`, `.git-blame-ignore-revs`, `scripts/verify.d/10-format.sh`, the two scripts. No environment variables.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/10-format.sh
# prints the canary's name; exits 1 if Prettier is missing, crashes, ignores it or finds it formatted
( f=canary-$$.ts; trap 'rm -f "$f"' EXIT; echo 'export const   a = "x"' > "$f"
  node_modules/.bin/prettier --list-different "$f" | grep -x "$f" )
# ESLint and Prettier must not disagree
npx eslint-config-prettier src/<real-file>.ts
```

`prettier --check .` exits 0 when no supported file matches, so also read the output.

## Common Failure Modes & Rollback

- **Line endings flip between systems:** `.gitattributes` is missing. Run `repository-hygiene`.
- **Tailwind classes not sorted:** plugin not last, or not a direct dependency.
- **Integrity check fails on copied scripts:** they were formatted. Copy them again and add their lines (step 2).
- **`changed since it was recorded; get approval again`** after a format: a document was reformatted. Restore its bytes (`git restore --source=<commit that was approved> -- <that file>`), add its line (step 2), and do not record a new approval.
- **Generated files reformatted:** add them to `.prettierignore`.
- **Rollback:** restore only the owned files. A whole-repository format is undone with `git revert <that commit>`, after approval.
