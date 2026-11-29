// Sends to a local fake ingest server and inspects the bytes that leave the process.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as Sentry from '@sentry/node';
import { flushErrors, initErrorReporter, reportError, scrubText } from './error-reporter.mjs';

const got = [];
const server = http.createServer((q, s) => { const c = []; q.on('data', (x) => c.push(x)); q.on('end', () => { const b = Buffer.concat(c); got.push((q.headers['content-encoding'] === 'gzip' ? gunzipSync(b) : b).toString()); s.end('{}'); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const events = () => got.filter((x) => x.includes('"type":"event"'));
const PII = ['jane@corp.test', '4242 4242 4242 4242', ['sk', 'live', 'abcdef123456'].join('_'), 'hunter2', 'SECRET_BODY', ['eyJhbGciOiJI', 'eyJzdWIiOiIx', 'c2ln'].join('.')];

test('refuses bad settings, off without a DSN', () => {
  assert.equal(initErrorReporter({ dsn: '' }), false);
  const ok = { dsn: 'http://k@127.0.0.1/1', appEnv: 'test', release: 'abcdef1' };
  for (const o of [{ appEnv: 'prod' }, { appEnv: undefined }, { release: 'latest' }, { release: undefined }]) assert.throws(() => initErrorReporter({ ...ok, ...o }));
});
test('an error arrives, with tags and stack, without personal data or secrets', async () => {
  initErrorReporter({ dsn: `http://key@127.0.0.1:${server.address().port}/1`, appEnv: 'test', release: 'abcdef1', service: 'api', maxPerMinute: 5 });
  Sentry.getGlobalScope().setUser({ id: 'u_1', email: PII[0], ip_address: '203.0.113.9', username: 'jane' });
  Sentry.setExtra('body', PII[4]); Sentry.setContext('request_body', { x: PII[4] }); Sentry.setTag('email', PII[0]);
  Sentry.addBreadcrumb({ message: PII[4] });
  Sentry.getIsolationScope().setSDKProcessingMetadata({ normalizedRequest: { url: 'http://x.test/a?token=hunter2', data: PII[4], headers: { authorization: 'Bearer hunter2', cookie: 'sid=hunter2' } } });
  reportError(new Error(`failed for ${PII[0]} card ${PII[1]} key ${PII[2]} at https://x.test/a?token=${PII[3]} db postgres://u:${PII[3]}@db/x jwt ${PII[5]}`), { tags: { route: '/a', request_id: 'r1', email: PII[0] }, userId: 'u_1' });
  await flushErrors();
  assert.equal(events().length, 1);
  const raw = got.join('\n');
  for (const p of [...PII, '203.0.113.9', 'jane']) assert.ok(!raw.includes(p), `leaked ${p}`);
  const ev = JSON.parse(events()[0].split('\n')[2]);
  assert.equal(ev.environment, 'test'); assert.equal(ev.release, 'abcdef1');
  assert.deepEqual(ev.tags, { service: 'api', route: '/a', request_id: 'r1' });
  assert.deepEqual(ev.user, { id: 'u_1' });
  assert.ok(ev.exception.values[0].stacktrace.frames.length > 0);
});
test('expected errors are not sent; a flood is capped', async () => {
  const before = events().length;
  reportError(Object.assign(new Error('not found'), { expected: true }));
  await flushErrors(); assert.equal(events().length, before);
  for (let i = 0; i < 50; i++) reportError(new Error(`flood ${i}`));
  await flushErrors();
  assert.ok(events().length <= 5, String(events().length));
  for (const p of PII) assert.ok(!got.join('').includes(p));
});
test('scrubText keeps useful text', () => assert.equal(scrubText('timeout after 5000 ms in step 12'), 'timeout after 5000 ms in step 12'));
test.after(() => { server.closeAllConnections(); server.close(); });
