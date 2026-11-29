---
name: prettier-formatting-setup
description: >-
  Configure deterministic code formatting with Prettier, .prettierignore,
  .editorconfig, and optional ecosystem plugins (Tailwind CSS, Solidity, XML,
  Prisma) cleanly integrated with ESLint and CI check gates.
---

# Prettier Formatting Setup

## Purpose & When to Use

Use this skill to eliminate style debates and noisy formatting diffs across TypeScript, JavaScript, JSON, YAML, Markdown, CSS, and optional domain languages (Tailwind CSS class sorting, Solidity contracts) using a single canonical Prettier + EditorConfig baseline.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying formatting configs, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Separation of Concerns (Linting vs. Formatting)** — ESLint owns code correctness and architecture rules; Prettier owns mechanical formatting; EditorConfig aligns raw IDE whitespace before save.
- **Primary Design Patterns:**
  - **Single Source of Truth** — one `.prettierrc` and `.editorconfig` govern local editors, `lint-staged` pre-commit hooks, and CI `format:check`.
  - **Plugin Extension Point** — language-specific plugins (`prettier-plugin-tailwindcss`, `prettier-plugin-solidity`) are loaded explicitly via `plugins` with file-scoped `overrides`.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Root `.prettierrc`, `.prettierignore`, and `.editorconfig` in the service repository.
  - **Monorepo (optional):** Single root `.prettierrc`, `.prettierignore`, and `.editorconfig` shared across all `apps/*` and `packages/*` (no duplicate per-app Prettier configs unless an explicit override is needed).
- **Execution Mode:**
  - **Greenfield:** Installs latest Prettier (+ requested plugins), creates `.prettierrc`, `.prettierignore`, `.editorconfig`, and adds `format` / `format:check` scripts.
  - **Brownfield:** Audits existing formatting configs and editor settings; avoids mass-reformatting the entire repository in the same PR as feature code (recommends a dedicated formatting-only commit + `.git-blame-ignore-revs`).

## Handoff Contract

- **Consumes:** Repository language stack (TS/JS, Tailwind CSS, Solidity, Markdown, YAML), existing ESLint setup (if any).
- **Produces:**
  - `.prettierrc` (or `prettier.config.mjs` when plugins require ESM resolution)
  - `.prettierignore`
  - `.editorconfig`
  - `package.json` scripts: `format` (`prettier --write .`) and `format:check` (`prettier --check .`)
- **Next Recommended Skills:** `eslint-typescript-setup`, `husky-security-hooks`, `ci-github-actions-pipeline`.

## Prerequisites & Latest-Version Check

- Node.js LTS and package manager (`pnpm` / `npm` / `bun`).
- Before installing, **verify latest stable versions** of `prettier` and any requested plugins (`prettier-plugin-tailwindcss`, `prettier-plugin-solidity`) via `npm view <pkg> version`.

## Inputs to Confirm

1. **Style defaults:** Confirm print width (`100` or `120`), quotes (`singleQuote: true`), semicolons (`semi: true`), and trailing commas (`all`).
2. **Optional plugins:** Do you need `prettier-plugin-tailwindcss`, `prettier-plugin-solidity`, or others?
3. **Brownfield formatting rollout:** Dedicated formatting commit + `.git-blame-ignore-revs`, or format-on-touch via `lint-staged` only?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install Prettier & Optional Plugins:**
   ```bash
   pnpm add -D prettier
   # Optional:
   # pnpm add -D prettier-plugin-tailwindcss
   # pnpm add -D prettier-plugin-solidity
   ```
2. **Create `.editorconfig`:**
   ```ini
   root = true

   [*]
   charset = utf-8
   end_of_line = lf
   indent_size = 2
   indent_style = space
   insert_final_newline = true
   trim_trailing_whitespace = true

   [*.md]
   trim_trailing_whitespace = false

   [Makefile]
   indent_style = tab
   ```
3. **Create `.prettierrc`:**
   - Standard baseline: `printWidth: 120` (or `100`), `tabWidth: 2`, `useTabs: false`, `semi: true`, `singleQuote: true`, `trailingComma: "all"`, `arrowParens: "avoid"`, `endOfLine: "lf"`.
   - If using `prettier-plugin-tailwindcss`, place it **last** in `plugins` (required by the Tailwind plugin).
   - If using `prettier-plugin-solidity`, add an `overrides` block for `*.sol` (`singleQuote: false`, `bracketSpacing: false`).
4. **Create `.prettierignore`:**
   - Ignore generated artifacts and lockfiles: `node_modules`, `dist`, `build`, `.next`, `.turbo`, `coverage`, `storybook-static`, `pnpm-lock.yaml`, `package-lock.json`, `*.min.js`, `artifacts`, `typechain-types`.
5. **Add `package.json` Scripts:**
   - `"format": "prettier --write ."`
   - `"format:check": "prettier --check ."`

### Path B: Brownfield

1. **Read-Only Audit:** Check for conflicting configs (`.prettierrc*`, `prettier` key in `package.json`, `.editorconfig`, ESLint formatting rules).
2. **Conflict Resolution:** Ensure `eslint-config-prettier` is active in ESLint so ESLint and Prettier never disagree.
3. **Non-Disruptive Rollout:** Either run `pnpm run format` in an isolated commit and record its SHA in `.git-blame-ignore-revs`, or configure `lint-staged` to format only touched files going forward.

## Owned Files & Environment Contract

- **Owned files:** `.prettierrc` (or `prettier.config.mjs`), `.prettierignore`, `.editorconfig`, optional `.git-blame-ignore-revs`, `package.json` (`format`, `format:check`).
- **Environment contract:** None.

## Verification & Smoke Tests

```bash
# Verify Prettier config parses cleanly and check formatting
pnpm exec prettier --check .

# Optional: verify a single file formats deterministically
pnpm exec prettier --check package.json
```

## Common Failure Modes & Rollback

- **Failure Mode:** `prettier-plugin-tailwindcss` fails to sort classes or errors in pnpm strict mode.
  - **Mitigation:** Ensure `prettier-plugin-tailwindcss` is listed **last** in `plugins` and installed directly in the root `devDependencies`.
- **Failure Mode:** CRLF vs. LF churn between Windows and macOS/Linux contributors.
  - **Mitigation:** Keep `end_of_line = lf` in `.editorconfig`, `"endOfLine": "lf"` in `.prettierrc`, and `* text=auto eol=lf` in `.gitattributes`.
- **Rollback:** Revert `.prettierrc`, `.prettierignore`, `.editorconfig`, and `package.json` via `git checkout -- .prettierrc .prettierignore .editorconfig package.json`.
