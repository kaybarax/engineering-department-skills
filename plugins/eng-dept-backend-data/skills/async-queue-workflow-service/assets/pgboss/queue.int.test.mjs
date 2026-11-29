// DATABASE_DIRECT_URL must be a disposable database.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { PermanentError } from '../contracts.mjs';
import { dlqOf, enqueue, startBoss, work } from './queue.mjs';

const mail = { schemaVersion: 1, to: 'a@example.com', template: 'hello' };
let boss; let handler; let calls = [];
before(async () => {
  boss = await startBoss(undefined, { retryLimit: 1, retryDelay: 0, retryBackoff: false });
  await work(boss, 'emails', async (data, meta) => { calls.push(meta); return handler(data, meta); });
});
after(() => boss.stop({ graceful: true }));
const until = async (fn) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await sleep(100); } throw new Error('timeout'); };
const dead = async () => (await boss.findJobs(dlqOf('emails'))).filter((j) => j.state === 'created').length;

test('send to a queue that does not exist fails', async () => {
  await assert.rejects(boss.send('never-created', {}));
});
test('transient error retries, dead-letters, and replays', { timeout: 60_000 }, async () => {
  calls = []; handler = async () => { throw new Error('timeout upstream'); };
  await enqueue(boss, 'emails', mail, { idempotencyKey: `k-${Math.random().toString(36).slice(2)}` });
  await until(async () => (await dead()) === 1);
  assert.deepEqual(calls.map((c) => c.attempt), [1, 2]);
  calls = []; handler = async () => {};
  assert.match(dlq('replay', 'emails'), /1 job\(s\) would be replayed/);
  assert.equal(await dead(), 1);
  assert.match(dlq('replay', 'emails', '--yes'), /1 job\(s\) replayed/);
  await until(() => calls.length === 1);
});
const dlq = (...args) => execFileSync(process.execPath, [fileURLToPath(new URL('./dlq.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
test('the idempotency key survives retry, dead letter and replay', { timeout: 60_000 }, async () => {
  const keys = async (error, attempts) => {
    calls = []; handler = async () => { throw error; };
    const was = await dead();
    const key = `order-${error.constructor.name}`;
    await enqueue(boss, 'emails', mail, { idempotencyKey: key });
    await until(async () => (await dead()) === was + 1);
    handler = async () => {};
    dlq('replay', 'emails', '--yes');
    await until(async () => (await dead()) === 0);
    await until(() => calls.length === attempts + 1); // the replayed run too
    return [key, new Set(calls.map((c) => c.idempotencyKey))];
  };
  for (const [error, attempts] of [[new Error('timeout'), 2], [new PermanentError('refused'), 1]]) {
    const [key, seen] = await keys(error, attempts);
    assert.deepEqual([...seen], [key]);
  }
  assert.throws(() => enqueue(boss, 'emails', mail), /idempotencyKey/);
});
test('permanent error goes straight to the dead-letter queue and can be replayed', { timeout: 60_000 }, async () => {
  calls = []; handler = async () => { throw new PermanentError('no such user'); };
  const before = await dead();
  await enqueue(boss, 'emails', mail, { idempotencyKey: `k-${Math.random().toString(36).slice(2)}` });
  await until(async () => (await dead()) === before + 1);
  assert.equal(calls.length, 1);
  calls = []; handler = async () => {};
  assert.match(dlq('replay', 'emails', '--yes'), /1 job\(s\) replayed/);
  await until(() => calls.length === 1);
  assert.throws(() => enqueue(boss, 'emails', { nope: true }, { idempotencyKey: 'bad' }), PermanentError);
});
