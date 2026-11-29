// Bun: import from 'bun:test'. Jest: import from '@jest/globals'.
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { expect, test } from 'vitest';

import { createLogger, type LogFields } from './logger.js';
import { loggerOf, requestLogger, type RequestLoggerOptions } from './request-logger.js';

function setup(request: object, response: object = {}, options: RequestLoggerOptions = {}) {
  const lines: LogFields[] = [];
  const logger = createLogger({ service: 'api' }, () => ({ write: (level, record) => void lines.push({ level, ...record }) }));
  const headersOut: Record<string, unknown> = {};
  const res = Object.assign(new EventEmitter(), { statusCode: 200, writableFinished: true, setHeader: (k: string, v: unknown) => { headersOut[k] = v; }, ...response });
  const req = { method: 'GET', url: '/reset/CANARY?token=CANARY', headers: {}, ...request } as unknown as IncomingMessage;
  const handle = requestLogger(logger, options);
  let nexts = 0;
  const run = (): void => handle(req, res as unknown as ServerResponse, () => { nexts += 1; });
  return { lines, headersOut, res, req, run, nexts: () => nexts };
}

test('writes one allowlisted line when the response ends', () => {
  const t = setup({ headers: { 'x-request-id': 'req-12345678', authorization: 'CANARY', cookie: 'CANARY' }, body: 'CANARY', route: { path: '/reset/:token' } });
  t.run();
  expect(t.lines).toHaveLength(0);
  t.res.emit('close');
  t.res.emit('close');
  expect(t.lines).toHaveLength(1);
  expect(Object.keys(t.lines[0] ?? {}).sort()).toEqual(['durationMs', 'level', 'method', 'msg', 'requestId', 'route', 'status']);
  expect(t.lines[0]).toMatchObject({ level: 'info', msg: 'request', method: 'GET', route: '/reset/:token', status: 200, requestId: 'req-12345678' });
  expect(JSON.stringify(t.lines)).not.toContain('CANARY');
  expect(t.headersOut['x-request-id']).toBe('req-12345678');
  expect(t.nexts()).toBe(1);
});

test.each([[undefined], ['short'], ['has space 123'], ['x\n{"level":"error"}'], ['a'.repeat(129)], [['req-12345678']]])('replaces a missing or malformed request ID: %j', (id) => {
  const t = setup({ headers: { 'x-request-id': id } });
  t.run();
  t.res.emit('close');
  expect(t.lines[0]?.['requestId']).toMatch(/^[0-9a-f-]{36}$/);
  expect(t.lines[0]?.['requestId']).toBe(t.req.headers['x-request-id']);
});

test('installed twice still writes one line', () => {
  const t = setup({});
  t.run();
  t.run();
  t.res.emit('close');
  expect(t.lines).toHaveLength(1);
  expect(t.nexts()).toBe(2);
});

test('an unknown route never falls back to the raw path', () => {
  const t = setup({});
  t.run();
  t.res.emit('close');
  expect(t.lines[0]).toMatchObject({ route: 'unmatched' });
});

test('levels: 5xx is error, 4xx is info, an aborted request is warn', () => {
  const seen = [[503, true], [404, true], [200, false]].map(([statusCode, writableFinished]) => {
    const t = setup({}, { statusCode, writableFinished });
    t.run();
    t.res.emit('close');
    return t.lines[0]?.['level'];
  });
  expect(seen).toEqual(['error', 'info', 'warn']);
});

test('a route function that throws does not break the request', () => {
  const t = setup({}, {}, { route: () => { throw new Error('x'); } });
  t.run();
  expect(() => t.res.emit('close')).not.toThrow();
  expect(t.lines).toHaveLength(1);
});

test('loggerOf gives handlers a logger with the request ID', () => {
  const t = setup({ headers: { 'x-request-id': 'req-12345678' } });
  expect(loggerOf(t.req)).toBeUndefined();
  t.run();
  loggerOf(t.req)?.info('inside');
  expect(t.lines[0]).toMatchObject({ msg: 'inside', requestId: 'req-12345678' });
});
