---
name: go-quality-testing
description: "Use when setting up or fixing Go tests, golangci-lint, race detection, coverage, fuzzing, govulncheck or testcontainers, or adding a Go check to CI."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Go Quality & Testing

## Purpose & When to Use

One gate for a Go module: tidy check, lint, race-enabled shuffled tests with coverage, reachable-vulnerability scan. For Python use `python-quality-testing`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:** **test pyramid**; **Dependency Injection** with consumer-defined interfaces (interface segregation) and hand-written fakes; a **Plug-in gate** (`scripts/verify.d/`, so CI files do not change).

**Usually wrong here:** generated mocks for every type (tests copy the implementation); sleeping in concurrency tests; a blanket `nolint`.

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

Standalone (default) or several modules (`GO_MODULE_DIRS="services/a services/b"`). Greenfield: whole gate. Brownfield: new findings only, then ratchet.

## Handoff Contract

- **Consumes**: `go.mod`, build tags, required services.
- **Produces**: `.golangci.yml`, `scripts/verify.d/40-go.sh`.
- **Next Recommended Skills**: `github-actions-ci-cd`, `contract-testing`, `flaky-test-management`, `test-first-development`.

## Prerequisites & Latest-Version Check

Go only: `40-go.sh` builds pinned golangci-lint v2.15.0 and govulncheck v1.10.0 (current on 2026-11-29), so CI files do not change. The first build takes a minute or two, later ones come from Go's build cache. Tested with Go 1.26.11. Check go.dev/dl: only the two newest minor releases get security fixes. golangci-lint must be built with a Go at least as new as the module's; a mismatch crashes or refuses to run, which is why the script builds them inside the module.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Modules and build tags (for example `integration`)?
2. Is cgo available? The race detector needs it.
3. Coverage floor: the measured value today.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [.golangci.yml](assets/.golangci.yml) and [40-go.sh](scripts/40-go.sh) (to `scripts/verify.d/40-go.sh`).
2. Tests:
   - Table tests with `t.Run`; `t.Context()`, `t.TempDir()`, `t.Setenv()` instead of manual cleanup.
   - Compare errors with `errors.Is` / `errors.As`.
   - Time and concurrency: `testing/synctest` instead of sleeping.
   - Parsers and decoders: a `FuzzXxx` target. CI runs its seed corpus as a normal test; run `go test -fuzz=FuzzXxx -fuzztime=60s ./pkg` by hand and commit crashers from `testdata/fuzz/`.
   - HTTP: `httptest.NewServer` when headers or timeouts matter, `NewRecorder` otherwise.
   - Integration tests: file starts with `//go:build integration`, containers through `testcontainers-go`, run with `GO_TEST_TAGS=integration`. Fail, do not skip, when the dependency is missing.
3. Set `GO_COVERAGE_MIN` in CI to the measured percentage, rounded down.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   go version; head -5 go.mod; go vet ./...; go test -race -count=1 ./... 2>&1 | tail -20; go mod tidy -diff; golangci-lint run ./... | tail -20; govulncheck ./...
   rg -n "nolint|t\.Skip|time\.Sleep" -g '*.go' -c
   ```
2. If lint debt is large, gate only new findings: `issues: new-from-merge-base: <main branch>` in `.golangci.yml`, with a dated note to remove it.
3. `golangci-lint run --fix` or a Go toolchain upgrade across the repository: only when the request covers it, each in its own commit with the reason.
4. Re-run the baseline and compare.

Day to day: `go test -run TestName ./pkg` while fixing; `go test -count=50 -race -run TestName ./pkg` to confirm a flake is gone. A `//nolint:name // reason` without both parts fails the gate.

## Owned Files & Environment Contract

`.golangci.yml`, `scripts/verify.d/40-go.sh`. Variables: `GO_MODULE_DIRS`, `GO_TEST_TAGS`, `GO_COVERAGE_MIN`.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/40-go.sh        # 0
```
Show once that it fails: a test with `t.Fatal("x")` (exit 1), an unexplained `//nolint` (exit 1), `GO_COVERAGE_MIN=100` (exit 1), a package with no tests at all ("no Go test ran"; plain `go test` would exit 0). Undo each.

## Common Failure Modes & Rollback

- **govulncheck fails on the standard library**: upgrade the Go patch release; the fix version is in the output.
- **`-race requires cgo`**: Alpine images lack a C toolchain; use a Debian-based Go image for tests.
- **Order-dependent tests**: `-shuffle=on` prints the seed, replay with `-shuffle=<seed>`.
- **Coverage looks low**: `-coverpkg=./...` counts every package, also those without tests. That is intended.
- **Rollback**: remove the two owned files. Keep the tests.
