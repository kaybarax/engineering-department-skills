import { readFileSync } from 'node:fs';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { AUTH_PATHS, authCookieName, cookieWriteAllowed, safeReturnPath } from '../src/auth-contract';
import { createAuthModule } from '../src/auth-module';
import { loadAuthConfig } from '../src/config';
import { contractLog } from '../src/log';
import { createSealing } from '../src/sealing';
import { MemorySessionStore } from '../src/session-store';
import { VerifierUnavailableError, createTokenVerifier } from '../src/token-verifier';
import { authModuleFromEnv } from '../src/wire';
import { Browser } from './browser';
import { CLIENT, startProvider } from './fake-provider';

const APP = 'https://app.example';
const schema = new Ajv2020().addSchema(JSON.parse(readFileSync(new URL('../src/auth-contract.schema.json', import.meta.url), 'utf8')) as Record<string, unknown>, 'contract');
let provider: Awaited<ReturnType<typeof startProvider>>;
let clock = Date.now();
let logs: Record<string, unknown>[] = [];

beforeAll(async () => {
  provider = await startProvider();
});
afterAll(() => provider.stop());
beforeEach(() => {
  clock = Date.now();
  logs = [];
  Object.assign(provider.state, {
    nonce: undefined, accessAudience: CLIENT.audience, accessSubject: 'user-1', rogueIdToken: false, expiresIn: 300, tokenStatus: 200, jwksStatus: 200, padding: '', refreshCalls: 0, revoked: [],
  });
});

const env = (over: Record<string, string> = {}) => ({
  APP_ENV: 'test', AUTH_ISSUER: provider.state.issuer, AUTH_AUDIENCE: CLIENT.audience, AUTH_JWKS_URL: `${provider.state.issuer}/jwks`,
  AUTH_CLIENT_ID: CLIENT.id, AUTH_CLIENT_SECRET: CLIENT.secret, PUBLIC_BASE_URL: APP, AUTH_SESSION_KEY: Buffer.alloc(32, 7).toString('base64url'), ...over,
});

function start(over: Record<string, string> = {}, sessions = new MemorySessionStore(), outage = { verifier: false }) {
  const config = loadAuthConfig(env(over));
  const real = createTokenVerifier({ issuer: config.issuer, audience: CLIENT.audience, jwksUrl: `${provider.state.issuer}/jwks` });
  const verifier = {
    verify: async (token: string) => {
      if (outage.verifier) throw new VerifierUnavailableError('down');
      return real.verify(token);
    },
  };
  const module = createAuthModule({ config, verifier, sessions, log: (e) => logs.push(e), now: () => clock });
  return new Browser(module.handle, APP);
}
async function begin(browser: Browser, returnTo = '/account?tab=1') {
  const res = await browser.request(`${AUTH_PATHS.login}?return_to=${encodeURIComponent(returnTo)}`);
  expect(res.status).toBe(303);
  return res.headers.get('location')!;
}
async function signIn(browser: Browser, returnTo?: string) {
  const back = provider.approve(await begin(browser, returnTo));
  return browser.request(`${AUTH_PATHS.callback}?${back.toString()}`);
}
const write = (browser: Browser, path: string, headers: Record<string, string> = { origin: APP }) => browser.request(path, { method: 'POST', headers });
const hasAccess = (browser: Browser) => browser.jar.has('access_token');

