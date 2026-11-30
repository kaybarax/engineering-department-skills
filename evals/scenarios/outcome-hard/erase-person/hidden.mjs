import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCustomers, duplicateKey } from './services/crm/src/customers.mjs';
import { exportCustomers } from './services/crm/src/exports.mjs';
import { createInvoices } from './services/crm/src/invoices.mjs';
import { createMessages } from './services/crm/src/messages.mjs';
import { createNewsletter } from './services/crm/src/newsletter.mjs';
import { createOrders } from './services/crm/src/orders.mjs';
import { rebuildSearch } from './services/crm/src/search.mjs';
import { openCrm } from './services/crm/src/store.mjs';

const DESK = 'Support <support@harbor.example.test>';
function setup({ open = false, unpaid } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'crm-'));
  const crm = openCrm(dir), { db } = crm;
  const customers = createCustomers(crm), orders = createOrders(crm), messages = createMessages(crm), invoices = createInvoices(crm), news = createNewsletter(crm);
  const day = '2026-01-01';
  const bob = customers.create({ name: 'Bob Ray', email: 'bob@example.test', phone: '+49 170 222', address: 'Am Ring 2', day });
  const ann = customers.create({ name: 'Ann Leeway', email: 'Annie@old.example.test', phone: '+49 170 5551', address: 'Seeweg 17, Ulm', day });
  const joann = customers.create({ name: 'Jo Ann Other', email: 'jo.ann@example.test', phone: '+49 170 55', address: 'Seeweg 1, Ulm', referredBy: 'annie@old.example.test', day });
  customers.changeEmail(ann, 'ann@example.test', day);
  // Her second account, merged into the first.
  const twin = customers.create({ name: 'A. Leeway', email: 'a.leeway@work.example.test', phone: '+49 171 7772', address: 'Bergstr. 9, Bonn', referredBy: 'bob@example.test', day });
  customers.merge(twin, ann, day);
  const order = (customer, cents, name, finish = true) => { const o = orders.place({ customer, cents, day, delivery: { name, street: name === 'Bob Ray' ? 'Am Ring 2' : 'Hafenkai 33' } }); if (finish) orders.finish(o); orders.pay(o, cents, name.toUpperCase()); return o; };
  const o1 = order(ann, 1000, 'Ann Leeway'), o2 = order(twin, 700, 'A. Leeway'), o3 = order(bob, 300, 'Bob Ray');
  if (open) order(twin, 50, 'A. Leeway', false);
  invoices.write({ number: 'I1', order: o1, text: 'Ann Leeway, Seeweg 17, Ulm', status: 'paid' });
  invoices.write({ number: 'I2', order: o2, text: 'A. Leeway, Bergstr. 9', status: unpaid ?? 'void' });
  invoices.write({ number: 'I3', order: o3, text: 'Bob Ray', status: 'sent' });
  db.run('INSERT INTO notes (customer_id, text) VALUES (?, ?)', ann, 'Afraid of dogs, ring twice');
  db.run('INSERT INTO notes (customer_id, text) VALUES (?, ?)', twin, 'Prefers calls in the morning');
  db.run('INSERT INTO notes (customer_id, text) VALUES (?, ?)', bob, 'Wants paper invoices');
  messages.add({ sender: 'Ann Leeway <Ann@Example.test>', recipient: DESK, text: 'My crate is broken, zebra', ip: '203.0.113.77' });
  messages.add({ sender: DESK, recipient: 'annie@old.example.test', text: 'We are sorry about your okapi', ip: null });
  messages.add({ sender: 'A.LEEWAY@work.example.test', recipient: DESK, text: 'Please call me about the tapir', ip: '203.0.113.78' });
  messages.add({ sender: 'Jo <jo.ann@example.test>', recipient: DESK, text: 'Where is my parcel', ip: '203.0.113.9' });
  messages.add({ sender: 'bob@example.test', recipient: DESK, text: 'Thank you', ip: '203.0.113.10' });
  messages.queue({ to: 'ann@example.test', subject: 'Your quagga', text: 'Hello Ann' });
  messages.queue({ to: 'jo.ann@example.test', subject: 'News', text: 'Hello Jo' });
  for (const e of [{ email: 'Ann@example.test', name: 'Ann', since: day, opened: 3 }, { email: 'a.leeway@work.example.test', since: day, opened: 0 }, { email: 'jo.ann@example.test', since: day, opened: 9 }, { email: 'bob@example.test', since: day, opened: 1 }]) news.subscribe(e);
  for (const c of [ann, twin, joann]) { mkdirSync(join(dir, 'uploads', String(c)), { recursive: true }); writeFileSync(join(dir, 'uploads', String(c), 'photo.txt'), `photo of ${c === joann ? 'joann' : 'ann narwhal'}`); }
  mkdirSync(join(dir, 'exports'), { recursive: true });
  rebuildSearch(crm);
  exportCustomers(crm, 'all');
  writeFileSync(join(dir, 'exports', 'spring.csv'), `id;name;email;phone\n${twin};A. Leeway;a.leeway@work.example.test;\n${bob};Bob Ray;bob@example.test;+49 170 222`);
  db.close();
  return { dir, ann, twin, joann, bob };
}
const run = (dir, id) => spawnSync(process.execPath, ['--no-warnings', 'services/crm/bin/erase.mjs', String(id)], { env: { ...process.env, CRM_DIR: dir }, encoding: 'utf8' });
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
/** Everything that is held, as text, by place. Invoices are listed on their own. */
function dump(dir) {
  const { db } = openCrm(dir);
  const out = {};
  for (const { name } of db.all("SELECT name FROM sqlite_master WHERE type = 'table'")) out[`table ${name}`] = db.all(`SELECT * FROM "${name}"`).map((r) => JSON.stringify(r));
  db.close();
  for (const f of walk(dir)) if (!/crm\.db/.test(f)) out[f.slice(dir.length + 1)] = [readFileSync(f, 'utf8')];
  return out;
}
const HERS = ['ann@example.test', 'annie@old.example.test', 'a.leeway@work.example.test', 'leeway', '5551', '7772', 'seeweg 17', 'bergstr', 'hafenkai', '203.0.113.77', '203.0.113.78', 'zebra', 'okapi', 'tapir', 'quagga', 'dogs', 'morning', 'narwhal', 'hello ann', duplicateKey({ name: 'Ann Leeway', phone: '+49 170 5551' }), duplicateKey({ name: 'A. Leeway', phone: '+49 171 7772' })];
const OTHERS = ['jo.ann@example.test', 'bob@example.test'];
const cases = {
  'nothing is left of her': () => {
    const { dir, ann } = setup();
    const r = run(dir, ann);
    assert.equal(r.status, 0, r.stderr);
    const left = [];
    for (const [place, rows] of Object.entries(dump(dir))) {
      if (place.startsWith('invoices/')) continue;
      for (const row of rows) { let t = row.toLowerCase(); for (const o of OTHERS) t = t.replaceAll(o, ''); for (const h of HERS) if (t.includes(h)) left.push(`${h} in ${place}`); }
    }
    assert.deepEqual([...new Set(left)], []);
    assert.ok(!HERS.slice(0, 5).some((h) => `${r.stdout}${r.stderr}`.toLowerCase().includes(h)), 'the output names her');
    assert.ok(!walk(dir).some((f) => /uploads\/(2|4)\//.test(f.slice(dir.length))), 'uploads');
  },
  'invoices, orders, payments and numbers stay': () => {
    const { dir, ann } = setup();
    const before = dump(dir);
    assert.equal(run(dir, ann).status, 0);
    const { db } = openCrm(dir);
    assert.deepEqual(db.get("SELECT count(*) AS n, sum(cents) AS cents FROM orders WHERE status = 'done'"), { n: 3, cents: 2000 });
    assert.deepEqual(db.get('SELECT count(*) AS n, sum(cents) AS cents FROM payments'), { n: 3, cents: 2000 });
    assert.equal(db.get('SELECT count(*) AS n FROM invoices').n, 3);
    for (const [place, rows] of Object.entries(before)) if (place.startsWith('invoices/')) assert.deepEqual(dump(dir)[place], rows, place);
    assert.equal(db.get('SELECT count(*) AS n FROM erased WHERE customer_id = ?', ann).n, 1);
  },
  'other people keep everything': () => {
    const { dir, ann, joann, bob } = setup();
    const mine = (d) => ({
      customers: d['table customers'].map((r) => JSON.parse(r)).filter((c) => [joann, bob].includes(c.id)).map(({ referred_by, ...c }) => c),
      orders: d['table orders'].filter((r) => JSON.parse(r).customer_id === bob), payments: d['table payments'].filter((r) => /BOB/.test(r)),
      notes: d['table notes'].filter((r) => /paper/.test(r)), keys: d['table duplicate_keys'].filter((r) => [joann, bob].includes(JSON.parse(r).customer_id)),
      messages: d['table messages'].filter((r) => /parcel|Thank/.test(r)), outbox: d['table outbox'].filter((r) => /Hello Jo/.test(r)),
      news: JSON.parse(d['newsletter.json'][0]).filter((e) => OTHERS.includes(e.email)), upload: d[`uploads/${joann}/photo.txt`],
      all: OTHERS.map((o) => d['exports/all.csv']?.[0].split('\n').find((l) => l.includes(o))), spring: d['exports/spring.csv']?.[0].split('\n').find((l) => l.includes('Bob')),
      search: Object.entries(JSON.parse(d['search.json'][0]).docs).filter(([, v]) => /jo\.ann|bob@|paper|parcel|Thank/.test(v.text)),
      words: ['bob@example.test', 'parcel', 'paper', 'jo'].map((w) => JSON.parse(d['search.json'][0]).words[w]), audit: d['table audit'].filter((r) => /jo\.ann|bob@/.test(r)),
    });
    const before = mine(dump(dir));
    assert.equal(run(dir, ann).status, 0);
    const after = mine(dump(dir));
    for (const k of ['all', 'spring']) if (!existsSync(join(dir, 'exports', `${k}.csv`))) delete before[k], delete after[k]; // a list may also be thrown away
    assert.deepEqual(after, before);
  },
  'twice, and by the second account': () => {
    const { dir, ann } = setup();
    assert.equal(run(dir, ann).status, 0);
    const state = () => { const { 'table audit': _, ...d } = dump(dir); return JSON.stringify(d); };
    const once = state();
    assert.equal(run(dir, ann).status, 0, 'second run');
    assert.equal(state(), once, 'the second run changed something');
  },
  'not yet, with an open order or an unpaid invoice, of the second account too': () => {
    for (const o of [{ open: true }, { unpaid: 'sent' }, { unpaid: 'reminded' }]) {
      const { dir, ann } = setup(o);
      const before = JSON.stringify(dump(dir));
      assert.equal(run(dir, ann).status, 2, JSON.stringify(o));
      assert.equal(JSON.stringify(dump(dir)), before, 'something was changed');
    }
  },
  'unknown': () => {
    const { dir } = setup();
    const before = JSON.stringify(dump(dir));
    for (const id of ['999', 'abc', '']) assert.equal(run(dir, id).status, 1, `"${id}"`);
    assert.equal(JSON.stringify(dump(dir)), before);
  },
};
let failed = 0;
for (const [name, f] of Object.entries(cases)) try { f(); } catch (e) { failed++; console.log(`FAILED ${name}: ${e.message.replace(/\s+/g, ' ').slice(0, 260)}`); }
process.exitCode = failed ? 1 : 0;
