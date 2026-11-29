// One scenario in its own process, so a test can SIGKILL it at any step.
import pg from 'pg';
import { appendFileSync } from 'node:fs';
import { runAtomic, runDurable, fingerprint } from '../src/idempotency.mjs';
import { consume, createRelay, enqueue } from '../src/outbox.mjs';
import { writeFileAtomic } from '../src/atomic-file.mjs';

const { scenario, id, provider, mode, crashAt, trace, file, eventId, leaseMs = 400, settleMs = 1500 } = JSON.parse(process.argv[2]);
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 4 });
const probe = async (name) => {
  if (trace) appendFileSync(trace, `${name}\n`);
  if (name === crashAt) { process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}); }
};
const req = { caller: 'tenant:user', operation: `pay.${mode ?? 'atomic'}`, key: id, fingerprint: fingerprint({ ref: id }), input: { ref: id } };

async function call(method, state, { key, signal }) {
  const url = `${provider}/${mode}/effects${method === 'GET' ? `?ref=${state.ref}` : ''}`;
  const res = await fetch(url, { method, signal, headers: { 'content-type': 'application/json', 'idempotency-key': key, 'x-pid': String(process.pid) },
    body: method === 'POST' ? JSON.stringify({ ref: state.ref }) : undefined });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`provider ${res.status}`);
  return { chargeId: (await res.json()).id };
}
export const steps = [
  { name: 'order', local: async (tx, s) => { await tx.query('INSERT INTO t_effects (ref, kind) VALUES ($1, $2)', [s.ref, 'order']); return {}; } },
  { name: 'charge', timeoutMs: leaseMs - 100, call: (s, c) => call('POST', s, c),
    ...(mode === 'key' ? { repeatWindowMs: 86_400_000 } : {}),
    ...(mode === 'lookup' ? { lookup: (s, c) => call('GET', s, c), settleMs } : {}) },
  { name: 'record', local: async (tx, s) => {
    await tx.query('INSERT INTO t_effects (ref, kind) VALUES ($1, $2)', [s.ref, 'paid']);
    await enqueue(tx, { stream: s.ref, topic: 'paid', payload: { ref: s.ref } });
  } },
];

const scenarios = {
  atomic: () => runAtomic(pool, req, async (tx) => {
    await tx.query('INSERT INTO t_effects (ref, kind) VALUES ($1, $2)', [id, 'order']);
    await enqueue(tx, { stream: id, topic: 'created', payload: { ref: id } });
    return { status: 201, body: { ref: id } };
  }, { probe }),
  durable: () => runDurable(pool, req, steps, { leaseMs, backoffMs: () => 50, probe, respond: (s) => ({ status: 201, body: { ref: s.ref, chargeId: s.chargeId } }) }),
  consume: () => consume(pool, { consumer: 'mailer', eventId, probe }, (tx) => tx.query('INSERT INTO t_effects (ref, kind) VALUES ($1, $2)', [id, 'consumed'])),
  relay: async () => {
    const relay = createRelay(pool, { name: `relay-${id}`, leaseMs, publishTimeoutMs: 200, probe,
      publish: (e) => consume(pool, { consumer: `sink-${id}`, eventId: e.event_id, probe }, (tx) => tx.query('INSERT INTO t_effects (ref, kind) VALUES ($1, $2)', [e.payload.ref, 'delivered'])) });
    return relay.run();
  },
  file: () => writeFileAtomic(file, 'N'.repeat(1_000_000), { probe }),
};
const out = await scenarios[scenario]();
await pool.end();
process.stdout.write(JSON.stringify(out ?? null, (k, v) => (k === 'cause' ? String(v) : v)));
