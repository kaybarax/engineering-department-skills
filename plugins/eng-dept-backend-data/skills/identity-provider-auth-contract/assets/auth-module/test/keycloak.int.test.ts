// The auth module against a real Keycloak. Start it with the commands in SKILL.md, then:
//   KEYCLOAK_URL=http://127.0.0.1:<port> vitest run test/keycloak.int.test.ts
import { createHash, randomBytes } from 'node:crypto';

import { beforeAll, expect, test } from 'vitest';

import { AUTH_PATHS } from '../src/auth-contract';
import { createAuthModule } from '../src/auth-module';
import { loadAuthConfig } from '../src/config';
import { MemorySessionStore } from '../src/session-store';
import { createTokenVerifier } from '../src/token-verifier';
import { Browser } from './browser';

const url = process.env['KEYCLOAK_URL'];
if (!url) throw new Error('KEYCLOAK_URL is required for this test');
const issuer = `${url}/realms/app`;
const app = 'http://localhost:3000';
const jwksUrl = `${issuer}/protocol/openid-connect/certs`;
const verifier = createTokenVerifier({ issuer, audience: 'api', jwksUrl });
let clock = Date.now();

function start(clientId = 'web') {
  const config = loadAuthConfig({
    APP_ENV: 'test', AUTH_ISSUER: issuer, AUTH_CLIENT_ID: clientId, AUTH_CLIENT_SECRET: 'local-test-only', PUBLIC_BASE_URL: app,
    AUTH_SESSION_KEY: randomBytes(32).toString('base64url'),
  });
  clock = Date.now();
  return new Browser(createAuthModule({ config, verifier, sessions: new MemorySessionStore(), log: () => {}, now: () => clock }).handle, app);
}

/** The user at Keycloak's login form. Returns the URL the browser is sent back to. */
async function atKeycloak(location: string): Promise<string> {
  const page = await fetch(location, { redirect: 'manual' });
  const action = /action="([^"]+)"/.exec(await page.text())?.[1]?.replaceAll('&amp;', '&');
  expect(action, `no login form, status ${page.status}`).toBeTruthy();
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const done = await fetch(action!, {
    method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'alice', password: 'local-test-only' }),
  });
  expect(done.status).toBe(302);
  return done.headers.get('location')!;
}
const begin = async (browser: Browser) => (await browser.request(`${AUTH_PATHS.login}?return_to=/account`)).headers.get('location')!;
async function signIn(browser: Browser) {
  const back = new URL(await atKeycloak(await begin(browser)));
  return browser.request(back.pathname + back.search);
}
const post = (browser: Browser, path: string, headers: Record<string, string> = {}) => browser.request(path, { method: 'POST', headers: { origin: app, ...headers } });

beforeAll(async () => {
  expect((await fetch(`${issuer}/.well-known/openid-configuration`)).status).toBe(200);
});

test('login, /me, refresh with rotation, logout', async () => {
  const browser = start();
  const res = await signIn(browser);
  expect([res.status, res.headers.get('location')]).toEqual([303, `${app}/account`]);
  expect(await (await browser.request(AUTH_PATHS.me)).json()).toMatchObject({ tenant_id: 't1', roles: expect.arrayContaining(['reader']) as unknown, scope: expect.stringContaining('openid') as unknown });
  // Keycloak refuses a refresh token used twice (revokeRefreshToken), so two refreshes prove the rotated one is stored.
  for (const _ of [1, 2]) expect((await post(browser, AUTH_PATHS.refresh)).status).toBe(204);
  expect((await browser.request(AUTH_PATHS.me)).status).toBe(200);
  const { logout_url } = (await (await post(browser, AUTH_PATHS.logout)).json()) as { logout_url: string };
  const out = await fetch(logout_url, { redirect: 'manual' });
  expect([out.status, out.headers.get('location')]).toEqual([302, `${app}/`]);
  expect((await browser.request(AUTH_PATHS.me)).status).toBe(401);
});

test('parallel refreshes survive single-use refresh tokens', async () => {
  const browser = start();
  await signIn(browser);
  const cookie = browser.cookieHeader(AUTH_PATHS.refresh);
  const all = await Promise.all(Array.from({ length: 5 }, () => post(browser, AUTH_PATHS.refresh, { cookie })));
  expect(all.map((r) => r.status)).toEqual([204, 204, 204, 204, 204]);
  expect((await post(browser, AUTH_PATHS.refresh)).status).toBe(204);
});

test('a replayed session handle ends the session at Keycloak too', async () => {
  const browser = start();
  await signIn(browser);
  const stolen = browser.cookieHeader(AUTH_PATHS.refresh);
  await post(browser, AUTH_PATHS.refresh);
  const current = browser.cookieHeader(AUTH_PATHS.refresh);
  clock += 11_000;
  for (const cookie of [stolen, current]) expect((await post(browser, AUTH_PATHS.refresh, { cookie })).status).toBe(401);
});

test.each([
  ['code of another login', async () => {
    const [mine, other] = [start(), start()];
    const own = new URL(await atKeycloak(await begin(mine)));
    own.searchParams.set('code', new URL(await atKeycloak(await begin(other))).searchParams.get('code')!);
    return mine.request(own.pathname + own.search);
  }, 'login_failed'],
  ['state of another browser', async () => {
    const back = new URL(await atKeycloak(await begin(start())));
    return start().request(back.pathname + back.search);
  }, 'state_mismatch'],
  ['token without our audience', () => signIn(start('no-audience')), 'login_failed'],
])('refused: %s', async (_name, attack, code) => {
  expect((await attack()).headers.get('location')).toBe(`${app}/login?error=${code}`);
});

test('Keycloak itself refuses a redirect URI that is not registered', async () => {
  const location = new URL(await begin(start()));
  location.searchParams.set('redirect_uri', 'https://evil.example/api/v1/auth/callback');
  expect((await fetch(location, { redirect: 'manual' })).status).toBe(400);
});

test('native path: public client, PKCE, rotation, single use', async () => {
  const codeVerifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code', client_id: 'native', redirect_uri: 'com.example.app:/callback', scope: 'openid', state: 's'.repeat(20),
    code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'), code_challenge_method: 'S256',
  });
  const code = new URL(await atKeycloak(`${issuer}/protocol/openid-connect/auth?${query.toString()}`)).searchParams.get('code')!;
  const token = async (form: Record<string, string>) => {
    const res = await fetch(`${issuer}/protocol/openid-connect/token`, { method: 'POST', body: new URLSearchParams({ client_id: 'native', ...form }) });
    return { status: res.status, body: (await res.json()) as Record<string, string> };
  };
  const first = await token({ grant_type: 'authorization_code', code, redirect_uri: 'com.example.app:/callback', code_verifier: codeVerifier });
  expect(first.status).toBe(200);
  const me = await start().request(AUTH_PATHS.me, { headers: { authorization: `Bearer ${first.body['access_token']}` } });
  expect(me.status).toBe(200);
  const refresh = { grant_type: 'refresh_token', refresh_token: first.body['refresh_token']! };
  expect((await token(refresh)).status).toBe(200);
  expect(await token(refresh)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
});
