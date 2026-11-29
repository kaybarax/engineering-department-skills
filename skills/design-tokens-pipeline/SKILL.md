---
name: design-tokens-pipeline
description: >-
  Build a W3C Design Tokens (DTCG) and Style Dictionary pipeline that compiles
  brand colors, typography, spacing, and semantic themes into CSS variables,
  Tailwind/DaisyUI themes, React Native TypeScript, and Flutter Dart artifacts.
---

# Design Tokens Pipeline

## Purpose & When to Use
Use this skill whenever starting a brand design system or unifying visual styling across web (Next.js, Angular, Admin) and mobile (React Native, Flutter) clients from a single source of truth. Avoid hand-editing platform stylesheets or duplicating hex codes across repositories.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Layered Token Pipeline (Core → Semantic → Platform)** — raw primitive scales never leak directly into UI components; semantic tokens alias primitives and switch cleanly per theme (`light`, `dark`, brand variants).
- **Design Patterns**: **Builder / Pipeline (Style Dictionary transforms & formats)** for deterministic multi-platform codegen, **Adapter** for platform-specific outputs (CSS vars, Tailwind theme, DaisyUI CSS vars, React Native TS, Flutter Dart), and **Fail Fast** schema/format validation before emitting artifacts.

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** publishable package (e.g., `@org/design-tokens` with own repo, `package.json`, `exports`, and npm/GitHub Packages release). Supports **monorepo** mode (e.g., `packages/design-tokens` or `packages/ui-web/tokens`) when an existing pnpm/Turborepo/Nx workspace is detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds W3C DTCG JSON sources, Style Dictionary config, validation script, and multi-platform outputs.
  - **Brownfield**: Runs a read-only audit for existing `tailwind.config.*`, CSS variables, theme files, or Flutter `ThemeData`; produces a gap/conflict report; introduces tokens additively via CSS custom property fallbacks without breaking existing classes.

## Handoff Contract
- **Consumes**: Brand color palette (primary, secondary, accent, neutral, status), typography scale, spacing/radius scales (or `engineering-manifest.json` brand section).
- **Produces**:
  - Source tokens: `tokens/core/*.json`, `tokens/semantic/{light,dark}.json`, `tokens/platforms/*.json`
  - Build artifacts in `dist/tokens/`: `variables.css`, `tailwind-tokens.js`, `daisyui-themes.js` (optional), `tokens.js` + `tokens.d.ts`, `react-native/tokens.ts`, `flutter/design_tokens.dart`
- **Next Recommended Skills**: `ui-web-component-library`, `ui-mobile-component-library`, `angular-web-bootstrap`, `flutter-mobile-bootstrap`.

## Prerequisites & Latest-Version Check
- Node.js LTS (`>= 20`) and `pnpm` (or user's preferred package manager).
- **Mandatory version check**: Before installing, verify the latest stable versions of `style-dictionary` (v4/v5+ ESM/CJS API differences) and W3C Design Tokens Community Group (DTCG `$value`/`$type`) spec support on the web or via `npm view style-dictionary version`.

## Inputs to Confirm
1. **Topology**: Standalone package repo or monorepo workspace package?
2. **Target platforms**: Which outputs are needed (`css`, `tailwind`, `daisyui`, `react-native`, `flutter`)?
3. **Brand palette & themes**: Primary/secondary/accent hex values, font families, and required theme modes (`light`, `dark`, custom brand).
4. **Package scope**: e.g., `@acme/design-tokens`.

## Step-by-Step Procedure

### Greenfield Path
1. **Initialize package**: Create `package.json` with `"files": ["dist/**"]` and explicit `exports` map for `./css`, `./tailwind`, `./daisyui`, `./react-native`, and `./flutter`.
2. **Install Style Dictionary**: Add latest stable `style-dictionary` and `typescript` as devDependencies.
3. **Author 3-tier W3C DTCG token JSON**:
   - `tokens/core/{color,typography,spacing,radius,shadow}.json` — primitive values using `$value` and `$type`.
   - `tokens/semantic/{light,dark}.json` — theme-aware semantic aliases (e.g., `semantic.color.surface.primary` referencing `{core.color.neutral.50}`).
   - `tokens/platforms/{web,mobile}.json` — platform-only overrides (e.g., elevation vs. `boxShadow`).
4. **Configure Style Dictionary (`scripts/build-tokens.mjs`)**:
   - Register a **pre-emit validator** that checks hex/oklch color syntax, dimension units, and broken alias references, failing fast on invalid tokens.
   - Register custom formats:
     - `css/variables` (`outputReferences: true`) -> `dist/tokens/variables.css` (with `:root` and `[data-theme="dark"]` selectors).
     - `javascript/tailwind-module` -> `dist/tokens/tailwind-tokens.js` (nested theme object for `tailwind.config`).
     - `javascript/daisyui-themes` (optional) -> `dist/tokens/daisyui-themes.js` mapping semantic keys to DaisyUI CSS variables.
     - `javascript/es6` + `typescript/es6-declarations` -> `dist/tokens/tokens.js` & `dist/tokens/tokens.d.ts`.
     - `react-native` -> `dist/tokens/react-native/tokens.ts` (numeric spacing/font sizes, platform-safe colors).
     - `flutter/class.dart` -> `dist/tokens/flutter/design_tokens.dart` (`abstract final class DesignTokens` with `Color(0xFF...)` and `double` constants).
5. **Add scripts**: `tokens:build`, `tokens:watch`, `tokens:validate`, and `prebuild`.

### Brownfield Path
1. **Audit (read-only)**: Scan for hardcoded hex colors, existing `:root` CSS variables, `tailwind.config.*`, or mobile theme files. Report duplicates and naming conflicts.
2. **Additive adoption**: Introduce `tokens/` and emit `dist/tokens/variables.css` alongside existing styles. Map existing Tailwind/theme keys to `var(--token-name, <legacy-fallback>)` so zero existing UI breaks.
3. **Incremental migration**: Replace hardcoded values feature-by-feature; run existing visual/unit test suites after each batch.

## Owned Files & Environment Contract
- **Owned files**: `tokens/**`, `scripts/build-tokens.mjs`, `dist/tokens/**` (gitignored or published artifact), `package.json`, `tsconfig.json`.
- **Environment variables**: None required at build time (`NPM_TOKEN` only if publishing to a private registry in CI).

## Verification & Smoke Tests
```bash
pnpm run tokens:build
# Verify all enabled platform artifacts exist and are non-empty
ls -la dist/tokens/ dist/tokens/react-native/ dist/tokens/flutter/
# Typecheck generated TypeScript declarations
pnpm exec tsc --noEmit
# Optional Flutter syntax check if Dart/Flutter SDK is installed
dart analyze dist/tokens/flutter/design_tokens.dart
```

## Common Failure Modes & Rollback
- **Style Dictionary v4/v5 ESM vs. CJS mismatch**: Use `.mjs` with `import StyleDictionary from 'style-dictionary'` and `await sd.buildAllPlatforms()`.
- **Circular or unresolved token aliases**: Enable `log: { verbosity: 'verbose', errors: { brokenReferences: 'throw' } }`.
- **Rollback**: Remove `dist/tokens/` and revert token imports in consumer configs; in brownfield repos, CSS variable fallbacks ensure safe instant rollback without visual regression.
