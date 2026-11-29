// node src/queues/bullmq/dlq.mjs list|replay QUEUE [--limit N] [--yes]   (replay without --yes only lists)
// Prints IDs and reasons, not payloads: payloads may hold personal data.
import { Queue } from 'bullmq';
import { dlqArgs } from '../dlq-args.mjs';
import { connectQueueRedis } from './queue.mjs';

const { command, queue: name, limit, yes } = dlqArgs();
const connection = await connectQueueRedis();
const queue = new Queue(name, { connection, prefix: process.env.QUEUE_PREFIX || undefined });
try {
  const jobs = (await queue.getFailed(0, limit - 1)).filter(Boolean);
  for (const job of jobs) {
    console.log(JSON.stringify({ id: job.id, attempts: job.attemptsMade, reason: job.failedReason }));
    if (command === 'replay' && yes) await job.retry('failed', { resetAttemptsMade: true });
  }
  console.log(`${jobs.length} job(s)${command === 'replay' ? (yes ? ' replayed' : ' would be replayed; add --yes') : ''}`);
} finally {
  await queue.close();
  connection.disconnect();
}
