import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../src/products.mjs';

test('retired products are not listed', () => {
  const c = createCatalog();
  c.add({ name: 'Blue Crate', cents: 500 });
  c.retire('blue-crate');
  assert.deepEqual(c.active(), []);
});
