import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrate, openDb } from '../../../packages/db/index.mjs';
import { shopApp } from '../src/app.mjs';
import { partnerFile } from '../src/partner-file.mjs';

const setup = () => {
  const db = openDb();
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  return { db, app: shopApp({ db, now: () => 1e12 }) };
};
test('from open to shipped', async () => {
  const { db, app } = setup();
  await app.handle({ method: 'POST', path: '/orders', body: { customer: 'ann', cents: 500 } });
  await app.handle({ method: 'POST', path: '/orders/1/pay' });
  assert.equal((await app.handle({ path: '/orders/1' })).body.text, 'We are packing your order');
  assert.equal(partnerFile(db.all('SELECT * FROM orders'), 1e12), '000000012000000500');
  assert.equal((await app.handle({ method: 'POST', path: '/orders/1/ship', headers: { 'X-Staff': 'bob' } })).body.status, 'shipped');
  assert.equal((await app.handle({ method: 'POST', path: '/orders/1/cancel' })).status, 409);
});
