---
name: design-tokens-pipeline
description: "Use when setting up brand colors, light and dark themes, spacing or typography as design tokens, checking color contrast, or generating CSS, Tailwind, daisyUI, React Native and Flutter themes from one source."
license: Apache-2.0
metadata:
  department: design-system-ui
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Design Tokens Pipeline

## Purpose & When to Use
One source of colors, type and spacing for web and mobile. Use it to start a design system or to replace hardcoded values. The pipeline ships ready to run in [assets/design-tokens](assets/design-tokens): copy it and change the values.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Layered tokens** (the first level of **Atomic design**): `core` (raw scales) → semantic (`color.*`, one file per theme, aliases only) → platform outputs. Trade-off: components can use only what the semantic layer names.
- **Pipes and filters** build (validate, transform, write) with one Style Dictionary instance per theme.
- **Adapter** per platform output: consumers keep their native format.
- **Fail fast**: nothing is written until every check passes. **Single source of truth** (DRY).

**Usually wrong here:** components reading `core` tokens (a theme change then misses them); hand-edited generated files; a token for every one-off value (YAGNI).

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
- **Standalone** package (default) or **monorepo** `packages/design-tokens`.
- **Greenfield** copies the asset. **Brownfield** maps existing values to tokens step by step.

## Handoff Contract
- **Consumes**: brand palette, type and spacing scales, list of themes.
- **Produces** (package exports):

| Consumer | Import |
|---|---|
| Any web app | `@<scope>/design-tokens/variables.css` (`--ds-*`, light, dark, system preference) |
| Tailwind CSS 4 | `@<scope>/design-tokens/tailwind-theme.css` (`@theme inline`) |
| daisyUI 5 | `@<scope>/design-tokens/daisyui-themes.css` |
| TypeScript / React Native | `@<scope>/design-tokens`, `@<scope>/design-tokens/react-native` |
| Flutter | Dart package in `flutter/`, by `path:` in a monorepo or Git `ref: <tag>` + `path:` |

- **Next Recommended Skills**: `ui-web-component-library`, `ui-mobile-component-library`, `nextjs-web-bootstrap`, `angular-web-bootstrap`, `flutter-mobile-bootstrap`.

## Prerequisites & Latest-Version Check
- Node.js 22 or newer (Style Dictionary 5 requires it). Check `npm view style-dictionary version engines`.
- Checked on 2026-11-29: Style Dictionary 5.8.0. Its docs say Design Tokens 2025.10 support is still partial, so the asset validates the types it uses (`color` in sRGB, `dimension`, `fontFamily`, `fontWeight`, `number`) and rejects others.
- Built-in formats are `css/variables`, `javascript/*`, `typescript/*`, `flutter/class.dart` and others. There is **no** built-in Tailwind, daisyUI or React Native theme format, and `flutter/class.dart` emits a plain class with one flat set of constants. Those four are written in [build-tokens.mjs](assets/design-tokens/scripts/build-tokens.mjs).
- Style Dictionary 5.8.0 pulls a `glob`/`minimatch` version with moderate advisories (build time only). Re-check; do not run `npm audit fix --force`, which downgrades to version 3.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Package scope and topology.
2. Brand values, themes and font licences.
3. Which consumers exist. Themes, outputs and the variable prefix are constants in the script.
4. Contrast target: WCAG 2.2 AA (default) or AAA.

## Step-by-Step Procedure

### Greenfield Path
1. Copy `assets/design-tokens/` into the package folder and replace `@acme`.
2. Edit `tokens/core/*.json`. Colors use the 2025.10 object form; `hex` is optional and must match the components.
3. Edit `tokens/semantic/light.json` and `dark.json`. Both define the **same paths**; each value is an alias such as `{core.color.blue.700}`. For every filled role `color.x` define `color.on-x`: the pair is checked at 4.5:1 automatically.
4. Edit `contrast.json`: text on each surface at 4.5, borders and focus rings at 3. Add a pair for each new combination components use.
5. Install and build:
   ```bash
   npm install && npm run tokens:build && npm test
   ```
6. Commit `flutter/` (generated, so Flutter apps can depend on it) and ignore `dist/`. Add `scripts/verify.d/20-design-tokens.sh` running `npm test` and `npm run tokens:check`.
7. **Publishing** to any registry is public or shared: show package name, version and registry and **wait for a yes**. `private: true` stays until then.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   grep -rnoEi '#[0-9a-f]{3,8}\b' --include='*.css' --include='*.scss' --include='*.ts' --include='*.tsx' --include='*.dart' --exclude-dir=node_modules . | sed -E 's/.*:(#[0-9a-fA-F]+)$/\1/' | sort | uniq -c | sort -rn | head -40
   ls tailwind.config.* 2>/dev/null; grep -rnE '@theme|@plugin|--[a-z-]+:' --include='*.css' --exclude-dir=node_modules . | head -40
   ```
2. Enter the existing values as core tokens first, without changing them. If `tokens:validate` reports low contrast, list the pairs for the user: changing a brand color is their decision. Do not lower `min`.
3. Import `variables.css` beside the current styles, then replace one component at a time: `var(--ds-color-primary, <old value>)`. Compare screenshots before and after each batch.
4. An existing Tailwind 3 project keeps its config file: map its theme keys to `var(--ds-…)`. Moving to Tailwind 4 is a separate change with its own reason.
5. **Every day**: change JSON, run `tokens:build`, commit the sources and `flutter/`. Removing or renaming a token is a breaking release.

## Owned Files & Environment Contract
- **Owns**: `tokens/**`, `contrast.json`, `scripts/build-tokens.mjs`, `test/build-tokens.test.mjs`, `dist/tokens/**`, `flutter/**`, `scripts/verify.d/20-design-tokens.sh`.
- **Environment**: none.

## Verification & Smoke Tests
```bash
npm run tokens:validate     # types, aliases, light/dark parity, contrast
npm run tokens:build
npm run tokens:check        # generated files match the sources
npm test                    # also proves that low contrast, missing tokens, bad aliases and bad units are rejected
(cd flutter && flutter pub get && flutter analyze)     # when Flutter is a consumer
```

## Common Failure Modes & Rollback
- **Light and dark collide**: both files were put in one `source` list. Keep one instance per theme.
- **`Can't resolve 'daisyui/theme'`**: `@plugin` resolves from the token package; the app must install `daisyui`, which is an optional peer dependency.
- **daisyUI's own themes appear**: use `@plugin "daisyui" { themes: false; }` before importing the generated themes.
- **Jest cannot import the package**: it is ES modules; let Jest transform your scope (`react-native-expo-bootstrap` shows the pattern).
- **`tokens:check` fails**: generated files were edited by hand or not rebuilt.
- **Rollback**: pin consumers to the previous version or tag. In the repository revert only the owned paths and rebuild.
