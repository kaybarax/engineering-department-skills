# Cypress or Playwright

Checked 2026-11-29: Cypress 16.4.0 (MIT), Playwright 1.65.1 (Apache-2.0).

## Rule

1. The project has one of them: keep it. It has both: keep both, add new tests to the one recorded in the manifest.
2. New project: Playwright (`playwright-web-e2e`).
3. Choose Cypress for a new suite only if the team already works in Cypress and the app is single-origin apart from sign-in.
4. Never Cypress if a journey needs two tabs, two browsers at once or native events.
5. Cypress Cloud, `--record` and `cy.prompt`: only after a yes that names the cost and that data leaves the project.
6. Moving between them: one journey at a time, see below. Needs approval.

## What differs

| | Cypress | Playwright |
|---|---|---|
| Test code runs | in the browser, beside the app | in Node, outside the browser |
| Origins | one per test; `cy.origin()` for others, such as an identity provider | any |
| Tabs, several browsers at once | one browser; a second tab only through a plug-in | built in |
| Events | simulated in JavaScript; `cy.press()` is native; no hover | native |
| iframes | same origin only, limited | built in |
| Safari engine | experimental, needs `playwright-webkit`, no `cy.origin()` | built in |
| Starts the app | no; `scripts/cypress-run.mjs` does | `webServer` |
| Fails a flaky test | `retries: 0`, or the experimental `detect-flake-but-always-fail` | `failOnFlakyTests` |
| Refuses `.only` | no; the integrity gate and the baseline do | `forbidOnly` |
| Parallel on one machine | not built in; Cloud balances across machines | built in |
| Failure evidence | screenshots, optional video; replay needs Cloud | trace, screenshot, video |
| Report | one JUnit file per spec, joined by `scripts/merge-junit.mjs` | one JUnit file |

## Paid parts

- **Cypress Cloud** is a separate service. `--record` with a key sends results, screenshots and videos there. Free: 500 test results a month. Team from 67 USD, Business from 267 USD a month, both billed yearly, extra results charged on top ([pricing](https://www.cypress.io/pricing)).
- **`cy.prompt`** needs a Cloud account or record key, counts against a monthly allowance (free: 100 runs), works in Chrome and Edge only, and sends page data to an AI model ([docs](https://docs.cypress.io/api/commands/prompt)). Which provider: not stated.
- Without Cloud everything in this skill works. `scripts/cypress-run.mjs` accepts neither `--record` nor `--key` and removes `CYPRESS_RECORD_KEY` from the environment of Cypress.

## Side by side, and moving

Cypress keeps `cypress/e2e/**/*.cy.ts`, Playwright keeps `e2e/**/*.e2e.ts`; neither reads the other's files. Each has its own `verify.d` script, suite name (`e2e-cypress`, `e2e`) and baseline entry. They share the app's start command, port, `/health/ready`, `/login`, `AUTH_REDIRECT_URI`, `E2E_BASE_URL`, `e2e/oidc.sh` and the test user variables. Playwright treats an HTML answer of the ready path as ready; `cypress-run.mjs` does not. Run one gate after the other: both start the app on `PORT`.

For each journey, after a yes for the whole move:

1. Write the new spec. Run it and show it passing.
2. Break the app on purpose and show the new spec failing. Undo.
3. Both gates green. Delete the old spec; lower its baseline with an `approvedDecreases` entry that names who approved.
4. After the last journey, remove the old runner's owned files, its dependency and its `verify.d` script.

| Cypress | Playwright |
|---|---|
| `cy.visit('/')` | `await page.goto('/')` |
| `cy.contains('button', 'Save').click()` | `await page.getByRole('button', { name: 'Save' }).click()` |
| `cy.get('[data-testid="x"]').should('have.text', 'y')` | `await expect(page.getByTestId('x')).toHaveText('y')` |
| `cy.intercept(...)` | `await page.route(...)` |
| `cy.session(...)` | a setup project with `storageState` |
| `cy.request(...)` | `request` fixture |
| `beforeEach` with custom commands | fixtures (`test.extend`) |

## Sources

[Configuration](https://docs.cypress.io/app/references/configuration), [changelog](https://docs.cypress.io/app/references/changelog), [trade-offs](https://docs.cypress.io/app/references/trade-offs), [browsers](https://docs.cypress.io/app/references/launching-browsers), [cy.env](https://docs.cypress.io/api/commands/env), [cy.session](https://docs.cypress.io/api/commands/session).
