// Jest: import from '@jest/globals'.
import { EventEmitter } from 'node:events';

import { expect, test } from 'vitest';

import { createLogger, type LogFields } from './logger.js';
import { LOGGER, LoggingModule, NestLogger, useRequestLogging } from './logging.module.js';

function setup() {
  const lines: LogFields[] = [];
  const nest = new NestLogger(createLogger({ service: 'api', level: 'debug' }, () => ({ write: (level, record) => void lines.push({ level, ...record }) })));
  return { nest, lines };
}
const boom = (): never => { throw new Error('CANARY'); };

test('messages, contexts, fields and errors', () => {
  const { nest, lines } = setup();
  nest.log('started', 'App');
  nest.error({ requestId: 'req-12345678', error: 'x' }, undefined, 'ErrorFilter');
  nest.warn(Object.assign(new Error('boom'), { config: 'CANARY' }), 'App');
  nest.verbose(5);
  nest.error('failed', 'Error: x\n at y', 'App');
  expect(lines[0]).toMatchObject({ level: 'info', msg: 'started', context: 'App' });
  expect(lines[1]).toMatchObject({ level: 'error', msg: 'ErrorFilter', requestId: 'req-12345678', error: 'x' });
  expect(lines[2]).toMatchObject({ level: 'warn', msg: 'boom', context: 'App', err: { message: 'boom' } });
  expect(lines[3]).toMatchObject({ level: 'debug', msg: '5' });
  expect(lines[4]).toMatchObject({ msg: 'failed', context: 'App', more: ['Error: x\n at y'] });
  expect(JSON.stringify(lines)).not.toContain('CANARY');
});

test('a request object is never taken apart', () => {
  const { nest, lines } = setup();
  nest.log(Object.assign(new EventEmitter(), { url: '/CANARY', headers: { 'x-a': 'CANARY' } }), 'App');
  nest.log('m', Object.assign(new EventEmitter(), { url: '/CANARY' }), 'App');
  expect(lines[0]).toMatchObject({ msg: 'App', data: '[Omitted]' });
  expect(JSON.stringify(lines)).not.toContain('CANARY');
});

test('logging never throws into the caller', () => {
  const { nest, lines } = setup();
  const bad: unknown[] = [
    { get a() { return boom(); } },
    { toString: boom, toJSON: boom },
    Object.assign(() => 1, { toString: boom }),
    new Proxy({}, { ownKeys: boom, get: boom, getPrototypeOf: boom }),
    new Proxy(() => 1, { get: boom, getPrototypeOf: boom }),
    Object.defineProperty(new Error('a'), 'message', { get: boom }),
    Object.defineProperty(new Error('a'), 'stack', { get: boom }),
    Object.assign(new Error('a'), { message: { toString: boom } }),
    Symbol('s'), 10n, null, undefined, [1], new Map([['a', 1]]),
  ];
  for (const value of bad) {
    nest.log(value, 'App');
    nest.error('x', value, value, 'App');
    nest.fatal(value);
  }
  expect(lines).toHaveLength(bad.length * 3);
  expect(JSON.stringify(lines)).not.toContain('CANARY');
});

test('the module provides the logger, requests are logged, LOG_LEVEL decides', () => {
  const logger = createLogger({ service: 'api' }, () => ({ write: () => undefined }));
  expect(LoggingModule.forRoot(logger)).toMatchObject({ providers: [{ provide: LOGGER, useValue: logger }], exports: [LOGGER] });
  const used: unknown[] = [];
  useRequestLogging({ use: (handler) => used.push(handler) }, logger);
  expect(used).toHaveLength(1);
  const { nest, lines } = setup();
  nest.setLogLevels([]);
  nest.debug('still here');
  expect(lines).toHaveLength(1);
});
