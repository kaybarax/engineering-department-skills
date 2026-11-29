import { resolveApiBaseUrl } from './api-base-url';
import { createApiClient, SessionEndedError } from './api-client';
import type { Tokens } from './token-store';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function setup(refresh: (token: string) => Promise<Tokens> = async () => ({ accessToken: 'new', refreshToken: 'r2' })) {
  let tokens: Tokens | null = { accessToken: 'old', refreshToken: 'r1' };
  const calls: string[] = [];
  const onSignedOut = jest.fn();
  const refreshed = jest.fn(refresh);
  const api = createApiClient({
    baseUrl: 'https://api.example.test',
    store: {
      read: async () => tokens,
      write: async (next) => { tokens = next; },
      clear: async () => { tokens = null; },
    },
    refresh: refreshed,
    onSignedOut,
    fetch: (async (input: string, init: RequestInit) => {
      calls.push(input);
      const ok = new Headers(init.headers).get('authorization') === 'Bearer new';
      return ok ? json(200, { ok: true }) : json(401, { error: { code: 'TOKEN_EXPIRED', message: 'expired' } });
    }) as unknown as typeof fetch,
  });
  return { api, calls, refreshed, onSignedOut, tokens: () => tokens };
}

test('parallel 401 responses share one refresh, which never goes to our API', async () => {
  const { api, calls, refreshed, tokens } = setup();
  await Promise.all([api('/a'), api('/b'), api('/c')]);
  expect(refreshed.mock.calls).toEqual([['r1']]);
  expect(calls.some((c) => c.includes('/auth/'))).toBe(false);
  expect(tokens()).toEqual({ accessToken: 'new', refreshToken: 'r2' });
});

test('a rejected refresh signs the user out once', async () => {
  const { api, onSignedOut, tokens } = setup(async () => { throw new SessionEndedError(); });
  await Promise.allSettled([api('/a'), api('/b')]);
  expect(onSignedOut).toHaveBeenCalledTimes(1);
  expect(tokens()).toBeNull();
});

test('an unreachable provider keeps the session', async () => {
  const { api, onSignedOut, tokens } = setup(async () => { throw new TypeError('Network request failed'); });
  await expect(api('/a')).rejects.toMatchObject({ code: 'REFRESH_UNAVAILABLE' });
  expect(onSignedOut).not.toHaveBeenCalled();
  expect(tokens()).not.toBeNull();
});

test('localhost maps to the Metro host in development and is refused in a release', () => {
  expect(resolveApiBaseUrl('http://localhost:4000', true, '192.168.1.5:8081')).toBe('http://192.168.1.5:4000');
  expect(() => resolveApiBaseUrl('http://localhost:4000', false, undefined)).toThrow(/https/);
  expect(() => resolveApiBaseUrl(undefined, true, undefined)).toThrow(/required/);
});
