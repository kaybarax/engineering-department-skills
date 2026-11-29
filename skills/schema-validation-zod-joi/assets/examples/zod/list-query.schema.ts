import { z } from 'zod';

// Query values are strings. z.coerce.number() would turn "", null and ["5"] into numbers.
const integer = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number)
    .pipe(z.int().min(min).max(max));

export const listQuerySchema = z.strictObject({
  limit: integer(1, 100).default(20),
  after: z.string().max(200).optional(),
});
