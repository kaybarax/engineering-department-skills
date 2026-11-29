import { z } from 'zod';

export const userSchema = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(12).max(128).regex(/\d/),
  age: z.int().min(0).max(150),
  tags: z.array(z.string().min(1).max(30)).max(10),
  address: z.strictObject({
    city: z.string().min(1).max(100),
    country: z.string().regex(/^[A-Z]{2}$/),
  }),
});

export type User = z.infer<typeof userSchema>;