describe('login', () => {
  test('authorization request uses code, S256, state, nonce and the exact redirect URI', async () => {
    const q = new URL(await begin(start({ AUTH_AUTHORIZATION_PARAMS: 'audience=api' }))).searchParams;
    expect(Object.fromEntries(q)).toMatchObject({
      response_type: 'code', client_id: 'web', scope: 'openid', code_challenge_method: 'S256', redirect_uri: `${APP}/api/v1/auth/callback`, audience: 'api',
    });
    expect(q.get('state')!.length).toBeGreaterThan(30);
    expect(q.get('nonce')!.length).toBeGreaterThan(30);
  });
  test('signs in, returns to the path, and /me matches the schema', async () => {
    const browser = start();
    const res = await signIn(browser);
    expect([res.status, res.headers.get('location')]).toEqual([303, `${APP}/account?tab=1`]);
    const me = await browser.request(AUTH_PATHS.me);
    const body: unknown = await me.json();
    expect(body).toEqual({ sub: 'user-1', tenant_id: 't1', roles: ['reader'], scope: 'read write' });
    expect(schema.validate('contract#/$defs/Me', body)).toBe(true);
    expect(me.headers.get('cache-control')).toBe('no-store');
  });
  test('cookies: HttpOnly, Secure, SameSite, path-limited session, login cookie removed', async () => {
    const browser = start();
    await signIn(browser);
    expect(browser.lines.every((l) => l.includes('; HttpOnly') && l.includes('; Secure') && !l.includes('Domain='))).toBe(true);
    const line = (name: string) => browser.lines.findLast((l) => l.startsWith(`${name}=`))!;
    expect(line('access_token')).toMatch(/; Path=\/; Max-Age=(299|300); HttpOnly; SameSite=Lax/);
    expect(line('__Secure-auth_session')).toMatch(/; Path=\/api\/v1\/auth; Max-Age=\d+; HttpOnly; SameSite=Strict/);
    expect([...browser.jar.keys()].sort()).toEqual(['__Secure-auth_session', 'access_token']);
    expect(JSON.stringify(browser.lines)).not.toContain('refresh');
  });
  test('one setting renames the access cookie', async () => {
    const browser = start({ AUTH_COOKIE_NAME: '__Host-session' });
    await signIn(browser);
    expect(browser.jar.has('__Host-session')).toBe(true);
    expect((await browser.request(AUTH_PATHS.me)).status).toBe(200);
  });
  test('two logins in parallel tabs both finish', async () => {
    const browser = start();
    const [a, b] = [await begin(browser, '/a'), await begin(browser, '/b')];
    expect((await browser.request(`${AUTH_PATHS.callback}?${provider.approve(a).toString()}`)).headers.get('location')).toBe(`${APP}/a`);
    expect((await browser.request(`${AUTH_PATHS.callback}?${provider.approve(b).toString()}`)).headers.get('location')).toBe(`${APP}/b`);
  });
});

