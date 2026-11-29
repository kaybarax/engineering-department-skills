import type { StorybookConfig } from '@storybook/react-native-web-vite';

// Web preview for design review and visual regression. It renders react-native-web, so it says
// nothing about VoiceOver or TalkBack: those are checked on devices.
const config: StorybookConfig = {
  framework: '@storybook/react-native-web-vite',
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  core: { disableTelemetry: true },
};
export default config;
