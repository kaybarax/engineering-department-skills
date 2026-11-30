---
name: react-native-expo-bootstrap
description: "Use when creating or fixing an Expo React Native app: Expo Router screens, secure token storage, calling the gateway from a phone or emulator, SDK upgrades, monorepo Metro setup, or Jest tests."
license: Apache-2.0
metadata:
  department: mobile-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# React Native (Expo) Mobile App Bootstrap

## Purpose & When to Use
Create or improve an iOS/Android app with Expo and Expo Router that calls a GraphQL BFF or REST gateway. Store builds, updates and submission belong to `eas-mobile-deployment` and `mobile-release-signing`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Feature-based slices with thin routes**: route files only compose; logic in `src/features/<domain>/`.
- **BFF client** to cut over-fetching. Trade-off: a BFF is one more service.
- **Adapter** for token storage; **Dependency Injection** of `refresh` into the API client.
- **Optimistic Update with rollback** where the server confirms.
- **Server-State Cache**, and a **Virtualized List** for long lists.

**Usually wrong here:** a global store for server data; optimistic updates for money; one **Adapter** for web and native sessions (web uses cookies).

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
- **Standalone** (default) or **monorepo** `apps/mobile`. **Greenfield** scaffolds; **Brownfield** adds the client and secure storage next to existing code.

## Handoff Contract
- **Consumes**: `ui-mobile-component-library` or `design-tokens-pipeline`, gateway contract, `identity-provider-auth-contract`.
- **Produces**: app, typed API client with single-flight refresh, secure token store, tests.
- **Next Recommended Skills**: `accessibility-testing`, `maestro-mobile-e2e`, `internationalization`, `eas-mobile-deployment`, `mobile-release-signing`, `error-monitoring`.