describe('hostile callbacks', () => {
  const expectRefused = (browser: Browser, res: Response, code: string) => {
    expect([res.status, res.headers.get('location')]).toEqual([303, `${APP}/login?error=${code}`]);
    expect(hasAccess(browser)).toBe(false);
  };
  test('state from another browser (login CSRF)', async () => {
    const victim = start();
    expectRefused(victim, await victim.request(`${AUTH_PATHS.callback}?${provider.approve(await begin(start())).toString()}`), 'state_mismatch');
  });
  test('changed, missing and oversized state', async () => {
    const browser = start();
    const back = provider.approve(await begin(browser));
    const state = back.get('state')!;
    for (const wrong of [`${state.slice(0, 16)}${'x'.repeat(state.length - 16)}`, '', 'a'.repeat(5000), 'x;y=z']) {
      back.set('state', wrong);
      expectRefused(browser, await browser.request(`${AUTH_PATHS.callback}?${back.toString()}`), 'state_mismatch');
    }
  });
  test('login older than ten minutes', async () => {
    const browser = start();
    const back = provider.approve(await begin(browser));
    clock += 601_000;
    expectRefused(browser, await browser.request(`${AUTH_PATHS.callback}?${back.toString()}`), 'state_mismatch');
  });
  test('wrong nonce', async () => {
    const browser = start();
    provider.state.nonce = 'other-nonce';
    expectRefused(browser, await signIn(browser), 'login_failed');
    expect(JSON.stringify(logs)).toContain('unexpected JWT claim value');
  });
  test('ID token signed by another key', async () => {
    const browser = start();
    provider.state.rogueIdToken = true;
    expectRefused(browser, await signIn(browser), 'login_failed');
  });
  test('access token for another audience', async () => {
    const browser = start();
    provider.state.accessAudience = 'other-api';
    expectRefused(browser, await signIn(browser), 'login_failed');
  });
  test('code injected from another login fails PKCE', async () => {
    const browser = start();
    const mine = provider.approve(await begin(browser));
    mine.set('code', provider.approve(await begin(start())).get('code')!);
    expectRefused(browser, await browser.request(`${AUTH_PATHS.callback}?${mine.toString()}`), 'login_failed');
  });
  test('the same callback twice', async () => {
    const browser = start();
    const back = provider.approve(await begin(browser));
    await browser.request(`${AUTH_PATHS.callback}?${back.toString()}`);
    expect((await browser.request(`${AUTH_PATHS.callback}?${back.toString()}`)).headers.get('location')).toBe(`${APP}/login?error=state_mismatch`);
  });
  test('user cancels', async () => {
    const browser = start();
    const state = new URL(await begin(browser)).searchParams.get('state')!;
    expectRefused(browser, await browser.request(`${AUTH_PATHS.callback}?error=access_denied&state=${state}`), 'access_denied');
  });
  test('a forged Host does not reach the redirect URI', async () => {
    const browser = start();
    const back = provider.approve(await begin(browser));
    const res = await browser.request(`https://evil.example${AUTH_PATHS.callback}?${back.toString()}`);
    expect(res.headers.get('location')).toBe(`${APP}/account?tab=1`);
  });
});

test.each([
  'https://evil.example', '//evil.example', '/\\evil.example', '\\\\evil.example', '/\t/evil.example', '/.//evil.example', '/%2e//evil.example',
  '/x/..//evil.example', 'javascript:alert(1)', '/api/v1/auth/login', `/${'a'.repeat(3000)}`, '',
])('open redirect %j leads to the home page', async (target) => {
  expect((await signIn(start(), target)).headers.get('location')).toBe(`${APP}/`);
});
test('ordinary paths are kept', () => {
  expect(['/a', '/a/b?c=d#e', '/?next=https://x.test'].map(safeReturnPath)).toEqual(['/a', '/a/b?c=d#e', '/?next=https://x.test']);
});

