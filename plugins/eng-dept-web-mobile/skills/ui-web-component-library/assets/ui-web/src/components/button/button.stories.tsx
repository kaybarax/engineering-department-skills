import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Button } from './button';

const meta = { component: Button, args: { children: 'Save', onClick: fn() } } satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Save' });
    await userEvent.tab();
    await expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
export const DefaultDark: Story = { globals: { theme: 'dark' } };

const all = () => (
  <div className="flex gap-4">
    <Button>Primary</Button>
    <Button variant="outline">Outline</Button>
    <Button variant="danger">Danger</Button>
  </div>
);
export const AllVariants: Story = { render: all };
export const AllVariantsDark: Story = { render: all, globals: { theme: 'dark' } };

export const Loading: Story = {
  args: { loading: true },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'));
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};
export const Disabled: Story = { args: { disabled: true } };
