// contractFormat on an existing Winston logger, called the old way. Copy together with winston.ts.
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { inspect } from 'node:util';

import { describe, expect, test } from 'vitest';
import { createLogger, format, transports } from 'winston';

import type { LogFields } from './logger.js';
import { contractFormat, stdoutSync, winstonBackend } from './winston.js';

function existing() {
  let written = '';
  const stream = new Writable({ write: (chunk: Buffer, _encoding, done) => { written += chunk.toString(); done(); } });
  const log = createLogger({ level: 'silly', defaultMeta: { region: 'eu', service: 'old name' }, format: format.combine(format.timestamp(), contractFormat('legacy')), transports: [new transports.Stream({ stream })] });
  const seen: LogFields[] = [];
  // What a transport with code of its own gets.
  log.pipe(new Writable({ objectMode: true, write: (info: LogFields, _encoding, done) => { seen.push(info); done(); } }));
  return { log, seen, lines: () => written.split('\n').filter(Boolean).map((l) => JSON.parse(l) as LogFields) };
}

test('old call sites write the contract line', () => {
  const { log, lines } = existing();
  log.info('hello', { orderId: 1 });
  log.child({ requestId: 'req-12345678' }).warn('child');
  log.log({ level: 'http', message: 'served' });
  const [hello, child, served] = lines();
  expect(Object.keys(hello ?? {}).sort()).toEqual(['level', 'msg', 'orderId', 'region', 'service', 'time']);
  expect(hello).toMatchObject({ level: 'info', msg: 'hello', service: 'legacy', orderId: 1 });
  expect(child).toMatchObject({ level: 'warn', requestId: 'req-12345678' });
  expect(served).toMatchObject({ level: 'debug', msg: 'served' });
});

test('old call sites are redacted, errors included', () => {
  const { log, lines } = existing();
  log.info('login password=CANARY', { password: 'CANARY', headers: { authorization: 'CANARY' }, deep: [{ Api_Key: 'CANARY' }] });
  log.error('failed', Object.assign(new Error('a', { cause: new Error('token=CANARY') }), { config: { a: 'CANARY' } }));
  log.error(Object.assign(new Error('direct'), { response: { data: 'CANARY' } }));
  log.log('error', { message: 'object', token: 'CANARY' });
  log.log({ level: 'error', message: new Error('as message') as unknown as string });
  expect(lines()).toHaveLength(5);
  expect(JSON.stringify(lines())).not.toContain('CANARY');
  expect(JSON.stringify(lines()[2])).toContain('direct');
  expect(lines()[4]).toMatchObject({ msg: 'as message', err: { name: 'Error', message: 'as message' } });
});

// Reads what transports with code of their own read: every own property of the info, symbols included.
const everything = (info: object): string => inspect(info, { depth: 9, showHidden: true });
const leaky = (): Error => Object.assign(new Error('boom', { cause: new Error('token=CANARY') }), { code: 'E1', config: { a: 'CANARY' }, input: 'CANARY', requestBody: 'CANARY', password: 'CANARY' });

test.each<[string, (log: ReturnType<typeof existing>['log']) => void]>([
  ['fields', (log) => log.info('m', { password: 'CANARY', nested: { token: ['CANARY'] } })],
  ['child bindings', (log) => log.child({ password: 'CANARY' }).info('m')],
  ['splat', (log) => log.info('m', { a: 1 }, 'password=CANARY', 'CANARY')],
  ['err field', (log) => log.error('m', { err: leaky() })],
  ['error as entry', (log) => log.error(leaky())],
  ['error as second argument', (log) => log.error('m', leaky())],
  ['error as entry of a child', (log) => log.child({ requestId: 'req-12345678' }).error(leaky())],
  ['error as second argument of a child', (log) => log.child({ requestId: 'req-12345678' }).error('m', leaky())],
  ['error as message', (log) => log.log({ level: 'error', message: leaky() as unknown as string })],
  ['error as message of a child', (log) => log.child({ requestId: 'req-12345678' }).log({ level: 'error', message: leaky() as unknown as string })],
  ['flat error', (log) => log.error('m', { stack: 'Error: x', config: { a: 'CANARY' }, data: 'CANARY' })],
  ['request', (log) => log.info(Object.assign(new EventEmitter(), { message: 'm', url: '/CANARY' }) as unknown as string)],
  ['own message symbol', (log) => log.info('m', { [Symbol.for('message')]: 'CANARY' })],
  ['timestamp', (log) => log.info('m', { timestamp: 'CANARY' })],
])('no transport gets the raw value: %s', (_label, call) => {
  const { log, lines, seen } = existing();
  call(log);
  expect(lines()).toHaveLength(1);
  expect(seen).toHaveLength(1);
  expect(JSON.stringify(lines())).not.toContain('CANARY');
  expect(everything(seen[0] ?? {})).not.toContain('CANARY');
  expect(seen[0]).toMatchObject({ level: lines()[0]?.['level'], message: lines()[0]?.['msg'], service: 'legacy' });
});

