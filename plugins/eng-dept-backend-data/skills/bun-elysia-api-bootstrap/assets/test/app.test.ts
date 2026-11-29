import { rmSync, symlinkSync } from 'node:fs';

import { describe, expect, test } from 'bun:test';

import { createApp } from '../src/app.js';
import { InvalidTokenError, VerifierUnavailableError, type TokenVerifier } from '../src/auth/token-verifier.js';
import { loadEnv } from '../src/env.js';
import { createLog, type Log } from '../src/log.js';
import type { Check } from '../src/plugins/health.js';

const base = { APP_ENV: 'test', AUTH_ISSUER: 'i', AUTH_AUDIENCE: 'a', AUTH_JWKS_URL: 'https://i/jwks', OTEL_SERVICE_NAME: 'api' };
const verifier: TokenVerifier = {
  verify(token) {
    if (token === 'down') return Promise.reject(new VerifierUnavailableError());
    if (token !== 'good') return Promise.reject(new InvalidTokenError());
    return Promise.resolve({ subject: 'u1', roles: [], scopes: [] });
  },
};
const build = (checks: Record<string, Check> = {}, env: Record<string, string> = {}, log: Log = () => {}) => {
  const app = createApp({ env: loadEnv({ ...base, ...env }), verifier, checks, log });
  return (path: string, init: RequestInit = {}) =>
    app.handle(new Request(`http://localhost${path}`, { ...init, headers: { authorization: 'Bearer good', 'content-type': 'application/json', ...(init.headers as Record<string, string>) } }));
};
const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; requestId: string; details?: unknown } }).error;

