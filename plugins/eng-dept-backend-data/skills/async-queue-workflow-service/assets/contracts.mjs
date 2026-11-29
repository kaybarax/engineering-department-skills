// One entry per queue. Payloads are validated on enqueue and again in the worker.
import { z } from 'zod';

export const contracts = {
  emails: z.object({ schemaVersion: z.literal(1), to: z.email(), template: z.string().min(1), traceparent: z.string().optional() }),
};

/** Permanent failure: retrying cannot help. Anything else is retried. */
export class PermanentError extends Error {}

export function parse(queue, data) {
  const result = contracts[queue].safeParse(data);
  if (!result.success) throw new PermanentError(`invalid ${queue} payload: ${z.prettifyError(result.error)}`);
  return result.data;
}
