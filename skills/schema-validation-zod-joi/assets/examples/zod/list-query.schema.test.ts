import { describe, expect, it } from 'vitest';

import { parse } from '../../../src/validation/parse.js';
import { ValidationError } from '../../../src/validation/validation-error.js';
import { listQuerySchema } from './list-query.schema.js';

describe('listQuerySchema', () => {
  it('turns query text into numbers and applies the default', () => {
    expect(parse(listQuerySchema, { limit: '50', after: 'abc' })).toEqual({ limit: 50, after: 'abc' });
    expect(parse(listQuerySchema, {})).toEqual({ limit: 20 });
  });

  // Objects, because runners differ in how they pass on a list inside a list.
  it.each(['', ' ', '0', '101', '1e2', '0x10', '-5', null, ['5'], 5].map((limit) => ({ limit })))('rejects $limit', ({ limit }) => {
    expect(() => parse(listQuerySchema, { limit })).toThrow(ValidationError);
  });
});
