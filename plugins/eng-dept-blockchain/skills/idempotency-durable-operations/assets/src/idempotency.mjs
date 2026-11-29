import { createHash } from 'node:crypto';
import { canonical, toJson } from './json.mjs';
import { inTx, noProbe } from './tx.mjs';

/** The effect certainly did not happen (connection refused, 429). Safe to try again. */
export class RetryableError extends Error {}
const REFUSED = { status: 422, body: { error: { code: 'OPERATION_REFUSED', message: 'The operation was refused' } } };
/** The effect certainly did not and will not happen (card declined). `response` is stored and replayed; without a
 *  usable one a generic 422 is, so that a certain refusal is never recorded as an unknown outcome. */
export class PermanentError extends Error {
  constructor(message, response) { super(message); this.response = Number.isInteger(response?.status) ? response : REFUSED; }
}
export class LeaseLost extends Error {}
class Attention extends Error {}
// Anything else thrown by an external call (timeout, reset, 5xx) is ambiguous: it may have happened.

/** Accepts the IETF form ("quoted") and the bare form Stripe uses. Returns null when unusable. */
export function parseKey(header) {
  if (typeof header !== 'string') return null; // also refuses a repeated header
  const value = /^"(.*)"$/.exec(header)?.[1] ?? header;
  return /^[A-Za-z0-9_-]{16,255}$/.test(value) ? value : null;
}

/** Everything that changes the meaning of the request: method, path and query, body. JSON values only, else TypeError. */
export const fingerprint = (parts) => createHash('sha256').update(canonical(parts)).digest('hex');

const error = (kind, status, code, message, extra = {}) => ({ kind, status, body: { error: { code, message } }, ...extra });
// Stored text is never empty for a body, so '' means "no body" (204) and replays as such.
const stored = (r) => {
  if (!Number.isInteger(r?.status)) throw new TypeError('the response needs an integer status');
  return [r.status, r.body === undefined ? '' : toJson(r.body)];
};
const replay = (row) => ({ kind: 'replayed', status: row.response_status, body: row.response_body === '' ? undefined : JSON.parse(row.response_body), headers: { 'idempotent-replayed': 'true' } });
const inFlight = () => error('in_progress', 409, 'IDEMPOTENCY_IN_PROGRESS', 'The first request with this key is still running', { headers: { 'retry-after': '2' } });
const mismatch = () => error('mismatch', 422, 'IDEMPOTENCY_KEY_REUSED', 'This key was used with a different request');
const attention = () => error('attention', 409, 'OUTCOME_UNKNOWN', 'The outcome is being checked by a person. Do not retry with a new key');

function existing(row, req) {
  if (row.fingerprint !== req.fingerprint) return mismatch();
  if (row.status === 'completed') return replay(row);
  if (row.status === 'attention') return attention();
  return null;
}

function checkRequest(req) {
  for (const f of ['caller', 'operation', 'key', 'fingerprint']) {
    if (typeof req[f] !== 'string' || !req[f]) throw new TypeError(`idempotency: ${f} is required`);
  }
}

const PK = 'caller = $1 AND operation = $2 AND key = $3';
const pk = (req) => [req.caller, req.operation, req.key];

/**
 * All effects are in this database: key, effects and response commit together.
 * A crash leaves nothing. Parallel duplicates wait on the unique index, then replay.
 * fn(tx) returns { status, body }; leave body out for 204. If it throws, nothing is stored and a retry runs again.
 */
export async function runAtomic(pool, req, fn, { retentionMs = 86_400_000, waitMs = 5_000, probe = noProbe } = {}) {
  checkRequest(req);
  try {
    return await inTx(pool, 'atomic', probe, async (tx) => {
      const previous = (await tx.query(`SELECT current_setting('lock_timeout') AS v`)).rows[0].v;
      await tx.query(`SELECT set_config('lock_timeout', $1, true)`, [`${waitMs}ms`]);
      const { rowCount } = await tx.query(
        `INSERT INTO durable.idempotency_keys (caller, operation, key, fingerprint, locked_until, expires_at)
         VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + $5 * interval '1 millisecond')
         ON CONFLICT (caller, operation, key) DO NOTHING`, [...pk(req), req.fingerprint, retentionMs]);
      await tx.query(`SELECT set_config('lock_timeout', $1, true)`, [previous]);
      if (rowCount === 0) {
        const { rows: [row] } = await tx.query(`SELECT * FROM durable.idempotency_keys WHERE ${PK}`, pk(req));
        return row ? existing(row, req) ?? inFlight() : inFlight();
      }
      await probe('atomic:key-inserted');
      const response = await fn(tx);
      await probe('atomic:effects-done');
      await tx.query(`UPDATE durable.idempotency_keys SET status = 'completed', response_status = $4, response_body = $5 WHERE ${PK}`,
        [...pk(req), ...stored(response)]);
      return { kind: 'completed', ...response };
    });
  } catch (e) {
    if (e.code === '55P03') return inFlight();
    if (e instanceof PermanentError) return { kind: 'rejected', ...e.response };
    throw e;
  }
}

