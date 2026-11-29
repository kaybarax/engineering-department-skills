// Bun: import from 'bun:test'. Jest: import from '@jest/globals'.
import { expect, test } from 'vitest';

import { toLogFunction } from './log-function.js';
import { createLogger, type LogFields } from './logger.js';

test('maps level and message, keeps the rest as fields, redacts', () => {
  const lines: LogFields[] = [];
  const log = toLogFunction(createLogger({ service: 'api' }, () => ({ write: (level, record) => void lines.push({ level, ...record }) })));
  log({ requestId: 'req-12345678', method: 'GET', status: 200 });
  log({ level: 'error', msg: 'failed', error: 'password=CANARY' });
  log({ level: 'toString', msg: 5, token: 'CANARY' });
  expect(lines[0]).toEqual({ level: 'info', msg: 'request', requestId: 'req-12345678', method: 'GET', status: 200 });
  expect(lines[1]).toMatchObject({ level: 'error', msg: 'failed' });
  expect(lines[2]).toMatchObject({ level: 'info', msg: 'request' });
  expect(JSON.stringify(lines)).not.toContain('CANARY');
});

test('an entry that throws when it is read does not reach the caller', () => {
  const lines: LogFields[] = [];
  const log = toLogFunction(createLogger({ service: 'api' }, () => ({ write: (level, record) => void lines.push({ level, ...record }) })));
  const boom = (): never => { throw new Error('CANARY'); };
  log({ level: 'error', msg: 'kept', get a() { return boom(); } });
  log(new Proxy({}, { ownKeys: boom, get: boom, getPrototypeOf: boom }));
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatchObject({ level: 'error', msg: 'kept' });
  expect(JSON.stringify(lines)).not.toContain('CANARY');
});
