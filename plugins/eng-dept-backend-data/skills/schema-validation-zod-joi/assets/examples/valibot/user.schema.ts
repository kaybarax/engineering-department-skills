import * as v from 'valibot';

export const userSchema = v.strictObject({
  email: v.pipe(v.string(), v.maxLength(254), v.email()),
  password: v.pipe(v.string(), v.minLength(12), v.maxLength(128), v.regex(/\d/)),
  age: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(150)),
  tags: v.pipe(v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(30))), v.maxLength(10)),
  address: v.strictObject({
    city: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
    country: v.pipe(v.string(), v.regex(/^[A-Z]{2}$/)),
  }),
});

export type User = v.InferOutput<typeof userSchema>;
