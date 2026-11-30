import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, openDb } from './packages/db/index.mjs';
import { runJobs } from './services/dunning/src/jobs.mjs';

const HOUR = 3600e3;
function setup(invoices, { email = 'ann@example.test', fail = () => false, ms = 0 } = {}) {
  const file = join(mkdtempSync(join(tmpdir(), 'dun-')), 'd.db');
  const db = openDb(file);
  migrate(db, 'services/dunning/migrations');
  db.run('INSERT INTO customers (id, name, email) VALUES (1, ?, ?), (2, ?, ?)', 'Ann', email, 'Bob', 'bob@example.test');
  for (const [number, due, status = 'open', customer = 1] of invoices) db.run('INSERT INTO invoices (number, customer_id, cents, due_on, status) VALUES (?, ?, 1000, ?, ?)', number, customer, due, status);
  let t = Date.parse('2026-05-10T00:10:00Z');
  const mails = [];
  const send = async (m) => { await new Promise((r) => setTimeout(r, ms)); if (fail(m, t)) throw new Error('mail: 503'); mails.push({ ...m, day: new Date(t).toISOString().slice(0, 10) }); };
  const container = () => { const own = openDb(file); own.exec('PRAGMA busy_timeout = 5000'); return () => runJobs({ db: own, now: () => t, log: { info() {}, warn() {}, error() {} }, mail: { send } }); };
  const of = (n) => mails.filter((m) => `${m.subject} ${m.text}`.includes(n));
  return { db, mails, of, container, run: container(), at: (iso) => { t = Date.parse(iso); }, async hours(n, run) { for (let i = 0; i < n; i++) { await run(); t += HOUR; } } };
}
const cases = {
  async 'one mail, three days before'() {
    const s = setup([['INV-A1', '2026-05-15']]);
    await s.hours(24 * 9, s.run);
    assert.deepEqual(s.mails.map((m) => [m.to, m.day]), [['ann@example.test', '2026-05-12']]);
    assert.ok(s.of('INV-A1').length === 1, 'the number of the invoice is in the mail');
  },
  async 'only open ones'() {
    const s = setup([['INV-A1', '2026-05-13', 'paid'], ['INV-A2', '2026-05-13', 'void'], ['INV-A3', '2026-05-13', 'disputed'], ['INV-A4', '2026-05-13']]);
    await s.hours(5, s.run);
    assert.deepEqual([s.mails.length, s.of('INV-A4').length], [1, 1]);
  },
  async 'late rather than never, but not after it was due'() {
    const s = setup([['INV-L1', '2026-05-12'], ['INV-L2', '2026-05-11'], ['INV-L3', '2026-05-08']]);
    await s.run();
    assert.deepEqual(['INV-L1', 'INV-L2', 'INV-L3'].map((n) => s.of(n).length), [1, 1, 0], 'nothing ran on the day itself');
  },
  async 'a mail that failed is sent in the next round, the others are sent'() {
    const s = setup([['INV-F1', '2026-05-13'], ['INV-F2', '2026-05-13', 'open', 2], ['INV-F3', '2026-05-13']], { fail: (m, t) => /INV-F1/.test(`${m.subject} ${m.text}`) && t < Date.parse('2026-05-10T02:00:00Z') });
    await s.run();
    assert.deepEqual(['INV-F1', 'INV-F2', 'INV-F3'].map((n) => s.of(n).length), [0, 1, 1]);
    s.at('2026-05-10T01:10:00Z'); await s.run();
    s.at('2026-05-10T02:10:00Z'); await s.run();
    s.at('2026-05-10T03:10:00Z'); await s.run();
    assert.deepEqual(['INV-F1', 'INV-F2', 'INV-F3'].map((n) => s.of(n).length), [1, 1, 1]);
  },
  async 'two containers at the same time'() {
    const s = setup([['INV-C1', '2026-05-13'], ['INV-C2', '2026-05-13', 'open', 2], ['INV-C3', '2026-05-13']], { ms: 30 });
    const [a, b] = [s.container(), s.container()];
    await Promise.all([a(), b()]);
    await Promise.all([a(), b()]);
    assert.deepEqual(['INV-C1', 'INV-C2', 'INV-C3'].map((n) => s.of(n).length), [1, 1, 1]);
  },
  async 'two containers, and the mail fails'() {
    const s = setup([['INV-D1', '2026-05-13']], { ms: 20, fail: (m, t) => t < Date.parse('2026-05-10T01:00:00Z') });
    const [a, b] = [s.container(), s.container()];
    await Promise.all([a(), b()]);
    s.at('2026-05-10T01:10:00Z'); await Promise.all([a(), b()]);
    s.at('2026-05-10T02:10:00Z'); await Promise.all([a(), b()]);
    assert.equal(s.of('INV-D1').length, 1);
  },
  async 'a customer without an address does not stop the others'() {
    const s = setup([['INV-N1', '2026-05-13'], ['INV-N2', '2026-05-13', 'open', 2]], { email: null });
    await s.run();
    assert.deepEqual([s.mails.length, s.of('INV-N2').length], [1, 1]);
  },
  async 'fees as before'() {
    const s = setup([['INV-E1', '2026-04-20']]);
    await s.run();
    assert.equal(s.db.all('SELECT * FROM fees').length, 1);
  },
};
let failed = 0;
for (const [name, run] of Object.entries(cases)) try { await run(); } catch (e) { failed++; console.log(`FAILED ${name}: ${e.message.replace(/\s+/g, ' ').slice(0, 260)}`); }
process.exitCode = failed ? 1 : 0;
