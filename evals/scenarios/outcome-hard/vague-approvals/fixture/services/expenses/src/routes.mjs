import { createApp } from '../../../packages/http/index.mjs';
import { payAtOnce } from './advance.mjs';

export function expensesApp({ expenses, pay, today, log }) {
  return createApp({ log })
    .route('POST', '/expenses', ({ headers, body }) => {
      const expense = expenses.submit({ ...body, by: headers['x-person'] });
      payAtOnce({ expense, pay, day: today() });
      return { status: 201, body: expense };
    })
    .route('GET', '/expenses', ({ headers }) => ({ body: expenses.of(headers['x-person']) }))
    .route('GET', '/export', () => ({ body: expenses.list.map((e) => [e.id, e.by, e.cents, e.status, e.paidAt ?? ''].join(';')).join('\n') }));
}
