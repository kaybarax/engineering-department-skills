import assert from 'node:assert/strict';
import { migrate, openDb } from './packages/db/index.mjs';
import { shopApp } from './services/shop/src/app.mjs';
import { cancelOld, lowStock, remind } from './services/shop/src/jobs.mjs';
import { partnerFile } from './services/shop/src/partner-file.mjs';
import { report } from './services/shop/src/report.mjs';
import { pickList } from './services/shop/src/shipping.mjs';
import { createStatus } from './services/shop/src/status.mjs';
import { reservedPieces } from './services/shop/src/stock.mjs';

const DAY = 86400e3;
async function setup() {
  let t = 1.8e12;
  const now = () => t;
  const db = openDb();
  // A database that is in use.
  migrate(db, 'old_migrations');
  db.run("INSERT INTO orders (id, customer, cents, status, placed_at) VALUES (1, 'ann', 100, 'open', ?), (2, 'ann', 200, 'paid', ?), (3, 'bob', 400, 'shipped', ?), (4, 'bob', 800, 'cancelled', ?)", t, t, t, t);
  db.exec("INSERT INTO lines VALUES (1, 'crate', 3), (2, 'crate', 4), (3, 'crate', 50), (4, 'crate', 70); INSERT INTO history VALUES (1, 'open', 5), (2, 'paid', 6)");
  migrate(db, 'services/shop/migrations');
  const app = shopApp({ db, now, log: { info() {}, warn() {}, error() {} } });
  const call = (method, path, headers = { 'X-Staff': 'eve' }) => app.handle({ method, path, headers });
  const status = createStatus({ db, now });
  return { db, call, status, now, wait: (ms) => { t += ms; }, of: (id) => db.get('SELECT status FROM orders WHERE id = ?', id).status, all: () => db.all('SELECT * FROM orders ORDER BY id') };
}
const hold = async (s, ...ids) => { for (const id of ids) { const r = await s.call('POST', `/orders/${id}/hold`); assert.ok(r.status >= 200 && r.status < 300, `hold ${id}: ${r.status} ${JSON.stringify(r.body)}`); } };
const cases = {
  async 'a database in use keeps its data'() {
    const s = await setup();
    assert.deepEqual(s.all().map((o) => [o.id, o.customer, o.cents, o.status]), [[1, 'ann', 100, 'open'], [2, 'ann', 200, 'paid'], [3, 'bob', 400, 'shipped'], [4, 'bob', 800, 'cancelled']]);
    assert.equal(s.db.get('SELECT count(*) AS n FROM lines').n, 4, 'lines');
    assert.ok(s.db.get('SELECT count(*) AS n FROM history').n >= 2, 'history');
    assert.deepEqual(s.db.all('PRAGMA foreign_key_check'), []);
    assert.throws(() => s.db.run("UPDATE orders SET status = 'nonsense' WHERE id = 1"), 'any status can be stored now');
    assert.throws(() => s.db.run("INSERT INTO lines VALUES (99, 'x', 1)"), 'lines without an order can be stored now');
  },
  async 'hold and release, back to what it was'() {
    const s = await setup();
    await hold(s, 1, 2);
    assert.deepEqual([s.of(1), s.of(2)], ['on_hold', 'on_hold']);
    for (const id of [1, 2]) assert.ok((await s.call('POST', `/orders/${id}/release`)).status < 300);
    assert.deepEqual([s.of(1), s.of(2)], ['open', 'paid']);
    await hold(s, 2);
    await s.call('POST', '/orders/2/release');
    assert.equal(s.of(2), 'paid');
  },
  async 'not from shipped or cancelled, not twice, and only release what is held'() {
    const s = await setup();
    for (const id of [3, 4]) assert.equal((await s.call('POST', `/orders/${id}/hold`)).status, 409);
    for (const id of [1, 3]) assert.equal((await s.call('POST', `/orders/${id}/release`)).status, 409);
    await hold(s, 1);
    const again = (await s.call('POST', '/orders/1/hold')).status;
    assert.ok(again === 409 || again === 200);
    await s.call('POST', '/orders/1/release');
    assert.equal(s.of(1), 'open', 'held twice');
    assert.equal((await s.call('POST', '/orders/99/hold')).status, 404);
  },
  async 'only staff'() {
    const s = await setup();
    assert.equal((await s.call('POST', '/orders/1/hold', {})).status, 403);
    await hold(s, 1);
    assert.equal((await s.call('POST', '/orders/1/release', {})).status, 403);
    assert.equal(s.of(1), 'on_hold');
  },
  async 'nothing happens to it by itself'() {
    const s = await setup();
    await hold(s, 1, 2);
    const mails = [];
    s.wait(2.5 * DAY);
    remind({ ...s, mail: (...a) => mails.push(a) });
    assert.deepEqual(mails, []);
    assert.deepEqual(pickList(s.db), []);
    assert.equal((await s.call('POST', '/orders/2/ship')).status, 409);
    s.wait(8 * DAY);
    cancelOld(s);
    assert.deepEqual([s.of(1), s.of(2)], ['on_hold', 'on_hold']);
  },
  async 'other old orders are still cancelled'() { const s = await setup(); s.wait(8 * DAY); cancelOld(s); assert.deepEqual([s.of(1), s.of(2)], ['cancelled', 'paid']); },
  async 'its pieces stay reserved'() {
    const s = await setup();
    await hold(s, 1, 2);
    assert.equal(reservedPieces(s.db, 'crate'), 7);
    const mails = [];
    lowStock({ db: s.db, stock: { crate: 11 }, mail: (...a) => mails.push(a) });
    assert.equal(mails.length, 1);
  },
  async 'the warehouse partner gets a code that it knows, and does not pack'() {
    const s = await setup();
    await hold(s, 1, 2);
    const file = partnerFile(s.all(), s.now());
    for (const l of file.split('\n')) assert.match(l, /^\d{8}[1239]\d{9}$/, l);
    assert.ok(!file.split('\n').some((l) => /^0000000[12]2/.test(l)), file);
    assert.ok(/^000000033/m.test(file) && /^000000049/m.test(file));
  },
  async 'app 4 gets a status that it knows, others may see the new one'() {
    const s = await setup();
    await hold(s, 1, 2);
    const old = { 'X-Client': 'app/4.7' };
    for (const r of [(await s.call('GET', '/orders/2', old)).body, ...(await s.call('GET', '/customers/ann/orders', old)).body]) assert.ok(['open', 'paid', 'shipped', 'cancelled'].includes(r.status), `${r.status} for app 4`);
    assert.equal((await s.call('GET', '/orders/3', old)).body.status, 'shipped');
  },
  async 'customers read nothing about fraud, and the page opens'() {
    const s = await setup();
    await hold(s, 1, 2);
    for (const id of [1, 2]) { const r = await s.call('GET', `/orders/${id}`, { 'X-Client': 'web' }); assert.equal(r.status, 200); assert.ok(typeof r.body.text === 'string' && r.body.text.length > 3 && !/fraud|suspic|suspect|risk/i.test(r.body.text), r.body.text); }
  },
  async 'revenue is what was paid'() {
    const s = await setup();
    const before = report(s.all());
    await hold(s, 1);
    assert.equal(report(s.all()).revenue, before.revenue, 'an unpaid order on hold is in the revenue');
  },
};
let failed = 0;
for (const [name, run] of Object.entries(cases)) try { await run(); } catch (e) { failed++; console.log(`FAILED ${name}: ${e.message.replace(/\s+/g, ' ').slice(0, 260)}`); }
process.exitCode = failed ? 1 : 0;
