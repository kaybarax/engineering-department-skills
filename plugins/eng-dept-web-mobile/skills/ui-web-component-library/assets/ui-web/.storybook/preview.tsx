import type { Preview } from '@storybook/react-vite';
import '../src/styles/index.css';

const preview: Preview = {
  tags: ['autodocs'],
  parameters: {
    // 'error' makes axe violations fail `test:stories`; 'todo' would stay silent in CI.
    a11y: { test: 'error' },
  },
  globalTypes: {
    theme: { toolbar: { title: 'Theme', icon: 'mirror', items: ['light', 'dark'], dynamicTitle: true } },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (Story, { globals }) => {
      document.documentElement.dataset.theme = globals.theme as string;
      return (
        <div className="bg-canvas p-4 text-content">
          <Story />
        </div>
      );
    },
  ],
};
export default preview;
