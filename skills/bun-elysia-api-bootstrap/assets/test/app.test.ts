import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app.js';
import { InvalidTokenError, VerifierUnavailableError, type TokenVerifier } from '../src/auth/token-verifier.js';
import { loadEnv } from '../src/env.js';
import type { Check } from '../src/plugins/health.js';

const base = { APP_ENV: 'test', AUTH_ISSUER: 'i', AUTH_AUDIENCE: 'a', AUTH_JWKS_URL: 'https://i/jwks' };
const verifier: TokenVerifier = {
  async verify(token) {
    if (token === 'down') throw new VerifierUnavailableError();
    if (token !== 'good') throw new InvalidTokenError();
    return { subject: 'u1', roles: [], scopes: [] };
  },
};
const build = (checks: Record<string, Check> = {}, env: Record<string, string> = {}) => {
  const app = createApp({ env: loadEnv({ ...base, ...env }), verifier, checks, log: () => {} });
  return (path: string, init: RequestInit = {}) =>
    app.handle(new Request(`http://localhost${path}`, { ...init, headers: { authorization: 'Bearer good', 'content-type': 'application/json', ...(init.headers as Record<string, string>) } }));
};
const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; requestId: string; details?: unknown } }).error;

describe('health', () => {
  test('live ignores dependencies; ready answers 503 and leaks no error text', async () => {
    const call = build({ db: async () => { throw new Error('postgres://user:secret@host'); } });
    expect((await call('/health/live', { headers: { authorization: '' } })).status).toBe(200);
    const res = await call('/health/ready');
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('secret');
  });
  test('ready is 200 when every check answers', async () => {
    expect((await build({ db: async () => 1 })('/health/ready')).status).toBe(200);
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
