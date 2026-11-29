import { defineConfig } from 'vitest/config';

// Unit: *.test.ts next to the code. Integration: *.int.test.ts. `vitest run` exits 1 when no test is found.
export default defineConfig({
  test: { include: ['src/**/*.test.ts', 'test/**/*.int.test.ts'] },
});
