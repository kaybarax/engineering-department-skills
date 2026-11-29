import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { ThemeProvider } from '../theme/theme';
import { Button } from './button';

const meta = {
  component: Button,
  args: { label: 'Save' },
  decorators: [(Story, { globals }) => <ThemeProvider name={globals.theme === 'dark' ? 'dark' : 'light'}><Story /></ThemeProvider>],
} satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Outline: Story = { args: { variant: 'outline' } };
export const Loading: Story = { args: { loading: true } };
export const Disabled: Story = { args: { disabled: true } };
