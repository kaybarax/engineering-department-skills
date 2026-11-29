import { defineConfig } from 'tsdown';

// One entry per subpath in package.json "exports". Dependencies and peerDependencies stay external by default.
export default defineConfig({
  entry: ['src/index.ts', 'src/common/index.ts', 'src/testing/index.ts'],
  format: ['esm', 'cjs'],
  platform: 'neutral',
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  clean: true,
});