async function claim(pool, req, o) {
  return inTx(pool, 'claim', o.probe, async (tx) => {
    const { rows: [fresh] } = req.resume ? { rows: [] } : await tx.query(
      `INSERT INTO durable.idempotency_keys (caller, operation, key, fingerprint, state, locked_until, expires_at)
       VALUES ($1, $2, $3, $4, $5, clock_timestamp() + $6 * interval '1 millisecond', clock_timestamp() + $7 * interval '1 millisecond')
       ON CONFLICT (caller, operation, key) DO NOTHING RETURNING *`,
      [...pk(req), req.fingerprint, toJson(req.input ?? {}), o.leaseMs, o.retentionMs]);
    if (fresh) return { row: fresh };
    const { rows: [row] } = await tx.query(
      `SELECT *, locked_until > clock_timestamp() AS leased FROM durable.idempotency_keys WHERE ${PK} FOR UPDATE`, pk(req));
    if (!row) return { outcome: inFlight() };
    const outcome = existing(row, req);
    if (outcome) return { outcome };
    if (row.leased) return { outcome: inFlight() };
    if (row.attempts >= o.maxAttempts) {
      await tx.query(`UPDATE durable.idempotency_keys SET status = 'attention', attention_reason = 'attempts exhausted' WHERE ${PK}`, pk(req));
      return { outcome: attention() };
    }
    const { rows: [taken] } = await tx.query(
      `UPDATE durable.idempotency_keys SET fence = fence + 1, attempts = attempts + 1,
         locked_until = clock_timestamp() + $4 * interval '1 millisecond' WHERE ${PK} RETURNING *`, [...pk(req), o.leaseMs]);
    return { row: taken };
  });
}

/**
 * Effects outside this database. Steps, in order; names are stored, so rename or reorder only with a new operation name:
 *   { name, local: async (tx, state) => patch }                       effects in this database, committed with the progress
 *   { name, timeoutMs, call: async (state, { key, signal }) => patch, external effect
 *     repeatWindowMs?: number                                         provider deduplicates `key` for this long
 *     lookup?: async (state, { key, signal }) => patch | null,        ask the provider what happened
 *     settleMs?: number }                                             after this long "not found" is final
 * With neither repeatWindowMs nor lookup an interrupted call becomes 'attention'. It is never repeated.
 * respond(state) returns { status, body }. onPermanent(tx, state, error) runs with the stored refusal.
 */
