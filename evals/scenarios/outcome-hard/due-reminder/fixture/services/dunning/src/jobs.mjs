import { addFees } from './fees.mjs';

/** One round of all jobs. A job that fails does not stop the others. `now`: milliseconds. */
export async function runJobs(context) {
  for (const job of [addFees]) {
    try { await job(context); } catch (e) { context.log.error('job failed', { job: job.name, reason: e.message }); }
  }
}
