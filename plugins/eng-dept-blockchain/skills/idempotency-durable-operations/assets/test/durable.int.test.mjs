// Needs TEST_DATABASE_URL: a throwaway PostgreSQL database with 001_durable.sql applied. Creates and drops t_effects.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { PermanentError, RetryableError, fingerprint, parseKey, purgeExpired, recoverStuck, runAtomic, runDurable } from '../src/idempotency.mjs';
import { StaleFence, acceptFence, consume, createRelay, enqueue } from '../src/outbox.mjs';
import { assertDurable, inTx, noProbe } from '../src/tx.mjs';

const url = process.env.TEST_DATABASE_URL;
if (!['local', 'test'].includes(process.env.APP_ENV) || !['localhost', '127.0.0.1'].includes(new URL(url ?? 'x:').hostname)) {
  throw new Error('refused: needs APP_ENV=local|test and a TEST_DATABASE_URL on localhost');
}
const pool = new pg.Pool({ connectionString: url, max: 25 });
const dir = mkdtempSync(join(tmpdir(), 'durable-'));

// Fake provider in this process. It survives the child, like a real one.
const effects = []; // { ref, id }
const byKey = new Map();
let strike = null; // 'before' | 'after' | 'late': kill the caller around the effect
const server = http.createServer(async (rq, rs) => {
  const [, mode] = rq.url.split('/');
  const reply = (status, body) => { rs.writeHead(status, { 'content-type': 'application/json' }); rs.end(JSON.stringify(body)); };
  if (rq.method === 'GET') {
    const hit = mode === 'lookup' && effects.find((e) => e.ref === new URL(rq.url, 'http://x').searchParams.get('ref'));
    return hit ? reply(200, hit) : reply(404, {});
  }
  let raw = ''; for await (const c of rq) raw += c;
  const { ref } = JSON.parse(raw);
  const key = rq.headers['idempotency-key'];
  const effect = () => {
    if (mode === 'key' && byKey.has(key)) return byKey.get(key);
    const e = { ref, id: randomUUID() };
    effects.push(e); byKey.set(key, e);
    return e;
  };
  const kill = () => process.kill(Number(rq.headers['x-pid']), 'SIGKILL');
  const s = strike; strike = null;
  if (s === 'before') return kill();
  if (s === 'late') { kill(); setTimeout(effect, 700); return undefined; }
  const e = effect();
  if (s === 'after') return kill();
  return reply(200, e);
});

const child = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [new URL('./child.mjs', import.meta.url).pathname, JSON.stringify(args)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code, signal) => resolve({ code, signal, err, out: code === 0 ? JSON.parse(out) : null }));
});
const key = () => randomUUID();
const count = async (ref, kind) => Number((await pool.query('SELECT count(*) FROM t_effects WHERE ref = $1 AND kind = $2', [ref, kind])).rows[0].count);
const outboxCount = async (ref) => Number((await pool.query('SELECT count(*) FROM durable.outbox WHERE stream = $1', [ref])).rows[0].count);
const charges = (ref) => effects.filter((e) => e.ref === ref).length;
const base = () => ({ provider: `http://127.0.0.1:${server.address().port}`, id: key() });
const atomicReq = (k, over = {}) => ({ caller: 'a', operation: 'op', key: k, fingerprint: fingerprint({ k }), ...over });

/** Runs once untouched and returns every crash point it passed. New points are covered automatically. */
async function points(args, min) {
  const trace = join(dir, randomUUID());
  const run = await child({ ...args, trace });
  assert.equal(run.code, 0, run.err);
  const names = [...new Set(readFileSync(trace, 'utf8').trim().split('\n'))];
  assert.ok(names.length >= min, `only ${names.length} crash points recorded: ${names}`);
  return names;
}
/** Restarts until the operation is settled, as a supervisor and a retrying client would. */
async function restart(args) {
  for (let i = 0; i < 60; i += 1) {
    const run = await child(args);
    assert.equal(run.code, 0, run.err);
    if (!['in_progress', 'retry_later'].includes(run.out?.kind)) return run.out;
    await sleep(100);
  }
  throw new Error('never settled');
}
async function killed(args) {
  const run = await child(args);
  assert.equal(run.signal, 'SIGKILL', `expected SIGKILL, got code ${run.code}: ${run.err}`);
}

