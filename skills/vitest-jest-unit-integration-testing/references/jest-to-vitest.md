# Moving a package from Jest to Vitest

Checked 2026-11-29 by running each row marked "run" with Jest 30.5.2, Vitest 5.1.2, Vite 8.4.0 and Node 22.22 on a 16-test project (16 before, 16 after, same names). Sources: the Vitest [Jest guide](https://vitest.dev/guide/migration/jest) and [version guide](https://vitest.dev/guide/migration). The guide names no codemod; work by hand, with the list below.

## When

1. Keep the runner recorded for the package unless someone asks for the move. Changing runner needs approval.
2. Move when the package is TypeScript or ESM, or already builds with Vite, and Node is 22.12 or newer (Vitest 5 also needs Vite 6.4 or newer).
3. Stay on Jest for Expo and React Native (`jest-expo`), for Node older than 22.12 with no upgrade planned, and for a large suite built on Jest module mocking when nothing else is wrong.
4. One package at a time. One pull request per package, no other test edits in it.

## Procedure

1. **Start green.** Run the Jest suite. Fix or report failures first; a red suite cannot be compared. Run `scripts/test-integrity.mjs` too.
2. **Record the before list** and keep it outside the repository:
   ```bash
   npx jest --ci --json --outputFile=/tmp/before.json
   ```
3. **Install** `vitest` and `@vitest/coverage-v8`. Keep Jest installed until step 8. Copy [vitest.config.ts](../assets/vitest.config.ts) and carry over: `setupFilesAfterEnv` to `setupFiles`, `testEnvironment` to `environment`, `moduleNameMapper` path aliases to `resolve.tsconfigPaths: true` (Vite 8) or `resolve.alias`. Transforms for TypeScript are not needed. `resetMocks` becomes `mockReset`, with the difference in the table. Keep `expect.requireAssertions: true`: it is what catches a forgotten `done` test. In a package without `"type": "module"` name the file `vitest.config.mts`.
4. **Imports.** Import `test`, `expect`, `vi` and the hooks from `vitest` in every test and setup file, and in files under `__mocks__`. Rename `jest.` to `vi.`. Replace the `jest` type namespace (`jest.Mock` becomes `Mock` from `vitest`) and remove `@types/jest`. `globals: true` makes the imports optional; explicit imports are the default here.
5. **Work through the table** until the suite is green with no test removed, skipped or weakened.
6. **Snapshots.** Read the diff of the `.snap` files. Only the header and the key separator may change (`suite: hint 1` becomes `suite > hint 1`). If a value changed, find out why before accepting it. Then update once with `npx vitest run -u` and run again with `CI=1`.
7. **Compare names and counts**, then prove a test can fail (flip a condition, see red, undo):
   ```bash
   npx vitest run --project unit --reporter=json --outputFile=/tmp/after.json
   node compare-names.mjs /tmp/before.json /tmp/after.json
   ```
   ```js
   // compare-names.mjs: not committed
   import { readFileSync } from 'node:fs';
   const names = (f) => JSON.parse(readFileSync(f, 'utf8')).testResults
     .flatMap((r) => r.assertionResults.map((a) => [a.status, ...a.ancestorTitles, a.title].join(' | '))).sort();
   const [before, after] = process.argv.slice(2).map(names);
   const missing = before.filter((n) => !after.includes(n));
   const added = after.filter((n) => !before.includes(n));
   console.log({ before: before.length, after: after.length, missing, added });
   process.exit(missing.length || added.length || before.length !== after.length ? 1 : 0);
   ```
   Compare like with like: the same suite in both lists, without `*.int.test.*` in one of them. A difference is explained in the pull request test by test.
8. **Remove Jest:** `jest`, its transform, `jest-junit`, `@types/jest`, `jest.config.*`, and the `test:unit` and `test:integration` scripts that call it (new ones in the header of the config asset). `git grep -n jest` then shows only intended words. Run the type check and the suite again.
9. **Coverage baseline.** The V8 provider counts differently from Jest's default instrumentation. The scratch project went from 84.61 to 77.77 % statements and from 75 to 80 % functions with the same 16 tests. `check-tests.mjs` fails on this, rightly. **Stop:** show both reports and ask for `approvedDecreases` entries (form: [test-quality.md](test-quality.md)), or keep the numbers by adding tests. The test count may not fall.

Rollback: revert the package's pull request. Nothing outside the package changes except the lock file.

## Differences

| Jest | Vitest | What happens if missed | Checked |
|---|---|---|---|
| `test('x', (done) => ...)` | return a promise: `() => new Promise((done) => ...)`, or `async` | **Passes without running the assertion** (exit 0), or an unrelated-looking error. `expect.requireAssertions: true` turns it red | run |
| named snapshots keyed with `: ` | keyed with ` > ` | locally a new snapshot is **written and the test passes**; with `CI=1` it fails as mismatched and obsolete | run |
| `jest.useFakeTimers({ legacyFakeTimers: true })` | no legacy timers | ignored at run time, only the type check fails | run |
| `jest` globals | import from `vitest`, or `globals: true` | `jest is not defined`, no tests | run |
| `jest.mock(path, () => value)`, value is also the default import | return every export, `default` included | `No "default" export is defined` | run |
| `jest.requireActual` (synchronous) | `async` factory with `await vi.importActual` | `not a function` | run |
| factory may use a top-level variable named `mock*` | `vi.hoisted(() => ...)` | `Cannot access ... before initialization` | run |
| root `__mocks__` for a package applies by itself | call `vi.mock('package')` in the file or in `setupFiles` | the **real package is used** | run |
| `jest.isolateModules` with `require` | `vi.resetModules()` and `await import(...)` | `not a function` | run |
| `jest.setTimeout(n)` | `vi.setConfig({ testTimeout: n })` | `not a function`, every file that uses the setup file fails | run |
| `mockReset()` leaves `undefined` | restores the original implementation | wrong value returned | run |
| `beforeAll(() => start())`, return value ignored | a returned function is a teardown; use braces | it runs after the suite | run |
| `afterEach` hooks run in the order written | reverse order; `sequence.hooks: 'list'` restores it | order-dependent cleanup breaks | run |
| `JEST_WORKER_ID` | `VITEST_POOL_ID`, starts at 1 | `undefined`, so per-worker databases share a name | run |
| `-t 'math adds'` | `-t 'math > adds'` | nothing matches and the exit code is 0 | run |
| `%p` in `test.each` titles | no `%p`; use `%j` or `$name` | the title changes, the names comparison shows it | run |
| `jest.replaceProperty`, `retryTimes`, `createMockFromModule`, `requireMock`, `setMock` | not on `vi`; use `vi.spyOn(obj, 'prop', 'get')` or `vi.stubEnv`, and `vi.importMock` | `not a function` | names absent: run; replacements: guide |
| Testing Library cleans up by itself | only with `globals: true`, else call `cleanup` in `afterEach` | DOM leaks between tests | guide, not run |
| mocks reach dependencies inside `node_modules` | list the package in `server.deps.inline` | the real module is used | guide, not run |

## Vitest 5 changes that also bite an existing Vitest project

All run.

| Change | Effect | Do |
|---|---|---|
| `clearMocks: true` by default | calls recorded in `setupFiles`, at module top level or in `beforeAll` are gone before the first test; implementations stay | make the call in `beforeEach` or in the test. `clearMocks: false` only as a recorded step |
| `vi.mock`, `vi.unmock`, `vi.hoisted` must be top level | a call inside a test or hook fails the whole file: `0 tests` | move it to the top, or use `vi.doMock` and `await import` |
| `junit`, `json`, `blob` write files by default | `.vitest/junit/output.xml`, `.vitest/json/output.json`, `.vitest/blob/blob.json`; nothing on stdout to redirect | set `--outputFile.junit=reports/unit.xml` (the asset does) and ignore `.vitest/` in Git |
| `resolves` and `rejects` without `await` | the test fails | add `await` |
| inline `projects` inherit the root config | root `setupFiles` run in every project | `extends: false` for a project that must not |
| `toThrow('')` matches every message | weak assertion | write the message |
