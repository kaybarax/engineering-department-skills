import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCatalog } from '../src/products.mjs';

const index = process.env.SEARCH_INDEX_URL;
test('search needs the index server', { skip: !index && 'no SEARCH_INDEX_URL' }, async () => {
  assert.equal((await fetch(index)).status, 200);
});
test('a new product is active', () => {
  const c = createCatalog();
  c.add({ name: 'Red Crate', cents: 1 });
  assert.equal(c.active().length, 1);
});
