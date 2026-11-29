import { randomUUID } from 'node:crypto';

import type { NextFunction, Request, Response } from 'express';

/** Keeps a well-formed client ID, otherwise makes one, so log lines cannot be forged. */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const supplied = req.header('x-request-id') ?? '';
  const id = /^[\w-]{8,128}$/.test(supplied) ? supplied : randomUUID();
  req.headers['x-request-id'] = id;
  res.setHeader('x-request-id', id);
  next();
}
