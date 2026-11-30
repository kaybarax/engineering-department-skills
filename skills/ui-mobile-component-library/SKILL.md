---
name: ui-mobile-component-library
description: "Use when building shared React Native components: theme provider from design tokens, touch targets, VoiceOver and TalkBack support, Storybook preview, component tests and render performance."
license: Apache-2.0
metadata:
  department: design-system-ui
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns design-tokens-pipeline
  last-verified: "2026-11-29"
---

# Mobile UI Component Library (React Native)

## Purpose & When to Use
Reusable, themed React Native components for Expo or bare apps, without navigation or network code. [assets](assets) contains a theme provider, a Button with tests and stories, and a web-preview Storybook config.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Component-based UI** (**Atomic design**): tokens, primitives, composites.
- **Adapter** from token package to theme; **Provider, Context** for it. Trade-off: a theme change re-renders every consumer.
- **Compound Components** over long prop lists (composition over inheritance).
- **No premature optimisation**: let the React Compiler memoize where the app enables it; add manual memoization only after measuring.

**Usually wrong here:** navigation, network or persistence in a component (the app owns them); context for values that change often; native modules as plain dependencies (duplicates).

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
- **Standalone** package or **monorepo** `packages/ui-mobile` (simplest: ship TypeScript source, Metro compiles it). **Greenfield** copies the assets; **Brownfield** wraps screens one by one.

## Handoff Contract
- **Consumes**: `design-tokens-pipeline` (`@<scope>/design-tokens/react-native`).
- **Produces**: components, `ThemeProvider`, `useTheme`, tests, Storybook preview.
- **Next Recommended Skills**: `react-native-expo-bootstrap`, `accessibility-testing`.

## Prerequisites & Latest-Version Check
- Take `react`, `react-native` and native peers from the target Expo SDK: `npx expo install --check` in the app. Never choose them independently.
- Checked on 2026-11-29 with Expo SDK 58, React Native 0.88, React Native Testing Library 14 (its `render` and `fireEvent` are awaited), Jest 30, Storybook 10.6 `@storybook/react-native-web-vite`.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Target SDK, topology, package scope.
2. Plain styles with tokens (default) or the styling library the app already uses.
3. Storybook: web preview, on device (`@storybook/react-native`), or both. Chromatic uploads screens to a third party and may cost money: **ask first**.
4. Devices and screen readers available for manual checks.

## Step-by-Step Procedure

### Greenfield Path
1. Package with `react`, `react-native` and any native module as **peer** dependencies. In a monorepo point `main` at `src/index.ts`; for publishing use `react-native-builder-bob` (look up its version and follow its `init`).
2. Copy `assets/src` and `assets/.storybook`, replace `@acme`. Copy `jest.config.js` from `react-native-expo-bootstrap` so the token package is transformed; TypeScript needs `"types": ["jest"]`.
3. `ThemeProvider` follows the system setting unless a saved choice is passed in. Persistence belongs to the app.
4. Each component:
   - `role` or `accessibilityRole`, name, and state (`disabled`, `busy`, `selected`, `expanded`).
   - 48 dp minimum target (covers Android 48 dp and iOS 44 pt); `minHeight`, never a fixed `height` around text; font scaling stays on.
   - Modals move focus in and hide the content behind from screen readers; errors are announced.
   - No color-only meaning; logical start/end styles for right-to-left.
5. Tests with React Native Testing Library query by role and name, so they fail when the name or state is lost.
6. **Accessibility on devices**: axe on the web preview checks react-native-web markup. It says **nothing** about VoiceOver or TalkBack. Do the device checks in `accessibility-testing` for each new component and record device, OS version and result.
7. **Performance**: in Jest assert render *counts* (shown in the Button test). Durations measured in Node do not predict devices. Measure frames and time on a release build on a low-end device with the React Native DevTools or platform profilers, and keep the numbers with the device name.
8. Add `scripts/verify.d/45-ui-mobile.sh`: typecheck, tests, Storybook build.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   npx expo-doctor; grep -nE '"(react-native[^"]*|expo|@storybook/[^"]+|jest[^"]*)"' package.json
   grep -rnE "allowFontScaling=\{false\}|<TouchableWithoutFeedback|onPress=" --include='*.tsx' src app 2>/dev/null | head -60
   grep -rnE "react-native-reanimated/plugin|worklets/plugin" babel.config.js 2>/dev/null
   ```
2. Baseline: tests, typecheck, `npx expo export -p ios -p android --output-dir <temp dir>`.
3. Mount `ThemeProvider` at the root, replace one component at a time, keep old styles until the last use is gone. Report peer-version conflicts instead of forcing installs.
4. **Every day**: new component = component, role-based test, stories, device check entry.

## Owned Files & Environment Contract
- **Owns**: `src/theme/**`, `src/components/**`, `src/index.ts`, `.storybook/**`, `jest.config.js`, `scripts/verify.d/45-ui-mobile.sh`.
- **Environment**: `CHROMATIC_PROJECT_TOKEN`, CI secret, only if approved.

## Verification & Smoke Tests
```bash
npx tsc --noEmit
npx jest --ci            # fails when no test matches
npx storybook build --output-dir storybook-static
npx expo export -p ios -p android --output-dir dist-check   # run in a consuming app
```
Prove the tests once: set the Button's `role` to `none`; the suite must fail. State which device checks were done and which were not.

## Common Failure Modes & Rollback
- **"Must use import to load ES Module" in Jest**: add your scope to `transformIgnorePatterns`.
- **Duplicate React or invalid hook call**: React was a dependency instead of a peer. Check with `npm ls react`.
- **Native module crashes the web preview**: alias it in `.storybook/main.ts` `viteFinal`, and test it on a device.
- **Text cut off at large font sizes**: a fixed height or `numberOfLines`.
- **Rollback**: pin the consumer to the previous version or restore the previous component import; revert only owned paths.