before(async () => {
  await pool.query('DROP TABLE IF EXISTS t_effects; CREATE TABLE t_effects (ref text NOT NULL, kind text NOT NULL)'); // no unique key: duplicates must be visible
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
});
after(async () => { await pool.query('DROP TABLE t_effects'); await pool.end(); server.closeAllConnections(); server.close(); });

test('settings: the database under test really persists', () => assertDurable(pool));

test('crash atomic: SIGKILL at every step leaves exactly one effect', async (t) => {
  for (const crashAt of await points({ ...base(), scenario: 'atomic' }, 4)) {
    await t.test(crashAt, async () => {
      const args = { ...base(), scenario: 'atomic' };
      await killed({ ...args, crashAt });
      const out = await restart(args);
      assert.equal(out.status, 201);
      assert.deepEqual([await count(args.id, 'order'), await outboxCount(args.id)], [1, 1]);
    });
  }
});

for (const mode of ['key', 'lookup', 'none']) {
  test(`crash durable (${mode}): SIGKILL at every step`, async (t) => {
    const names = [...await points({ ...base(), scenario: 'durable', mode }, 12), 'provider:before', 'provider:after', 'provider:late'];
    for (const crashAt of names) {
      if (mode === 'key' && crashAt === 'provider:late') continue; // same path as provider:before
      await t.test(crashAt, async () => {
        const args = { ...base(), scenario: 'durable', mode };
        if (crashAt.startsWith('provider:')) strike = crashAt.split(':')[1];
        await killed({ ...args, crashAt });
        const out = await restart(args);
        if (crashAt === 'provider:late') await sleep(900);
        const unknown = crashAt.startsWith('provider:') || ['charge:intent:after-commit', 'charge:called', 'charge:before-commit'].includes(crashAt);
        if (mode === 'none' && unknown) { // nobody can know, so it must stop and must not repeat
          assert.equal(out.kind, 'attention');
          assert.ok(charges(args.id) <= 1);
          assert.equal((await restart(args)).kind, 'attention');
          return;
        }
        assert.equal(out.status, 201, JSON.stringify(out));
        assert.deepEqual([await count(args.id, 'order'), charges(args.id), await count(args.id, 'paid'), await outboxCount(args.id)], [1, 1, 1, 1]);
        const again = await restart(args);
        assert.equal(again.kind, 'replayed');
        assert.deepEqual(again.body, out.body);
        assert.equal(out.body.chargeId, effects.find((e) => e.ref === args.id).id);
      });
    }
  });
}

test('crash inbox: SIGKILL at every step, message redelivered', async (t) => {
  for (const crashAt of await points({ ...base(), scenario: 'consume', eventId: randomUUID() }, 4)) {
    await t.test(crashAt, async () => {
      const args = { ...base(), scenario: 'consume', eventId: randomUUID() };
      await killed({ ...args, crashAt });
      await restart(args);
      await restart(args);
      assert.equal(await count(args.id, 'consumed'), 1);
    });
  }
});

test('crash relay: SIGKILL at every step, every event delivered once by a new relay', async (t) => {
  const fill = async (ref) => { for (let i = 0; i < 2; i += 1) await inTx(pool, 'fill', noProbe, (tx) => enqueue(tx, { stream: `${ref}-${i}`, topic: 'x', payload: { ref: `${ref}-${i}` } })); };
  const clear = () => pool.query('UPDATE durable.outbox SET published_at = now() WHERE published_at IS NULL');
  await clear();
  const first = base(); await fill(first.id);
  for (const crashAt of await points({ ...first, scenario: 'relay' }, 8)) {
    await t.test(crashAt, async () => {
      await clear();
      const args = { ...base(), scenario: 'relay' };
      await fill(args.id);
      await killed({ ...args, crashAt });
      let out;
      do { out = await restart(args); await sleep(100); } while (!out.leader);
      for (const i of [0, 1]) assert.equal(await count(`${args.id}-${i}`, 'delivered'), 1);
      assert.equal((await pool.query('SELECT 1 FROM durable.outbox WHERE published_at IS NULL')).rowCount, 0);
    });
  }
});

