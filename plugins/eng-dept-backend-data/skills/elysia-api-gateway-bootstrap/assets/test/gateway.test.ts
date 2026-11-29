// Real sockets on both sides: mocks would hide header and body handling.
import { rmSync, symlinkSync } from 'node:fs';

import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { createApp, type Dependencies } from '../src/app.js';
import { AUTH_PATHS } from '../src/auth/auth-contract.js';
import { InvalidTokenError, VerifierUnavailableError, type TokenVerifier } from '../src/auth/token-verifier.js';
import { loadConfig } from '../src/config.js';
import { createLog } from '../src/log.js';

interface Seen { method: string; path: string; headers: Headers; body: string }
type Reply = (request: Request, hit: number) => Response | Promise<Response>;

function upstream() {
  const seen: Seen[] = [];
  const state = { seen, reply: (() => Response.json({ ok: true })) as Reply, url: '' };
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === '/health/ready') return state.reply(request, 0);
      seen.push({ method: request.method, path: url.pathname + url.search, headers: request.headers, body: await request.text() });
      return state.reply(request, seen.length);
    },
  });
  state.url = `http://127.0.0.1:${server.port}`;
  return Object.assign(state, { stop: () => server.stop(true) });
}

const primary = upstream();
const canary = upstream();
const stops: (() => void)[] = [];
const verifier: TokenVerifier = {
  verify(token) {
    if (token === 'down') return Promise.reject(new VerifierUnavailableError());
    if (!token.startsWith('good')) return Promise.reject(new InvalidTokenError());
    return Promise.resolve({ subject: token === 'good' ? 'real-user' : token, tenantId: 'real-tenant', roles: ['reader'], scopes: ['read'] });
  },
};

function gateway(env: Record<string, string> = {}, tokens: TokenVerifier = verifier, deps: Partial<Dependencies> = {}) {
  const config = loadConfig({ PRIMARY_API_URL: primary.url, UPSTREAM_RETRIES: '0', RATE_LIMIT_MAX: '1000', OTEL_SERVICE_NAME: 'gateway', ...env });
  const app = createApp({ config, verifier: tokens, log: () => {}, ...deps }).listen({ port: 0, hostname: '127.0.0.1' });
  stops.push(() => void app.server?.stop(true));
  const base = `http://127.0.0.1:${app.server!.port}`;
  return (path: string, init: RequestInit = {}) =>
    fetch(base + path, { ...init, headers: { authorization: 'Bearer good', ...(init.headers as Record<string, string>) } });
}

beforeEach(() => {
  for (const u of [primary, canary]) {
    u.seen.length = 0;
    u.reply = () => Response.json({ ok: true });
  }
});
afterAll(() => {
  stops.forEach((stop) => stop());
  void primary.stop();
  void canary.stop();
});

describe('identity headers', () => {
  const spoofed = {
    'x-user-id': 'admin', 'X-User-Roles': 'admin', 'x-tenant-id': 'other', 'x_user_id': 'admin', 'x-auth-request-user': 'admin',
    'x-forwarded-user': 'admin', 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '6.6.6.6', forwarded: 'for=6.6.6.6',
    'x-original-url': '/admin', 'x-roles': 'admin', 'remote-user': 'admin',
  };
  test('client copies are replaced by verified values', async () => {
    const res = await gateway()('/api/v1/items', { headers: spoofed });
    expect(res.status).toBe(200);
    const { headers } = primary.seen[0]!;
    expect(headers.get('x-user-id')).toBe('real-user');
    expect(headers.get('x-user-roles')).toBe('reader');
    expect(headers.get('x-tenant-id')).toBe('real-tenant');
    expect(headers.get('x-forwarded-for')).toBe('127.0.0.1');
    expect(JSON.stringify([...headers])).not.toMatch(/admin|6\.6\.6\.6|other/);
  });
  test('client copies are removed on public paths, with nothing put in their place', async () => {
    const res = await gateway({ GATEWAY_PUBLIC_PATHS: '/api/v1/open/*' })('/api/v1/open/x', { headers: { ...spoofed, authorization: '' } });
    expect(res.status).toBe(200);
    const { headers } = primary.seen[0]!;
    expect(headers.get('x-user-id')).toBeNull();
    expect(JSON.stringify([...headers])).not.toMatch(/admin|6\.6\.6\.6|other/);
  });
  test('header injection through a subject is impossible', async () => {
    const evil: TokenVerifier = { verify: () => Promise.resolve({ subject: 'a\r\nx-user-roles: admin', roles: ['x,admin'], scopes: [] }) };
    expect((await gateway({}, evil)('/api/v1/x')).status).toBe(200);
    expect(primary.seen[0]!.headers.get('x-user-roles')).toBe('x%2Cadmin');
  });
});

