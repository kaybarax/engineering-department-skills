import { fireEvent, render, screen } from '@testing-library/react-native';
import { Profiler } from 'react';
import { StyleSheet } from 'react-native';
import { ThemeProvider } from '../theme/theme';
import { Button } from './button';

const ui = (button: React.ReactNode) => <ThemeProvider name="light">{button}</ThemeProvider>;

test('is a named button that can be pressed', async () => {
  const onPress = jest.fn();
  await render(ui(<Button label="Save" onPress={onPress} />));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('reports busy and disabled and ignores presses while loading', async () => {
  const onPress = jest.fn();
  await render(ui(<Button label="Save" loading onPress={onPress} />));
  const button = screen.getByRole('button', { name: 'Save', disabled: true, busy: true });
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
});

test('meets the larger platform touch target and can grow with text', async () => {
  await render(ui(<Button label="Save" />));
  const style = StyleSheet.flatten(screen.getByRole('button').props.style);
  expect(style.minHeight).toBeGreaterThanOrEqual(48);
  expect(style.height).toBeUndefined();
});

// A render count is meaningful in Node; a duration is not. Measure speed on a device.
test('renders once on mount', async () => {
  const onRender = jest.fn();
  await render(ui(<Profiler id="button" onRender={onRender}><Button label="Save" /></Profiler>));
  expect(onRender).toHaveBeenCalledTimes(1);
});