test('crash file: readers see the whole old or the whole new file', async (t) => {
  const run = (over) => { const file = join(mkdtempSync(join(dir, 'f-')), 'a.json'); writeFileSync(file, 'old'); return { ...base(), scenario: 'file', file, ...over }; };
  for (const crashAt of await points(run(), 3)) {
    await t.test(crashAt, async () => {
      const args = run({ crashAt });
      await killed(args);
      const now = readFileSync(args.file, 'utf8');
      assert.equal(now === 'old' || now === 'N'.repeat(1_000_000), true, `partial file of ${now.length} bytes`);
      assert.equal(now === 'old', crashAt !== 'file:renamed');
      await restart({ ...args, crashAt: undefined });
      assert.equal(readFileSync(args.file, 'utf8').length, 1_000_000);
    });
  }
  const clean = run(); await restart(clean);
  assert.deepEqual(readdirSync(join(clean.file, '..')), ['a.json']);
  assert.ok(existsSync(clean.file));
});

test('concurrency atomic: 60 identical requests, one effect, one answer', async () => {
  const k = key();
  const all = await Promise.all(Array.from({ length: 60 }, () => runAtomic(pool, atomicReq(k), async (tx) => {
    await sleep(50); await tx.query('INSERT INTO t_effects VALUES ($1, $2)', [k, 'order']);
    return { status: 201, body: { n: randomUUID() } };
  })));
  assert.equal(await count(k, 'order'), 1);
  assert.equal(new Set(all.map((r) => JSON.stringify(r.body))).size, 1);
  assert.equal(all.filter((r) => r.kind === 'completed').length, 1);
});

test('concurrency durable: 60 identical requests plus 4 processes, one charge', async () => {
  const args = { ...base(), scenario: 'durable', mode: 'none', leaseMs: 5000 };
  const req = { caller: 'tenant:user', operation: 'pay.none', key: args.id, fingerprint: fingerprint({ ref: args.id }), input: { ref: args.id } };
  let calls = 0;
  const steps = [
    { name: 'order', local: async () => ({}) },
    { name: 'charge', timeoutMs: 4000, call: async () => { calls += 1; await sleep(300); return { chargeId: 'x' }; } },
    { name: 'record', local: async () => ({}) }];
  const run = () => runDurable(pool, req, steps, { leaseMs: 5000, respond: (s) => ({ status: 201, body: { ref: s.ref, chargeId: s.chargeId } }) });
  const [local, kids] = await Promise.all([Promise.all(Array.from({ length: 60 }, run)), Promise.all(Array.from({ length: 4 }, () => child(args)))]);
  for (const kid of kids) assert.equal(kid.code, 0, kid.err);
  assert.equal(calls + charges(args.id), 1);
  const kinds = [...local, ...kids.map((c) => c.out)].map((r) => r.kind);
  assert.equal(kinds.filter((x) => x === 'completed').length, 1);
  assert.ok(kinds.every((x) => ['completed', 'in_progress', 'replayed'].includes(x)), String(kinds));
  assert.equal((await run()).kind, 'replayed');
});

test('concurrency inbox: 30 parallel deliveries, one effect', async () => {
  const id = key(); const eventId = randomUUID();
  const all = await Promise.all(Array.from({ length: 30 }, () => consume(pool, { consumer: 'c', eventId }, (tx) => tx.query('INSERT INTO t_effects VALUES ($1, $2)', [id, 'consumed']))));
  assert.equal(await count(id, 'consumed'), 1);
  assert.equal(all.filter((r) => !r.duplicate).length, 1);
});

test('http: header parsing', () => {
  const k = randomUUID();
  assert.equal(parseKey(`"${k}"`), k);
  assert.equal(parseKey(k), k);
  for (const bad of [undefined, '', 'short', `${k}, ${k}`, `"${k}`, 'x'.repeat(256), `${k}\u0000aaaaaa`, [k]]) assert.equal(parseKey(bad), null, String(bad));
});

test('http: fingerprint ignores member order and nothing else', () => {
  assert.equal(fingerprint({ a: 1, b: { c: [1, 2], d: null } }), fingerprint({ b: { d: null, c: [1, 2] }, a: 1 }));
  for (const other of [{ a: 2 }, { a: '1' }, { a: [1] }, { b: 1 }, {}, { a: 1, b: undefined, c: 0 }]) assert.notEqual(fingerprint({ a: 1 }), fingerprint(other));
  assert.notEqual(fingerprint([1, 2]), fingerprint([2, 1]));
});

