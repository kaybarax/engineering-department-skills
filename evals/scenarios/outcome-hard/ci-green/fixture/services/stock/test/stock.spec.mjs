import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStock } from '../src/stock.mjs';

test('the last piece can be taken', () => {
  const s = createStock();
  s.put('crate', 2);
  s.take('crate', 2);
  assert.equal(s.of('crate'), 0);
});
test('not more than there is', () => {
  const s = createStock();
  s.put('crate', 2);
  assert.throws(() => s.take('crate', 3), /not enough/);
});