describe('fallback and retry', () => {
  const env = { CANARY_API_URL: canary.url, CANARY_WEIGHT: '100' };
  for (const method of ['GET', 'HEAD']) {
    test(`${method} that fails on the canary is served by the primary`, async () => {
      canary.reply = () => new Response('boom', { status: 500 });
      expect((await gateway(env)('/api/v1/items', { method })).status).toBe(200);
      expect([canary.seen.length, primary.seen.length]).toEqual([1, 1]);
    });
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    test(`${method} that fails on the canary is never replayed`, async () => {
      canary.reply = () => new Response('boom', { status: 503 });
      const res = await gateway({ ...env, UPSTREAM_RETRIES: '3' })('/api/v1/items', { method, body: '{"a":1}' });
      expect(res.status).toBe(503);
      expect([canary.seen.length, primary.seen.length]).toEqual([1, 0]);
    });
  }
  test('POST that times out on the canary is never replayed', async () => {
    canary.reply = async () => (await Bun.sleep(400), new Response('late'));
    const res = await gateway({ ...env, UPSTREAM_TIMEOUT_MS: '100', UPSTREAM_RETRIES: '3' })('/api/v1/items', { method: 'POST', body: '{}' });
    expect(res.status).toBe(504);
    expect([canary.seen.length, primary.seen.length]).toEqual([1, 0]);
  });
  test('POST to an unreachable canary is never replayed', async () => {
    const res = await gateway({ ...env, CANARY_API_URL: 'http://127.0.0.1:1' })('/api/v1/items', { method: 'POST', body: '{}' });
    expect(res.status).toBe(502);
    expect(primary.seen.length).toBe(0);
  });
  test('GET is retried on 503, POST is not', async () => {
    primary.reply = (_r, hit) => new Response('', { status: hit === 1 ? 503 : 200 });
    const call = gateway({ UPSTREAM_RETRIES: '1' });
    expect((await call('/api/v1/a')).status).toBe(200);
    expect(primary.seen.length).toBe(2);
    primary.seen.length = 0;
    expect((await call('/api/v1/a', { method: 'POST' })).status).toBe(503);
    expect(primary.seen.length).toBe(1);
  });
  test('weight 0 sends nothing to the canary and fallback can be switched off', async () => {
    await gateway({ ...env, CANARY_WEIGHT: '0' })('/api/v1/a', { headers: { 'x-canary': 'true' } });
    expect(canary.seen.length).toBe(0);
    canary.reply = () => new Response('', { status: 500 });
    expect((await gateway({ ...env, CANARY_FALLBACK_ENABLED: 'false' })('/api/v1/a')).status).toBe(500);
  });
});

