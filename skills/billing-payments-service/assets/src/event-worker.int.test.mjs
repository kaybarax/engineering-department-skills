// APP_ENV=test TEST_DATABASE_URL=<disposable database on this machine> node --test src/billing/event-worker.int.test.mjs
// Creates and DROPS schema billing. Needs ../durable (idempotency-durable-operations) and the migration (BILLING_SQL).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { createEventWorker } from './event-worker.mjs';

const url = new URL(process.env.TEST_DATABASE_URL);
if (process.env.APP_ENV !== 'test' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('refused: needs APP_ENV=test and a local database');
const pool = new pg.Pool({ connectionString: url.href, max: 20 });
const CUSTOMER = '00000000-0000-0000-0000-00000000000c';
before(async () => {
  await pool.query('DROP SCHEMA IF EXISTS billing CASCADE');
  await pool.query(readFileSync(process.env.BILLING_SQL ?? new URL('../sql/001_billing.sql', import.meta.url), 'utf8'));
  await pool.query(`INSERT INTO billing.customers (id, tenant_id, owner_id) VALUES ('${CUSTOMER}', 't', 'o')`);
});
beforeEach(() => pool.query('TRUNCATE billing.webhook_events, billing.entitlements'));
after(() => pool.end());

const event = (id, over = {}) => pool.query(
  `INSERT INTO billing.webhook_events (provider, provider_event_id, livemode, event_type, object_id, customer_ref, payload, received_at)
   VALUES ('p', $1, false, $2, $3, $4, '{}', now() - $5 * interval '1 second')`, [id, over.type ?? 'x', over.object ?? 'sub_1', over.customer === undefined ? 'cus_1' : over.customer, over.age ?? 0]);
const row = async (id) => (await pool.query('SELECT * FROM billing.webhook_events WHERE provider_event_id = $1', [id])).rows[0];
const limit = async () => (await pool.query('SELECT limit_value FROM billing.entitlements')).rows[0]?.limit_value;
const due = () => pool.query("UPDATE billing.webhook_events SET next_attempt_at = now() - interval '1 second' WHERE status = 'pending'");
const apply = async (tx, _, state) => { await tx.query(`INSERT INTO billing.entitlements (customer_id, feature_key, limit_value) VALUES ('${CUSTOMER}', 'seats', $1)
  ON CONFLICT (customer_id, feature_key) DO UPDATE SET limit_value = excluded.limit_value`, [state]); };
const worker = (over = {}) => createEventWorker(pool, { fetchState: async () => 1, resolveCustomer: async () => 'cus_1', apply, ...over });

// The slow worker reads seats=1, the provider changes to 5, a second event for ANOTHER object of the same customer arrives.
async function race(firstEvent, secondEvent, resolveCustomer = async () => 'cus_1') {
  let provider = 1; let read; let go;
  const hasRead = new Promise((r) => { read = r; });
  const resume = new Promise((r) => { go = r; });
  const slow = worker({ resolveCustomer, fetchState: async () => { const s = provider; read(); await resume; return s; } });
  const fast = worker({ resolveCustomer, fetchState: async () => provider });
  await event('e1', firstEvent);
  const a = slow.processOne();
  await hasRead;
  provider = 5;
  await event('e2', secondEvent);
  const b = fast.processOne();
  await Promise.race([b, sleep(700)]); // without a shared lock the fast one finishes here and the slow one overwrites it
  go();
  assert.deepEqual((await Promise.all([a, b])).map((r) => r.outcome), ['processed', 'processed']);
  assert.equal(await limit(), '5');
}
test('an older read never overwrites a newer one: same object', () => race({}, {}));
test('an older read never overwrites a newer one: invoice event and subscription event', () => race({ object: 'in_1' }, { object: 'sub_1' }));
test('an older read never overwrites a newer one: customer known only after a lookup', () =>
  race({ object: 'dp_1', customer: null }, { object: 'sub_1' }, async (e) => (e.object_id === 'dp_1' ? 'cus_1' : 'wrong')));
test('other customers are not held up', async () => {
  let go; const resume = new Promise((r) => { go = r; });
  let read; const hasRead = new Promise((r) => { read = r; });
  await event('slow');
  const a = worker({ fetchState: async () => { read(); await resume; return 1; } }).processOne();
  await hasRead;
  await event('other', { customer: 'cus_2' });
  assert.equal((await worker().processOne()).outcome, 'processed');
  go(); await a;
});
test('a poison event backs off, lets others pass, then is dead', async () => {
  await event('poison', { age: 100, customer: 'cus_9' });
  await event('good', { age: 1 });
  const w = worker({ maxAttempts: 3, fetchState: async (e) => { if (e.provider_event_id === 'poison') throw new Error('boom'); return 1; } });
  assert.equal((await w.processOne()).outcome, 'retry');
  assert.equal((await w.processOne()).event.provider_event_id, 'good');
  assert.equal(await w.processOne(), null); // backing off
  assert.equal((await row('poison')).last_error, 'boom');
  assert.ok((await row('poison')).next_attempt_at > new Date(Date.now() + 500));
  await due(); assert.equal((await w.processOne()).outcome, 'retry');
  await due(); assert.equal((await w.processOne()).outcome, 'dead');
  await due(); assert.equal(await w.processOne(), null);
  assert.equal((await row('poison')).status, 'dead');
});
test('an event that kills the worker every time also ends as dead, and does not block', async () => {
  await event('killer', { age: 100 });
  await event('good', { age: 1 });
  const dying = worker({ maxAttempts: 2, probe: async (p) => { if (p === 'billing-event:claimed') await new Promise(() => {}); } }); // never returns: the process is gone
  dying.processOne(); // lease taken, then nothing
  await sleep(300);
  assert.equal((await worker({ maxAttempts: 2 }).processOne()).event.provider_event_id, 'good');
  await due(); dying.processOne(); await sleep(300); await due();
  assert.equal((await worker({ maxAttempts: 2 }).processOne()).outcome, 'dead');
});
test('a failure in apply leaves no rows behind', async () => {
  await event('e');
  const r = await worker({ apply: async (tx, e, s) => { await apply(tx, e, s); throw new Error('later step'); } }).processOne();
  assert.equal(r.outcome, 'retry');
  assert.equal(await limit(), undefined);
});
test('a worker whose lease was taken over rolls back', async () => {
  await event('e');
  const r = await worker({ apply: async (tx, e, s) => {
    await apply(tx, e, s);
    await pool.query("UPDATE billing.webhook_events SET attempts = attempts + 1 WHERE provider_event_id = 'e'"); // another worker claimed it
  } }).processOne();
  assert.match(r.error.message, /lease lost/);
  assert.equal(await limit(), undefined);
  assert.equal((await row('e')).status, 'pending');
});
test('two workers process one event once', async () => {
  await event('e');
  let n = 0;
  const w = worker({ apply: async (...a) => { n++; await apply(...a); } });
  const out = await Promise.all(Array.from({ length: 8 }, () => w.processOne()));
  assert.equal(out.filter(Boolean).length, 1);
  assert.equal(n, 1);
});