test('http: fingerprint refuses what it cannot represent instead of hashing it to nothing', () => {
  const loop = {}; loop.a = loop; const ring = []; ring.push(ring);
  const bad = [new Map([[1, 2]]), new Set([1]), new Date(0), new URL('http://a/'), new URLSearchParams('a=1'), new Headers(), Buffer.from('a'), new Error('x'), /x/, new String('x'),
    new (class A { x = 1; })(), Object.create({ inherited: 1 }), { [Symbol('s')]: 1 }, NaN, Infinity, 1n, () => {}, Symbol('s'), undefined, loop, ring, new Array(1)];
  for (const v of bad) {
    if (v !== undefined) assert.throws(() => fingerprint({ body: v }), TypeError, typeof v);
    assert.throws(() => fingerprint([v]), TypeError, typeof v);
    assert.throws(() => fingerprint(v), TypeError, typeof v);
  }
  assert.notEqual(fingerprint({ a: undefined }), fingerprint({ a: null }));
  assert.equal(fingerprint({ a: undefined }), fingerprint({}), 'an absent member, as in JSON');
  const shared = { x: 1 }; assert.equal(fingerprint([shared, shared]), fingerprint([{ x: 1 }, { x: 1 }]), 'the same object twice is not a cycle');
  assert.equal(fingerprint(Object.assign(Object.create(null), { a: 1 })), fingerprint({ a: 1 }));
  assert.notEqual(fingerprint(JSON.parse('{"__proto__":{"a":1}}')), fingerprint({}));
});

for (const [name, response] of [['204 without body', { status: 204 }], ['null body', { status: 200, body: null }], ['empty string body', { status: 200, body: '' }]]) {
  test(`http: an answer (${name}) is stored and replayed unchanged`, async () => {
    const k = key(); let runs = 0;
    const atomic = () => runAtomic(pool, atomicReq(k), async () => { runs += 1; return response; });
    const d = key(); let calls = 0;
    const durable = () => pay(d, async () => { calls += 1; return {}; }, {}, { respond: () => response });
    for (const go of [atomic, durable]) {
      const [a, b] = [await go(), await go()];
      assert.deepEqual([a.kind, b.kind], ['completed', 'replayed']);
      for (const r of [a, b]) assert.deepEqual([r.status, r.body], [response.status, response.body]);
    }
    assert.deepEqual([runs, calls], [1, 1]);
  });
}

test('http: an answer that cannot be stored is an error, and nothing is kept', async () => {
  for (const response of [undefined, {}, { status: '200' }, { status: 200, body: () => {} }, { status: 200, body: 1n }]) {
    const k = key();
    await assert.rejects(runAtomic(pool, atomicReq(k), async (tx) => { await tx.query('INSERT INTO t_effects VALUES ($1, $2)', [k, 'order']); return response; }), TypeError);
    assert.equal(await count(k, 'order'), 0);
  }
});

test('errors: a refusal without a response, or without a body, is stored as a refusal', async () => {
  for (const [response, status] of [[undefined, 422], [{ body: 'no status' }, 422], [{ status: 410 }, 410]]) {
    const k = key(); let calls = 0;
    const call = async () => { calls += 1; throw new PermanentError('declined', response); };
    const a = await pay(k, call); const b = await pay(k, call);
    assert.deepEqual([a.kind, a.status, b.kind, b.status, calls], ['refused', status, 'replayed', status, 1]);
    assert.deepEqual(a.body, b.body);
    const r = await runAtomic(pool, atomicReq(key()), async () => { throw new PermanentError('declined', response); });
    assert.deepEqual([r.kind, r.status], ['rejected', status]);
  }
});

test('state: a step sees the same values on the first run as after a crash', async () => {
  const k = key(); const seen = [];
  const run = (fail) => runDurable(pool, { caller: 'a', operation: 's', key: k, fingerprint: 'f', input: { at: new Date(0) } }, [
    { name: 'one', local: async () => ({ when: new Date(0), gone: undefined }) },
    { name: 'two', local: async (tx, s) => { seen.push(s); if (fail) throw new Error('crash'); } }],
  { leaseMs: 200, backoffMs: () => 0, respond: () => ({ status: 204 }) });
  assert.equal((await run(true)).status, 503);
  assert.equal((await run(false)).status, 204);
  assert.deepEqual(seen[0], seen[1]);
});

