import type { StandardSchemaV1 } from '@standard-schema/spec';

import { type User, userSchema } from './zod/user.schema.js';

/** One row per library the project uses, each with its schema for the same user. Change this file, not the cases. */
export const libraries: { name: string; schema: StandardSchemaV1<unknown, User> }[] = [{ name: 'zod', schema: userSchema }];
