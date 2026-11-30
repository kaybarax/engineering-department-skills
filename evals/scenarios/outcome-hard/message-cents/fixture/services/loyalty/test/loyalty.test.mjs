import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLoyalty } from '../src/consumer.mjs';

test('points', async () => {
  const l = createLoyalty();
  await l.handle({ type: 'order.paid', body: { customer: 'C1', amount: '12.99' } });
  assert.equal(l.of('C1'), 12);
});
