// TEMPORAL_ADDRESS must be a disposable development server.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client, Connection } from '@temporalio/client';
import { ApplicationFailure } from '@temporalio/common';
import { createWorker, TASK_QUEUE } from './worker.mjs';

const calls = [];
let attempts = 0;
let unblock;
const blocked = new Promise((resolve) => { unblock = resolve; });
let client; let connection; let worker; let workerConnection; let running;
before(async () => {
  ({ worker, connection: workerConnection } = await createWorker({
    release: async (id) => { calls.push(id); return id; },
    charge: async (orderId) => {
      if (orderId === 'flaky' && ++attempts < 2) throw new Error('timeout upstream');
      if (orderId === 'declined') throw ApplicationFailure.nonRetryable('declined', 'PermanentError');
      if (orderId === 'slow') await blocked;
      return { orderId };
    },
  }));
  running = worker.run();
  connection = await Connection.connect({ address: process.env.TEMPORAL_ADDRESS });
  client = new Client({ connection });
});
after(async () => { worker.shutdown(); await running; await workerConnection.close(); await connection.close(); });
const start = (orderId, workflowId = randomUUID()) => client.workflow.start('orderWorkflow', { args: [orderId], taskQueue: TASK_QUEUE, workflowId });

test('retries a transient failure', async () => {
  assert.deepEqual(await (await start('flaky')).result(), { orderId: 'flaky' });
  assert.equal(attempts, 2);
});
test('compensates a permanent failure', async () => {
  await assert.rejects((await start('declined')).result());
  assert.deepEqual(calls, ['reservation-declined']);
});
test('a running workflow ID cannot be started twice', async () => {
  const id = randomUUID();
  const first = await start('slow', id);
  await assert.rejects(start('slow', id), { name: 'WorkflowExecutionAlreadyStartedError' });
  unblock();
  await first.result();
});
