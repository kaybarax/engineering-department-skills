import { type } from 'arktype';

// '+': 'reject' is per object; the default keeps unknown keys.
export const userSchema = type({
  '+': 'reject',
  email: 'string.email <= 254',
  password: type('12 <= string <= 128').and(/\d/),
  age: '0 <= number.integer <= 150',
  tags: '(1 <= string <= 30)[] <= 10',
  address: {
    '+': 'reject',
    city: '1 <= string <= 100',
    country: /^[A-Z]{2}$/,
  },
});

export type User = typeof userSchema.infer;
