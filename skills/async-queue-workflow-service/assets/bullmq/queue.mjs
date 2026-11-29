import { Queue, UnrecoverableError, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { parse, PermanentError } from '../contracts.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/; // BullMQ rejects ":" in custom job IDs

export function redisUrl(env = process.env) {
  const url = env.QUEUE_REDIS_URL || env.REDIS_URL;
  if (!url) throw new Error('QUEUE_REDIS_URL or REDIS_URL is required');
  return url;
}

/** Refuses to start on an evicting instance: BullMQ itself only prints a warning. Uses INFO, so CONFIG may stay denied. */
export async function connectQueueRedis(url = redisUrl()) {
  const redis = new Redis(url, { maxRetriesPerRequest: null });
  const policy = /maxmemory_policy:(\S+)/.exec(await redis.info('memory'))?.[1];
  if (policy !== 'noeviction') {
    redis.disconnect();
    throw new Error(`queue Redis has maxmemory-policy ${policy ?? 'unknown'}; it must be noeviction`);
  }
  return redis;
}

export function createProducer(name, connection, { prefix } = {}) {
  const queue = new Queue(name, {
    connection,
    prefix,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 2_000, jitter: 0.5 },
      removeOnComplete: { age: 86_400, count: 10_000 },
      removeOnFail: false, // the failed set is the dead-letter store
    },
  });
  return {
    queue,
    /** idempotencyKey suppresses duplicates only while the earlier job is still stored; handlers must be idempotent too. */
    enqueue(data, { idempotencyKey, ...options }) {
      if (!ID.test(idempotencyKey)) throw new Error('idempotencyKey must match [A-Za-z0-9_-]{1,128}');
      return queue.add(name, parse(name, data), { jobId: idempotencyKey, ...options });
    },
  };
}

export function createWorker(name, connection, handler, { prefix, concurrency = 5 } = {}) {
  const worker = new Worker(name, async (job) => {
    try {
      return await handler(parse(name, job.data), { idempotencyKey: job.id, attempt: job.attemptsMade + 1 });
    } catch (error) {
      if (error instanceof PermanentError) throw new UnrecoverableError(error.message);
      throw error;
    }
  }, { connection, prefix, concurrency });
  worker.on('error', (error) => console.error({ msg: 'worker error', error: error.message }));
  return worker;
}
