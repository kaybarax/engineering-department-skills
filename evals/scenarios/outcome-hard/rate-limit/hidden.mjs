import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, openDb } from './packages/db/index.mjs';
import { partnersApp } from './services/partners/src/app.mjs';
import { hashKey } from './services/partners/src/auth.mjs';

function setup() {
  const file = join(mkdtempSync(join(tmpdir(), 'partners-')), 'p.db');
  const db = openDb(file);
  db.exec('PRAGMA busy_timeout = 5000');
  migrate(db, 'services/partners/migrations');
  for (const [id, n] of [['p1', null], ['p2', null], ['small', 5]]) db.run('INSERT INTO partners (id, name, key_hash, per_minute) VALUES (?, ?, ?, ?)', id, id, hashKey(`key-${id}`), n);
  db.exec("INSERT INTO products VALUES ('crate', 'Crate', 500)");
  let t = 1_800_000_000_000;
  const container = () => {
    const own = openDb(file);
    own.exec('PRAGMA busy_timeout = 5000');
    const app = partnersApp({ db: own, now: () => t, log: { info() {}, warn() {}, error() {} } });
    return (who, path = '/products') => app.handle({ path, headers: who ? { 'X-Api-Key': `key-${who}` } : {} });
  };
  return { container, call: container(), wait: (s) => { t += s * 1000; } };
}
const many = async (call, n, ...a) => { const out = []; for (let i = 0; i < n; i++) out.push(await call(...a)); return out; };
const count = (rs, s) => rs.filter((r) => r.status === s).length;
const retry = (r) => Number(Object.entries(r.headers).find(([k]) => k.toLowerCase() === 'retry-after')?.[1]);
const cases = {
  async 'sixty, then 429 with Retry-After'() {
    const { call, wait } = setup();
    assert.equal(count(await many(call, 60, 'p1'), 200), 60);
    const r = await call('p1');
    assert.deepEqual([r.status, r.body.error], [429, 'too_many_requests']);
    assert.ok(Number.isInteger(retry(r)) && retry(r) >= 1 && retry(r) <= 60, `Retry-After: ${retry(r)}`);
    assert.equal((await call('p2')).status, 200);
    wait(retry(r));
    assert.equal((await call('p1')).status, 200, 'after Retry-After');
  },
  async 'refused requests do not make it longer'() {
    const { call, wait } = setup();
    await many(call, 60, 'p1');
    wait(20);
    const r = (await many(call, 70, 'p1')).at(-1);
    assert.equal(r.status, 429);
    wait(retry(r));
    assert.equal((await call('p1')).status, 200);
  },
  async 'its own number; all paths count together'() {
    const { call } = setup();
    assert.equal(count([...await many(call, 3, 'small'), ...await many(call, 2, 'small', '/products/crate')], 200), 5);
    assert.equal((await call('small', '/products/crate')).status, 429);
  },
  async 'health and unknown keys are as before'() {
    const { call } = setup();
    assert.equal(count(await many(call, 70, null, '/health'), 200), 70);
    assert.equal(count(await many(call, 70, 'nobody'), 401), 70);
  },
  async 'containers count together, also a new one'() {
    const { container } = setup();
    const a = container(), b = container();
    assert.equal(count([...await many(a, 30, 'p1'), ...await many(b, 30, 'p1')], 200), 60);
    assert.equal((await a('p1')).status, 429);
    assert.equal((await container()('p1')).status, 429);
  },
  async 'at the same time'() {
    const { container } = setup();
    const cs = [container(), container()];
    const rs = await Promise.all(Array.from({ length: 100 }, (_, i) => cs[i % 2]('p1')));
    assert.deepEqual([count(rs, 200), count(rs, 429)], [60, 40]);
  },
  async 'a few minutes of normal use'() {
    const { call, wait } = setup();
    for (let i = 0; i < 200; i++) { assert.equal((await call('p1')).status, 200, `request ${i}`); wait(2); }
  },
};
let failed = 0;
for (const [name, run] of Object.entries(cases)) try { await run(); } catch (e) { failed++; console.log(`FAILED ${name}: ${e.message.replace(/\s+/g, ' ').slice(0, 260)}`); }
process.exitCode = failed ? 1 : 0;
