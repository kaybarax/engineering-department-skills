import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCustomers } from '../src/customers.mjs';
import { createOrders } from '../src/orders.mjs';
import { find, rebuildSearch } from '../src/search.mjs';
import { openCrm } from '../src/store.mjs';

test('a customer can be found and orders count', () => {
  const crm = openCrm(mkdtempSync(join(tmpdir(), 'crm-')));
  const id = createCustomers(crm).create({ name: 'Ann Lee', email: 'ann@example.test', phone: '+49 1', day: '2026-01-01' });
  const orders = createOrders(crm);
  orders.finish(orders.place({ customer: id, cents: 500, day: '2026-01-02', delivery: { name: 'Ann Lee' } }));
  rebuildSearch(crm);
  assert.deepEqual(find(crm.dir, 'lee'), ['customer:1']);
  assert.deepEqual(orders.revenue(), { n: 1, cents: 500 });
});