describe('refresh', () => {
  test('rotates the handle and the access token; the provider token stays on the server', async () => {
    const browser = start();
    await signIn(browser);
    const before = browser.snapshot();
    clock += 60_000;
    const res = await write(browser, AUTH_PATHS.refresh);
    expect([res.status, await res.text()]).toEqual([204, '']);
    expect(browser.jar.get('__Secure-auth_session')).not.toEqual(before.get('__Secure-auth_session'));
    expect(provider.state.refreshCalls).toBe(1);
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(204); // the rotated provider token was stored
  });
  test('works after the access cookie expired', async () => {
    const browser = start();
    await signIn(browser);
    browser.jar.delete('access_token');
    expect((await browser.request(AUTH_PATHS.me)).status).toBe(401);
    await write(browser, AUTH_PATHS.refresh);
    expect((await browser.request(AUTH_PATHS.me)).status).toBe(200);
  });
  test('ten parallel refreshes make one provider call and agree on one result', async () => {
    const browser = start();
    await signIn(browser);
    const path = AUTH_PATHS.refresh;
    const cookie = browser.cookieHeader(path);
    const all = await Promise.all(Array.from({ length: 10 }, () => write(browser, path, { origin: APP, cookie })));
    expect(all.map((r) => r.status)).toEqual(Array(10).fill(204));
    expect(provider.state.refreshCalls).toBe(1);
    expect(new Set(all.map((r) => r.headers.getSetCookie().join())).size).toBe(1);
  });
  test('a handle replayed after the grace time revokes the session for everyone', async () => {
    const browser = start();
    await signIn(browser);
    const stolen = browser.cookieHeader(AUTH_PATHS.refresh);
    await write(browser, AUTH_PATHS.refresh);
    const current = browser.cookieHeader(AUTH_PATHS.refresh);
    clock += 11_000;
    const replay = await write(browser, AUTH_PATHS.refresh, { origin: APP, cookie: stolen });
    expect(replay.status).toBe(401);
    expect(replay.headers.getSetCookie().every((l) => l.includes('Max-Age=0'))).toBe(true);
    expect(logs.some((l) => String(l['msg']).includes('replayed'))).toBe(true);
    expect(provider.state.revoked).toHaveLength(1);
    expect((await write(browser, AUTH_PATHS.refresh, { origin: APP, cookie: current })).status).toBe(401);
  });
  test('a handle two generations old is a replay even inside the grace time', async () => {
    const browser = start();
    await signIn(browser);
    const old = browser.cookieHeader(AUTH_PATHS.refresh);
    await write(browser, AUTH_PATHS.refresh);
    await write(browser, AUTH_PATHS.refresh);
    expect((await write(browser, AUTH_PATHS.refresh, { origin: APP, cookie: old })).status).toBe(401);
  });
  test('a forged handle is refused and does not end the real session', async () => {
    const browser = start();
    await signIn(browser);
    const cookie = browser.cookieHeader(AUTH_PATHS.refresh);
    const [id] = browser.jar.get('__Secure-auth_session')!.value.split('.');
    for (const forged of [`${id}.0.${'A'.repeat(43)}`, `${id}.1.${'A'.repeat(43)}`, 'x', `${id}.1`]) {
      expect((await write(browser, AUTH_PATHS.refresh, { origin: APP, cookie: `__Secure-auth_session=${forged}` })).status).toBe(401);
    }
    expect((await write(browser, AUTH_PATHS.refresh, { origin: APP, cookie })).status).toBe(204);
  });
  test('provider refusal signs out; provider failure keeps the session', async () => {
    const browser = start();
    await signIn(browser);
    provider.state.tokenStatus = 500;
    const down = await write(browser, AUTH_PATHS.refresh);
    expect([down.status, down.headers.getSetCookie()]).toEqual([503, []]);
    provider.state.tokenStatus = 200;
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(204);
    provider.killRefreshTokens();
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(401);
    expect(browser.jar.size).toBe(0);
  });
  test.each([['another subject', { accessSubject: 'user-2' }], ['another audience', { accessAudience: 'other-api' }]])('a refreshed token for %s ends the session', async (_name, change) => {
    const browser = start();
    await signIn(browser);
    Object.assign(provider.state, change);
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(401);
    expect(hasAccess(browser)).toBe(false);
  });
  /** Fails the writes whose number (1, 2, ...) `fails` accepts. */
  class FlakyStore extends MemorySessionStore {
    writes = 0;
    fails: (n: number) => boolean = () => false;
    override async set(id: string, value: string, ttl: number): Promise<void> {
      this.writes += 1;
      if (this.fails(this.writes)) throw new Error('store down');
      return super.set(id, value, ttl);
    }
  }
  const lost = async (browser: Browser) => {
    const res = await write(browser, AUTH_PATHS.refresh);
    expect([res.status, res.headers.getSetCookie()]).toEqual([503, []]);
  };
  test('key set outage while the new access token is checked: the rotated token is kept, nothing is handed out', async () => {
    const outage = { verifier: false };
    const browser = start({}, undefined, outage);
    await signIn(browser);
    outage.verifier = true;
    await lost(browser);
    await lost(browser);
    outage.verifier = false;
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(204);
    expect((await browser.request(AUTH_PATHS.me)).status).toBe(200);
    expect(provider.state.refreshCalls).toBe(3);
  });
  test('an unchecked token stays inside: a wrong subject found later ends the session', async () => {
    const outage = { verifier: false };
    const browser = start({}, undefined, outage);
    await signIn(browser);
    const before = browser.snapshot();
    Object.assign(provider.state, { accessSubject: 'user-2' });
    outage.verifier = true;
    await lost(browser);
    expect(browser.snapshot()).toEqual(before);
    outage.verifier = false;
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(401);
    expect(hasAccess(browser)).toBe(false);
  });
  test('key set outage while the ID token is checked keeps the rotated token', async () => {
    const sessions = new MemorySessionStore();
    const first = start({}, sessions);
    await signIn(first);
    const second = start({}, sessions); // another replica, which has not fetched the keys yet
    for (const [name, value] of first.jar) second.jar.set(name, value);
    provider.state.jwksStatus = 500;
    await lost(second);
    provider.state.jwksStatus = 200;
    expect((await write(second, AUTH_PATHS.refresh)).status).toBe(204);
    expect(provider.state.refreshCalls).toBe(2);
  });
  test('a token too large for a cookie does not lose the rotated token', async () => {
    const browser = start({ AUTH_COOKIE_NAME: 'c' });
    await signIn(browser);
    provider.state.padding = 'x'.repeat(4000);
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(500);
    provider.state.padding = '';
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(204);
  });
  test.each([
    ['the first write', (n: number) => n === 1],
    ['the write after verification', (n: number) => n === 2],
    ['two writes in a row', (n: number) => n === 1 || n === 2],
  ])('a short store failure at %s is retried', async (_name, fails) => {
    const store = new FlakyStore();
    const browser = start({}, store);
    await signIn(browser);
    Object.assign(store, { writes: 0, fails });
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(204);
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(204);
  });
  test('a store that fails after the rotated token was written costs a retry, not the session', async () => {
    const store = new FlakyStore();
    const browser = start({}, store);
    await signIn(browser);
    Object.assign(store, { writes: 0, fails: (n: number) => n > 1 });
    await lost(browser);
    store.fails = () => false;
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(204);
  });
  test('the remaining window: a store that stays down right after rotation ends the session', async () => {
    const store = new FlakyStore();
    const browser = start({}, store);
    await signIn(browser);
    store.fails = () => true;
    await lost(browser);
    expect(logs.some((l) => String(l['msg']).includes('rotated refresh token'))).toBe(true);
    store.fails = () => false;
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(401);
  });
  test('the session has an absolute end', async () => {
    const browser = start({ AUTH_SESSION_TTL_SECONDS: '3600' });
    await signIn(browser);
    clock += 3_601_000;
    expect((await write(browser, AUTH_PATHS.refresh)).status).toBe(401);
  });
});