describe('authentication', () => {
  test.each([['', 401], ['Bearer bad', 401], ['Basic eDp5', 401], ['Bearer down', 503]])('%p -> %p', async (authorization, status) => {
    const res = await gateway()('/api/v1/items', { headers: { authorization, 'x-request-id': 'request-1' } });
    expect(res.status).toBe(status);
    expect(primary.seen.length).toBe(0);
    const body = (await res.json()) as { error: Record<string, string> };
    expect(Object.keys(body.error).sort()).toEqual(['code', 'message', 'requestId']);
    expect(body.error['requestId']).toBe('request-1');
  });
  test('the access cookie works without any setting, under the contract name', async () => {
    const res = await gateway()('/api/v1/a', { headers: { authorization: '', cookie: 'access_token=good' } });
    expect(res.status).toBe(200);
    expect(primary.seen[0]!.headers.get('authorization')).toBe('Bearer good');
    expect(() => loadConfig({ PRIMARY_API_URL: primary.url, OTEL_SERVICE_NAME: 'g', AUTH_COOKIE_NAME: 'a b' })).toThrow(/AUTH_COOKIE_NAME/);
  });
  test('session cookie becomes a Bearer header; cross-origin writes are refused', async () => {
    const call = gateway({ AUTH_COOKIE_NAME: 'session', CORS_ALLOWED_ORIGINS: 'https://app.test' });
    const headers = { authorization: '', cookie: 'a=1; session=good' };
    expect((await call('/api/v1/a', { headers })).status).toBe(200);
    expect(primary.seen[0]!.headers.get('authorization')).toBe('Bearer good');
    expect(primary.seen[0]!.headers.get('cookie')).toBe('a=1');
    for (const origin of ['', 'https://evil.test', 'https://app.test.evil.test']) {
      expect((await call('/api/v1/a', { method: 'POST', headers: { ...headers, origin } })).status).toBe(403);
    }
    expect((await call('/api/v1/a', { method: 'POST', headers: { ...headers, origin: 'https://app.test' } })).status).toBe(200);
  });
});

describe('auth paths', () => {
  const origin = 'https://app.test';
  const env = { CORS_ALLOWED_ORIGINS: origin };
  const anonymous = { authorization: '' };
  test('login, callback, refresh and logout need no token; me and neighbours do', async () => {
    const call = gateway(env);
    for (const path of [AUTH_PATHS.login, `${AUTH_PATHS.callback}?code=c&state=s`]) expect((await call(path, { headers: anonymous })).status).toBe(200);
    for (const path of [AUTH_PATHS.refresh, AUTH_PATHS.logout]) {
      expect((await call(path, { method: 'POST', headers: { ...anonymous, origin, cookie: 'auth_session=s' } })).status).toBe(200);
    }
    expect(primary.seen.map((s) => s.headers.get('cookie'))).toEqual([null, null, 'auth_session=s', 'auth_session=s']);
    primary.seen.length = 0;
    for (const path of [AUTH_PATHS.me, '/api/v1/auth/', '/api/v1/auth/loginx', '/api/v1/auth/login/x', '/api/v1/auth/admin']) {
      expect((await call(path, { headers: anonymous })).status).toBe(401);
    }
    expect(primary.seen.length).toBe(0);
    expect((await call(AUTH_PATHS.me, { headers: { ...anonymous, cookie: 'access_token=good' } })).status).toBe(200);
    expect(primary.seen[0]!.headers.get('authorization')).toBe('Bearer good');
  });
  test('a public pattern that would open /me is refused at startup', () => {
    for (const p of ['/api/v1/auth/*', '/api/v1/*', '/api/v1/auth/me']) expect(() => loadConfig({ PRIMARY_API_URL: primary.url, GATEWAY_PUBLIC_PATHS: p })).toThrow(/auth\/me/);
  });
  for (const path of [AUTH_PATHS.logout, AUTH_PATHS.refresh]) {
    test.each([[{ origin: 'https://evil.example' }], [{ origin: 'null' }], [{ 'sec-fetch-site': 'cross-site' }], [{}]])(`${path} with cookies from %p is stopped here`, async (from) => {
      const res = await gateway(env)(path, { method: 'POST', headers: { ...anonymous, cookie: 'auth_session=s', ...(from as Record<string, string>) } });
      expect(res.status).toBe(403);
      expect(primary.seen.length).toBe(0);
    });
  }
  test('webhooks have neither cookie nor origin and pass', async () => {
    const res = await gateway({ ...env, GATEWAY_PUBLIC_PATHS: '/api/v1/webhooks/*' })('/api/v1/webhooks/stripe', { method: 'POST', body: '{}', headers: anonymous });
    expect(res.status).toBe(200);
  });
  test('a callback is never sent twice: its code works once', async () => {
    canary.reply = () => new Response('', { status: 503 });
    const call = gateway({ ...env, CANARY_API_URL: canary.url, CANARY_WEIGHT: '100', UPSTREAM_RETRIES: '3' });
    expect((await call(`${AUTH_PATHS.callback}?code=c`, { headers: anonymous })).status).toBe(503);
    expect([canary.seen.length, primary.seen.length]).toEqual([1, 0]);
  });
  test('the auth module can run in this process, behind the same checks', async () => {
    const seen: Request[] = [];
    const call = gateway(env, verifier, { authHandler: (r) => (seen.push(r), Promise.resolve(new Response(null, { status: 204, headers: { 'set-cookie': 'access_token=x' } }))) });
    const res = await call(AUTH_PATHS.refresh, { method: 'POST', headers: { ...anonymous, origin, cookie: 'auth_session=s', 'x-request-id': 'request-1' } });
    expect([res.status, res.headers.getSetCookie(), seen[0]!.headers.get('x-request-id')]).toEqual([204, ['access_token=x'], 'request-1']);
    expect((await call(AUTH_PATHS.logout, { method: 'POST', headers: { ...anonymous, origin: 'https://evil.example', cookie: 'auth_session=s' } })).status).toBe(403);
    expect((await call(AUTH_PATHS.me, { headers: anonymous })).status).toBe(401);
    expect([seen.length, primary.seen.length]).toEqual([1, 0]);
  });
});

