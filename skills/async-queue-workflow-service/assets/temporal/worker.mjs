import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities.mjs';

export const TASK_QUEUE = process.env.TEMPORAL_TASK_QUEUE ?? 'orders';

const required = (name) => {
  if (!process.env[name]) throw new Error(`${name} is required`);
  return process.env[name];
};

/** Caller must close connection after worker.run() settles. */
export async function createWorker(overrides = {}) {
  const connection = await NativeConnection.connect({ address: required('TEMPORAL_ADDRESS') });
  const worker = await Worker.create({
    connection,
    namespace: process.env.TEMPORAL_NAMESPACE ?? 'default',
    taskQueue: TASK_QUEUE,
    workflowsPath: fileURLToPath(new URL('./workflows.mjs', import.meta.url)),
    activities: { ...activities, ...overrides },
    shutdownGraceTime: '30 seconds',
  });
  return { worker, connection };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { worker, connection } = await createWorker();
  try {
    await worker.run(); // the SDK shuts down gracefully on SIGINT and SIGTERM
  } finally {
    await connection.close();
  }
}
