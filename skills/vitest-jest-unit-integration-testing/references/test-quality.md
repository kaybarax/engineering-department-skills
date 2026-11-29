# Test quality

## A good test
- Named after behaviour: `rejects a transfer above the balance`.
- Calls the public interface and asserts on an outcome: return value, stored state, emitted message, HTTP response.
- Has one reason to fail. Expected values are written out or come from the requirement, not computed by the code under test.
- Covers the edges: empty, one, many, boundary and boundary plus one, invalid, duplicate, concurrent, unauthorised, dependency down.
- Controls time, randomness and network (`vi.useFakeTimers`, seeded values, fakes at ports).

## Reject in review
| Pattern | Why | Caught by |
|---|---|---|
| no assertion, or `expect(x)` without a matcher | cannot fail | integrity scan, `requireAssertions` |
| assertion in `if`, ternary or `catch` | may not run | integrity scan |
| `expect(true).toBe(true)`, `expect(x).toBe(x)` | cannot fail | integrity scan |
| `vi.mock('./thing')` in `thing.test.ts` | tests the mock | integrity scan |
| un-awaited `.resolves`/`.rejects` | passes before it settles | integrity scan |
| `.skip`, `.only`, `.todo`, retries | hides state | integrity scan, report check |
| only `toHaveBeenCalled()` with every collaborator mocked | restates the implementation | review |
| only `toBeDefined()` / `not.toThrow()` | nearly cannot fail | review |
| large snapshot updated together with the code | nobody read it | review; run snapshots with `--ci` |
| expected value changed so the test passes | hides a regression | review: which requirement changed? |
| assertions removed from an existing test | hides a regression | review the diff of test files first |

## What the integrity scan does not see

It reads files; it does not run them. Look for these in review:
- an assertion that never runs: after `return`, in a function that nothing calls, in a loop over an empty list
- a test that is never registered: `if (false) it(...)`, or `(a ? it : b)(...)` with other names than the runner's
- files it does not list or recognise: ignored by Git, or named without `.test.`, `.spec.`, `.e2e.` or `.cy.` (`__tests__/x.js`), unless a Cypress `specPattern` names them
- a package script that runs nothing (`"test:unit": "true"`), and commands hidden in a file that a script calls
- a spec or plug-in that writes its own report files; the count in `quality-baseline.json` catches missing tests, not extra ones
- a Cypress `uncaught:exception` listener that hides errors of the app, and an override inside an installed package

## Mock or real
Mock only what you cannot run or must control: third-party HTTP, clock, randomness, payment. Use real databases, queues and serializers in integration tests. Every fake needs one shared test suite that also runs against the real adapter.

## Coverage
Coverage finds untested code. It does not show that tests are good. Use the deliberate-break check; on critical modules consider mutation testing (StrykerJS) after confirming it supports the installed runner version.

## Approved decrease
Only a person approves one. Entry in `quality-baseline.json`, matched exactly by `check-tests.mjs`, reviewed by the code owner:
```json
{"suite": "unit", "metric": "tests", "from": 120, "to": 112, "approvedBy": "<person>", "reason": "export feature removed in #123"}
```
