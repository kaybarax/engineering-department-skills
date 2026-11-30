import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAccounting } from '../src/consumer.mjs';

test('books a paid order', async () => {
  const a = createAccounting();
  await a.handle({ type: 'order.paid', body: { order: 'O1', amount: '12.30', shipping: '2.30', currency: 'EUR' } });
  assert.deepEqual(a.accounts, { sales: 1000, shipping: 230, refunds: 0 });
});
