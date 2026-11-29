import { defineConfig } from 'tsdown';

// The build only warns about Node built-ins; `npm run typecheck` fails on them because tsconfig loads no Node types.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  platform: 'neutral',
  fixedExtension: true, // .mjs and .cjs, as the exports map says
  dts: true,
  clean: true,
});
