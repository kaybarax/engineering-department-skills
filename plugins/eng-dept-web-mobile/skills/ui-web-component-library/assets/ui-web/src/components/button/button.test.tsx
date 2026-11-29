import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Button } from './button';

test('does not submit a form unless asked to', () => {
  render(<Button>Save</Button>);
  expect(screen.getByRole('button').getAttribute('type')).toBe('button');
});

test('ignores clicks and stays focusable while loading', () => {
  const onClick = vi.fn();
  render(<Button loading onClick={onClick}>Send</Button>);
  const button = screen.getByRole('button', { name: 'Send' });
  button.click();
  expect(onClick).not.toHaveBeenCalled();
  expect(button.hasAttribute('disabled')).toBe(false);
});