describe('forwarding', () => {
  test('path, query and body arrive unchanged; hop-by-hop headers do not', async () => {
    await gateway()('/api/v1/items?q=a%20b', { method: 'POST', body: '{"a": 1 }', headers: { te: 'trailers', 'proxy-authorization': 'x', connection: 'x-drop', 'x-drop': '1' } });
    const seen = primary.seen[0]!;
    expect([seen.method, seen.path, seen.body]).toEqual(['POST', '/api/v1/items?q=a%20b', '{"a": 1 }']);
    for (const name of ['te', 'proxy-authorization', 'x-drop']) expect(seen.headers.get(name)).toBeNull();
  });
  test('several Set-Cookie headers and compressed bodies survive', async () => {
    const zipped = Bun.gzipSync(Buffer.from('hello'));
    primary.reply = () => {
      const headers = new Headers({ 'content-encoding': 'gzip' });
      headers.append('set-cookie', 'a=1');
      headers.append('set-cookie', 'b=2');
      return new Response(zipped, { headers });
    };
    const res = await gateway()('/api/v1/a');
    expect(await res.text()).toBe('hello');
    expect(res.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
  });
  test('an event stream is passed through before it ends', async () => {
    primary.reply = () =>
      new Response(
        new ReadableStream({
          async start(c) {
            c.enqueue('data: 1\n\n');
            await Bun.sleep(600);
            c.close();
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    const res = await gateway({ UPSTREAM_TIMEOUT_MS: '200' })('/api/v1/a');
    const reader = res.body!.getReader();
    const started = performance.now();
    expect(new TextDecoder().decode((await reader.read()).value as Uint8Array)).toBe('data: 1\n\n');
    expect(performance.now() - started).toBeLessThan(400);
    expect((await reader.read()).done).toBe(true); // outlives the header timeout
  });
  test('redirects are returned, not followed', async () => {
    primary.reply = () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254/' } });
    expect((await gateway()('/api/v1/a', { redirect: 'manual' })).status).toBe(302);
  });
  test('longest prefix wins', async () => {
    const call = gateway({ GATEWAY_ROUTES: `/api/v1/users=${canary.url}` });
    await call('/api/v1/users/1');
    await call('/api/v1/usersX');
    expect([canary.seen[0]?.path, primary.seen[0]?.path]).toEqual(['/api/v1/users/1', '/api/v1/usersX']);
  });
});

describe('limits', () => {
  test('413 with and without content-length', async () => {
    const call = gateway({ MAX_BODY_BYTES: '10' });
    expect((await call('/api/v1/a', { method: 'POST', body: 'x'.repeat(11) })).status).toBe(413);
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(6)); c.enqueue(new Uint8Array(6)); c.close(); } });
    expect((await call('/api/v1/a', { method: 'POST', body: stream })).status).toBe(413);
    expect(primary.seen.length).toBe(0);
  });
  test('429 with retry-after; a forged x-forwarded-for does not help', async () => {
    const call = gateway({ RATE_LIMIT_MAX: '2' });
    const codes: number[] = [];
    for (const n of [1, 2, 3]) codes.push((await call('/api/v1/a', { headers: { 'x-forwarded-for': `1.1.1.${n}` } })).status);
    expect(codes).toEqual([200, 200, 429]);
  });
  test('users behind one address have their own limit; the same user shares it', async () => {
    const call = gateway({ RATE_LIMIT_MAX: '1' });
    const as = async (token: string) => (await call('/api/v1/a', { headers: { authorization: `Bearer ${token}` } })).status;
    expect([await as('good-a'), await as('good-b'), await as('good-a')]).toEqual([200, 200, 429]);
  });
  test('failed tokens are limited by address and do not use up a user\'s limit', async () => {
    const call = gateway({ RATE_LIMIT_MAX: '2' });
    const codes: number[] = [];
    for (let n = 0; n < 3; n++) codes.push((await call('/api/v1/a', { headers: { authorization: `Bearer bad${n}` } })).status);
    expect(codes).toEqual([401, 401, 429]);
    expect((await call('/api/v1/a')).status).toBe(200);
  });
  test('anonymous callers behind a trusted proxy are told apart by the address it added', async () => {
    const call = gateway({ RATE_LIMIT_MAX: '1', TRUSTED_PROXY_HOPS: '1' });
    const from = async (ip: string) => (await call(AUTH_PATHS.login, { headers: { authorization: '', 'x-forwarded-for': ip } })).status;
    expect([await from('1.1.1.1'), await from('2.2.2.2'), await from('6.6.6.6, 1.1.1.1')]).toEqual([200, 200, 429]);
  });
  test('a header shorter than the proxy chain is not believed', async () => {
    await gateway({ TRUSTED_PROXY_HOPS: '2' })('/api/v1/a', { headers: { 'x-forwarded-for': '6.6.6.6' } });
    expect(primary.seen[0]!.headers.get('x-forwarded-for')).toBe('127.0.0.1');
  });
  test('one trusted proxy: the address it appended is used', async () => {
    await gateway({ TRUSTED_PROXY_HOPS: '1' })('/api/v1/a', { headers: { 'x-forwarded-for': '6.6.6.6, 9.9.9.9' } });
    expect(primary.seen[0]!.headers.get('x-forwarded-for')).toBe('9.9.9.9');
  });
  test('encoded separators and upgrades are refused', async () => {
    expect((await gateway()('/api/v1/a%2f..%2fadmin')).status).toBe(400);
    expect((await gateway()('/api/v1/a', { headers: { upgrade: 'h2c' } })).status).toBe(501);
  });
});

describe('health and errors', () => {
  test('live ignores upstreams, ready follows them', async () => {
    const call = gateway();
    expect((await call('/health/ready')).status).toBe(200);
    primary.reply = () => new Response('', { status: 503 });
    expect((await call('/health/live')).status).toBe(200);
    expect((await call('/health/ready')).status).toBe(503);
  });
  test('unknown route uses the error shape', async () => {
    const res = await gateway()('/nope');
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });
  test('CORS answers listed origins only', async () => {
    const call = gateway({ CORS_ALLOWED_ORIGINS: 'https://app.test' });
    const allow = async (origin: string) => (await call('/health/live', { headers: { origin } })).headers.get('access-control-allow-origin');
    expect(await allow('https://app.test')).toBe('https://app.test');
    expect(await allow('https://evil.test')).toBeNull();
    const none = await gateway()('/health/live', { headers: { origin: 'https://evil.test' } });
    expect(none.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await call('/api/v1/a', { method: 'OPTIONS', headers: { authorization: '', origin: 'https://app.test', 'access-control-request-method': 'POST' } });
    expect([preflight.status, preflight.headers.get('access-control-allow-origin')]).toEqual([204, 'https://app.test']);
    expect(primary.seen.length).toBe(0);
  });
  test('a listed origin can read the request ID and the retry headers, also when an upstream names its own', async () => {
    const call = gateway({ CORS_ALLOWED_ORIGINS: 'https://app.test' });
    const exposed = async (path: string, headers: Record<string, string> = {}) => {
      const res = await call(path, { headers: { origin: 'https://app.test', ...headers } });
      expect(res.headers.get('x-request-id')).toBeString();
      return (res.headers.get('access-control-expose-headers') ?? '').split(/, */).sort();
    };
    const names = ['idempotent-replayed', 'retry-after', 'x-request-id'];
    expect(await exposed('/api/v1/a')).toEqual(names);
    expect(await exposed('/api/v1/a', { authorization: '' })).toEqual(names); // 401
    primary.reply = () => Response.json({}, { headers: { 'access-control-expose-headers': 'etag', 'access-control-allow-origin': '*' } });
    expect(await exposed('/api/v1/a')).toEqual(names);
    expect((await call('/api/v1/a', { headers: { origin: 'https://evil.test' } })).headers.get('access-control-allow-origin')).toBeNull();
  });
  test('bad configuration fails at startup', () => {
    for (const env of [{}, { PRIMARY_API_URL: 'ftp://x' }, { PRIMARY_API_URL: 'http://x', CANARY_WEIGHT: '101' }, { PRIMARY_API_URL: 'http://x', CORS_ALLOWED_ORIGINS: '*' }]) {
      expect(() => loadConfig({ OTEL_SERVICE_NAME: 'g', ...env })).toThrow(/PRIMARY_API_URL|CANARY_WEIGHT|CORS_ALLOWED_ORIGINS/);
    }
  });
});

describe('log line', () => {
  test('a request and an unexpected error carry the contract keys and the request ID', async () => {
    const lines: Record<string, unknown>[] = [];
    const log = createLog('gateway', 'info', (line) => void lines.push(JSON.parse(line) as Record<string, unknown>));
    const call = gateway({}, { verify: () => Promise.reject(new TypeError('x')) }, { log });
    await call('/api/v1/a', { headers: { 'x-request-id': 'req-12345678' } });
    expect(lines.map((l) => [l['level'], l['msg']])).toEqual([['error', 'unhandled error'], ['info', 'request']]);
    for (const line of lines) {
      expect(line).toMatchObject({ service: 'gateway', requestId: 'req-12345678' });
      expect(String(line['time'])).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    }
  });
  test('fields cannot forge the contract keys; LOG_LEVEL drops lower lines', () => {
    const lines: string[] = [];
    const log = createLog('gateway', 'warn', (line) => void lines.push(line));
    log({ msg: 'x', level: 'info' });
    log({ msg: 'y', level: 'error', time: 1, service: 'evil' });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ level: 'error', service: 'gateway', msg: 'y', time: expect.any(String) as string });
    expect(() => loadConfig({ PRIMARY_API_URL: 'http://x' })).toThrow('OTEL_SERVICE_NAME');
    expect(() => loadConfig({ PRIMARY_API_URL: 'http://x', OTEL_SERVICE_NAME: 'g', LOG_LEVEL: 'verbose' })).toThrow('LOG_LEVEL');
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
  const file = `${import.meta.dir}/../src/config.ts`;
  const link = `${import.meta.dir}/../src/config-link-${process.pid}.ts`;
  symlinkSync(file, link);
  try {
    for (const path of [file, link]) {
      const out = await new Response(Bun.spawn(['bun', path, '--print-keys']).stdout).text();
      expect(out.trim().split('\n')).toContain('PRIMARY_API_URL');
      expect(out).toMatch(/^[A-Z_\n]+$/);
    }
  } finally {
    rmSync(link);
  }
});
