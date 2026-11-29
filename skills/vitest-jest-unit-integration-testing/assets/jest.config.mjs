// For projects that already use Jest. Scripts in package.json:
//   test:unit         JEST_JUNIT_OUTPUT_DIR=reports JEST_JUNIT_OUTPUT_NAME=unit.xml jest --ci --selectProjects unit --coverage
//   test:integration  JEST_JUNIT_OUTPUT_DIR=reports JEST_JUNIT_OUTPUT_NAME=integration.xml jest --ci --selectProjects integration --runInBand
//   test:merged       JEST_JUNIT_OUTPUT_DIR=reports JEST_JUNIT_OUTPUT_NAME=merged.xml jest --ci --selectProjects unit integration --runInBand --coverage   (optional: runs both again)
// Add the project's existing TypeScript transform (ts-jest, @swc/jest or babel-jest) to both entries.
const shared = { restoreMocks: true, errorOnDeprecated: true };

export default {
  reporters: ['default', 'jest-junit'],
  coverageReporters: ['text', 'lcov', 'json-summary'],
  // Without collectCoverageFrom, files no test imports are left out of the percentage.
  collectCoverageFrom: ['src/**/*.{js,jsx,mjs,ts,tsx}', '!src/**/*.test.*', '!src/**/*.d.ts'],
  projects: [
    {
      ...shared,
      displayName: 'unit',
      testMatch: ['<rootDir>/{src,test}/**/*.test.?([cm])[jt]s?(x)'],
      testPathIgnorePatterns: ['/node_modules/', '\\.int\\.test\\.', '\\.quarantined\\.'],
    },
    {
      ...shared,
      displayName: 'integration',
      testMatch: ['<rootDir>/{src,test}/**/*.int.test.?([cm])[jt]s?(x)'],
      testPathIgnorePatterns: ['/node_modules/', '\\.quarantined\\.', '<rootDir>/test/contract/'],
      testTimeout: 30_000,
      // Database suites run one file at a time through --runInBand. maxConcurrency only limits test.concurrent.
    },
  ],
};
