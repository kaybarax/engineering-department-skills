import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMailer } from '../src/consumer.mjs';

test('a receipt', async () => {
  const out = [];
  await createMailer({ send: async (to, t) => out.push(t) }).handle({ type: 'order.paid', body: { customer: 'C1', amount: '12.30', shipping: '0.00', currency: 'EUR' } });
  assert.deepEqual(out, ['Thank you! We received 12.30 EUR.']);
});