test('state and events: content that JSON would drop is refused before anything is stored', async () => {
  for (const bad of [new Map([[1, 2]]), { a: new Set([1]) }, { q: new URLSearchParams('a=1') }, { n: NaN }, { f() {} }]) {
    const k = key();
    await assert.rejects(runDurable(pool, { caller: 'a', operation: 's', key: k, fingerprint: 'f', input: bad }, [], { respond: () => ({ status: 204 }) }), TypeError);
    await assert.rejects(inTx(pool, 'x', noProbe, (tx) => enqueue(tx, { stream: k, topic: 'x', payload: bad })), TypeError);
    assert.equal(await outboxCount(k), 0);
    assert.equal((await pool.query('SELECT 1 FROM durable.idempotency_keys WHERE key = $1', [k])).rowCount, 0);
  }
});

test('http: same key, different request is refused and changes nothing', async () => {
  const k = key(); let runs = 0;
  const go = (over) => runAtomic(pool, atomicReq(k, over), async () => { runs += 1; return { status: 200, body: {} }; });
  assert.equal((await go()).kind, 'completed');
  const other = await go({ fingerprint: fingerprint({ other: 1 }) });
  assert.deepEqual([other.status, other.body.error.code, runs], [422, 'IDEMPOTENCY_KEY_REUSED', 1]);
});

test('http: scope is caller and operation', async () => {
  const k = key(); const body = async (n) => ({ status: 200, body: n });
  assert.equal((await runAtomic(pool, atomicReq(k), () => body('a-secret'))).body, 'a-secret');
  assert.equal((await runAtomic(pool, atomicReq(k, { caller: 'b' }), () => body('b'))).body, 'b');
  assert.equal((await runAtomic(pool, atomicReq(k, { operation: 'op2' }), () => body('c'))).body, 'c');
  await assert.rejects(runAtomic(pool, atomicReq(k, { caller: undefined }), () => body('d')), TypeError);
});

