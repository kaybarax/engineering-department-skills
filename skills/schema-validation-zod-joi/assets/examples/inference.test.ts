import Joi from 'joi';
import { expect, expectTypeOf, it } from 'vitest';

import { fromJoi } from '../../src/validation/joi-adapter.js';
import { parse } from '../../src/validation/parse.js';
import type { userSchema as arktypeUser } from './arktype/user.schema.js';
import type { userSchema as valibotUser } from './valibot/user.schema.js';
import type { User, userSchema as zodUser } from './zod/user.schema.js';

// Checked by tsc, not at run time.
it('infers the output type where the library can', () => {
  expectTypeOf(parse<typeof zodUser>).returns.toEqualTypeOf<User>();
  expectTypeOf(parse<typeof valibotUser>).returns.toEqualTypeOf<User>();
  expectTypeOf(parse<typeof arktypeUser>).returns.toEqualTypeOf<User>();
  // Joi: any unless declared, and the declaration is not checked against the rules.
  const inferred = Joi.object({ n: Joi.number().required() }).required();
  expectTypeOf(parse<typeof inferred>).returns.toBeAny();
  const declared = Joi.object<{ n: number }>({ n: Joi.string() }).required();
  expectTypeOf(parse<typeof declared>).returns.toEqualTypeOf<{ n: number }>();
  expect(parse(declared, { n: 'text' })).toEqual({ n: 'text' });
  expectTypeOf(fromJoi(inferred)).toEqualTypeOf<ReturnType<typeof fromJoi<unknown>>>();
  expectTypeOf(fromJoi<User>(inferred)).toEqualTypeOf<ReturnType<typeof fromJoi<User>>>();
});
