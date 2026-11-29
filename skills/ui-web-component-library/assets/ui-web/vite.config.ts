import path from 'node:path';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import dts from 'unplugin-dts/vite';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;
// Storybook and Vitest reuse this file; declarations are only needed for the library build.
const isLibraryBuild = process.env.npm_lifecycle_event === 'build';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(isLibraryBuild
      ? [dts({ entryRoot: 'src', include: ['src'], exclude: ['**/*.stories.tsx', '**/*.test.tsx'] })]
      : []),
  ],
  build: {
    lib: {
      entry: path.join(root, 'src/index.ts'),
      formats: ['es'],
      fileName: () => 'index.js',
      // Without this, Vite names the file after the package.
      cssFileName: 'styles',
    },
    rolldownOptions: { external: [/^react($|\/)/, /^react-dom($|\/)/, 'class-variance-authority', 'clsx', 'tailwind-merge'] },
  },
  test: {
    passWithNoTests: false,
    projects: [
      { extends: true, test: { name: 'unit', environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] } },
      {
        extends: true,
        plugins: [storybookTest({ configDir: path.join(root, '.storybook') })],
        test: {
          name: 'storybook',
          browser: { enabled: true, headless: true, provider: playwright({}), instances: [{ browser: 'chromium' }] },
        },
      },
    ],
  },
});
