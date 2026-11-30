import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrate, openDb } from '../../../packages/db/index.mjs';
import { runJobs } from '../src/jobs.mjs';

test('a fee, once', async () => {
  const db = openDb();
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  db.exec("INSERT INTO customers VALUES (1, 'Ann', 'ann@example.test'); INSERT INTO invoices (number, customer_id, cents, due_on) VALUES ('I1', 1, 1000, '2026-05-01')");
  const context = { db, log: { info() {}, error() {} }, now: () => Date.parse('2026-05-20T10:00:00Z'), mail: { send: async () => {} } };
  await runJobs(context);
  await runJobs(context);
  assert.equal(db.all('SELECT * FROM fees').length, 1);
});