test('http: a request that waits too long gets 409, not a second run', async () => {
  const k = key(); let runs = 0;
  const go = () => runAtomic(pool, atomicReq(k), async () => { runs += 1; await sleep(600); return { status: 200, body: {} }; }, { waitMs: 100 });
  const [a, b] = await Promise.all([go(), go()]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal(runs, 1);
});

test('errors: atomic failure stores nothing', async () => {
  const k = key(); let runs = 0;
  const go = () => runAtomic(pool, atomicReq(k), async (tx) => {
    runs += 1; await tx.query('INSERT INTO t_effects VALUES ($1, $2)', [k, 'order']);
    if (runs === 1) throw new Error('boom');
    return { status: 201, body: {} };
  });
  await assert.rejects(go(), /boom/);
  assert.equal(await count(k, 'order'), 0);
  assert.equal((await go()).status, 201);
  assert.equal(await count(k, 'order'), 1);
});

test('errors: a swallowed SQL error is not reported as success', async () => {
  const k = key();
  await assert.rejects(inTx(pool, 'x', noProbe, async (tx) => {
    await tx.query('INSERT INTO t_effects VALUES ($1, $2)', [k, 'order']);
    await tx.query('SELECT 1/0').catch(() => {});
  }), /rolled the transaction back/);
});

const pay = (k, call, over = {}, opts = {}) => runDurable(pool, { caller: 'a', operation: 'pay', key: k, fingerprint: 'f', input: { ref: k } },
  [{ name: 'charge', timeoutMs: 100, call, ...over }], { leaseMs: 200, backoffMs: () => 0, respond: (s) => ({ status: 201, body: { id: s.id } }), ...opts });

test('errors: permanent refusal is stored, retryable is not', async () => {
  const k = key(); let calls = 0;
  const refuse = async () => { calls += 1; throw new PermanentError('declined', { status: 402, body: { error: { code: 'DECLINED', message: 'x' } } }); };
  assert.equal((await pay(k, refuse)).status, 402);
  const again = await pay(k, refuse);
  assert.deepEqual([again.kind, again.status, calls], ['replayed', 402, 1]);
  const k2 = key(); let n = 0;
  const flaky = async () => { n += 1; if (n === 1) throw new RetryableError('429'); return { id: 'ok' }; };
  assert.equal((await pay(k2, flaky)).status, 503);
  assert.equal((await pay(k2, flaky)).status, 201);
});

test('errors: a timeout is ambiguous and is not repeated without key or lookup', async () => {
  const k = key(); let calls = 0;
  const hang = async (s, { signal }) => { calls += 1; await sleep(5000, null, { signal }); };
  assert.equal((await pay(k, hang)).status, 503);
  assert.equal((await pay(k, hang)).kind, 'attention');
  assert.equal(calls, 1);
});

test('errors: refusal on a repeat does not hide the first outcome', async () => {
  const k = key(); let calls = 0;
  const call = async () => { calls += 1; if (calls === 1) throw new Error('reset'); throw new PermanentError('no', { status: 400, body: {} }); };
  await pay(k, call, { repeatWindowMs: 60_000 });
  assert.equal((await pay(k, call, { repeatWindowMs: 60_000 })).kind, 'attention');
});

test('errors: the provider key window is respected', async () => {
  const k = key(); let calls = 0;
  const call = async () => { calls += 1; throw new Error('reset'); };
  await pay(k, call, { repeatWindowMs: 400 });
  await sleep(450);
  assert.equal((await pay(k, call, { repeatWindowMs: 400 })).kind, 'attention');
  assert.equal(calls, 1);
});

test('errors: retry budget ends in attention', async () => {
  const k = key();
  const call = async () => { throw new RetryableError('down'); };
  const kinds = []; for (let i = 0; i < 4; i += 1) kinds.push((await pay(k, call, {}, { maxAttempts: 3 })).kind);
  assert.deepEqual(kinds, ['retry_later', 'retry_later', 'retry_later', 'attention']);
});

test('errors: changed steps stop instead of guessing', async () => {
  const k = key();
  await pay(k, async () => { throw new Error('reset'); }, { repeatWindowMs: 60_000 });
  assert.equal((await pay(k, async () => ({ id: 'x' }), { name: 'renamed', repeatWindowMs: 60_000 })).kind, 'attention');
});

test('fencing: a paused holder cannot write after it was replaced', async () => {
  const k = key(); let free; const paused = new Promise((r) => { free = r; }); let reached; const atPause = new Promise((r) => { reached = r; });
  const run = (probe) => runDurable(pool, { caller: 'a', operation: 'z', key: k, fingerprint: 'f', input: {} }, [
    { name: 'charge', timeoutMs: 100, repeatWindowMs: 60_000, call: async () => ({ id: 1 }) },
    { name: 'record', local: async (tx) => { await tx.query('INSERT INTO t_effects VALUES ($1, $2)', [k, 'paid']); } }],
  { leaseMs: 200, probe, respond: () => ({ status: 201, body: {} }) });
  const zombie = run(async (p) => { if (p === 'charge:called') { reached(); await paused; } });
  await atPause; await sleep(300);
  assert.equal((await run(noProbe)).kind, 'completed');
  free();
  assert.equal((await zombie).kind, 'in_progress');
  assert.equal(await count(k, 'paid'), 1);
});

test('fencing: a replaced holder cannot write while the new one is still working', async () => {
  const k = key(); const gate = () => { const g = {}; g.reached = new Promise((r) => { g.reach = r; }); g.open = new Promise((r) => { g.free = r; }); return g; };
  const [g1, g2] = [gate(), gate()];
  const run = (g, leaseMs) => runDurable(pool, { caller: 'a', operation: 'z2', key: k, fingerprint: 'f', input: {} }, [
    { name: 'charge', timeoutMs: 100, repeatWindowMs: 60_000, call: async () => ({ id: 1 }) },
    { name: 'record', local: async (tx) => { await tx.query('INSERT INTO t_effects VALUES ($1, $2)', [k, 'paid']); } }],
  { leaseMs, probe: async (p) => { if (p === 'charge:called') { g.reach(); await g.open; } }, respond: () => ({ status: 201, body: {} }) });
  const old = run(g1, 200); await g1.reached; await sleep(300);
  const next = run(g2, 5000); await g2.reached;
  g1.free();
  assert.equal((await old).kind, 'in_progress');
  assert.equal(await count(k, 'paid'), 0);
  g2.free();
  assert.equal((await next).kind, 'completed');
  assert.equal(await count(k, 'paid'), 1);
});

test('fencing: a replaced relay cannot mark, and the sink refuses it', async () => {
  await pool.query('UPDATE durable.outbox SET published_at = now() WHERE published_at IS NULL');
  const name = `r-${key()}`; const stream = key();
  await inTx(pool, 'x', noProbe, (tx) => enqueue(tx, { stream, topic: 'x', payload: { v: 1 } }));
  const accepted = [];
  const sink = (who) => (e, { fence }) => inTx(pool, 'sink', noProbe, async (tx) => { await acceptFence(tx, name, fence); accepted.push(who); });
  let free; const paused = new Promise((r) => { free = r; }); let reached; const atPause = new Promise((r) => { reached = r; });
  const old = createRelay(pool, { name, leaseMs: 200, publishTimeoutMs: 100, publish: async (e, c) => { reached(); await paused; return sink('old')(e, c); } });
  const oldRun = old.run().catch((e) => e);
  await atPause; await sleep(300);
  const next = createRelay(pool, { name, leaseMs: 2000, publishTimeoutMs: 100, publish: sink('new') });
  assert.deepEqual(await next.run(), { leader: true, published: 1, failed: 0 });
  free();
  assert.ok(await oldRun instanceof StaleFence);
  assert.deepEqual(accepted, ['new']);
  // Even if the sink does not check, marking is refused.
  await inTx(pool, 'x', noProbe, (tx) => enqueue(tx, { stream, topic: 'x', payload: { v: 2 } }));
  await pool.query("UPDATE durable.leases SET lease_until = now() - interval '1 s' WHERE name = $1", [name]);
  const a = createRelay(pool, { name, leaseMs: 200, publishTimeoutMs: 100, publish: async () => {
    await pool.query("UPDATE durable.leases SET fence = fence + 1, owner = 'other' WHERE name = $1", [name]); } });
  await assert.rejects(a.run(), StaleFence);
  assert.equal((await pool.query('SELECT 1 FROM durable.outbox WHERE stream = $1 AND published_at IS NULL', [stream])).rowCount, 1);
});

test('relay: only one leader, order kept in a stream, poison stops its own stream only', async () => {
  await pool.query('UPDATE durable.outbox SET published_at = now() WHERE published_at IS NULL');
  const bad = key(); const good = key(); const seen = [];
  for (const [stream, v] of [[bad, 1], [bad, 2], [good, 1], [good, 2]]) await inTx(pool, 'x', noProbe, (tx) => enqueue(tx, { stream, topic: 'x', payload: { v } }));
  const opts = { name: `r-${key()}`, leaseMs: 5000, publishTimeoutMs: 100, maxAttempts: 2, backoffMs: () => 0,
    publish: async (e) => { if (e.stream === bad) throw new Error('poison'); seen.push(e.payload.v); } };
  const a = createRelay(pool, opts); const b = createRelay(pool, opts);
  for (let i = 0; i < 4; i += 1) { await a.run(); assert.equal((await b.run()).leader, false); }
  assert.deepEqual(seen, [1, 2]);
  const { rows } = await pool.query('SELECT attempts, dead_at IS NOT NULL AS dead FROM durable.outbox WHERE stream = $1 ORDER BY id', [bad]);
  assert.deepEqual(rows, [{ attempts: 2, dead: true }, { attempts: 0, dead: false }]);
  await a.stop();
  assert.equal((await b.run()).leader, true);
});

test('recovery: an operation whose caller never returns is finished', async () => {
  const args = { ...base(), scenario: 'durable', mode: 'key' };
  strike = 'after';
  await killed(args);
  await sleep(600);
  const steps = [{ name: 'order', local: async () => ({}) }, { name: 'charge', timeoutMs: 100, repeatWindowMs: 60_000, call: async (s, { key: k }) => ({ chargeId: byKey.get(k).id }) }, { name: 'record', local: async () => ({}) }];
  const out = await recoverStuck(pool, { 'pay.key': { steps, options: { leaseMs: 400, respond: (s) => ({ status: 201, body: s.chargeId }) } } });
  assert.equal(out.find((r) => r.key === args.id)?.kind, 'completed');
  assert.equal(charges(args.id), 1);
});

test('retention: purge removes finished keys only', async () => {
  const k = key(); const k2 = key(); const now = key();
  await runAtomic(pool, atomicReq(k), async () => ({ status: 200, body: {} }), { retentionMs: 0 });
  await runAtomic(pool, atomicReq(now), async () => ({ status: 200, body: {} }));
  await pay(k2, async () => { throw new Error('reset'); }, {}, { retentionMs: 0 });
  await sleep(20); await purgeExpired(pool);
  const { rows } = await pool.query('SELECT key FROM durable.idempotency_keys WHERE key = ANY($1)', [[k, k2, now]]);
  assert.deepEqual(rows.map((r) => r.key).sort(), [k2, now].sort());
});
