// node src/queues/pgboss/dlq.mjs list|replay QUEUE [--limit N] [--yes]   (replay without --yes only counts)
import { dlqArgs } from '../dlq-args.mjs';
import { dlqOf, startBoss } from './queue.mjs';

const { command, queue, limit, yes } = dlqArgs();
const boss = await startBoss();
// Jobs dead-lettered by work() carry no source queue, so the destination is always given.
const options = { limit, destination: queue };
try {
  const preview = await boss.previewRedrive(dlqOf(queue), options);
  console.log(JSON.stringify(preview));
  if (command === 'replay') {
    console.log(yes ? `${await boss.redrive(dlqOf(queue), options)} job(s) replayed` : `${preview.total} job(s) would be replayed; add --yes`);
  }
} finally {
  await boss.stop({ graceful: true });
}
