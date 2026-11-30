---
name: env-secrets-management
description: "Use when adding or validating environment variables, fixing .env.example drift, storing or rotating secrets, setting up SOPS/age, Vault or a cloud secret store, or when a secret may have been committed."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Environment Validation & Secrets Management

## Purpose & When to Use

One typed config module that fails at start-up, a `.env.example` that cannot drift, and secrets that never reach Git or logs. Use it to add variables, choose a secret store, rotate a secret, or respond to a leak. It does not own token issuing (`identity-provider-auth-contract`) or scanning hooks (`husky-security-hooks`).

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the config module, validator and secret store already in use.

**Usually fits here:**

- **Fail-fast configuration boundary:** only the config module reads `process.env` / `os.environ`.
- **Single source of truth (DRY):** types, start-up validation and the drift check come from one schema.
- **Ports and adapters:** the app sees a variable or a `<NAME>_FILE`; SOPS, Vault or a cloud store sits behind that. Changing the store does not change app code. Trade-off: rotation needs a restart or an explicit reload.
- **Least privilege:** one store per environment, readers named.

**Usually wrong here:**

- A store SDK in feature code (locks in the vendor); a self-run Vault for one small service (cost to operate); defaults for secrets (production starts with them).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under STOP.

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

- **Standalone (default):** one config module and one `.env.example` per service.
- **Monorepo:** each app composes only the schema parts it needs and has its own `.env.example`, so no service receives another's secrets.
- **Greenfield / brownfield:** see the two paths below.

## Handoff Contract

- **Consumes:** variable names from `engineering-contract`, each service's needs, the deployment target.
- **Produces:** config module, `.env.example`, `scripts/check-env-example.sh`, `scripts/verify.d/05-env.sh`, optional `.sops.yaml` and `secrets/*.enc.*`, `docs/runbooks/secret-rotation.md`.
- **Next Recommended Skills:** `security-hardening-jwt-auth`, `husky-security-hooks`, `supply-chain-security`, `backup-restore-disaster-recovery`.

## Prerequisites & Latest-Version Check

Look up current stable versions of the validator (`zod`, `pydantic-settings`, or a Go loader) and of `sops` and `age`. The assets were run with zod 4.6, pydantic-settings 2, sops 3.13.0 and age 1.3.1.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Runtime and validator already in use.
2. Secret store. Default: SOPS + `age` on a VPS; the platform's own store on a managed platform. One store per environment.
3. Who holds the production decryption key, and where the offline break-glass copy lives.

## Step-by-Step Procedure

### Greenfield Path

1. **Config module.** Copy [env.ts](assets/env.ts) or [settings.py](assets/settings.py) and edit the fields. Both support `<NAME>_FILE`, treat blank as unset, refuse both forms at once, and report names and rules only. Use contract names (`APP_ENV`, `AUTH_*`, `CORS_ALLOWED_ORIGINS`). List every credential-bearing key as secret.
2. **Ignore rules first.** Append [gitignore-secrets.txt](assets/gitignore-secrets.txt) to `.gitignore` before any secret exists, then prove it:
   ```bash
   git check-ignore -v secrets/prod.env .env.production          # must list both
   git check-ignore -v --no-index secrets/prod.enc.env .env.example   # must show only "!" rules, or nothing; check services/*/.env.example too
   ```
3. **`.env.example`.** One block per skill between `# >>> <skill>` and `# <<< <skill>`. Safe local values; secrets blank. **A key is declared once per file**: the first block that needs it owns it, later blocks leave it out (name it in a comment if that helps). Order follows the manifest: contract keys such as `APP_ENV`, `PORT` and `OTEL_*` stay where they were first written. Several services: one root file, or one `.env.example` per `services/<name>` or `apps/<name>`. Never put key material, even a sample, in it. A generator that ignores `.env*` in a service folder (create-next-app) needs `!.env.example` after that line, or no clone gets the file.
4. **Drift check.** Copy [check-env-example.sh](scripts/check-env-example.sh) and [skill-dirs.mjs](scripts/skill-dirs.mjs) to `scripts/`, and [05-env.sh](assets/verify.d/05-env.sh) to `scripts/verify.d/`. Each service adds one `scripts/env-keys.d/<service>.sh` that prints its keys, for example:
   ```bash
   #!/usr/bin/env bash
   exec node services/api/src/config/env.ts --print-keys     # Python: python settings.py --print-keys
   ```
   Node 22.18+ runs the TypeScript file directly. Keys only Compose or a CLI reads: each skill that adds them lists them in `scripts/env-external-keys.d/<skill>.txt` (or the single file `scripts/env-external-keys.txt`). Installed skills whose content matches `.engineering-skills.lock.json` are not scanned.
