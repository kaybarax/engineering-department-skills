# New skills and plugins: report

Date: 2026-11-29. Plans: [skills](../plans/2026-11-29-new-skills-development-plan.md), [plugins](../plans/2026-11-29-plugin-development-plan.md). Plugin observations: [plugin-evidence](plugin-evidence).

## Done

- Five new skills: `cypress-web-e2e`, `maestro-mobile-e2e`, `react-vite-spa-bootstrap`, `schema-validation-zod-joi`, `structured-logging-pino-winston`.
- The unit-testing skill is renamed to `vitest-jest-unit-integration-testing`, with a Jest to Vitest procedure; its gate reads Cypress specs.
- Contract: log line, `LOG_LEVEL`, validation failure, port 5173, end-to-end variable names. Bundle `react-spa-web`; Maestro in `mobile-app`.
- Existing skills corrected while doing this: Angular session and container, gateway CORS, NestJS validation bodies and limits, backend log lines, portable `git grep` patterns, and a main guard that made scripts do nothing through a symlink.
- Seven plugins generated from the skills, one marketplace file, drift checks. The root plugin with every skill is removed.

## How it was checked

- Three independent reviews (design, security, gates): 1 blocker, 20 major. Two trials: a new project (`verify.sh` green from a fresh clone, 14 checks, with sign-in, Playwright and Cypress) and an old project (discovery read-only, uncommitted work kept, 54 of 54 inputs with the same accept or reject result after moving one Joi route). A second attack round: 0 blockers, 4 major, 8 minor. All were fixed, narrowed or documented. The final fixes were tested, not reviewed again.
- Repository: 120 skills, 0 validator errors; 263 tests, 261 pass, 2 skipped (they need packages that are not installed).
- `claude plugin validate . --strict` passes. Every pack under the directory profile: only the missing icon. `agy plugin validate` passes for every pack.

## Observed in harnesses

Claude Code: install, list, uninstall, links between skills, and a skill script (after coached prompts). A requirements request chose a skill by itself; three small debugging requests did not (single runs, mostly the smallest model). Codex: install and listing only. Antigravity: validation only.

## Not verified

- No GitHub workflow has run (account locked). No public marketplace, portal, Git-source install, Copilot, VS Code, Cursor or Devin.
- Codex sessions: they need an install into the owner's own configuration.
- Maestro: the failed-flow exit code, API 30 flows, the quarantine options on a device, Flutter, physical devices, EAS, Maestro newer than 2.11.0, and reruns interrupted by machine load.
- amd64 images, Windows, Firefox and WebKit, real HTTPS cookies, screen readers, Create React App migration, TanStack Router beyond scaffolding. Cypress on Linux: smoke only.
- The trials were not repeated after the fixes.

## Known limits

- Redaction and the integrity and discovery scans are heuristics. A secret with no key or known shape, or a dictionary word in a name list, is not found.
- With a 256 MB heap, ArkType and Joi can still run out of memory on a 60-level schema with about 10,000 objects of 10 keys.
- Bun, gateway, Go and FastAPI now require `OTEL_SERVICE_NAME`.
- Cypress and Playwright can be swapped without app changes when app and gateway share a host name.
- Some Nest parse pipes other than `ParseIntPipe` answer 400 without the field list.
- Two plugins installed together list shared skills twice. With seven, Codex cuts descriptions.
- Skills contain unpinned `npx` and `uvx` commands as text for project tools; whether Anthropic's portal counts them is unknown.

## Process incidents

- A reviewer ran `pkill -9 -f "node app.mjs"`, against the rules. It may have matched a process that was not its own.
- Two agents stopped processes found by port or folder instead of by a recorded PID, after confirming the folder was theirs. One used `git stash`, which is shared between worktrees, and restored it at once.
- The Maestro emulator was closed from outside during a machine overload; results from that time were discarded.
- Left on the machine: the Cypress application folder, about 24 untagged Docker images of unclear ownership, two empty Claude project folders ending `-ph2-proj` and `-ph2-proj2`, and scratch folders.
