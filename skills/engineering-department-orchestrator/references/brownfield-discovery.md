# Brownfield discovery

Read only. Nothing is installed, started, migrated or written in the project. Production is looked at only with access the user gave for it.

## Commands

```bash
bash <skill-dir>/scripts/discover.sh <project> > <scratch>/discovery.md   # inventory; prints names, never .env values
```
Then, from the project root (`src` leaves out installed skills; it also works in zsh):
```bash
src() { git grep "$@" -- . ':(exclude).agents/skills' ':(exclude).claude/skills' ':(exclude).github/skills' ':(exclude).engineering-skills-backup' ':(exclude)*lock*'; }
git log --since=1.year --name-only --format= -- . ':(exclude).agents/skills' ':(exclude).claude/skills' ':(exclude).github/skills' | grep . | sort | uniq -c | sort -rn | head -20     # most changed files
git shortlog -sn --since=1.year HEAD                                                             # who knows it
src -nEi "TODO|FIXME|HACK" | wc -l
src -nE "listen\(|PORT([^A-Za-z0-9_]|$)|/health|/metrics" | head -40                         # ports, health
src -hoE "process\.env\.[A-Z0-9_]+|os\.environ\[?.?['\"][A-Z0-9_]+|os\.Getenv\(\"[A-Z0-9_]+" | sort | uniq -c | sort -rn | head -60
src -nEi "cors\(|origin:|allow_origins|access-control-allow-origin" | head -20                # who may call it
src -nEi "(console\.|log(ger)?\.|print).*(password|secret|token|api_?key|authorization)" | cut -d: -f1,2 | head -20   # secrets in logs, location only
src -nEi "(password|secret|api_?key|token)[A-Za-z_]* *[:=] *['\"][^'\"]{8,}" | cut -d: -f1,2 | head -20   # literal secrets, location only
src -nEi "localStorage|sessionStorage" | head -20                              # tokens readable by script
src -nEi "jwt|jwks|session|oauth|oidc|bcrypt|argon" | head -40                # auth
src -nE "\.(skip|only)\(|(^|[^A-Za-z0-9_.])(xit|fit|xdescribe|fdescribe|xtest)\(|retries|@ts-ignore|eslint-disable|\|\| true|continue-on-error" | head -40  # weakened checks
git ls-files -- '*.sql' ':(exclude).agents/skills' ':(exclude).claude/skills' ':(exclude).github/skills'       # schema and migrations outside a tool
gh run list --limit 20 2>/dev/null                                                               # CI history, if signed in
```
Secrets: run the scanner the project already has. Otherwise propose one from `husky-security-hooks`; report file and line, never the value.

Read in full: instructions files, root manifest, CI workflows, container and deploy files, the newest migrations, the entry point of each service, the auth code. Follow one real request from edge to database.

## Report format (`docs/discovery/YYYY-MM-DD.md`, stored when discovery ends; a public repository: ask first)

```markdown
# Discovery: <project> at <commit>
## Summary            five lines: what it is, what runs, main risk, unknowns, recommendation
## What runs          service | path | runtime | port | health | data | deployed where | source (file:line)
## Data               store | owner | migrations | backup and last restore | personal data
## Auth               issuer, token type, where checked, gaps
## Checks             check | command | in CI? | blocks merge?
## Baseline           command | exit | passed/failed/skipped | time | existing failures   (filled in the baseline stage)
## Conventions        what new work must follow
## Differences        topic | project | engineering-contract default | keep or change?    (default: keep)
## Risks              risk | evidence (file:line or output) | likelihood | effect
## Unknown            question | who or what can answer
## Not looked at
```

Every row cites a file and line or a command output. "None found" is stated with the search that was run.

## Baseline

**Ask before installing dependencies or starting services, unless you have shown it is local:** install scripts are read or disabled, no `.env`, config or default points to a shared system, ports and data are throwaway, nothing is billed. Then say what you checked and go on. Use the lockfile-respecting install of the detected package manager and the project's own scripts, in this order: install, build, lint, types, unit, integration. Point tests at throwaway databases only. Record failing checks as they are; do not fix anything in this stage. If nothing runs, that is the finding, and making it run is the first increment. Tests the user agrees may fail for now: `manifest.mjs record known-failures` (`engineering-contract`), never a note alone.

## Increment format

```markdown
### I-01 <title>
Gap: <risk or finding>   Skill: <name>   Files: <paths>
Effect on daily work: <what people will notice>
Baseline to compare: <commands>
Why now: <risk reduced per effort, pattern followed>   Assumes: <what, or none>
Verify: <command>   Undo: <how>   Approval: <only for shared systems, cost, public, deletion, weaker security: who, what for>
```
