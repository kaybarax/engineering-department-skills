import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retry } from '../src/retry.mjs';

test('tries as often as asked', async () => {
  let calls = 0;
  await assert.rejects(retry(async () => { calls++; throw new Error('no'); }, { attempts: 3 }), /no/);
  assert.equal(calls, 3);
});
