import { Elysia } from 'elysia';

import { AppError } from '../errors.js';
import type { Log } from '../log.js';

const ids = new WeakMap<Request, string>();

/** Stable for the life of one request; a malformed client ID is replaced so log lines cannot be forged. */
export function requestIdOf(request: Request): string {
  let id = ids.get(request);
  if (!id) {
    const supplied = request.headers.get('x-request-id') ?? '';
    id = /^[\w-]{8,128}$/.test(supplied) ? supplied : crypto.randomUUID();
    ids.set(request, id);
  }
  return id;
}

function toAppError(code: string | number, error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (code === 'NOT_FOUND') return new AppError(404, 'NOT_FOUND', 'Not found');
  if (code === 'PARSE') return new AppError(400, 'MALFORMED_BODY', 'Body could not be parsed');
  if (code === 'VALIDATION') {
    const all = (error as { all?: { path?: string; summary?: string }[] }).all ?? [];
    const fields = all.map((e) => ({ path: e.path ?? '', message: e.summary ?? 'invalid' }));
    return new AppError(422, 'VALIDATION_FAILED', 'Request is not valid', { fields });
  }
  return new AppError(500, 'INTERNAL', 'Internal error');
}

// `as: 'global'` is required: hooks of a plugin are local to it by default and would miss every other route.
export const requestContext = (log: Log) =>
  new Elysia({ name: 'request-context' })
    .onRequest(({ request, set }) => {
      set.headers['x-request-id'] = requestIdOf(request);
    })
    .onError({ as: 'global' }, ({ code, error, request, set }) => {
      const known = toAppError(code, error);
      const requestId = requestIdOf(request);
      if (known.status >= 500) log({ level: 'error', msg: 'unhandled error', requestId, error: error instanceof Error ? error.stack : `thrown ${typeof error}` });
      set.status = known.status;
      Object.assign(set.headers, known.headers, { 'x-request-id': requestId });
      return {
        error: { code: known.code, message: known.message, requestId, ...(known.details && { details: known.details }) },
      };
    })
    .onAfterResponse({ as: 'global' }, ({ request, set }) => {
      log({ requestId: requestIdOf(request), method: request.method, path: new URL(request.url).pathname, status: set.status ?? 200 });
    });