test('an error keeps its stack, its allowlist and the fields around it', () => {
  const { log, lines } = existing();
  log.error(leaky());
  log.error('m', leaky());
  log.child({ requestId: 'req-12345678' }).error(leaky());
  log.child({ requestId: 'req-12345678' }).error('m', leaky());
  for (const line of lines()) {
    const err = line['err'] as LogFields;
    expect(Object.keys(err).filter((k) => !['name', 'message', 'stack', 'code', 'cause'].includes(k))).toEqual([]);
    expect(err).toMatchObject({ code: 'E1' });
    expect(String(err['stack'])).toContain('winston.test');
  }
  expect(lines()[1]).toMatchObject({ region: 'eu', err: { cause: { name: 'Error' } } });
  expect(lines()[2]).toMatchObject({ requestId: 'req-12345678' });
  expect(lines()[3]).toMatchObject({ region: 'eu', requestId: 'req-12345678' });
});

test('service comes from contractFormat only', () => {
  const { log, lines } = existing();
  log.info('m');
  expect(lines()[0]).toMatchObject({ service: 'legacy' });
  expect(lines()[0]).not.toHaveProperty('service_');
});

test('colours and unknown levels', () => {
  let written = '';
  const stream = new Writable({ write: (chunk: Buffer, _encoding, done) => { written += chunk.toString(); done(); } });
  const log = createLogger({ format: format.combine(format.colorize(), contractFormat('legacy')), transports: [new transports.Stream({ stream })] });
  log.warn('m');
  expect(JSON.parse(written)).toMatchObject({ level: 'warn' });
  expect(contractFormat('x').transform({ level: 'toString', message: 'm' })).toMatchObject({ level: 'info' });
});

test('the format never throws', () => {
  const boom = (): never => { throw new Error('CANARY'); };
  const bad: unknown[] = [
    { level: 'info', message: 'm', get a() { return boom(); } },
    { level: 'info', message: { toString: boom, toJSON: boom } },
    { level: 'info', message: Object.defineProperty(new Error('x'), 'message', { get: boom }) },
    Object.defineProperty(Object.assign(new Error('x'), { level: 'error' }), 'requestId', { get: boom }),
    { level: 'info', message: 'm', [Symbol.for('splat')]: [new Proxy({}, { getPrototypeOf: boom, get: boom })] },
    new Proxy({ level: 'info', message: 'm' }, { ownKeys: boom, getPrototypeOf: boom }),
    new Proxy({}, { get: boom, ownKeys: boom, getPrototypeOf: boom }),
  ];
  for (const info of bad) {
    const out = contractFormat('legacy').transform(info as Parameters<ReturnType<typeof contractFormat>['transform']>[0]) as Record<symbol, string>;
    expect(JSON.parse(out[Symbol.for('message')] ?? '')).toMatchObject({ service: 'legacy' });
    expect(everything(out)).not.toContain('CANARY');
  }
});

describe('stdoutSync', () => {
  const failure = (code: string): never => { throw Object.assign(new Error(code), { code }); };
  function through(step: (call: number, chunk: Uint8Array, at: number) => number, retries?: number): { text: string; calls: number } {
    let [text, calls] = ['', 0];
    const stream = stdoutSync((fd, chunk, at) => {
      expect(fd).toBe(1);
      const count = step((calls += 1), chunk, at);
      text += Buffer.from(chunk.subarray(at, at + count)).toString();
      return count;
    }, retries);
    stream.write('line');
    return { text, calls };
  }
  test('writes before write() returns, also in pieces', () => {
    expect(through((_call, chunk, at) => Math.min(3, chunk.length - at))).toEqual({ text: 'line', calls: 2 });
  });
  test('waits for a slow reader', () => {
    expect(through((call, chunk) => (call < 3 ? failure('EAGAIN') : chunk.length))).toEqual({ text: 'line', calls: 3 });
  });
  test('gives up on the line, not on the process', () => {
    expect(through(() => failure('EPIPE'))).toEqual({ text: '', calls: 1 });
    expect(through(() => failure('EAGAIN'), 2)).toEqual({ text: '', calls: 3 });
  });
  test('is the default of the backend', () => {
    expect(() => winstonBackend({ service: 'api' })).not.toThrow();
  });
});
