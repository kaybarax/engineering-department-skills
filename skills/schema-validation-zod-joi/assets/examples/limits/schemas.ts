import type { StandardSchemaV1 } from '@standard-schema/spec';
import { type } from 'arktype';
import Joi from 'joi';
import Joi17 from 'joi17';
import * as v from 'valibot';
import * as z from 'zod';

import { fromJoi } from '../../../src/validation/joi-adapter.js';

const open: StandardSchemaV1 = { '~standard': { version: 1, vendor: 'other', validate: (value) => ({ value }) } };
const rejects = (message: string): StandardSchemaV1 => ({
  '~standard': {
    version: 1,
    vendor: 'zod',
    validate: () => ({ issues: Array.from({ length: 200 }, (_, i) => ({ message: `${message} ${i}`, path: ['name'] })) }),
  },
});

/** A list of objects with two required keys: the costly case, because each empty object gives two issues. */
export const schemas: Record<string, () => StandardSchemaV1> = {
  any: () => open,
  rejecting: () => rejects('is not a known name'),
  zod: () => z.strictObject({ list: z.array(z.strictObject({ a: z.string(), b: z.string() })).max(10) }),
  'zod-record': () => z.record(z.string(), z.array(z.string())),
  'valibot-record': () => v.record(v.string(), v.array(v.string())),
  'arktype-record': () => type({ '[string]': 'string[]' }),
  'joi-record': () => Joi.object().pattern(Joi.string(), Joi.array().items(Joi.string())).prefs({ abortEarly: false, convert: false }),
  valibot: () => v.strictObject({ list: v.pipe(v.array(v.strictObject({ a: v.string(), b: v.string() })), v.maxLength(10)) }),
  arktype: () => type({ '+': 'reject', list: type({ '+': 'reject', a: 'string', b: 'string' }).array() }),
  joi: () => joiList(Joi),
  'joi-adapter': () => fromJoi(joiList(Joi)),
  'joi17-adapter': () => fromJoi(joiList(Joi17 as unknown as typeof Joi)),
};

function joiList(joi: typeof Joi) {
  const row = joi.object({ a: joi.string().required(), b: joi.string().required() });
  return joi.object({ list: joi.array().items(row).max(10) }).prefs({ abortEarly: false, convert: false });
}
