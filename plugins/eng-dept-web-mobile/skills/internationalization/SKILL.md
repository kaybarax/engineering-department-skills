---
name: internationalization
description: "Use when adding languages or translations: locale routing, plural forms, date and currency formats, right-to-left layout, missing or broken translation keys, in web, React Native, Flutter or API messages."
license: Apache-2.0
metadata:
  department: web-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Internationalization

## Purpose & When to Use
Prepare an app for more than one language, or find broken translations in one that already has them.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Message catalogs as data** in ICU MessageFormat (single source of truth), one file per locale, source locale as the contract. Trade-off: ICU syntax must be taught to translators.
- **Adapter**: components call one translate function, so the library can change.
- **Strategy**: locale choice and formatting are picked per request, passed explicitly.
- **Fail fast**: the gate rejects missing keys and invalid ICU.

**Usually wrong here:** concatenated fragments or keys built at run time (untranslatable, uncheckable); an **Interpreter** of your own for plurals (use ICU); a second i18n library beside the existing one.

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
Any topology. **Greenfield**: catalogs from the first screen. **Brownfield**: extract one feature at a time.

## Handoff Contract
- **Consumes**: locale list, source locale, text owner.
- **Produces**: `messages/<locale>.json`, locale negotiation, catalog gate.
- **Next Recommended Skills**: `nextjs-web-bootstrap`, `angular-web-bootstrap`, `react-native-expo-bootstrap`, `flutter-mobile-bootstrap`, `accessibility-testing`.

## Prerequisites & Latest-Version Check
| Stack | Default | Note |
|---|---|---|
| Next.js | `next-intl` | its request handler goes in `proxy.ts`; combine it with the existing auth redirect in one function |
| Angular | built-in `@angular/localize` | one build per locale; use a runtime library only if one bundle must hold all locales |
| React Native | `expo-localization` + an ICU-capable library | app-language settings need native config |
| Flutter | `flutter_localizations` + `gen-l10n` ARB files | ARB, not JSON; `gen-l10n` reports missing keys |

Look up versions and setup in the official docs. Keep a library the project already uses.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Locales (BCP 47, for example `pt-BR`), source locale, fallback per locale.
2. URL strategy (path prefix by default) and what happens to existing URLs.
3. Who translates and approves. Machine translation of legal, medical or payment text needs a person's review. Sending text to a translation service shares it with a third party and may cost money: **ask first**.
4. Right-to-left locales; currencies and time zones (both are user or business data, never derived from language).

## Step-by-Step Procedure

### Greenfield Path
1. Catalogs: meaning-based keys (`cart.itemCount`), whole sentences, placeholders by name, ICU `plural`/`select`. Never concatenate fragments or build keys at run time.
2. Formatting through `Intl` with explicit locale, currency and time zone. Store UTC instants and minor currency units; format at the edge. Server and client must use the same locale and zone, or hydration breaks.
3. Locale choice: explicit user choice, then URL, then `Accept-Language`, then default. Set `<html lang dir>`, `hreflang` alternates and a canonical URL. Put the language menu in each language's own name.
4. Layout: CSS logical properties; mirror directional icons; allow 40 % longer text; fonts that cover the scripts.
5. API errors: clients translate from the stable `error.code`; `message` is for developers. Emails use the recipient's locale.
6. Gate: copy [check-messages.mjs](scripts/check-messages.mjs) to `scripts/` and [30-messages.sh](assets/verify.d/30-messages.sh) to `scripts/verify.d/`; install `@formatjs/icu-messageformat-parser` as a dev dependency. It checks missing, extra, empty and untranslated keys, invalid ICU, placeholder differences, and the plural categories each locale needs.
7. Add a pseudo-locale in development (longer, accented text) and one right-to-left page to the end-to-end tests.

### Brownfield Path
1. **Discover (read-only)**: existing library and catalogs, then hardcoded text:
   ```bash
   ls -d messages locales i18n lib/l10n 2>/dev/null; grep -nE 'i18n|intl|localize' package.json pubspec.yaml 2>/dev/null
   grep -rnE '>[^<>{}]*[A-Za-z]{3,}[^<>{}]*<' --include='*.tsx' --include='*.html' --exclude-dir=node_modules src | head -40
   grep -rnE "toLocale(Date|Time)?String\(\)|margin-(left|right)|text-align: *(left|right)" --exclude-dir=node_modules src | head -40
   ```
2. Run the gate, report the counts, fix the source locale first. Do not invent translations to make it pass: list missing ones for the translator. `--allow-same` is for real identical words such as brand names, each listed with its reason in the report.
3. Extract one feature, compare screenshots in the source locale, continue.
4. Changing public URLs needs redirects and affects search ranking: **ask first**.
5. **Every day**: a pull request that adds text adds keys in the source locale and marks the others for translation.

## Owned Files & Environment Contract
- **Owns**: `messages/**`, locale routing config, `scripts/check-messages.mjs`, `scripts/verify.d/30-messages.sh`.
- **Environment**: none. Translation-service keys stay in CI secrets.

## Verification & Smoke Tests
```bash
node scripts/check-messages.mjs messages --source en     # fails when only one locale exists
```
Prove it once: rename a placeholder in one locale and see the error. Then open each locale and check `lang`, `dir`, one plural sentence with 0, 1, 2, 5 and 21, one date and one price.

## Common Failure Modes & Rollback
- **Plural error for `many` in French or Spanish**: the locale really has that category (used for large numbers); repeat the `other` text.
- **Hydration mismatch**: server and browser formatted with different zones or locales.
- **Cached wrong language**: the cache key lacks the locale; use path prefixes or `Vary`.
- **Rollback**: remove the locale from the enabled list; keep its catalog. Revert only owned paths.
