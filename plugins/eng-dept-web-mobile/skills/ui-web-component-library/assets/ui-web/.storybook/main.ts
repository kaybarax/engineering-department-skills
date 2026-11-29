import type { StorybookConfig } from '@storybook/react-vite';

// Actions, controls, viewport, backgrounds and interactions are part of Storybook core since 9.
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y', '@storybook/addon-vitest'],
  core: { disableTelemetry: true },
};
export default config;
