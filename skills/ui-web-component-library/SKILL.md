---
name: ui-web-component-library
description: "Use when building a shared React component library with Storybook, Tailwind or daisyUI, or fixing its packaging: accessible buttons and forms, dark mode stories, visual regression, exported CSS."
license: Apache-2.0
metadata:
  department: design-system-ui
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns design-tokens-pipeline
  last-verified: "2026-11-29"
---

# Web UI Component Library (React)

## Purpose & When to Use
A reusable, accessible React library for several web apps, with no routing, data fetching or business state. A working starting point is in [assets/ui-web](assets/ui-web): library build, Storybook, a Button, unit tests, and stories that fail on accessibility violations.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Component-based UI** (**Atomic design**): controlled, presentational components. Trade-off: apps compose more themselves.
- **Compound Components, Headless UI** over long prop lists; reuse an accessible primitive before writing one.
- **Strategy as data: variant mapping** with class-variance-authority instead of branches.
- **Dependency inversion** for themes through CSS variables.

**Usually wrong here:** data fetching, routing or business state in the library; own dialog, menu or combobox behaviour (accessibility is hard to get right); inheritance between components.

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
- **Standalone** package (default) or **monorepo** `packages/ui-web`. **Greenfield** copies the asset; **Brownfield** adds components beside existing ones.

## Handoff Contract
- **Consumes**: `design-tokens-pipeline` (`variables.css`, `tailwind-theme.css`, optional `daisyui-themes.css`).
- **Produces**: `dist/index.js` (ES modules), `dist/index.d.ts`, `dist/styles.css` exported as `./styles.css`; `storybook-static/`.
- **Next Recommended Skills**: `accessibility-testing`, `nextjs-web-bootstrap`, `admin-dashboard-bootstrap`, `release-versioning-publishing`.

## Prerequisites & Latest-Version Check
- `npm view <package> version peerDependencies engines` for every pin in the asset. Versions there were installed and run together on 2026-11-29 (Storybook 10.6, Vite 8.4, Vitest 5.1, Tailwind 4.3, React 19). TypeScript stays at 6.0 while `typescript-eslint` excludes 6.1 and later.
- Facts checked that day:
  - Storybook 9 moved actions, controls, viewport, backgrounds and interactions into core. Do not install `addon-essentials` or `addon-interactions`; import test helpers from `storybook/test`.
  - The Vitest addon is the primary story runner; `test-storybook` is the fallback for other builders. `a11y.test` must be `'error'`: with `'todo'` CI shows nothing.
  - Vite names library CSS after the package, so `cssFileName: 'styles'` is set to match the export; bundler options are `rolldownOptions`.
  - Tailwind 4 and daisyUI 5 are configured in CSS (`@theme`, `@plugin`). There is no `tailwind.config.*` or JavaScript theme object.
  - Chromatic exits 1 on visual changes by default, but its GitHub Action defaults `exitZeroOnChanges` to true. The shipped config sets it to false.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Package scope, topology, React versions of the consumers.
2. Tailwind only, Tailwind + daisyUI, or a headless primitive library for dialogs, menus and comboboxes. Prefer an existing accessible primitive to writing one.
3. Visual regression: Chromatic (third-party upload of your UI, may cost money: **ask first**) or Playwright screenshots.
4. First components.

## Step-by-Step Procedure

### Greenfield Path
1. Copy `assets/ui-web/` (including `.storybook/`), replace `@acme`, resolve the token dependency, install, then `npx playwright install chromium`.
2. Styling: `src/styles/index.css` imports Tailwind and the token CSS. For daisyUI add `@plugin "daisyui" { themes: false; }` and import `daisyui-themes.css`.
3. Each component: typed props, `ref` as a prop (React 19), native element first, visible focus, 44 px or larger target by default, no color-only meaning, text from the caller (no hardcoded words). Use logical properties (`ps-4`, `text-start`) so right-to-left works.
4. Each component ships stories for default, variants, states and **dark versions**, with a keyboard `play` test. The shipped Button is the template.
5. Accessibility: axe runs in every story through the Vitest addon. Keep axe checks in the browser: jsdom has no layout, so contrast is never checked there.
6. Visual regression in CI only after the user accepts baselines. Never auto-accept on the default branch.
7. Add `scripts/verify.d/40-ui-web.sh`: typecheck, test, test:stories, build.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   ls tailwind.config.* postcss.config.* .storybook 2>/dev/null; grep -nE '"(react|tailwindcss|daisyui|storybook|@storybook/[^"]+|vitest|jest)"' package.json
   grep -rnE "outline-none|outline: *(0|none)|<div[^>]+onClick|tabIndex=\{?[1-9]" src --include='*.tsx' --include='*.css' | head -40
   ```
2. Baseline: build, tests and a Storybook build; keep counts and the CSS size.
3. Turn `a11y.test` to `'error'` per story file as it is fixed. A list of remaining files with owners is fine; global `'off'` is not.
4. Major upgrades (Storybook, Tailwind 3 to 4, React) only when the task needs them, with the reason stated. Use the official tools (`npx storybook@<version> upgrade`, `npx @tailwindcss/upgrade@<version>`) on their own commit and compare screenshots.
5. **Every day**: new component = component, stories, test, export. Removing a prop is a breaking release.

## Owned Files & Environment Contract
- **Owns**: `src/components/**`, `src/styles/**`, `src/index.ts`, `.storybook/**`, `vite.config.ts`, `chromatic.config.json`, `scripts/verify.d/40-ui-web.sh`.
- **Environment**: `CHROMATIC_PROJECT_TOKEN`, CI secret, only if Chromatic was approved.

## Verification & Smoke Tests
```bash
npm run typecheck && npm test && npm run test:stories && npm run build && npm run build-storybook
test -s dist/index.js && test -s dist/index.d.ts && test -s dist/styles.css
npm pack --dry-run      # only dist/ and package files
```
Prove the accessibility gate once: change the primary Button to `bg-outline text-content-muted` and confirm `test:stories` fails with `color-contrast`, then undo. Install the packed tarball in one consumer and render a component.

## Common Failure Modes & Rollback
- **Two copies of React**: React must stay a peer dependency and external.
- **Unstyled components in an app**: the app must import `@<scope>/ui-web/styles.css` once, plus the token `variables.css` if it overrides themes.
- **CSS removed by a bundler**: keep `sideEffects: ["**/*.css"]`.
- **`test:stories` hangs**: the Playwright browser is missing or of another version.
- **Rollback**: pin consumers to the previous version; published versions are never overwritten. Revert only owned paths.