## Prerequisites & Latest-Version Check
- Node.js at the version the SDK requires; Xcode and/or Android Studio for simulators.
- `npm view expo version`; inside the project `npx expo install --check` and `npx expo-doctor`. Install native packages only with `npx expo install`.
- Checked on 2026-11-29 by scaffolding SDK 58.1: the default template puts routes in `src/app`, pins TypeScript 6.0, and enables typed routes and the React Compiler. `jest-expo` needs Jest 30 and React Native Testing Library 14.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Topology; GraphQL, REST or both; gateway origin per environment.
2. App name, scheme, iOS bundle identifier, Android package. **Identifiers are permanent once published: get a yes.**
3. Web target? If yes, web sessions use cookies, not this token store.
4. UI layer, locales, minimum OS versions.

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold**: `npx create-expo-app@<version> <name>`, commit or save it, then remove the example screens with `npm run reset-project` (answer `n` to delete the examples, only in this new project). SDK 58.1's example code had one type error and one lint error; after the reset both checks were clean.
2. **Dependencies** (pnpm: pnpm 11 refuses to run any script while a dependency's build script is undecided (`ERR_PNPM_IGNORED_BUILDS`). After installing: `perl -pi -e 's/: set this to true or false/: false/' pnpm-workspace.yaml`, read the list, set `true` only for a package that fails without its script, commit the file, and repeat after adding dependencies.): `npx expo install expo-secure-store expo-auth-session expo-crypto expo-web-browser` and `npx expo install jest-expo jest @types/jest @testing-library/react-native --dev`. Add `"jest"` to `compilerOptions.types`. Scripts: `"typecheck": "tsc --noEmit"`, `"test": "jest --ci"`. Run `npx expo customize tsconfig.json` once so `expo-env.d.ts` exists.
3. **Copy** [jest.config.js](assets/jest.config.js) and [src/lib](assets/src/lib):
   - `api-base-url.ts`: maps `localhost` to the Metro host during development (phone and emulator) and refuses `localhost` or plain HTTP in a release.
   - `token-store.ts`: Keychain/Keystore, this device only, no web fallback. iOS keeps Keychain items after uninstall: clear the store on first launch, using a marker in ordinary storage.
   - `oidc.ts`: native sign-in at the identity provider (system browser, PKCE), refresh with rotation, revocation. Wire `createApiClient({ ..., refresh: oidc.refresh })`. The `/api/v1/auth` cookie endpoints are for browsers, except `GET /auth/me`.
   - `api-client.ts`: one shared refresh, timeout, error envelope. A 5xx or lost connection during refresh does not sign the user out.
4. **Configuration**: `EXPO_PUBLIC_*` values are compiled in and readable by anyone. One value per build profile; no secrets. Features that must be switched at run time use `search-analytics-feature-flags`.
5. **Auth**: protect route groups with Expo Router's protected routes (look up the API for the installed SDK). The gateway enforces access. Register a public native client at the provider with this exact redirect URI and refresh-token rotation ("Native apps" in `references/browser-login.md` of `identity-provider-auth-contract`). Never an embedded web view. Sign out: `oidc.revoke`, then clear the store.
6. **Theme**: `ThemeProvider` in the root layout, `userInterfaceStyle: "automatic"`, safe areas, status bar style.
7. **Accessibility**: every touchable has a role and name; 48 dp targets; font scaling on; focus or announcement after navigation and errors; respect reduced motion. Tests query by role. Apply `accessibility-testing` on devices.
8. **Deep links**: verify parameters as untrusted input; never perform an action only because a link asked for it.
9. **Release setup**: run `eas-mobile-deployment` (it owns `eas.json` and update channels). Over-the-air rollback exists only after `expo-updates`, channels and `runtimeVersion` are set up there.
10. **Monorepo**: no Metro settings are needed since SDK 52. Add `scripts/verify.d/50-mobile.sh`: typecheck, lint, test, export.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   npx expo-doctor; npx expo install --check; npx expo config --type public
   grep -nE "watchFolders|nodeModulesPaths?|extraNodeModules|disableHierarchicalLookup" metro.config.js 2>/dev/null
   grep -rnE "AsyncStorage.*([tT]oken|[sS]ecret)|EXPO_PUBLIC_[A-Z_]*(SECRET|KEY|TOKEN)" --include='*.ts' --include='*.tsx' --exclude-dir=node_modules . | head
   ```
2. **Baseline**: typecheck, lint, test and `npx expo export -p ios -p android --output-dir <temp dir>`.
3. **Metro in a monorepo**: on SDK 52 or later delete the four settings found above, as the Expo guide says, run `npx expo start --clear`, and keep the change only if the app still resolves everything.
4. **Tokens in AsyncStorage**: on next start read, write to secure storage, delete the old entry; test that a signed-in user stays signed in.
5. **SDK upgrade**: one SDK at a time, `npx expo install expo@<version> --fix`, doctor, baseline, device test. Its own commit, with the reason; it usually needs a new store build, and submitting that is **ask first**.
6. **Every day**: new native package means a new development build; new screen means role-based test and an accessibility entry.

## Owned Files & Environment Contract
- **Owns**: `src/**`, `app.config.ts` (identity, plugins), `metro.config.js`, `jest.config.js`, `scripts/verify.d/50-mobile.sh`. `eas.json` and update settings belong to `eas-mobile-deployment`.
- **Environment**: `EXPO_PUBLIC_API_BASE_URL=http://localhost:4000` (origin; GraphQL is `/graphql` on it), `EXPO_PUBLIC_APP_ENV=local`, `EXPO_PUBLIC_AUTH_ISSUER`, `EXPO_PUBLIC_AUTH_CLIENT_ID` (public client, no secret).

## Verification & Smoke Tests
```bash
npx expo-doctor && npm run typecheck && npx expo lint && npm test
EXPO_PUBLIC_API_BASE_URL=https://api.example.com npx expo export -p ios -p android --output-dir dist-check
if grep -rqaE "localhost:4000" dist-check; then echo "development URL in the bundle"; exit 1; fi
```
Then start it on a simulator and an Android emulator (`npx expo run:ios`, `npx expo run:android`), sign in, and kill the network during a request. An export proves bundling only, not native builds; say which platforms were really run.

## Common Failure Modes & Rollback
- **Phone cannot reach the API**: the gateway listens on 127.0.0.1 only, or the firewall blocks it. Bind it to the LAN for that session only, or use `adb reverse tcp:4000 tcp:4000` on Android.
- **Env value undefined**: it was read dynamically. Metro inlines only `process.env.EXPO_PUBLIC_NAME` written in full.
- **Duplicate React in a monorepo**: versions differ; align them (`npm ls react`). Do not set `disableHierarchicalLookup`.
- **Rollback**: JavaScript-only: `npx eas-cli update:rollback <group-id>` (production: **ask first**; `--non-interactive` needs the id, and it must be the latest group of its branch). Native change: ship a higher build number from the previous commit; stores do not accept older ones. In the repository revert only owned paths and `package.json`/lockfile together.
