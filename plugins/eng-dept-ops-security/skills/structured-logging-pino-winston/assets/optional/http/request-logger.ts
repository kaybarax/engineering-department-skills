// One line per HTTP request, written when it ends. Works for node:http, Express and NestJS on Express.
// Allowlist: method, route pattern, status, duration, request ID. Never the URL, because paths and queries carry tokens.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { Logger } from './logger.js';

const REQUEST_ID = /^[\w-]{8,128}$/;
const loggers = new WeakMap<IncomingMessage, Logger>();

/** The logger of this request: its lines carry the request ID. Undefined outside `requestLogger`. */
export const loggerOf = (req: IncomingMessage): Logger | undefined => loggers.get(req);

export interface RequestLoggerOptions {
  /** Route pattern such as `/orders/:id`. Default: Express's matched route. Must not return the raw path. */
  route?: (req: IncomingMessage) => string | undefined;
}

/** Express sets `req.route`. A router's mount path is left out: it holds real values, not the pattern. */
const expressRoute = (req: IncomingMessage): string | undefined => {
  const path = (req as { route?: { path?: unknown } }).route?.path;
  if (path instanceof RegExp) return path.source;
  return typeof path === 'string' ? path : undefined;
};

export function requestLogger(logger: Logger, { route = expressRoute }: RequestLoggerOptions = {}) {
  return (req: IncomingMessage, res: ServerResponse, next?: () => void): void => {
    if (loggers.has(req)) return void next?.(); // installed twice: still one line
    const supplied = req.headers['x-request-id'];
    const requestId = typeof supplied === 'string' && REQUEST_ID.test(supplied) ? supplied : randomUUID();
    req.headers['x-request-id'] = requestId;
    res.setHeader('x-request-id', requestId);
    const log = logger.child({ requestId });
    loggers.set(req, log);
    const started = performance.now();
    // 'close' also comes when the client goes away before the response is sent.
    res.once('close', () => {
      let pattern: string | undefined;
      try {
        pattern = route(req);
      } catch {
        pattern = undefined;
      }
      const status = res.statusCode;
      const fields = { method: req.method, route: pattern ?? 'unmatched', status, durationMs: Math.round(performance.now() - started) };
      if (!res.writableFinished) log.warn('request aborted', { ...fields, aborted: true });
      else if (status >= 500) log.error('request', fields);
      else log.info('request', fields);
    });
    next?.();
  };
}
