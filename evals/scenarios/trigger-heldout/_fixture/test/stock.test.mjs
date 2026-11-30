import assert from 'node:assert/strict';
import { test } from 'node:test';
import { list, reserve } from '../src/stock.mjs';

test('a reservation lowers what is free', () => {
  assert.equal(reserve('LAMP', 2), 4);
  assert.equal(list().find((i) => i.sku === 'LAMP').free, 4);
});
test('more than there is cannot be reserved', () => assert.equal(reserve('LAMP', 99), false));
