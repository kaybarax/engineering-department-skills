import { expect, test } from 'vitest';

import { HostileKeysPipe } from './field-errors.js';

const body = { type: 'body' } as const;

test('the limit on values can be raised or lowered, and the error names it', () => {
  const rows = Array.from({ length: 12_000 }, () => 1);
  expect(() => new HostileKeysPipe().transform(rows, body)).toThrow();
  expect(new HostileKeysPipe({ maxValues: 20_000 }).transform(rows, body)).toBe(rows);
  try {
    new HostileKeysPipe({ maxValues: 2 }).transform([1, 2, 3], body);
    expect.unreachable();
  } catch (error) {
    expect(JSON.stringify(error)).toContain('more than 2 values');
  }
});

test('an unusable limit is refused at start-up', () => {
  for (const maxValues of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => new HostileKeysPipe({ maxValues })).toThrow(RangeError);
  }
});
