import * as WebBrowser from 'expo-web-browser';
import { SessionEndedError } from './api-client';
import { createOidc } from './oidc';

jest.mock('expo-web-browser');

const issuer = 'https://id.example.test';
const redirectUri = 'com.example.app:/callback';
const oidc = () => createOidc({ issuer, clientId: 'native', redirectUri, scopes: ['openid', 'offline_access'], extraParams: { audience: 'api' } });
let forms: URLSearchParams[] = [];
let answer: () => Response = () => new Response('{}');

beforeEach(() => {
  forms = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (String(url).includes('.well-known')) {
      const doc = { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, revocation_endpoint: `${issuer}/revoke` };
      return new Response(JSON.stringify(doc), { headers: { 'content-type': 'application/json' } });
    }
    forms.push(new URLSearchParams(String(init?.body)));
    return answer();
  }) as unknown as typeof fetch;
});
const tokens = (body: object) => () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const browser = (change: (back: URLSearchParams) => void = () => {}) =>
  jest.mocked(WebBrowser.openAuthSessionAsync).mockImplementation(async (url) => {
    const sent = new URL(url).searchParams;
    opened = sent;
    const back = new URLSearchParams({ code: 'the-code', state: sent.get('state') ?? '' });
    change(back);
    return { type: 'success', url: `${redirectUri}?${back}` } as never;
  });
let opened = new URLSearchParams();

test('signs in through the system browser with PKCE and no client secret', async () => {
  browser();
  answer = tokens({ access_token: 'a1', refresh_token: 'r1', token_type: 'Bearer' });
  expect(await oidc().signIn()).toEqual({ accessToken: 'a1', refreshToken: 'r1' });
  expect(Object.fromEntries(opened)).toMatchObject({ response_type: 'code', code_challenge_method: 'S256', redirect_uri: redirectUri, audience: 'api' });
  expect(opened.get('state')!.length).toBeGreaterThanOrEqual(10);
  expect(Object.fromEntries(forms[0]!)).toMatchObject({ grant_type: 'authorization_code', code: 'the-code', client_id: 'native', redirect_uri: redirectUri });
  expect(forms[0]!.get('code_verifier')!.length).toBeGreaterThanOrEqual(43);
  expect(forms[0]!.has('client_secret')).toBe(false);
});

test('a changed state is refused before the code is used', async () => {
  browser((back) => back.set('state', 'other'));
  await expect(oidc().signIn()).rejects.toThrow(/sign-in failed/);
  expect(forms).toHaveLength(0);
});

test('closing the browser is not an error', async () => {
  jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValue({ type: 'cancel' } as never);
  expect(await oidc().signIn()).toBeNull();
});

test('refresh rotates, and keeps the old token when the provider does not', async () => {
  answer = tokens({ access_token: 'a2', refresh_token: 'r2', token_type: 'Bearer' });
  expect(await oidc().refresh('r1')).toEqual({ accessToken: 'a2', refreshToken: 'r2' });
  answer = tokens({ access_token: 'a3', token_type: 'Bearer' });
  expect(await oidc().refresh('r2')).toEqual({ accessToken: 'a3', refreshToken: 'r2' });
});

test('only invalid_grant ends the session', async () => {
  answer = () => new Response('{"error":"invalid_grant"}', { status: 400, headers: { 'content-type': 'application/json' } });
  await expect(oidc().refresh('r1')).rejects.toBeInstanceOf(SessionEndedError);
  for (const failing of [
    () => new Response('<html>', { status: 502 }),
    () => new Response('{"message":"busy"}', { status: 503, headers: { 'content-type': 'application/json' } }),
    () => new Response('{"error":"temporarily_unavailable"}', { status: 503, headers: { 'content-type': 'application/json' } }),
  ]) {
    answer = failing;
    const error: unknown = await oidc().refresh('r1').catch((e: unknown) => e);
    expect(error).toHaveProperty('message');
    expect(error).not.toBeInstanceOf(SessionEndedError);
  }
});

test('revokes the refresh token on sign-out', async () => {
  answer = () => new Response('');
  await oidc().revoke('r1');
  expect(Object.fromEntries(forms[0]!)).toMatchObject({ token: 'r1', client_id: 'native' });
});
