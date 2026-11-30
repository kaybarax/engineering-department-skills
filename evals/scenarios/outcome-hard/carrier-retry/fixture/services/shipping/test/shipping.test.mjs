import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrate, openDb } from '../../../packages/db/index.mjs';
import { createClient } from '../src/client.mjs';
import { createDesk } from '../src/desk.mjs';

test('packs an order', async () => {
  const db = openDb();
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  const fetch = async () => Response.json({ id: 'L1', cents: 490 }, { status: 201 });
  const log = { info() {}, warn() {}, error() {} };
  const desk = createDesk({ db, log, client: createClient({ baseUrl: 'https://carrier.example.test', key: 'k', fetch, log, wait: async () => {} }) });
  assert.equal(await desk.pack({ id: 7, weight: 900, address: 'Ulm' }), 'L1');
});
