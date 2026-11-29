// TEST_DATABASE_URL=... node --test src/db/client.int.test.mjs   (Node 22.18+ strips the types of client.ts)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createDatabase } from './client.ts';

const url = process.env.TEST_DATABASE_URL ?? '';

test('answers, and closes', async () => {
  const db = createDatabase({ url, poolMax: 2 });
  await db.ping();
  assert.equal((await db.pool.query('select 1 as n')).rows[0].n, 1);
  await db.close();
});
test('an unreachable database rejects in time', async () => {
  const db = createDatabase({ url: 'postgres://u@127.0.0.1:1/x', poolMax: 1 });
  await assert.rejects(db.ping(500));
  await db.close();
});
test('settings come from the caller, never from the environment', () => {
  assert.throws(() => createDatabase({ url: '', poolMax: 1 }), /url/);
  for (const poolMax of [0, NaN, 1.5]) assert.throws(() => createDatabase({ url, poolMax }), /poolMax/);
  assert.ok(!readFileSync(new URL('./client.ts', import.meta.url), 'utf8').includes('process.env'));
});
