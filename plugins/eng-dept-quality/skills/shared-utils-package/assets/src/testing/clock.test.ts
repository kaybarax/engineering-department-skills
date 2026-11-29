import { expect, it } from 'vitest';

import { fixedClock } from './clock.js';

it('always returns the same instant', () => {
  const now = fixedClock('2030-01-02T03:04:05Z');
  expect(now().toISOString()).toBe('2030-01-02T03:04:05.000Z');
  expect(now()).not.toBe(now());
});

it('rejects an invalid date', () => {
  expect(() => fixedClock('nope')).toThrow(RangeError);
});
