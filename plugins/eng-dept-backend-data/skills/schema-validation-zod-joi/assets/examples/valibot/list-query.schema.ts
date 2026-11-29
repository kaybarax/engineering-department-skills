import * as v from 'valibot';

// Query values are strings. v.transform(Number) alone would turn "" and "0x10" into numbers.
const integer = (min: number, max: number) =>
  v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number), v.minValue(min), v.maxValue(max));

export const listQuerySchema = v.strictObject({
  limit: v.optional(integer(1, 100), '20'),
  after: v.optional(v.pipe(v.string(), v.maxLength(200))),
});
