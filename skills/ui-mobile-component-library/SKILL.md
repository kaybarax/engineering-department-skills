---
name: ui-mobile-component-library
description: >-
  Bootstrap or harden a React Native mobile component library consuming Style
  Dictionary mobile token artifacts, with web-preview and on-device Storybook,
  Chromatic visual regression, accessibility checks, and render performance profiling.
---

# Mobile UI Component Library (React Native)

## Purpose & When to Use
Use this skill to create a reusable, themeable React Native component library consumed by Expo or bare React Native apps. Keeps native primitives (`Button`, `TextInput`, `Card`, `Modal`, `ListItem`) consistent with web brand tokens while respecting iOS/Android ergonomics, touch targets, and 60fps performance.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Component-Driven UI Architecture** — pure presentational React Native primitives backed by a reactive `ThemeProvider`, with zero coupling to navigation stacks or network clients.
- **Design Patterns**: **Adapter** (adapting Style Dictionary mobile tokens into React Native `StyleSheet` / theme context or UI Kitten/Eva themes), **Compound Components** (for cards, headers, list rows, sheets), and **Memoization / Pure Presentational** patterns to prevent unnecessary bridge/JS-thread re-renders.

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** publishable React Native library repo (`@org/ui-mobile` with TypeScript declarations and ESM/CJS outputs). Supports **monorepo** mode (`packages/ui-mobile`) linked via workspace protocol when detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds React Native library package, `ThemeProvider` consuming Style Dictionary mobile tokens, core accessible components, Storybook (`react-native-web` preview + optional on-device Storybook), Jest + React Native Testing Library, axe a11y checks, and component render profiling.
  - **Brownfield**: Audits existing React Native components, navigation/reanimated peer versions, and theme setup; reports native-dependency conflicts; adds token-backed primitives incrementally.

## Handoff Contract
- **Consumes**: `design-tokens-pipeline` mobile artifacts (`dist/tokens/react-native/tokens.ts`, `tokens.d.ts`).
- **Produces**:
  - Built package: `dist/index.js`, `dist/index.cjs`, `dist/index.d.ts`, `ThemeProvider`, and semantic hooks (`useTheme`, `useStyles`)
  - Storybook static build (`storybook-static/`), Chromatic config, Playwright a11y/visual configs, and render-profile script
- **Next Recommended Skills**: `react-native-expo-bootstrap`.

## Prerequisites & Latest-Version Check
- Node.js LTS (`>= 20`), `pnpm`, and `design-tokens-pipeline` mobile token artifacts.
- **Mandatory version check**: Verify latest compatible versions of `react-native`, `react`, `react-native-web`, `storybook`, `@testing-library/react-native`, and `jest` (aligning with the target Expo SDK if using Expo) before scaffolding.

## Inputs to Confirm
1. **Topology**: Standalone library repo or monorepo workspace package?
2. **Styling approach**: Pure `StyleSheet.create` + token `ThemeProvider`, NativeWind, or UI Kitten/Eva Design?
3. **Storybook mode**: Web-preview via `react-native-web` (fast CI + Chromatic), on-device (`@storybook/react-native`), or both?
4. **Target Expo/RN SDK**: Confirm React Native version to align peer dependencies.

## Step-by-Step Procedure

### Greenfield Path
1. **Initialize package**: Set `react`, `react-native`, `react-native-gesture-handler`, `react-native-reanimated`, and `react-native-safe-area-context` in `peerDependencies` (never bundled into `dist/`).
2. **Wire mobile design tokens**: Import `tokens.ts` from `design-tokens-pipeline` into a `ThemeProvider` supporting `light` and `dark` modes plus persisted theme selection (`AsyncStorage` adapter injected optionally).
3. **Scaffold accessible native primitives**:
   - Build `Button`, `Text`, `TextInput`, `Card`, `Badge`, `Switch`, and `Modal`.
   - Enforce mobile a11y invariants: minimum `44x44pt` touch targets (`hitSlop` when visually smaller), `accessibilityRole`, `accessibilityLabel`, `accessibilityState`, and `allowFontScaling` support.
4. **Configure Storybook (`.storybook/`)**:
   - Alias `react-native` to `react-native-web` in Storybook Vite/Webpack config for fast browser previews and Chromatic visual regression.
   - Include a light/dark theme toolbar decorator and require `Default`, `AllVariants`, `AllSizes`, `AllStates`, and `Accessibility` CSF3 stories.
5. **Configure Testing, A11y & Performance Profiling**:
   - Unit tests: Jest + `@testing-library/react-native` asserting roles, states, and callbacks.
   - A11y & Visual tests: Playwright + `axe-core` running against `storybook-static/` plus Chromatic config.
   - Performance profiling: Add `scripts/profile-components.mjs` (React `<Profiler>` render-time benchmark) emitting JSON budgets for CI regression checks.

### Brownfield Path
1. **Audit (read-only)**: Check existing RN/Expo versions, Metro config, Babel plugins (`react-native-reanimated/plugin`), and existing UI primitives. Report peer-dependency mismatches.
2. **Additive integration**: Mount `ThemeProvider` at the app root without removing legacy styles; introduce new token-backed components screen-by-screen.
3. **Verify**: Run existing Jest suite and Metro bundle build (`expo export` or `react-native bundle`) to confirm zero regressions.

## Owned Files & Environment Contract
- **Owned files**: `src/components/**`, `src/theme/**`, `src/stories/**`, `.storybook/**`, `scripts/profile-components.mjs`, `jest.config.*`, `vite.config.ts`, `chromatic.config.json`, `tsconfig.json`.
- **Environment variables** (`.env.example`):
  - `CHROMATIC_PROJECT_TOKEN` (CI only, optional visual regression)

## Verification & Smoke Tests
```bash
pnpm run typecheck
pnpm run lint
pnpm run test                 # Jest + React Native Testing Library
pnpm run build                # Emits dist/index.js + dist/index.d.ts
pnpm run build-storybook      # Verifies react-native-web preview compilation
pnpm run profile:components   # Verifies component render-time budgets
```

## Common Failure Modes & Rollback
- **Metro fails to resolve ESM/symlinked library**: Ensure `main`/`exports` provide compatible entries and configure `watchFolders`/`nodeModulesPaths` in Metro when in monorepo mode.
- **Native module crash in Storybook web**: Mock native-only modules (`expo-haptics`, `react-native-reanimated`) in `.storybook/` aliases.
- **Rollback**: Pin consumer app to previous `@org/ui-mobile` version or remove `ThemeProvider` wrapper; Storybook and profiling scripts have zero runtime impact.