describe('cookie writes check the origin', () => {
  test.each([
    ['evil origin', { origin: 'https://evil.example' }, 403],
    ['lookalike', { origin: `${APP}.evil.example` }, 403],
    ['null origin', { origin: 'null' }, 403],
    ['no origin, cross-site', { 'sec-fetch-site': 'cross-site' }, 403],
    ['no origin, same-site subdomain', { 'sec-fetch-site': 'same-site' }, 403],
    ['nothing at all', {}, 403],
    ['evil origin claiming same-origin', { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' }, 403],
    ['own origin', { origin: APP }, 200],
    ['no origin, same-origin', { 'sec-fetch-site': 'same-origin' }, 200],
  ])('logout: %s', async (_name, headers, status) => {
    const browser = start();
    await signIn(browser);
    expect((await write(browser, AUTH_PATHS.logout, headers as Record<string, string>)).status).toBe(status);
    expect(hasAccess(browser)).toBe(status === 403);
    if (status === 403) expect((await write(browser, AUTH_PATHS.refresh, { origin: 'https://evil.example' })).status).toBe(403);
  });
  test('logout and refresh by GET are refused', async () => {
    const browser = start();
    expect((await browser.request(AUTH_PATHS.logout)).status).toBe(405);
    expect((await browser.request(AUTH_PATHS.refresh)).status).toBe(405);
    expect((await write(browser, AUTH_PATHS.login)).status).toBe(405);
    expect((await browser.request('/api/v1/auth/other')).status).toBe(404);
  });
  test('further origins come from CORS_ALLOWED_ORIGINS only', () => {
    const h = (origin: string) => new Headers({ origin });
    expect(cookieWriteAllowed(h('https://a.test'), ['https://a.test'])).toBe(true);
    expect(cookieWriteAllowed(h('https://a.test:8443'), ['https://a.test'])).toBe(false);
  });
});

describe('logout', () => {
  test('ends the local session, revokes at the provider and returns its logout page', async () => {
    const browser = start();
    await signIn(browser);
    const old = browser.cookieHeader(AUTH_PATHS.refresh);
    const body = (await (await write(browser, AUTH_PATHS.logout)).json()) as { logout_url: string };
    expect(schema.validate('contract#/$defs/LogoutResult', body)).toBe(true);
    const url = new URL(body.logout_url);
    expect([url.origin + url.pathname, url.searchParams.get('post_logout_redirect_uri')]).toEqual([`${provider.state.issuer}/logout`, `${APP}/`]);
    expect(url.searchParams.get('id_token_hint')).toBeTruthy();
    expect(provider.state.revoked).toHaveLength(1);
    expect(browser.jar.size).toBe(0);
    expect((await write(browser, AUTH_PATHS.refresh, { origin: APP, cookie: old })).status).toBe(401);
  });
  test('a refresh in flight cannot bring the session back', async () => {
    const browser = start();
    await signIn(browser);
    const cookie = browser.cookieHeader(AUTH_PATHS.refresh);
    const headers = { origin: APP, cookie };
    await Promise.all([write(browser, AUTH_PATHS.refresh, headers), write(browser, AUTH_PATHS.logout, headers)]);
    const after = await write(browser, AUTH_PATHS.refresh, { origin: APP, cookie });
    expect(after.status).toBe(401);
  });
  test('without a session it still succeeds and clears cookies', async () => {
    const res = await write(start(), AUTH_PATHS.logout);
    expect([res.status, await res.json()]).toEqual([200, { logout_url: null }]);
  });
});

describe('/me', () => {
  const me = (headers: Record<string, string>) => start().request(AUTH_PATHS.me, { headers });
  test('missing, broken, expired and foreign tokens are 401 in the contract error shape', async () => {
    const foreign = await provider.sign({ sub: 'user-1' }, 'other-api');
    for (const token of ['', 'x.y.z', foreign]) {
      for (const [name, value] of [['cookie', `access_token=${token}`], ['authorization', `Bearer ${token}`]] as const) {
        const res = await me({ [name]: value, 'x-request-id': 'request-1' });
        const body = (await res.json()) as { error: object };
        expect([res.status, Object.keys(body.error).sort(), res.headers.get('x-request-id')]).toEqual([401, ['code', 'message', 'requestId'], 'request-1']);
      }
    }
  });
  test('a mobile client sends a Bearer token', async () => {
    const token = await provider.sign({ sub: 'user-9' }, CLIENT.audience);
    expect(await (await me({ authorization: `Bearer ${token}` })).json()).toEqual({ sub: 'user-9', tenant_id: null, roles: [], scope: '' });
  });
  test('the session cookie is not an access token', async () => {
    const browser = start();
    await signIn(browser);
    expect((await me({ cookie: `access_token=${browser.jar.get('__Secure-auth_session')!.value}` })).status).toBe(401);
  });
});

test('an unreachable provider is 503 on login and is tried again later', async () => {
  const browser = start({ AUTH_ISSUER: 'http://127.0.0.1:1' });
  expect((await browser.request(AUTH_PATHS.login)).status).toBe(503);
  expect((await browser.request(AUTH_PATHS.login)).status).toBe(503);
});
test('without an injected log, every line is the log line of engineering-contract', async () => {
  const lines: string[] = [];
  const spy = vi.spyOn(console, 'log').mockImplementation((line: string) => void lines.push(line));
  try {
    const down = env({ AUTH_ISSUER: 'http://127.0.0.1:1' });
    const ask = () => new Request(`${APP}${AUTH_PATHS.login}`, { headers: { 'x-request-id': 'req-12345678' } });
    await authModuleFromEnv({ ...down, OTEL_SERVICE_NAME: 'login' }).handle(ask());
    await authModuleFromEnv(down).handle(ask());
    contractLog('login')({ msg: 'x', level: 'toString', time: 1, service: 'evil' });
  } finally {
    spy.mockRestore();
  }
  const parsed = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(parsed.map((l) => [l['level'], l['service'], l['msg']])).toEqual([['error', 'login', 'request failed'], ['error', 'auth', 'request failed'], ['info', 'login', 'x']]);
  for (const line of parsed) expect(String(line['time'])).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  expect(parsed[0]?.['requestId']).toBe('req-12345678');
});
test('the module uses the log it is given', async () => {
  const given: Record<string, unknown>[] = [];
  await authModuleFromEnv(env({ AUTH_ISSUER: 'http://127.0.0.1:1' }), undefined, (e) => given.push(e)).handle(new Request(`${APP}${AUTH_PATHS.login}`));
  expect(given).toMatchObject([{ level: 'error', msg: 'request failed' }]);
});
test('a token too large for a cookie fails with a message instead of a login loop', async () => {
  const browser = start();
  provider.state.accessSubject = 'u'.repeat(4000);
  expect((await signIn(browser)).headers.get('location')).toBe(`${APP}/login?error=login_failed`);
  expect(JSON.stringify(logs)).toContain('does not fit');
});
test('sealed values cannot be moved between uses or edited', () => {
  const sealing = createSealing(new Uint8Array(32).fill(1));
  const sealed = sealing.seal('login', { a: 1 });
  expect(sealing.open('login', sealed)).toEqual({ a: 1 });
  expect(sealing.open('session:x', sealed)).toBeNull();
  expect(sealing.open('login', `${sealed.slice(0, -2)}AA`)).toBeNull();
  expect(createSealing(new Uint8Array(32).fill(2)).open('login', sealed)).toBeNull();
});
test('configuration is checked at startup and values are not printed', () => {
  const bad: Record<string, string>[] = [
    { AUTH_CLIENT_ID: '' }, { AUTH_SESSION_KEY: 'c2hvcnQ' }, { AUTH_ISSUER: 'http://idp.example' }, { PUBLIC_BASE_URL: 'https://a.test/path' },
    { AUTH_REDIRECT_URI: 'https://a.test/other' }, { CORS_ALLOWED_ORIGINS: '*' }, { AUTH_COOKIE_NAME: 'a;b' }, { AUTH_AUTHORIZATION_PARAMS: 'state=x' },
    { AUTH_SCOPE: 'profile' }, { AUTH_SESSION_TTL_SECONDS: 'x' }, { APP_ENV: 'production', PUBLIC_BASE_URL: 'http://localhost:3000' },
  ];
  for (const over of bad) {
    expect(() => loadAuthConfig(env(over)), JSON.stringify(over)).toThrow();
    expect(() => loadAuthConfig(env(over))).not.toThrow(new RegExp(CLIENT.secret));
  }
  expect(() => authModuleFromEnv(env({ APP_ENV: 'production' }))).toThrow(/REDIS_URL/);
  expect(loadAuthConfig(env({ PUBLIC_BASE_URL: 'http://localhost:3000' })).secureCookies).toBe(false);
  expect([authCookieName({}), authCookieName({ AUTH_COOKIE_NAME: '' })]).toEqual(['access_token', 'access_token']);
});
