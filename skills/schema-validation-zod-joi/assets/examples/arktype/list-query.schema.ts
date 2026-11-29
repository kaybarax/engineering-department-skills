import { type } from 'arktype';

// Query values are strings. The keyword string.numeric.parse would accept "-5" and "1.5" as well.
const limit = type(/^\d{1,9}$/).pipe(Number, type('1 <= number <= 100'));

export const listQuerySchema = type({
  '+': 'reject',
  limit: limit.default('20'),
  'after?': 'string <= 200',
});