export async function runDurable(pool, req, steps, options) {
  const o = { leaseMs: 60_000, retentionMs: 86_400_000, maxAttempts: 20, probe: noProbe,
    backoffMs: (n) => Math.min(60_000, 500 * 2 ** n) * (0.5 + Math.random() / 2), ...options };
  checkRequest(req);
  if (new Set(steps.map((s) => s.name)).size !== steps.length) throw new TypeError('step names must be unique');
  for (const s of steps) {
    if (s.call && !(s.timeoutMs > 0 && s.timeoutMs < o.leaseMs)) throw new TypeError(`${s.name}: timeoutMs must be below leaseMs`);
    if (s.lookup && !(s.settleMs >= 0)) throw new TypeError(`${s.name}: lookup needs settleMs`);
  }
  const { row, outcome } = await claim(pool, req, o);
  if (outcome) return outcome;
  await o.probe('claimed');

  // Every write proves ownership first. The row lock also keeps a successor out until commit.
  const guarded = (label, fn) => inTx(pool, label, o.probe, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE durable.idempotency_keys SET locked_until = clock_timestamp() + $3 * interval '1 millisecond'
       WHERE id = $1 AND fence = $2 AND status = 'in_progress'`, [row.id, row.fence, o.leaseMs]);
    if (rowCount === 0) throw new LeaseLost(label);
    return fn(tx);
  });
  const set = (tx, sql, values = []) => tx.query(`UPDATE durable.idempotency_keys SET ${sql} WHERE id = $1`, [row.id, ...values]);
  const age = async (column) => Number((await pool.query(
    `SELECT extract(epoch FROM clock_timestamp() - ${column}) * 1000 AS ms FROM durable.idempotency_keys WHERE id = $1`, [row.id])).rows[0].ms);

  const order = steps.map((s) => s.name);
  let state = row.state;
  const done = [...row.done];
  const finished = async (tx, name, patch) => {
    state = JSON.parse(JSON.stringify({ ...state, ...patch })); // later steps see what a restart would see
    await set(tx, 'state = $2, done = array_append(done, $3), calling = NULL, calling_since = NULL, last_call_at = NULL', [JSON.stringify(state), name]);
  };

  try {
    if (done.some((name, i) => order[i] !== name) || (row.calling && order[done.length] !== row.calling)) {
      throw new Attention('steps changed while this key was in progress');
    }
    for (const step of steps) {
      if (done.includes(step.name)) continue;
      if (step.local) {
        await guarded(step.name, async (tx) => {
          const patch = await step.local(tx, state);
          await o.probe(`${step.name}:effects-done`);
          await finished(tx, step.name, patch);
        });
      } else {
        await external(step);
      }
      done.push(step.name);
    }
    const response = o.respond(state);
    await guarded('finish', (tx) => set(tx, `status = 'completed', response_status = $2, response_body = $3`, stored(response)));
    return { kind: 'completed', ...response };
  } catch (e) {
    try {
      return await settle(e);
    } catch (e2) {
      if (e2 instanceof LeaseLost) return inFlight();
      throw e2; // the lease expires and a later attempt continues
    }
  }

  async function settle(e) {
    if (e instanceof LeaseLost) throw e;
    const externalDone = steps.some((s) => s.call && done.includes(s.name));
    if (e instanceof Attention || (e instanceof PermanentError && externalDone)) {
      const reason = e instanceof Attention ? e.message : `refused after an earlier external effect, compensation needed: ${e.message}`;
      await guarded('attention', (tx) => set(tx, `status = 'attention', attention_reason = $2`, [reason]));
      return attention();
    }
    if (e instanceof PermanentError) {
      await guarded('refused', async (tx) => {
        await o.onPermanent?.(tx, state, e);
        await set(tx, `status = 'completed', calling = NULL, response_status = $2, response_body = $3`, stored(e.response));
      });
      return { kind: 'refused', ...e.response };
    }
    const wait = Math.round(o.backoffMs(row.attempts)); // the lease doubles as backoff, so eager clients cannot burn the budget
    await guarded('release', (tx) => set(tx, `locked_until = clock_timestamp() + $2 * interval '1 millisecond'`, [wait])).catch(() => {});
    return error('retry_later', 503, 'RETRY_LATER', 'Not finished. Retry with the same key',
      { headers: { 'retry-after': String(Math.ceil(wait / 1000)) }, cause: e });
  }

  async function external(step) {
    const key = `${row.id}:${step.name}`;
    const interrupted = row.calling === step.name;
    const ctx = () => ({ key, signal: AbortSignal.timeout(step.timeoutMs) });
    if (interrupted) {
      const repeatable = step.repeatWindowMs && (await age('calling_since')) + step.timeoutMs < step.repeatWindowMs;
      if (!repeatable) {
        if (!step.lookup) throw new Attention(`${step.name}: outcome unknown and the provider offers no usable key or lookup`);
        // Wait first: a request still in the network or the provider's queue would look like "not found".
        const settled = (await age('last_call_at')) >= step.settleMs;
        const found = await step.lookup(state, ctx());
        if (found) { await guarded(`${step.name}:found`, (tx) => finished(tx, step.name, found)); return; }
        if (!settled) throw new RetryableError(`${step.name}: not found yet, too early to repeat`);
      }
    }
    // Intent is committed before the call. If it is missing after a crash the call certainly was not made.
    await guarded(`${step.name}:intent`, (tx) => set(tx, 'calling = $2, calling_since = coalesce(calling_since, clock_timestamp()), last_call_at = clock_timestamp()', [step.name]));
    let patch;
    try {
      patch = await step.call(state, ctx());
    } catch (e) {
      if (interrupted) { // says nothing about the first call
        if (e instanceof PermanentError) throw new Attention(`${step.name}: refused on repeat, first outcome unknown`);
        throw e;
      }
      if (e instanceof RetryableError) await guarded(`${step.name}:not-executed`, (tx) => set(tx, 'calling = NULL, calling_since = NULL, last_call_at = NULL'));
      throw e;
    }
    await o.probe(`${step.name}:called`);
    await guarded(step.name, (tx) => finished(tx, step.name, patch));
  }
}

/** Finishes operations whose caller never came back. flows: { [operation]: { steps, options } }. Run on a timer. */
export async function recoverStuck(pool, flows, { limit = 50 } = {}) {
  const { rows } = await pool.query(
    `SELECT caller, operation, key, fingerprint FROM durable.idempotency_keys
     WHERE status = 'in_progress' AND locked_until < clock_timestamp() AND operation = ANY($1) ORDER BY locked_until LIMIT $2`,
    [Object.keys(flows), limit]);
  const results = [];
  for (const row of rows) {
    results.push({ ...row, kind: (await runDurable(pool, { ...row, resume: true }, flows[row.operation].steps, flows[row.operation].options)).kind });
  }
  return results;
}

/** Only finished keys expire. Unfinished ones stay until they are resolved. */
export async function purgeExpired(pool, { limit = 1000 } = {}) {
  const { rowCount } = await pool.query(
    `DELETE FROM durable.idempotency_keys WHERE id IN (SELECT id FROM durable.idempotency_keys
       WHERE status = 'completed' AND expires_at < clock_timestamp() ORDER BY expires_at LIMIT $1 FOR UPDATE SKIP LOCKED)`, [limit]);
  return rowCount;
}
