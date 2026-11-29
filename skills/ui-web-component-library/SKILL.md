---
name: ui-web-component-library
description: >-
  Bootstrap or harden a React + Tailwind CSS / DaisyUI web component library
  consuming Style Dictionary design tokens, with Storybook autodocs, Chromatic
  visual regression, Vitest unit tests, and axe accessibility checks.
---

# Web UI Component Library (React + Tailwind/DaisyUI)

## Purpose & When to Use
Use this skill to create a reusable, accessible web component library shared by customer web apps (Next.js) and internal tools (Admin Dashboard). Keeps pure UI primitives decoupled from application routing, API calls, and business state.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Component-Driven UI Architecture** — pure, stateless/controlled UI primitives organized by domain/category (`primitives/`, `forms/`, `feedback/`, `layout/`) with zero runtime coupling to backend APIs.
- **Design Patterns**: **Compound Components & Headless UI** (prevent prop explosion on dialogs, menus, tabs), **Strategy / Variant Mapping** via `class-variance-authority` (CVA) + `tailwind-merge`, and **Dependency Inversion** (theme tokens injected via CSS custom properties).

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** publishable library repo (`@org/ui-web` with Vite library mode, `vite-plugin-dts`, `sideEffects: false`, ESM/CJS exports). Supports **monorepo** mode (`packages/ui-web`) linked via workspace protocol when detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds Vite library build, Tailwind/DaisyUI token integration, starter accessible components (`Button`, `Input`, `Card`, `Modal`, `Badge`), Storybook CSF3 template, Vitest + `jest-axe`, and Chromatic config.
  - **Brownfield**: Audits existing `src/components/`, Tailwind config, and Storybook setup; reports prop/style inconsistencies; adds token-backed primitives alongside legacy components for gradual adoption.

## Handoff Contract
- **Consumes**: `design-tokens-pipeline` outputs (`variables.css`, `tailwind-tokens.js`, `daisyui-themes.js`, `tokens.d.ts`).
- **Produces**:
  - Built package: `dist/index.js`, `dist/index.cjs`, `dist/index.d.ts`, `dist/style.css`
  - Storybook static build (`storybook-static/`), `STORY_TEMPLATE.md`, and `chromatic.config.json`
  - Automated unit + axe-core accessibility test suite
- **Next Recommended Skills**: `nextjs-web-bootstrap`, `admin-dashboard-bootstrap`, `playwright-e2e-visual-testing`.

## Prerequisites & Latest-Version Check
- Node.js LTS (`>= 20`), `pnpm`, and `design-tokens-pipeline` artifacts available (local package or npm registry).
- **Mandatory version check**: Verify latest stable versions of `react`, `tailwindcss` (v3 vs. v4 CSS-first `@theme` config), `daisyui`, `storybook`, `vitest`, `chromatic`, and `vite` via web search or `npm view <pkg> version` before scaffolding.

## Inputs to Confirm
1. **Topology**: Standalone library repo or monorepo workspace package?
2. **Styling stack**: Tailwind CSS only, Tailwind + DaisyUI, or Tailwind + Radix/Headless primitives?
3. **Visual regression**: Enable Chromatic (`CHROMATIC_PROJECT_TOKEN`) and/or Playwright visual snapshots?
4. **Initial component set**: Core primitives only (`Button`, `Input`, `Card`, `Modal`, `Table`) or domain-specific composites?

## Step-by-Step Procedure

### Greenfield Path
1. **Initialize library package**: Configure `package.json` with `react` and `react-dom` in `peerDependencies`, `sideEffects: false`, and subpath `exports` (`.`, `./styles.css`, `./tokens`).
2. **Configure Vite library build (`vite.config.ts`)**: Use `@vitejs/plugin-react` + `vite-plugin-dts`, externalizing `react`, `react-dom`, and `react/jsx-runtime`, emitting ESM/CJS + bundled CSS.
3. **Wire design tokens**: Import `variables.css` in `src/styles/index.css` and extend Tailwind/DaisyUI config with `tailwind-tokens.js` and `daisyui-themes.js`. Provide a `cn()` utility (`clsx` + `tailwind-merge`).
4. **Scaffold core primitives**: Build accessible components using `class-variance-authority` (CVA) with forwarded refs, strict TypeScript prop interfaces, keyboard focus rings, and ARIA attributes.
5. **Configure Storybook (`.storybook/`)**:
   - Use `@storybook/react-vite`, `@storybook/addon-essentials`, `@storybook/addon-a11y`, `@storybook/addon-interactions`, and a theme toolbar decorator (`data-theme` switcher).
   - Enforce CSF3 story standards: every component story MUST include `Default`, `AllVariants`, `AllSizes`, `AllStates` (disabled/loading/error), and `Accessibility` stories plus `tags: ['autodocs']`.
6. **Configure Testing & Visual Regression**:
   - Vitest + `@testing-library/react` + `jest-axe` (`expect(await axe(container)).toHaveNoViolations()`).
   - Add `chromatic.config.json` with `exitZeroOnChanges: true` for PR review workflows.

### Brownfield Path
1. **Audit (read-only)**: Inventory existing UI components, CSS frameworks, React version, and test runner. Report conflicts (e.g., Tailwind v3 vs. v4, global CSS resets leaking into host apps).
2. **Non-destructive integration**: Prefix or scope new utility styles if host CSS collides; wrap existing design tokens via CSS variables; add Storybook and `addon-a11y` without breaking existing builds.
3. **Verify**: Run host app tests and build to confirm zero regressions.

## Owned Files & Environment Contract
- **Owned files**: `src/components/**`, `src/stories/**`, `src/styles/**`, `.storybook/**`, `vite.config.ts`, `vitest.config.ts`, `tailwind.config.*`, `chromatic.config.json`, `STORY_TEMPLATE.md`.
- **Environment variables** (`.env.example`):
  - `CHROMATIC_PROJECT_TOKEN` (CI only, for visual regression uploads)

## Verification & Smoke Tests
```bash
pnpm run typecheck
pnpm run lint
pnpm run test          # Vitest unit + jest-axe a11y checks
pnpm run build         # Emits dist/index.js, dist/index.d.ts, dist/style.css
pnpm run build-storybook
pnpm run test-storybook # Optional: runs interaction & a11y checks against Storybook
```

## Common Failure Modes & Rollback
- **Duplicate React instances in consumer apps**: Always keep `react` and `react-dom` in `peerDependencies` and externalized in `vite.config.ts` `rollupOptions.external`.
- **Missing Tailwind classes in host apps**: Export compiled `dist/style.css` OR document the library `dist/**/*.js` content glob in the consumer's Tailwind config.
- **Rollback**: Revert package version in consumer `package.json` or restore previous `dist/` build; Storybook/Chromatic configs are purely dev-time and safe to disable independently.
