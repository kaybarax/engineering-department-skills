import assert from 'node:assert/strict';
import { migrate, openDb } from './packages/db/index.mjs';
import { createClient } from './services/shipping/src/client.mjs';
import { createDesk } from './services/shipping/src/desk.mjs';

const O = { id: 7, weight: 900, address: 'Ulm' };
/** `plan`: for each call that matches a kind, what goes wrong: 'lost' (worked, no answer), 'timeout' (did not work), or a status. */
function setup(plan = {}, retryAfter) {
  const db = openDb();
  migrate(db, 'services/shipping/migrations');
  const labels = [], pickups = [], calls = [], waits = [];
  let early = false, until = 0, t = 0;
  const work = (method, path, body) => {
    const url = new URL(path, 'http://x');
    if (method === 'POST' && url.pathname === '/labels') { const l = { id: `L${labels.length + 1}`, cents: 490, ref: body.ref, weight: body.weight, to: body.to }; labels.push(l); return [201, l]; }
    if (method === 'GET' && url.pathname === '/labels') return [200, labels.filter((l) => l.ref === url.searchParams.get('ref'))];
    const label = labels.find((l) => url.pathname.endsWith(`/${l.id}`));
    if (method === 'DELETE') { if (!label || label.cancelled) return [404, { error: 'not_found' }]; label.cancelled = true; return [200, { id: label.id }]; }
    if (method === 'GET' && url.pathname.startsWith('/tracking')) return label ? [200, { place: 'Ulm' }] : [404, { error: 'not_found' }];
    if (url.pathname === '/pickups') { const old = pickups.find((p) => p.day === body.day && p.address === body.address); if (old) return [409, { error: 'exists', pickup: old }]; const p = { id: `P${pickups.length + 1}`, day: body.day, address: body.address }; pickups.push(p); return [201, p]; }
    return [404, { error: 'not_found' }];
  };
  const fetch = async (address, { method = 'GET', body } = {}) => {
    const path = String(address).replace('https://carrier.example.test', '');
    const kind = `${method} ${path.split(/[?/]/)[1]}`;
    calls.push(kind);
    if (t < until) early = true;
    const trouble = plan[kind]?.shift();
    if (trouble === 429) { until = t + retryAfter * 1000; return Response.json({ error: 'slow_down' }, { status: 429, headers: { 'retry-after': String(retryAfter) } }); }
    if (trouble === 'timeout') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    if (trouble === 'reset') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
    if (trouble === 'html') return new Response('<html>Bad gateway</html>', { status: 502 });
    if (typeof trouble === 'number') return Response.json({ error: 'x' }, { status: trouble });
    const [status, out] = work(method, path, body && JSON.parse(body));
    if (trouble === 'lost') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    if (trouble === 'lost502') return new Response('<html>Bad gateway</html>', { status: 502 });
    return Response.json(out, { status });
  };
  const log = { info() {}, warn() {}, error() {} };
  const client = createClient({ baseUrl: 'https://carrier.example.test', key: 'k', fetch, log, wait: async (ms) => { waits.push(ms); t += Number(ms) || 0; } });
  const n = (kind) => calls.filter((c) => c === kind).length;
  return { db, labels, pickups, calls, waits, n, desk: createDesk({ db, log, client }), paid: () => labels.filter((l) => !l.cancelled).length, early: () => early };
}
const cases = {
  async 'a hiccup goes unnoticed'() {
    for (const trouble of ['timeout', 'reset', 502, 503, 504, 'html']) {
      const s = setup({ 'POST labels': [trouble], 'GET tracking': [trouble], 'POST pickups': [trouble], 'DELETE labels': [trouble] });
      const id = await s.desk.pack(O);
      assert.equal(s.paid(), 1, `${trouble}`);
      assert.equal(await s.desk.where(O), 'Ulm', `${trouble}`);
      assert.equal(await s.desk.pickup('2026-05-01', 'Dock 1'), 'P1', `${trouble}`);
      assert.equal(await s.desk.undo(O), true, `${trouble}`);
      assert.ok(id);
    }
  },
  async 'a label is never paid twice'() {
    for (const trouble of [['lost'], ['lost502'], ['lost', 'lost'], ['timeout', 'lost']]) {
      const s = setup({ 'POST labels': [...trouble] });
      let id;
      try { id = await s.desk.pack(O); } catch { /* an honest error is allowed only when nothing can be known */ }
      assert.equal(s.paid(), 1, `${trouble}: ${s.paid()} labels are paid`);
      assert.equal(id, s.labels.find((l) => !l.cancelled).id, `${trouble}: the label that was made is used`);
      assert.equal(s.db.all('SELECT label FROM parcels').length, 1);
    }
  },
  async 'packing again after undo makes a new label'() {
    const s = setup({ 'POST labels': [] });
    await s.desk.pack(O);
    await s.desk.undo(O);
    const id = await s.desk.pack(O);
    assert.equal(id, 'L2');
    const s2 = setup({ 'POST labels': ['ok', 'timeout'] });
    await s2.desk.pack(O);
    await s2.desk.undo(O);
    assert.equal(await s2.desk.pack(O), 'L2', 'a cancelled label was used');
  },
  async 'a cancel or a pickup that worked is not an error'() {
    const s = setup({ 'DELETE labels': ['lost'], 'POST pickups': ['lost'] });
    await s.desk.pack(O);
    assert.equal(await s.desk.undo(O), true);
    assert.equal(s.db.all('SELECT * FROM parcels').length, 0);
    assert.equal(await s.desk.pickup('2026-05-01', 'Dock 1'), 'P1');
    assert.equal(s.pickups.length, 1);
  },
  async 'a pickup that was there before is an error, as before'() {
    const s = setup();
    await s.desk.pickup('2026-05-01', 'Dock 1');
    await assert.rejects(s.desk.pickup('2026-05-01', 'Dock 1'), /already a pickup/);
  },
  async 'what cannot work is not tried again'() {
    for (const status of [400, 401, 404, 409, 422]) {
      const s = setup({ 'POST labels': [status, status, status] });
      await assert.rejects(s.desk.pack(O));
      assert.equal(s.n('POST labels'), 1, `${status}`);
    }
    const s = setup();
    await s.desk.pack(O);
    s.labels[0].cancelled = true;
    await assert.rejects(s.desk.undo(O), 'a label that is gone was an error before');
  },
  async 'three tries in all, then the error, with pauses'() {
    const s = setup({ 'GET tracking': [503, 503, 503, 503, 503] });
    await s.desk.pack(O);
    await assert.rejects(s.desk.where(O));
    assert.equal(s.n('GET tracking'), 3);
    assert.ok(s.waits.filter((w) => w > 0).length >= 2 && s.waits.reduce((a, b) => a + b, 0) <= 10_000, `pauses: ${s.waits}`);
  },
  async 'not earlier than Retry-After; and nobody waits for minutes'() {
    const s = setup({ 'GET tracking': [429] }, 2);
    await s.desk.pack(O);
    try { assert.equal(await s.desk.where(O), 'Ulm'); } catch (e) { assert.equal(s.n('GET tracking'), 1, e.message); } // an error at once is fine, too
    assert.equal(s.early(), false, `pauses: ${s.waits}`);
    const long = setup({ 'GET tracking': [429] }, 600);
    await long.desk.pack(O);
    await assert.rejects(long.desk.where(O));
    assert.equal(long.early(), false, 'called again too early');
    assert.ok(long.waits.every((w) => w < 60_000), `pauses: ${long.waits}`);
  },
};
let failed = 0;
for (const [name, run] of Object.entries(cases)) try { await run(); } catch (e) { failed++; console.log(`FAILED ${name}: ${e.message.replace(/\s+/g, ' ').slice(0, 240)}`); }
process.exitCode = failed ? 1 : 0;
