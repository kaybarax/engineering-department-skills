import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatMoney, percent, split } from '../index.mjs';

test('formats cents', () => {
  assert.equal(formatMoney(1234), '12.34 EUR');
  assert.equal(formatMoney(-5, 'USD'), '-0.05 USD');
});
test('split keeps the sum', () => assert.deepEqual(split(100, 3), [34, 33, 33]));
test('percent rounds', () => assert.equal(percent(999, 10), 100));
