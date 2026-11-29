// Processes the webhook inbox, one event at a time per call. Statements are explained in sql/queries.sql.
// The inbox row is the idempotency record (provider event ids are text, so this replaces durable.inbox here).
import { inTx, noProbe } from '../durable/src/tx.mjs'; // from idempotency-durable-operations

const CLAIM = `UPDATE billing.webhook_events e SET
    status = CASE WHEN e.attempts >= $2 THEN 'dead' ELSE e.status END,
    last_error = CASE WHEN e.attempts >= $2 THEN coalesce(e.last_error, 'worker died on every attempt') ELSE e.last_error END,
    attempts = e.attempts + 1, next_attempt_at = clock_timestamp() + $1 * interval '1 millisecond'
  FROM (SELECT provider, provider_event_id FROM billing.webhook_events WHERE status = 'pending' AND next_attempt_at <= clock_timestamp()
        ORDER BY next_attempt_at, received_at LIMIT 1 FOR UPDATE SKIP LOCKED) due
  WHERE e.provider = due.provider AND e.provider_event_id = due.provider_event_id RETURNING e.*`;
const OWN = 'provider = $1 AND provider_event_id = $2 AND attempts = $3 AND status = \'pending\'';
const own = (e) => [e.provider, e.provider_event_id, e.attempts];

/**
 * resolveCustomer(event, { signal }): provider customer id of the event's object, when the payload did not carry it
 *   (a dispute names only a charge). Read only. Return the object id when the object has no customer.
 * fetchState(event, { signal }): CURRENT state from the provider. Read only: no mutating provider call may run here.
 * apply(tx, event, state): writes subscription, entitlements, ledger and enqueue() rows through tx. Nothing else.
 */
export function createEventWorker(pool, { resolveCustomer, fetchState, apply, maxAttempts = 10, leaseMs = 60_000, fetchTimeoutMs = 8_000, lockWaitMs = 15_000,
  backoffMs = (n) => Math.min(3_600_000, 2_000 * 2 ** n) * (0.5 + Math.random() / 2), probe = noProbe }) {
  if (!(2 * fetchTimeoutMs + lockWaitMs < leaseMs)) throw new TypeError('leaseMs must exceed both fetches and the lock wait');
  const signal = () => AbortSignal.timeout(fetchTimeoutMs);

  async function handle(event) {
    let ref = event.customer_ref;
    if (!ref) { // immutable relation, so it is safe to read before the lock
      ref = await resolveCustomer(event, { signal: signal() });
      if (typeof ref !== 'string' || !ref) throw new Error('customer not resolved');
      await pool.query(`UPDATE billing.webhook_events SET customer_ref = $4 WHERE ${OWN}`, [...own(event), ref]);
    }
    await inTx(pool, 'billing-event', probe, async (tx) => {
      await tx.query("SELECT set_config('lock_timeout', $1, true)", [`${lockWaitMs}ms`]);
      // BEFORE the read: whoever holds the lock reads and writes alone, so a later writer has read later state.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2 || ':' || $3, 0))", [event.provider, String(event.livemode), ref]);
      const state = await fetchState(event, { signal: signal() });
      await probe('billing-event:fetched');
      await apply(tx, event, state);
      const { rowCount } = await tx.query(`UPDATE billing.webhook_events SET status = 'processed', processed_at = clock_timestamp(), last_error = NULL WHERE ${OWN}`, own(event));
      if (rowCount !== 1) throw new Error('lease lost');
    });
  }

  return {
    /** Returns null when nothing is due, otherwise { event, outcome: 'processed' | 'retry' | 'dead', error? }. Alert on 'dead'. */
    async processOne() {
      const { rows: [event] } = await pool.query(CLAIM, [leaseMs, maxAttempts]);
      if (!event) return null;
      if (event.status === 'dead') return { event, outcome: 'dead' };
      await probe('billing-event:claimed');
      try {
        await handle(event);
        return { event, outcome: 'processed' };
      } catch (error) {
        // Own statement, after the rollback: otherwise the failure would be rolled back with the work.
        const { rows: [row] } = await pool.query(
          `UPDATE billing.webhook_events SET last_error = left($5, 500), next_attempt_at = clock_timestamp() + $4 * interval '1 millisecond',
             status = CASE WHEN attempts >= $6 THEN 'dead' ELSE 'pending' END WHERE ${OWN} RETURNING status`,
          [...own(event), Math.round(backoffMs(event.attempts)), String(error.message), maxAttempts]);
        return { event, outcome: row?.status === 'dead' ? 'dead' : 'retry', error };
      }
    },
  };
}
