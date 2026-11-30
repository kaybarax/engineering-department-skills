---
name: python-quality-testing
description: "Use when setting up or fixing Python tests, linting, type checks or coverage: pytest, Ruff, mypy, pip-audit, uv, testcontainers, async fixtures, or a Python check in CI."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns repository-hygiene
  last-verified: "2026-11-29"
---

# Python Quality & Testing

## Purpose & When to Use

One gate for a Python project: format, lint, strict types, tests with branch coverage, dependency audit. Use it for new projects, or to add a gate to an existing one without a big-bang cleanup. For JavaScript use `vitest-jest-unit-integration-testing`; for Go use `go-quality-testing`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:** **test pyramid** with **Hexagonal** ports and fakes (services take repositories as arguments, so unit tests need no patching); a **Plug-in gate** (`scripts/verify.d/`, so CI files do not change); **ratchet** instead of mass-fixing.

**Usually wrong here:** patching module globals (inject instead); mocks of the database where a throwaway PostgreSQL is available; a big-bang cleanup.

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

Standalone (default) or monorepo (`PY_PROJECT_DIRS="services/a services/b"`). Greenfield: whole gate at once. Brownfield: ratchet.

## Handoff Contract

- **Consumes**: `pyproject.toml`, `uv.lock`, package layout, required services.
- **Produces**: `scripts/verify.d/40-python.sh`, tool configuration, integration fixture.
- **Next Recommended Skills**: `github-actions-ci-cd`, `contract-testing`, `flaky-test-management`, `test-first-development`.

## Prerequisites & Latest-Version Check

`uv` (if missing, `40-python.sh` installs a pinned release into a temporary folder), plus a Python that still gets security fixes (check python.org). Tested with Python 3.14, ruff 0.17.6, mypy 2.4.1, pytest 9.2.0. Check PyPI before pinning.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Package manager in use (`uv.lock`, `poetry.lock`, `requirements*.txt`)? Keep it unless the request includes a migration; then use `package-manager-migration`.
2. Which services do integration tests need, and is Docker available in CI?
3. Coverage floor: the measured value today, not an invented target.

## Step-by-Step Procedure

### Greenfield Path

1. `uv add --dev mypy pip-audit pytest pytest-cov pytest-randomly ruff`
2. Merge [pyproject.quality.toml](assets/pyproject.quality.toml) into `pyproject.toml`. Warnings are errors and a passing `xfail` fails, so both get noticed.
3. Copy [40-python.sh](scripts/40-python.sh) to `scripts/verify.d/40-python.sh`; commit `uv.lock`. If skills are installed in the project, copy the two installed-skills scripts (`repository-hygiene` step 2).
4. Write the first tests:
   - Unit: no network, no database, no sleeping. Pass clocks and random sources in.
   - Name files `test_*.py`; mark integration tests with `@pytest.mark.integration`.
   - Databases: copy [conftest_postgres.py](assets/conftest_postgres.py); needs `uv add --dev pytest-asyncio 'sqlalchemy[asyncio]' asyncpg 'testcontainers[postgres]'` and `asyncio_default_fixture_loop_scope = "function"`. It starts a throwaway PostgreSQL, rolls each test back, and refuses `TEST_DATABASE_URL` unless `APP_ENV` is `local` or `test` and every host is loopback or listed in `DESTRUCTIVE_ALLOWED_HOSTS`. After changing the guard, run [test_conftest_guard.py](scripts/test_conftest_guard.py) from the skill folder.
   - HTTP: call the app in process (`fastapi.testclient.TestClient` needs `httpx2`; plain `httpx` is deprecated for it).
5. Set `PY_COVERAGE_MIN` in CI to the measured percentage, rounded down.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   ls pyproject.toml uv.lock poetry.lock requirements*.txt setup.cfg tox.ini pytest.ini .pre-commit-config.yaml 2>/dev/null
   uv run pytest -q -ra; uvx ruff check . --statistics; uvx ruff format --check . | tail -1; uv run mypy . | tail -1
   rg -n "# (type: ignore|noqa)|pytest\.mark\.(skip|xfail)" -c
   ```
2. Ratchet instead of mass-fixing: turn on rules that already pass; add `[[tool.mypy.overrides]]` with the failing modules listed by name; remove modules from the list as they are fixed.
3. Reformatting the whole repository is one separate commit. Only when the request covers it; name the open branches it conflicts with. Add its hash to `.git-blame-ignore-revs`.
4. Re-run the baseline and compare counts.

Day to day: `uv run pytest --lf` while fixing, `bash scripts/verify.d/40-python.sh` before handing over. An ignore needs a code and a reason (`# type: ignore[arg-type]  # upstream stub is wrong`).

## Owned Files & Environment Contract

`scripts/verify.d/40-python.sh`, the `[tool.ruff]`, `[tool.mypy]`, `[tool.pytest.ini_options]`, `[tool.coverage.run]` tables, `tests/conftest.py`. Variables: `PY_PROJECT_DIRS`, `PY_COVERAGE_MIN`, `TEST_DATABASE_URL`, `TEST_POSTGRES_IMAGE`, `DESTRUCTIVE_ALLOWED_HOSTS`, `APP_ENV`.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/40-python.sh        # 0
```
Show once that it fails: add `assert False` to a test (exit 1), `x: int = "a"` to a module (exit 1), run with `PY_COVERAGE_MIN=100` (exit 1), or point it at an empty `tests/` (pytest exit 5). Undo each.

## Common Failure Modes & Rollback

- **Tests pass alone, fail together**: shared state; `pytest-randomly` prints the seed, replay with `pytest --randomly-seed=<seed>`.
- **`unexpected keyword` in pytest config**: `--strict-config` rejects options of plugins that are not installed.
- **testcontainers cannot mount the Docker socket (Colima, Rancher)**: set `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`.
- **pip-audit needs network** to reach the advisory service; a failure to reach it is a failure, not a pass.
- **Rollback**: remove `scripts/verify.d/40-python.sh` and the four tool tables. Keep the tests.
