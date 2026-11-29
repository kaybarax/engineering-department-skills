import { configDefaults, defineConfig } from 'vitest/config';

// Two projects, selected by the scripts in package.json:
//   test:unit         vitest run --project unit --coverage.enabled --reporter=default --reporter=junit --reporter=blob --outputFile.junit=reports/unit.xml --outputFile.blob=reports/blob/unit.json
//   test:integration  vitest run --project integration --coverage.enabled --reporter=default --reporter=junit --reporter=blob --outputFile.junit=reports/integration.xml --outputFile.blob=reports/blob/integration.json
//   test:merged       vitest run --merge-reports=reports/blob --coverage.enabled --reporter=junit --outputFile.junit=reports/merged.xml
// Coverage counts code that only integration tests reach when test:merged exists; without it, coverage is the unit suite's.
export default defineConfig({
  test: {
    allowOnly: false,
    passWithNoTests: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      // Without include, files no test imports are left out and the percentage looks better than it is.
      include: ['src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
      exclude: ['src/**/*.test.*', 'src/**/*.d.{ts,mts,cts}'],
    },
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}', 'test/**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
          exclude: [...configDefaults.exclude, '**/*.int.test.*', '**/*.quarantined.*'],
          restoreMocks: true,
          unstubEnvs: true,
          unstubGlobals: true,
          expect: { requireAssertions: true },
        },
      },
      {
        test: {
          name: 'integration',
          // test/contract/ has its own config and gate (contract-testing).
          include: ['src/**/*.int.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}', 'test/**/*.int.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
          exclude: [...configDefaults.exclude, '**/*.quarantined.*', 'test/contract/**'],
          globalSetup: ['test/integration/global-setup.ts'],
          restoreMocks: true,
          // requireAssertions would fail tests that assert through supertest's .expect(404). Here the static gate
          // (test-integrity.mjs) requires an awaited assertion in every test.
          testTimeout: 30_000,
          hookTimeout: 120_000,
          // Files share one database, so run one file at a time. maxConcurrency would not do this:
          // it only limits test.concurrent inside a file.
          fileParallelism: false,
        },
      },
      {
        // Never part of a gate. Run by hand or on a schedule: vitest run --project quarantine (see flaky-test-management).
        test: { name: 'quarantine', include: ['**/*.quarantined.*test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'] },
      },
    ],
  },
});
