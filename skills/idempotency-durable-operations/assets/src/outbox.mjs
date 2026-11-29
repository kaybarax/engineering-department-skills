import { randomUUID } from 'node:crypto';
import { toJson } from './json.mjs';
import { inTx, noProbe } from './tx.mjs';

export class StaleFence extends Error {}

/** Call with the transaction that writes the business rows. Lock the aggregate row first if order within a stream matters. */
export const enqueue = (tx, { stream, topic, payload }) =>
  tx.query('INSERT INTO durable.outbox (stream, topic, payload) VALUES ($1, $2, $3)', [stream, topic, toJson(payload)]);

/**
 * One active relay per name. publish(event, { fence, signal }) must resolve only after the broker confirmed the event.
 * Delivery is at least once and in order within a stream.
 */
export function createRelay(pool, { name, publish, leaseMs = 30_000, publishTimeoutMs = 10_000, batch = 100, maxAttempts = 10,
  backoffMs = (n) => Math.min(300_000, 1000 * 2 ** n) * (0.5 + Math.random() / 2), probe = noProbe }) {
  if (!(publishTimeoutMs < leaseMs)) throw new TypeError('publishTimeoutMs must be below leaseMs');
  const owner = randomUUID();
  let fence = null;

  async function lead() {
    const { rows: [row] } = await pool.query(
      `INSERT INTO durable.leases AS l (name, owner, fence, lease_until)
       VALUES ($1, $2, 1, clock_timestamp() + $3 * interval '1 millisecond')
       ON CONFLICT (name) DO UPDATE SET owner = excluded.owner, lease_until = clock_timestamp() + $3 * interval '1 millisecond',
         fence = l.fence + CASE WHEN l.owner = excluded.owner THEN 0 ELSE 1 END
       WHERE l.owner = excluded.owner OR l.lease_until < clock_timestamp()
       RETURNING fence`, [name, owner, leaseMs]);
    fence = row?.fence ?? null;
    return fence !== null;
  }
  const owned = async (tx) => {
    const { rowCount } = await tx.query('SELECT 1 FROM durable.leases WHERE name = $1 AND fence = $2 FOR SHARE', [name, fence]);
    if (rowCount === 0) throw new StaleFence(name);
  };

  return {
    /** One pass over the stream heads. Returns { leader, published, failed }; call again at once while published > 0. */
    async run() {
      const result = { leader: await lead(), published: 0, failed: 0 };
      if (!result.leader) return result;
      const { rows } = await pool.query(
        `SELECT o.* FROM durable.outbox o WHERE o.published_at IS NULL AND o.dead_at IS NULL AND o.next_attempt_at <= clock_timestamp()
           AND NOT EXISTS (SELECT 1 FROM durable.outbox e WHERE e.stream = o.stream AND e.id < o.id AND e.published_at IS NULL)
         ORDER BY o.id LIMIT $1`, [batch]);
      for (const event of rows) {
        const held = fence;
        if (!await lead() || fence !== held) return { ...result, leader: false }; // renew before each publish
        await probe('relay:before-publish');
        try {
          await publish(event, { fence: Number(fence), signal: AbortSignal.timeout(publishTimeoutMs) });
        } catch (e) {
          result.failed += 1;
          const attempt = event.attempts + 1;
          await inTx(pool, 'relay:failed', probe, async (tx) => {
            await owned(tx);
            await tx.query(
              `UPDATE durable.outbox SET attempts = $2::int, last_error = $3, next_attempt_at = clock_timestamp() + $4 * interval '1 millisecond',
                 dead_at = CASE WHEN $2::int >= $5 THEN clock_timestamp() END WHERE id = $1`,
              [event.id, attempt, String(e.message).slice(0, 500), Math.round(backoffMs(attempt)), maxAttempts]);
          });
          continue;
        }
        await probe('relay:published');
        await inTx(pool, 'relay:mark', probe, async (tx) => {
          await owned(tx);
          await tx.query('UPDATE durable.outbox SET published_at = clock_timestamp() WHERE id = $1', [event.id]);
        });
        result.published += 1;
      }
      return result;
    },
    /** Clean shutdown: lets the next relay start at once. */
    stop: () => pool.query('UPDATE durable.leases SET lease_until = clock_timestamp() WHERE name = $1 AND owner = $2', [name, owner]),
  };
}

/** Runs handler(tx) once per (consumer, eventId), for effects in this database. Acknowledge the message only after this resolves. */
export function consume(pool, { consumer, eventId, probe = noProbe }, handler) {
  return inTx(pool, 'inbox', probe, async (tx) => {
    const { rowCount } = await tx.query(
      'INSERT INTO durable.inbox (consumer, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [consumer, eventId]);
    if (rowCount === 0) return { duplicate: true };
    await probe('inbox:recorded');
    const value = await handler(tx);
    await probe('inbox:effects-done');
    return { duplicate: false, value };
  });
}

/** The protected resource calls this inside its own write transaction. Refuses a holder that was replaced. */
export async function acceptFence(tx, resource, fence) {
  const { rowCount } = await tx.query(
    `INSERT INTO durable.fences AS f (resource, highest) VALUES ($1, $2)
     ON CONFLICT (resource) DO UPDATE SET highest = excluded.highest WHERE f.highest <= excluded.highest`, [resource, fence]);
  if (rowCount === 0) throw new StaleFence(resource);
}
