import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

import { defineConfig, devices } from '@playwright/test';

// Target: PLAYWRIGHT_BASE_URL if set (preview, staging), otherwise a locally started app.
const external = process.env.PLAYWRIGHT_BASE_URL;
const port = Number(process.env.PORT ?? 3000);
const baseURL = external ?? `http://127.0.0.1:${port}`;
// Present when the app has sign-in (copied from this skill); then every test starts signed in.
const signIn = existsSync('e2e/auth.setup.ts');
// Local target: a throwaway user for this run only, so CI needs no secret. The server below receives both variables and
// its test identity provider must accept exactly this user. Workers inherit the values from this process.
// An external target has real accounts: set both variables to its dedicated test user.
const suppliedUser = Boolean(process.env.E2E_TEST_USER_EMAIL && process.env.E2E_TEST_USER_PASSWORD);
if (signIn && !external && !suppliedUser) {
  process.env.E2E_TEST_USER_EMAIL = `e2e-${randomUUID()}@example.test`;
  process.env.E2E_TEST_USER_PASSWORD = randomUUID();
}
const quarantineOnly = process.env.E2E_QUARANTINED === '1';

export default defineConfig({
  testDir: './e2e',
  // Quarantined tests run only on their own, never as part of the gate (see flaky-test-management).
  testMatch: quarantineOnly ? '**/*.quarantined.e2e.ts' : '**/*.e2e.ts',
  testIgnore: quarantineOnly ? [] : '**/*.quarantined.e2e.ts',
  fullyParallel: true,
  forbidOnly: true,
  // One retry only collects a trace. A test that needed it still fails the run.
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: true,
  globalTimeout: 30 * 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['junit', { outputFile: 'reports/e2e.xml' }],
  ],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    ...(signIn ? [{ name: 'setup', testMatch: '**/*.setup.ts' }] : []),
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], ...(signIn ? { storageState: 'playwright/.auth/user.json' } : {}) },
      dependencies: signIn ? ['setup'] : [],
    },
  ],
  webServer: external
    ? undefined
    : {
        command: process.env.E2E_SERVER_COMMAND ?? 'node --run start',
        url: `${baseURL}/health/ready`,
        // A server that is already running does not know this run's throwaway user.
        reuseExistingServer: !process.env.CI && (!signIn || suppliedUser),
        timeout: 120_000,
        env: { PORT: String(port), APP_ENV: 'test' },
      },
});
