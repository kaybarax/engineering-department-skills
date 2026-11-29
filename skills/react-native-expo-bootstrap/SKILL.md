---
name: react-native-expo-bootstrap
description: >-
  Bootstrap or harden an Expo React Native mobile app with Expo Router, EAS
  build/submit profiles, GraphQL BFF and REST gateway clients, mobile design
  tokens, secure auth storage, and device networking.
---

# React Native (Expo) Mobile App Bootstrap

## Purpose & When to Use
Use this skill to create a production iOS/Android (and optional web) mobile application with Expo and Expo Router, wired to a mobile GraphQL BFF and/or REST API Gateway, consuming `ui-mobile-component-library` or `design-tokens-pipeline` tokens, and configured for EAS Build/Submit.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Feature-Sliced Mobile Architecture + BFF Client** — keep `app/` (Expo Router) thin as route entry points; place domain screens, hooks, and queries in `src/features/<domain>/`; consume a mobile-optimized GraphQL BFF to eliminate over-fetching on cellular networks.
- **Design Patterns**: **Normalized Client Cache / BFF Query Co-location** (Apollo/urql or TanStack Query) for offline resilience and deduplicated fetches, **Adapter** for platform-specific secure storage (`expo-secure-store` on native, safe fallback on web) and device networking, and **Optimistic UI with Rollback** for responsive mobile interactions.

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** independent repo (own `package.json`, `app.config.ts`, `eas.json`, `metro.config.js`, `.env.example`). Supports **monorepo** mode (`apps/mobile`) with Metro `watchFolders` and `nodeModulesPaths` configured for workspace packages when detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds Expo Router app, `eas.json` profiles (`development`, `preview`, `production`), GraphQL + REST gateway client, secure auth flow, theme provider wired to mobile tokens, and Jest + Playwright web-smoke tests.
  - **Brownfield**: Audits existing Expo SDK / bare React Native setup, `app.json`, `eas.json`, and navigation (`@react-navigation` vs. `expo-router`); reports native module/SDK conflicts; integrates gateway client, tokens, and EAS profiles incrementally.

## Handoff Contract
- **Consumes**:
  - `ui-mobile-component-library` (or `design-tokens-pipeline` `react-native/tokens.ts`)
  - API Gateway GraphQL (`/graphql`) and/or REST (`/api/v1/*`) contracts
- **Produces**:
  - Expo React Native app (`app.config.ts`, `eas.json`, `metro.config.js`, `.env.example`)
  - Typed Gateway GraphQL/REST client, secure auth session manager, themed Expo Router screens, and unit/smoke tests
- **Next Recommended Skills**: `ci-cd-github-actions`, `opentelemetry-jaeger-observability`.

## Prerequisites & Latest-Version Check
- Node.js LTS (`>= 20`), `pnpm`, Xcode (macOS for iOS Simulator) and/or Android Studio (Android Emulator), and `eas-cli` for cloud builds.
- **Mandatory version check**: Verify the latest stable `expo` SDK, `expo-router`, `react-native`, and `eas-cli` versions via web search or `npx expo install --check` before scaffolding.

## Inputs to Confirm
1. **Topology**: Standalone repo or monorepo (`apps/mobile`)?
2. **Gateway protocol**: GraphQL BFF (`/graphql`), REST (`/api/v1/*`), or both?
3. **UI layer**: Consume `ui-mobile-component-library` or `design-tokens-pipeline` directly?
4. **App identifiers**: App name, URL scheme (`myapp://`), iOS `bundleIdentifier`, and Android `package`.

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold Expo Router App**: Initialize with `npx create-expo-app@latest --template tabs` (or blank-typescript) and migrate static `app.json` to typed `app.config.ts` reading env vars for `scheme`, `bundleIdentifier`, and `package`.
2. **Configure Device & Emulator Networking (`src/lib/network.ts`)**:
   - Resolve `EXPO_PUBLIC_API_GATEWAY_URL` and `EXPO_PUBLIC_GRAPHQL_GATEWAY_URL` cleanly across environments: handle Android emulator host loopback (`10.0.2.2`), iOS simulator (`localhost`), and physical device LAN IP via Expo host URI fallback in dev.
3. **Wire Mobile Design Tokens & Theme**:
   - Mount `ThemeProvider` from `ui-mobile-component-library` (or token-backed context) in `app/_layout.tsx` with `SafeAreaProvider`, `StatusBar` style sync, and persisted theme preference.
4. **Build Typed Gateway Client & Secure Auth (`src/lib/api/`, `src/features/auth/`)**:
   - Store access/refresh tokens in `expo-secure-store` (never unencrypted `AsyncStorage`).
   - Configure GraphQL/REST client with bearer injection, single-flight token refresh on `401`, request timeout, and offline error handling.
   - Protect authenticated route groups (`app/(tabs)/`) via auth redirect in `app/_layout.tsx`.
5. **Configure EAS Build & Submit (`eas.json`)**:
   - Define `development` (`developmentClient: true`, `distribution: "internal"`), `preview` (`distribution: "internal"`), and `production` (`autoIncrement: true`) profiles with per-profile env contracts.
6. **Configure Metro (Monorepo Optional)**: If in a monorepo, configure `metro.config.js` with `watchFolders` and `resolver.nodeModulesPaths` pointing to workspace root so symlinked packages resolve cleanly.

### Brownfield Path
1. **Audit (read-only)**: Check Expo SDK version (`npx expo-doctor`), native plugins, Metro config, and existing API/storage layer. Report deprecated packages or incompatible peer versions.
2. **Incremental integration**: Migrate secrets from `AsyncStorage` to `expo-secure-store`, introduce the typed Gateway client for new screens, and add `eas.json` without breaking existing local builds.

## Owned Files & Environment Contract
- **Owned files**: `app/**`, `src/features/**`, `src/lib/**`, `app.config.ts`, `eas.json`, `metro.config.js`, `babel.config.js`, `.env.example`.
- **Environment variables** (`.env.example`):
  - `EXPO_PUBLIC_API_GATEWAY_URL=http://localhost:3003`
  - `EXPO_PUBLIC_GRAPHQL_GATEWAY_URL=http://localhost:3003/graphql`
  - `EXPO_PUBLIC_WS_GATEWAY_URL=ws://localhost:3003`
  - `EXPO_PUBLIC_ENABLE_BLOCKCHAIN=false`

## Verification & Smoke Tests
```bash
npx expo-doctor
pnpm run typecheck
pnpm run lint
pnpm run test                     # Jest + @testing-library/react-native
npx expo export --platform web    # Fast bundler smoke check in CI
```

## Common Failure Modes & Rollback
- **Physical device/Android emulator cannot reach `localhost`**: Use `10.0.2.2` on Android emulator or LAN IP via `Constants.expoConfig?.hostUri` in dev; never hardcode `localhost` without platform resolution.
- **Metro duplicate React / symlink errors in monorepo**: Set `resolver.disableHierarchicalLookup = true` and explicit `nodeModulesPaths` in `metro.config.js`.
- **Rollback**: Revert `eas.json` profile or roll back OTA update (`eas update:rollback`); native binary changes require submitting the previous store build.
