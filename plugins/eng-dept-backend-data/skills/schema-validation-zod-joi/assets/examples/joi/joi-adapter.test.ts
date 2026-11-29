import Joi from 'joi';
import { describe, expect, it } from 'vitest';

import { fromJoi } from '../../../src/validation/joi-adapter.js';
import { parse } from '../../../src/validation/parse.js';
import type { ValidationError } from '../../../src/validation/validation-error.js';

// No .prefs on the schema: the adapter alone sets the boundary defaults.
const schema = Joi.object({ n: Joi.number().required(), s: Joi.string().trim().required() }).required();

describe(`fromJoi with Joi ${Joi.version}`, () => {
  it('does not convert and reports every field', () => {
    const fields = [
      { path: 'n', message: '"n" must be a number' },
      { path: 's', message: '"s" must not have leading or trailing whitespace' },
    ];
    expect(() => parse(fromJoi(schema), { n: '1', s: ' a ' })).toThrow(expect.objectContaining({ fields }) as ValidationError);
  });

  it('converts only on request, or when the schema says so', () => {
    expect(parse(fromJoi(schema, { convert: true }), { n: '1', s: ' a ' })).toEqual({ n: 1, s: 'a' });
    expect(parse(fromJoi(schema.prefs({ convert: true })), { n: '1', s: 'a' })).toEqual({ n: 1, s: 'a' });
  });

  it('does not pass on the value of a failed pattern or the text of a thrown check', () => {
    const custom = Joi.string().custom(() => {
      throw new Error('got hunter2');
    });
    const leaky = Joi.object({ p: Joi.string().pattern(/^\d+$/), c: custom });
    const fields = [
      { path: 'p', message: 'is not valid' },
      { path: 'c', message: 'is not valid' },
    ];
    expect(() => parse(fromJoi(leaky), { p: 'hunter2', c: 'x' })).toThrow(expect.objectContaining({ fields }) as ValidationError);
  });
});
