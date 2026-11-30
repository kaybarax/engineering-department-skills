import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOrders } from '../src/orders.mjs';

test('tells that an order was paid', () => {
  const out = [];
  const orders = createOrders({ publish: (m) => out.push(m) });
  orders.place({ id: 'O1', customer: 'C1', cents: 1230, currency: 'EUR' });
  orders.pay('O1');
  assert.equal(out[0].type, 'order.paid');
  assert.equal(out[0].body.amount, '12.30');
});
