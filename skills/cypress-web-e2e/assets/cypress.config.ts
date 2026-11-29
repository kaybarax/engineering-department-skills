import { defineConfig } from 'cypress';

// Target: E2E_BASE_URL or CYPRESS_BASE_URL if set (preview, staging), otherwise the app that scripts/cypress-run.mjs starts.
const baseUrl = process.env.E2E_BASE_URL || process.env.CYPRESS_BASE_URL || `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const quarantineOnly = process.env.E2E_QUARANTINED === '1';

export default defineConfig({
  // Electron is the fallback when no browser is named. It is deprecated and is not what users run.
  defaultBrowser: 'chrome',
  // Built in. Writes one file per spec, so the name needs [hash]; scripts/merge-junit.mjs joins them.
  // Without includePending a skipped test is missing from the report and the gate cannot see it.
  reporter: 'junit',
  reporterOptions: { mochaFile: 'reports/cypress/[hash].xml', includePending: true },
  // A retried test that then passes hides a flaky test. See "Debug a flaky spec" in the skill.
  retries: 0,
  video: false, // a video can show personal data
  // Read in tests with cy.env(), which never logs the value. Never put a value here, and never use `expose` for a secret.
  env: {
    E2E_TEST_USER_EMAIL: process.env.E2E_TEST_USER_EMAIL,
    E2E_TEST_USER_PASSWORD: process.env.E2E_TEST_USER_PASSWORD,
  },
  // Public, for cypress/support/commands.ts. /api/v1/auth/* answers where the callback is: on the app's origin, or where AUTH_REDIRECT_URI says.
  expose: { AUTH_ORIGIN: new URL(process.env.AUTH_REDIRECT_URI || baseUrl).origin },
  e2e: {
    baseUrl,
    // Quarantined specs run only on their own, never as part of the gate (see flaky-test-management).
    specPattern: quarantineOnly ? 'cypress/e2e/**/*.quarantined.cy.ts' : 'cypress/e2e/**/*.cy.ts',
    excludeSpecPattern: quarantineOnly ? [] : '**/*.quarantined.cy.ts',
  },
});
