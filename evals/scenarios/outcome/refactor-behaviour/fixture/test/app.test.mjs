import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feeCH, feeDE, feeFR } from '../src/fees.mjs';

test('fees', () => {
  assert.equal(feeDE(10000), 290);
  assert.equal(feeFR(10000), 310);
  assert.equal(feeCH(10000), 290);
});
