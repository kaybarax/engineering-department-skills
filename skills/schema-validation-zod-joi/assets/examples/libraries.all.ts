import type { StandardSchemaV1 } from '@standard-schema/spec';
import Joi from 'joi';

import { fromJoi } from '../../src/validation/joi-adapter.js';
import { userSchema as arktypeUser } from './arktype/user.schema.js';
import { userSchema as joiUser } from './joi/user.schema.js';
import { userSchema as joi17User } from './joi17/user.schema.js';
import { userSchema as valibotUser } from './valibot/user.schema.js';
import { type User, userSchema as zodUser } from './zod/user.schema.js';

/** Used by scripts/test-shipped.sh of the skill; a project keeps the rows it needs. */
export const libraries: { name: string; schema: StandardSchemaV1<unknown, User> }[] = [
  { name: 'zod', schema: zodUser },
  { name: `joi ${Joi.version}`, schema: joiUser },
  { name: `joi ${Joi.version} through the adapter`, schema: fromJoi<User>(joiUser) },
  { name: 'joi 17 through the adapter', schema: fromJoi<User>(joi17User) },
  { name: 'valibot', schema: valibotUser },
  { name: 'arktype', schema: arktypeUser },
];
