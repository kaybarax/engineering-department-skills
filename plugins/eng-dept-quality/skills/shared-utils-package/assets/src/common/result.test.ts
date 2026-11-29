import { describe, expect, it } from 'vitest';

import { err, ok, unwrapOr } from './result.js';

describe('Result', () => {
  it('returns the value of an ok result', () => {
    expect(unwrapOr(ok(1), 2)).toBe(1);
  });

  it('returns the fallback of an error result', () => {
    expect(unwrapOr(err('boom'), 2)).toBe(2);
  });
});
