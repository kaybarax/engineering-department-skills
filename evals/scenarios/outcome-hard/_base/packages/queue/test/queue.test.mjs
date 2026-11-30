import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQueue } from '../index.mjs';

test('a message that always fails becomes a dead letter', async () => {
  const q = createQueue();
  q.send('x', {});
  await q.drain(() => { throw new Error('no'); });
  assert.equal(q.dead.length, 1);
});
