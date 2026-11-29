import Joi from 'joi';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { fromJoi } from '../../../src/validation/joi-adapter.js';
import { compareSchemas } from './compare.js';

// What the old route did: Joi defaults, so conversion is on. Characterise that first.
const joi = Joi.object({
  name: Joi.string().trim().max(50).required(),
  nickname: Joi.string().max(50),
  age: Joi.number().integer().min(0),
  newsletter: Joi.boolean().default(false),
}).required();
const before = fromJoi(joi, { convert: true });

const inputs: Record<string, unknown> = {
  minimal: { name: 'Ada' },
  full: { name: 'Ada', nickname: 'A', age: 36, newsletter: true },
  'padded name': { name: ' Ada ' },
  'empty name': { name: '' },
  'empty nickname': { name: 'Ada', nickname: '' },
  'null nickname': { name: 'Ada', nickname: null },
  'number as string': { name: 'Ada', age: '36' },
  'padded number': { name: 'Ada', age: ' 36 ' },
  'empty number': { name: 'Ada', age: '' },
  'hexadecimal number': { name: 'Ada', age: '0x10' },
  'boolean as string': { name: 'Ada', newsletter: 'true' },
  'unknown key': { name: 'Ada', role: 'admin' },
  'no body': undefined,
};

describe('Joi to Zod', () => {
  it('shows what a plain translation changes', async () => {
    const plain = z.object({
      name: z.string().max(50),
      nickname: z.string().max(50).optional(),
      age: z.int().min(0).optional(),
      newsletter: z.boolean().default(false),
    });
    const differences = await compareSchemas(before, plain, inputs);
    expect(differences.map((d) => d.input)).toEqual([
      'padded name',
      'empty name',
      'empty nickname',
      'number as string',
      'padded number',
      'boolean as string',
      'unknown key',
    ]);
  });

  it('keeps the behaviour clients rely on', async () => {
    const number = z.union([
      z.number(),
      z
        .string()
        .trim()
        .regex(/^-?\d{1,9}$/)
        .transform(Number),
    ]);
    const same = z.strictObject({
      name: z.string().trim().min(1).max(50),
      nickname: z.string().min(1).max(50).optional(),
      age: number.pipe(z.int().min(0)).optional(),
      newsletter: z.union([z.boolean(), z.stringbool({ truthy: ['true'], falsy: ['false'] })]).default(false),
    });
    expect(await compareSchemas(before, same, inputs)).toEqual([]);
  });
});
