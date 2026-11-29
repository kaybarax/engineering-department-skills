import { PgBoss } from 'pg-boss';
import { contracts, parse, PermanentError } from '../contracts.mjs';

export const dlqOf = (name) => `${name}-dlq`;

/** Uses DATABASE_DIRECT_URL: pg-boss holds its own pool and takes advisory locks. */
export async function startBoss(url = process.env.DATABASE_DIRECT_URL, queueOptions = {}) {
  if (!url) throw new Error('DATABASE_DIRECT_URL is required');
  const boss = new PgBoss({ connectionString: url });
  boss.on('error', (error) => console.error({ msg: 'pg-boss error', error: error.message }));
  await boss.start();
  for (const name of Object.keys(contracts)) {
    // A queue must exist before send(), and the dead-letter queue before the queue that names it.
    await boss.createQueue(dlqOf(name), { retryLimit: 0 });
    await boss.createQueue(name, {
      retryLimit: 4, retryDelay: 2, retryBackoff: true, // pg-boss adds jitter when retryBackoff is on
      expireInSeconds: 300, deadLetter: dlqOf(name), ...queueOptions,
    });
  }
  return boss;
}

const KEY = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * idempotencyKey: one per business intent (order id and kind), chosen by the producer. It travels in the payload, because a
 * replayed job has a new job id and a handler that passes that id to a provider would repeat the effect.
 * Pass `db` (pg-boss executeSql adapter) to enqueue inside the caller's transaction: no outbox needed.
 */
export function enqueue(boss, name, data, { idempotencyKey, ...options } = {}) {
  if (!KEY.test(idempotencyKey ?? '')) throw new Error('idempotencyKey must match [A-Za-z0-9_-]{1,128}');
  return boss.send(name, { ...parse(name, data), idempotencyKey }, options);
}

export function work(boss, name, handler) {
  return boss.work(name, { includeMetadata: true, batchSize: 1 }, async ([job]) => {
    try {
      return await handler(parse(name, job.data), { idempotencyKey: job.data?.idempotencyKey ?? job.id, attempt: job.retryCount + 1 });
    } catch (error) {
      if (!(error instanceof PermanentError)) throw error;
      // pg-boss has no "do not retry" error: move the payload to the dead-letter queue and finish here.
      await boss.send(dlqOf(name), { ...job.data }, { retryLimit: 0 });
      return { deadLettered: error.message };
    }
  });
}
