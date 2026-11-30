---
name: accessibility-testing
description: "Use when checking or fixing accessibility: WCAG 2.2 AA, axe violations, keyboard traps, focus, screen readers (VoiceOver, TalkBack), contrast, zoom and text size, on web or mobile."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Accessibility Testing

## Purpose & When to Use
Add automated accessibility gates to a web or mobile app, and run the manual checks that tools cannot do. Automated checks find only part of the problems: passing them is not "accessible" or "compliant", and this skill never claims so.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Test pyramid**: token contrast → component → page → device. Each layer catches what the one below cannot. Trade-off: page tests need a running app.
- **Plug-in gate**: attaches through `scripts/verify.d/`, so CI needs no change.
- **Headless UI**, native element first: reuse accessible primitives, and fix the shared component (DRY).
- **Reuse before writing**: an existing rule engine (axe), not home-made checks.

**Usually wrong here:** overlay widgets (they fix nothing); automated checks as proof of compliance; per-page fixes for a shared component's defect.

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
Runs in any repository with a user interface. **Greenfield**: all gates from the first page. **Brownfield**: measure, agree an order, then ratchet.

## Handoff Contract
- **Consumes**: running app or Storybook; page list; target level.
- **Produces**: `e2e/accessibility.e2e.ts`, mobile tests, a record of manual checks.
- **Next Recommended Skills**: `design-tokens-pipeline` (contrast), `ui-web-component-library`, `playwright-web-e2e` or `cypress-web-e2e`, `maestro-mobile-e2e`.

## Prerequisites & Latest-Version Check
- `npm view @playwright/test version`, `npm view @axe-core/playwright version`. The test was run with 1.65.1 and 4.14.1.
- Legal requirements differ by market. EN 301 549 V4.1.1 (September 2026) uses WCAG 2.2 AA; whether it is already cited as the harmonised standard was not confirmed. Ask the user's legal owner; do not give legal advice.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Level (default WCAG 2.2 AA), markets, deadline.
2. Pages and states to cover: every template, open menu, dialog, error, empty and signed-in state.
3. Devices and assistive technology available for manual checks, and who does them.

## Step-by-Step Procedure

### Greenfield Path
1. **Tokens**: contrast gate in `design-tokens-pipeline`.
2. **Components**: Storybook `a11y.test: 'error'` (`ui-web-component-library`); role-based tests in React Native; `meetsGuideline` tests in Flutter (`flutter-mobile-bootstrap` ships one).
3. **Web pages**: copy [accessibility.e2e.ts](assets/e2e/accessibility.e2e.ts) to `e2e/` and fill `PAGES`. It checks axe in light and dark, title/language/`main`/`h1`, a full keyboard walk with visible focus and no trap, and reflow at 320 px. Needs `testMatch` for `*.e2e.ts`, `baseURL` and `webServer` in the Playwright config (`playwright-web-e2e`). If themes are switched by `data-theme`, set it in `open`.
4. Copy [60-accessibility.sh](assets/verify.d/60-accessibility.sh) to `scripts/verify.d/` and `each-package.mjs` (`assets/` of `engineering-contract`) to `scripts/` if missing.
5. **Native automated checks**: iOS UI tests can call `performAccessibilityAudit()` (XCTest); Android Espresso can enable `AccessibilityChecks`. Look up the current API first.
6. **Manual checks** for each release that changes the interface; record page, tool, version, result:
   - Keyboard only: order follows reading order, dialogs trap and return focus, nothing needs a mouse or drag.
   - VoiceOver + Safari and NVDA + Firefox or Chrome: names, roles, states, live updates, errors.
   - iOS VoiceOver and Android TalkBack on devices; Xcode Accessibility Inspector audit and Android Accessibility Scanner.
   - 200 % text and 400 % zoom, text spacing, forced colors, reduced motion.
   - Content: alternative text meaning, link purpose, captions, plain error messages.

### Brownfield Path
1. Measure without changing: run the test with the real page list and group violations by rule and component.
2. Fix shared components and tokens first. Show the plan and order.
3. If everything cannot be fixed at once, agree with the user on a list of exact known violations (rule id plus selector) with owner and date. **Only the user may accept an entry.** Never disable a rule globally, lower the level, or exclude a page to get a pass.
4. **Every day**: a new page or state enters `PAGES`; a bug found by a person becomes a test when a tool can see it.

## Owned Files & Environment Contract
- **Owns**: `e2e/accessibility.e2e.ts`, `scripts/verify.d/60-accessibility.sh`, `docs/accessibility-checks.md`.
- **Environment**: Playwright `baseURL`; local or test systems only.

## Verification & Smoke Tests
```bash
npx --no-install playwright test e2e/accessibility.e2e.ts    # "No tests found" exits 1
```
Prove it can fail: remove a label or a focus outline on one page, see the failure, undo.

## Common Failure Modes & Rollback
- **axe reports contrast in dark mode on a page with no background**: axe assumes white. Set an explicit background on `html`.
- **axe result "incomplete"**: it could not decide; check by hand.
- **False "no visible focus"**: the indicator is drawn on a parent or pseudo-element. Verify by eye, then adapt the comparison for that component only.
- **Overlay widgets** do not fix accessibility. Do not add one.
- **Rollback**: remove the owned files; component fixes stay.