describe('health', () => {
  test('live ignores dependencies; ready answers 503 and leaks no error text', async () => {
    const call = build({ db: () => Promise.reject(new Error('postgres://user:secret@host')) });
    expect((await call('/health/live', { headers: { authorization: '' } })).status).toBe(200);
    const res = await call('/health/ready');
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('secret');
  });
  test('ready is 200 when every check answers', async () => {
    expect((await build({ db: () => Promise.resolve(1) })('/health/ready')).status).toBe(200);
  });
  test('a hanging dependency counts as down', async () => {
    const started = performance.now();
    expect((await build({ db: () => new Promise(() => {}) })('/health/ready')).status).toBe(503);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('auth', () => {
  test.each([['', 401], ['Bearer bad', 401], ['Bearer down', 503], ['Bearer good', 200]])('%p -> %p', async (authorization, status) => {
    expect((await build()('/api/v1/me', { headers: { authorization } })).status).toBe(status);
  });
  test('/me has the contract shape', async () => {
    expect(await (await build()('/api/v1/me')).json()).toEqual({ sub: 'u1', tenant_id: null, roles: [], scope: '' });
  });
  test('x-user-id from the client is not an identity', async () => {
    const res = await build()('/api/v1/me', { headers: { authorization: '', 'x-user-id': 'admin' } });
    expect(res.status).toBe(401);
  });
});

describe('error shape', () => {
  test('unknown route, bad JSON, invalid body, unknown field', async () => {
    const post = (body: string) => build()('/api/v1/echo', { method: 'POST', body });
    expect(await errorOf(await build()('/nope'))).toMatchObject({ code: 'NOT_FOUND' });
    const malformed = await post('{');
    expect([malformed.status, (await errorOf(malformed)).code]).toEqual([400, 'MALFORMED_BODY']);
    const invalid = await post('{"name":"","count":-1}');
    expect(invalid.status).toBe(422);
    expect(JSON.stringify((await errorOf(invalid)).details)).toContain('count');
    expect((await post('{"name":"a","count":1,"admin":true}')).status).toBe(422);
    expect((await post('{"name":"a","count":1}')).status).toBe(200);
  });
  test('strings are not turned into numbers', async () => {
    const res = await build()('/api/v1/echo', { method: 'POST', body: '{"name":"a","count":"1"}' });
    expect(res.status).toBe(422);
  });
  test('request id: kept when well formed, replaced otherwise, same in header and body', async () => {
    const kept = await build()('/nope', { headers: { 'x-request-id': 'abcdefgh-1' } });
    expect(kept.headers.get('x-request-id')).toBe('abcdefgh-1');
    expect((await errorOf(kept)).requestId).toBe('abcdefgh-1');
    const replaced = await build()('/nope', { headers: { 'x-request-id': 'bad id {}' } });
    expect(replaced.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect((await build()('/health/live')).headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

test('docs are off unless enabled', async () => {
  expect((await build()('/api/docs/json')).status).toBe(404);
  const res = await build({}, { OPENAPI_ENABLED: 'true' })('/api/docs/json');
  expect(res.status).toBe(200);
  expect(Object.keys(((await res.json()) as { paths: object }).paths)).toContain('/api/v1/echo');
});
test('startup fails on missing or bad variables, without printing values', () => {
  expect(() => loadEnv({})).toThrow(/APP_ENV/);
  expect(() => loadEnv({ ...base, PORT: 'secret-value' })).toThrow(/PORT/);
  expect(() => loadEnv({ ...base, PORT: 'secret-value' })).not.toThrow(/secret-value/);
  expect(loadEnv({ ...base }).PORT).toBe(3002);
});

describe('log line', () => {
  const lines: Record<string, unknown>[] = [];
  const collect = createLog('api', 'info', (line) => void lines.push(JSON.parse(line) as Record<string, unknown>));
  const contract = (line: Record<string, unknown> | undefined, level: string) => {
    expect(line).toMatchObject({ level, service: 'api', msg: expect.any(String) as string });
    expect(String(line?.['time'])).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  };
  test('a request and an unexpected error carry the contract keys and the request ID', async () => {
    lines.length = 0;
    const app = createApp({ env: loadEnv(base), verifier: { verify: () => Promise.reject(new TypeError('x')) }, checks: {}, log: collect }).listen({ port: 0, hostname: '127.0.0.1' });
    const get = (path: string) => fetch(`http://127.0.0.1:${app.server?.port}${path}`, { headers: { authorization: 'Bearer good', 'x-request-id': 'req-12345678' } });
    await get('/health/live');
    await get('/api/v1/me');
    await Bun.sleep(50); // the request line is written after the response
    await app.server?.stop(true);
    expect(lines.map((l) => l['msg'])).toEqual(['request', 'unhandled error', 'request']);
    contract(lines[0], 'info');
    contract(lines[1], 'error');
    for (const line of lines) expect(line['requestId']).toBe('req-12345678');
  });
  test('fields cannot forge the contract keys; LOG_LEVEL drops lower lines', () => {
    lines.length = 0;
    collect({ msg: 'x', time: 1, service: 'evil', level: 'toString' });
    collect({ msg: 'y', level: 'debug' });
    expect(lines).toHaveLength(1);
    contract(lines[0], 'info');
    expect(() => loadEnv({ ...base, LOG_LEVEL: 'verbose' })).toThrow('LOG_LEVEL');
    expect(() => loadEnv({ ...base, OTEL_SERVICE_NAME: '' })).toThrow('OTEL_SERVICE_NAME');
  });
  test('BigInt, loops and unreadable values do not throw; of an error only name, message, stack and code are written', () => {
    const written: string[] = [];
    const write = createLog('svc', 'info', (line) => void written.push(line));
    const loop: Record<string, unknown> = { a: 1 };
    loop['self'] = loop;
    const shared = { b: 2 };
    const err = Object.assign(new TypeError('boom'), { code: 'E1', config: { headers: 'CANARY' }, toJSON: () => ({ config: 'CANARY' }) });
    write({ msg: 'x', big: 10n, loop, one: shared, two: [shared], err, nested: [{ err }] });
    write({ msg: 'y', bad: { toJSON: () => { throw new Error('CANARY'); } } });
    write({ msg: err });
    const [x, y, z] = written.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(x).toMatchObject({ msg: 'x', big: '10', loop: { a: 1, self: '[Circular]' }, one: { b: 2 }, two: [{ b: 2 }], err: { name: 'TypeError', message: 'boom', code: 'E1' } });
    expect(Object.keys(x?.['err'] as object).sort()).toEqual(['code', 'message', 'name', 'stack']);
    expect((x?.['nested'] as { err: unknown }[])[0]?.err).toEqual(x?.['err']);
    expect(y).toMatchObject({ level: 'info', service: 'svc', msg: 'y', time: expect.any(String) as string });
    expect(z).toMatchObject({ msg: 'boom', err: { name: 'TypeError', code: 'E1' } });
    expect(written.join('')).not.toContain('CANARY');
  });
});

test('--print-keys lists the variables, also through a symlink', async () => {
  const file = `${import.meta.dir}/../src/env.ts`;
  const link = `${import.meta.dir}/../src/env-link-${process.pid}.ts`;
  symlinkSync(file, link);
  try {
    for (const path of [file, link]) {
      const out = await new Response(Bun.spawn(['bun', path, '--print-keys']).stdout).text();
      expect(out.trim().split('\n')).toContain('OTEL_SERVICE_NAME');
      expect(out).toMatch(/^[A-Z_\n]+$/);
    }
  } finally {
    rmSync(link);
  }
});
