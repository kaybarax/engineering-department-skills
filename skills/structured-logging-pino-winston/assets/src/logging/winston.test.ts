// contractFormat on an existing Winston logger, called the old way. Copy together with winston.ts.
import { Writable } from 'node:stream';

import { expect, test } from 'vitest';
import { createLogger, format, transports } from 'winston';

import type { LogFields } from './logger.js';
import { contractFormat } from './winston.js';

function existing() {
  let written = '';
  const stream = new Writable({ write: (chunk: Buffer, _encoding, done) => { written += chunk.toString(); done(); } });
  const log = createLogger({ level: 'silly', defaultMeta: { region: 'eu' }, format: format.combine(format.timestamp(), contractFormat('legacy')), transports: [new transports.Stream({ stream })] });
  return { log, lines: () => written.split('\n').filter(Boolean).map((l) => JSON.parse(l) as LogFields) };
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
