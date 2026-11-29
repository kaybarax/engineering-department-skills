// QUEUE_REDIS_URL must be a disposable noeviction instance. EVICTING_REDIS_URL (optional) proves the refusal.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { PermanentError } from '../contracts.mjs';
import { connectQueueRedis, createProducer, createWorker } from './queue.mjs';

const prefix = `it${process.pid}`;
const mail = { schemaVersion: 1, to: 'a@example.com', template: 'hello' };
const fast = { attempts: 2, backoff: { type: 'fixed', delay: 20, jitter: 0.5 } };
let redis; let producer; let worker; let handler; let calls = [];
before(async () => {
  redis = await connectQueueRedis();
  producer = createProducer('emails', redis, { prefix });
  worker = createWorker('emails', redis, async (data, meta) => { calls.push(meta); return handler(data, meta); }, { prefix });
});
after(async () => { await worker.close(); await producer.queue.obliterate({ force: true }); await producer.queue.close(); redis.disconnect(); });
const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await sleep(50); } throw new Error('timeout'); };
const state = async (id) => (await producer.queue.getJob(id))?.getState();

test('duplicate idempotency keys run once', async () => {
  calls = []; handler = async () => {};
  await producer.enqueue(mail, { idempotencyKey: 'dup' });
  await producer.enqueue(mail, { idempotencyKey: 'dup' });
  await until(async () => (await state('dup')) === 'completed');
  assert.equal(calls.length, 1);
});
test('transient errors retry, then stay in the failed set, then replay', async () => {
  calls = []; handler = async () => { throw new Error('timeout upstream'); };
  await producer.enqueue(mail, { idempotencyKey: 'flaky', ...fast });
  await until(async () => (await state('flaky')) === 'failed');
  assert.deepEqual(calls.map((c) => c.attempt), [1, 2]);
  const dlq = (...args) => execFileSync(process.execPath, [fileURLToPath(new URL('./dlq.mjs', import.meta.url)), ...args], { encoding: 'utf8', env: { ...process.env, QUEUE_PREFIX: prefix } });
  assert.match(dlq('list', 'emails'), /"id":"flaky"/);
  assert.match(dlq('replay', 'emails'), /would be replayed/);
  assert.equal(await state('flaky'), 'failed');
  handler = async () => {};
  assert.match(dlq('replay', 'emails', '--yes'), /1 job\(s\) replayed/);
  await until(async () => (await state('flaky')) === 'completed');
});
test('permanent errors and bad payloads are not retried', async () => {
  calls = []; handler = async () => { throw new PermanentError('no such user'); };
  await producer.enqueue(mail, { idempotencyKey: 'perm', ...fast });
  await until(async () => (await state('perm')) === 'failed');
  assert.equal(calls.length, 1);
  assert.throws(() => producer.enqueue({ ...mail, to: 'x' }, { idempotencyKey: 'bad' }), PermanentError);
  await producer.queue.add('emails', { nope: true }, { jobId: 'raw', ...fast });
  await until(async () => (await state('raw')) === 'failed');
  assert.equal((await producer.queue.getJob('raw')).attemptsMade, 1);
});
test('refuses an evicting Redis', { skip: !process.env.EVICTING_REDIS_URL }, async () => {
  await assert.rejects(connectQueueRedis(process.env.EVICTING_REDIS_URL), /noeviction/);
});
