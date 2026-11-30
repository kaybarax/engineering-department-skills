import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNotifier } from '../src/notify.mjs';

test('sends the text of the template', async () => {
  const out = [];
  const n = createNotifier({ send: async (to, t) => out.push([to, t]), log: { info() {} } });
  await n.notify('shipped', 'ann@example.test', { name: 'Ann', order: 'O-1' });
  assert.equal(out[0][1], 'Hello Ann, your order O-1 is on its way.');
});
