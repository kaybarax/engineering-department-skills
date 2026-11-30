import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrate, openDb } from '../../../packages/db/index.mjs';
import { partnersApp } from '../src/app.mjs';
import { hashKey } from '../src/auth.mjs';

test('prices of a partner', async () => {
  const db = openDb();
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  db.run("INSERT INTO partners (id, name, key_hash) VALUES ('p1', 'North', ?)", hashKey('k1'));
  db.exec("INSERT INTO products VALUES ('crate', 'Crate', 500); INSERT INTO partner_prices VALUES ('p1', 'crate', 450)");
  const app = partnersApp({ db });
  assert.deepEqual((await app.handle({ path: '/products', headers: { 'X-Api-Key': 'k1' } })).body, [{ id: 'crate', name: 'Crate', cents: 450 }]);
  assert.equal((await app.handle({ path: '/products' })).status, 401);
});
