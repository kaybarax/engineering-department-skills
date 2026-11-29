import { configDefaults, defineConfig } from 'vitest/config';

// Script: test:contract  rm -rf pacts && vitest run --config vitest.contract.config.ts --reporter=default --reporter=junit --outputFile.junit=reports/contract.xml
export default defineConfig({
  test: {
    include: ['test/contract/**/*.pact.int.test.ts'],
    exclude: [...configDefaults.exclude, '**/*.quarantined.*'],
    allowOnly: false,
    passWithNoTests: false,
    expect: { requireAssertions: true },
    // Files for the same consumer and provider write the same pact file.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
