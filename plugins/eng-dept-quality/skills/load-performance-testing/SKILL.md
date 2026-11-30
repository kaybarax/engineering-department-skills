---
name: load-performance-testing
description: "Use when asked how much traffic a service can take, whether it is fast enough, to size a server, find a slow endpoint under load, check for leaks, or turn latency targets into a k6 test."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Load & Performance Testing (k6)

## Purpose & When to Use

Measure throughput, tail latency, the point where a service breaks and whether it recovers. Every reported figure comes from a result file through a script. Artillery or JMeter suites that already exist are kept; the target, evidence and report rules apply to them too.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Open workload model** (arrival rate): slow responses do not slow the arrivals, so latency is not under-reported (coordinated omission). Trade-off: needs enough virtual users; `dropped_iterations` shows when it had too few.
- **Policy as code: thresholds**: service objectives live in one file and make k6 exit non-zero (99).
- **Pure function report:** results are data, the report is a pure function of them.
- **Strategy**: smoke, load, stress and soak share one journey.
- **No premature optimisation**: change one thing between two measured runs.

**Usually wrong here:** fixed-user loops as the only evidence; load runs in shared CI (noise); **Cache-Aside**, **Sharding** or other fixes proposed before a measurement names the bottleneck.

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

- **Standalone and monorepo:** one `perf/` folder per service, with `lib/`, `scenarios/`, `data/` and `results/`.
- **Greenfield:** smoke, then load, then stress and soak. **Brownfield:** baseline first, one change, same test again.

## Handoff Contract

- **Consumes:** base URL, traffic mix, objectives (p95, p99, error rate), approved environment, rate-limit settings.
- **Produces:** `perf/**`, `scripts/perf-report.mjs`, `docs/performance/report.md`, optional `scripts/verify.d/80-perf-report.sh`.
- **Next Recommended Skills:** `prometheus-metrics-alerting`, `redis-caching-layer`, `postgresql-migrations-orm`, `cost-budget-alerts`.

## Prerequisites & Latest-Version Check

- k6 binary or image, pinned by version and digest. Checked 2026-11-29: k6 2.4.0, `grafana/k6:2.4.0@sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276`.
- Node 22+ for the report script.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. The question to answer (a number to reach, a size to choose, a regression to find).
2. Objectives and expected peak rate, with their source. If the user has none, use proposed values, label them as proposals and continue.
3. Target environment, its size and data volume, and who else uses it.
4. Third parties behind it (payment, email, AI APIs): replace with stubs, or get a yes with expected cost.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/perf/](assets/perf/) to `perf/` and [perf-report.mjs](scripts/perf-report.mjs) to `scripts/`. Create `perf/results/`.
2. Put the agreed objectives in `perf/lib/config.js`. Replace `perf/data/items.json` and `perf/lib/journey.js` with the real endpoints and mix. Give each URL a `name` so ids do not create thousands of series. Marked test data only, so it can be deleted.
3. **Smoke** locally. Fix until it passes; a load run on a broken script measures nothing.
4. **Prove the thresholds:** point it at an endpoint that returns 500 and show exit code 99.
5. **Stop** before load, stress or soak on anything not local: show host, scenario, peak rate, duration, expected cost and stop procedure. After the yes, set `PERF_APPROVED_HOSTS=<host>` for that run only. Scripts refuse other hosts and `APP_ENV=production`. Production runs need a separate, written approval from the service owner, with a person watching.
6. Run load three times if the result will support a decision, saving each result folder. Runs that differ by more than about 10% mean the environment is noisy; say so.
7. Watch the target during the run: CPU, memory, event-loop lag, database pool and locks, error logs. Run k6 on another machine. If `dropped_iterations` is above zero or the generator is out of CPU, the result is about k6, not the service.
8. **Report:** fill `perf/environment.json`, write `perf/notes.md` with placeholders such as `{{load.http_req_duration.p(95)}}`, run the script. It refuses typed digits and spelled-out English numbers ("twelve hundred", "half"; also "one" as a pronoun, so reword), missing metrics, zero-request runs and results with no thresholds. State a limit only for a rate that was actually held within the objectives; anything beyond is an extrapolation and is called that.

Live metrics in Prometheus (optional): Prometheus must run with `--web.enable-remote-write-receiver`, otherwise the write endpoint is off. Then `K6_PROMETHEUS_RW_SERVER_URL=http://localhost:9090/api/v1/write k6 run -o experimental-prometheus-rw …`. k6 2.4 marks that output deprecated (removal planned for v3) in favour of its `opentelemetry` output. Keep the receiver off public networks.

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   git ls-files | grep -iE 'k6|artillery|jmeter|\.jmx$|gatling|locust|(^|/)perf/'
   git grep -nE 'rate.?limit|throttle|max_connections|poolSize|connection_limit' -- ':!*lock*' | head -40
   ```
2. Look for fixed-user loops without arrival rates, a single endpoint, checks without thresholds, results without environment details.
3. Baseline with the same script and environment, change **one** thing, run again, report both files.

### Everyday Work

- Add the smoke scenario to a pre-release check. Keep load runs scheduled or manual; do not put them in `ci.yml`, whose shared runners give noisy figures.
- Never loosen a threshold to get a pass. A changed objective needs the owner's yes and a note.

### Approval Stops

Any non-local load, stress or soak run; production; billable resources created for testing; disabling rate limits or a firewall rule; deleting data.

## Owned Files & Environment Contract

- **Owned:** `perf/**`, `scripts/perf-report.mjs`, `scripts/verify.d/80-perf-report.sh`, `docs/performance/report.md`.
- **`.env.example` block:** `PERF_BASE_URL=`, `PERF_AUTH_TOKEN=`, `PERF_TARGET_RPS=`, `PERF_APPROVED_HOSTS=`, `K6_PROMETHEUS_RW_SERVER_URL=`.

## Verification & Smoke Tests

```bash
k6 inspect -e PERF_BASE_URL=http://localhost:3001 perf/scenarios/load.js
k6 run -e PERF_BASE_URL=http://localhost:3001 perf/scenarios/smoke.js
k6 run -e PERF_BASE_URL=https://example.com perf/scenarios/smoke.js 2>&1 | grep 'refusing'   # guard works
node scripts/perf-report.mjs && node scripts/perf-report.mjs --check
curl -fsS http://localhost:3001/health/ready     # still healthy after the run
```

Without a local k6: run the pinned image from the project folder with `-u "$(id -u)" -v "$PWD:/w" -w /w`, and `--add-host host.docker.internal:host-gateway` to reach the host. The folder must be shared with the Docker VM.

## Common Failure Modes & Rollback

- **All 429:** the rate limiter was tested. Use a test identity with its own limit; do not disable the limiter on a shared system.
- **All fast, all 304 or cached:** the data pool is too small.
- **Report refused:** rerun the scenario; do not edit `*.summary.json`.
- **Abort:** Ctrl+C or stop the k6 container, then check `/health/ready`, queues and connection counts return to normal.
- **Rollback:** delete only data carrying the test marker, after showing the query and count and getting a yes. Revert only the owned paths.