5. **SOPS + age (if chosen).**
   - The user creates keys: `age-keygen -o <path outside the repository>`. Use one key for the host and one offline break-glass key. The agent handles only public keys (`age-keygen -y`).
   - Copy [dot-sops.yaml](assets/dot-sops.yaml) to `.sops.yaml` and insert the public keys.
   - Never write plaintext into the repository. Either `sops edit secrets/prod.enc.env`, or pipe: `<producer> | sops encrypt --filename-override secrets/prod.enc.env > secrets/prod.enc.env`. Creation rules match the input path, so `sops encrypt secrets/prod.env` fails with "no matching creation rules found".
   - Run with secrets: `sops exec-env secrets/prod.enc.env '<command as one string>'`. Prefer files in tmpfs plus `<NAME>_FILE` in production; environment variables are visible to child processes and inspect commands.
   - Adding or removing a recipient: edit `.sops.yaml`, then `sops updatekeys <file>`. Removing a person also needs `sops rotate -i <file>` **and** new values for the secrets: they can still decrypt old commits.
6. **Other stores:** use workload identity or OIDC, not a static cloud key; inject by the platform's reference (secret ARN, External Secrets, Vault Agent, `doppler run --`). Pin a secret version, not `latest`, so rollback is possible.
7. **Rotation runbook** per secret in `docs/runbooks/secret-rotation.md`: owner, consumers, exact steps in the order *add new -> deploy consumers accepting both -> switch producers -> verify -> revoke old*, and the check that proves the old value fails.

> **STOP - ask first:** before writing to any shared or production secret store, rotating or revoking a live secret, changing recipients, or running `sops rotate`. State which services restart.

### Brownfield Path

1. Discover without printing values:
   ```bash
   git ls-files | grep -Ei '(^|/)\.env|\.env$|(^|/)secrets/|\.(key|pem|agekey)$'
   git log --all --diff-filter=A --name-only --format= -- '*.env' '.env*' 'secrets/*' | sort -u
   git grep -nE 'process\.env|import\.meta\.env|os\.environ|os\.getenv|os\.Getenv' -- . ':!*.lock'
   gitleaks git --redact .
   ```
2. Report undocumented, unvalidated and duplicate variables. Keep existing names; record them in the manifest.
3. Add the module over the existing names, call it at start-up, then move readers one module at a time. Add an ESLint `no-restricted-properties` rule for `process.env` when the last one is gone.
4. **A committed secret:** it is compromised. Report file, commit and secret type, never the value. The user rotates it at the provider, then you verify the old one fails. Rewriting history does not undo exposure.

> **STOP - ask first:** any history rewrite (`git filter-repo`), because it changes every later commit, breaks clones and open pull requests, and needs a force push. Offer it only after rotation, with a full mirror backup and a plan for every clone.

### Day-to-day

Adding a variable: schema, `.env.example` block, secret store for each environment, drift check, in that order, deployed before the code that needs it. Removing one is the reverse.

## Owned Files & Environment Contract

- **Owns:** config module, `.env.example`, `.sops.yaml`, `secrets/*.enc.*`, `scripts/check-env-example.sh`, `scripts/skill-dirs.mjs`, `scripts/env-keys.d/`, `scripts/env-external-keys.txt`, `scripts/env-external-keys.d/`, `scripts/verify.d/05-env.sh`, `docs/runbooks/secret-rotation.md`. `.gitignore` lines belong to `repository-hygiene`; append the marked block.
- **Environment:** `APP_ENV`; `SOPS_AGE_KEY_FILE` on hosts that decrypt.

## Verification & Smoke Tests

```bash
# 1. Schema, .env.example and tracked files agree
bash scripts/verify.d/05-env.sh

# 2. Start-up fails without configuration, and no value is printed
if env -i PATH="$PATH" APP_ENV=LEAKCANARY node src/config/env.ts 2>env-check.log; then
  echo "FAIL: started with invalid configuration"; exit 1
fi
grep -q 'Invalid configuration' env-check.log   # failed for the right reason
if grep -q LEAKCANARY env-check.log; then echo 'FAIL: value leaked'; exit 1; fi

# 3. SOPS round trip with a dummy value (SOPS_AGE_KEY_FILE set by the user)
out="$(printf 'CANARY=ok\n' | sops encrypt --filename-override secrets/test.enc.env |
  sops decrypt --input-type dotenv --output-type dotenv)"
[ "$out" = 'CANARY=ok' ]
```

After changing the checker run [its tests](scripts/check-env-example.test.mjs) from the skill folder. Show the drift check failing once: add `API_TOKEN=x` to `.env.example`, run it, expect exit 1, then remove the line.

## Common Failure Modes & Rollback

- **Validation output leaks values:** print path and rule only; never log the raw environment object.
- **`no matching creation rules found`:** the input path does not match; use `--filename-override`.
- **Encrypted file name, plaintext content:** the drift check inspects tracked `*.enc.*` files and fails.
- **Lost age key:** unrecoverable without the second recipient. Test decryption with the break-glass key when you create it.
- **Rollback:** restore the previous revision of the one encrypted file or the previous store version, then restart consumers. A revoked credential cannot be restored; issue a new one. Config code: revert only the owned paths above.
