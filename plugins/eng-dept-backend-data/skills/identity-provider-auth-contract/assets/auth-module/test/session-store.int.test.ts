// Needs a throwaway Redis: REDIS_URL=redis://127.0.0.1:<port> vitest run test/session-store.int.test.ts
import { randomUUID } from 'node:crypto';

import { Redis } from 'ioredis';
import { afterAll, expect, test } from 'vitest';

import { AUTH_PATHS } from '../src/auth-contract';
import { createAuthModule } from '../src/auth-module';
import { loadAuthConfig } from '../src/config';
import { RedisSessionStore } from '../src/session-store';
import { createTokenVerifier } from '../src/token-verifier';
import { Browser } from './browser';
import { CLIENT, startProvider } from './fake-provider';

const url = process.env['REDIS_URL'];
if (!url) throw new Error('REDIS_URL is required for this test');
const clients = [new Redis(url), new Redis(url)];
afterAll(() => clients.forEach((c) => c.disconnect()));

test('two replicas, twenty parallel refreshes: one provider call, one result; values are encrypted', async () => {
  const provider = await startProvider();
  const app = 'https://app.example';
  const config = loadAuthConfig({
    APP_ENV: 'test', AUTH_ISSUER: provider.state.issuer, AUTH_CLIENT_ID: CLIENT.id, AUTH_CLIENT_SECRET: CLIENT.secret,
    PUBLIC_BASE_URL: app, AUTH_SESSION_KEY: Buffer.alloc(32, 9).toString('base64url'),
  });
  const verifier = createTokenVerifier({ issuer: config.issuer, audience: CLIENT.audience, jwksUrl: `${config.issuer}/jwks` });
  const replicas = clients.map((redis) => createAuthModule({ config, verifier, sessions: new RedisSessionStore(redis), log: () => {} }));
  const browser = new Browser(replicas[0]!.handle, app);
  const start = await browser.request(AUTH_PATHS.login);
  await browser.request(`${AUTH_PATHS.callback}?${provider.approve(start.headers.get('location')!).toString()}`);
  const cookie = browser.cookieHeader(AUTH_PATHS.refresh);
  const id = browser.jar.get('__Secure-auth_session')!.value.split('.')[0]!;
  expect(await clients[0]!.get(`auth-session:${id}`)).not.toContain('user-1');
  expect(await clients[0]!.ttl(`auth-session:${id}`)).toBeGreaterThan(600_000);

  const call = (n: number) => replicas[n % 2]!.handle(new Request(app + AUTH_PATHS.refresh, { method: 'POST', headers: { cookie, origin: app } }));
  const all = await Promise.all(Array.from({ length: 20 }, (_, n) => call(n)));
  expect(all.map((r) => r.status)).toEqual(Array(20).fill(204));
  expect(provider.state.refreshCalls).toBe(1);
  expect(new Set(all.map((r) => r.headers.getSetCookie().find((l) => l.includes('auth_session')))).size).toBeLessThanOrEqual(2); // Max-Age may tick

  const out = await replicas[1]!.handle(new Request(app + AUTH_PATHS.logout, { method: 'POST', headers: { cookie, origin: app } }));
  expect(out.status).toBe(200);
  expect(await clients[0]!.get(`auth-session:${id}`)).toBeNull();
  await provider.stop();
});

test('the lock is released only by its owner and waiting is bounded', async () => {
  const [a, b] = clients.map((redis) => new RedisSessionStore(redis, 400, 100)) as [RedisSessionStore, RedisSessionStore];
  const id = randomUUID();
  const order: string[] = [];
  const slow = a.exclusive(id, async () => {
    await new Promise((r) => setTimeout(r, 700)); // outlives its lock
    order.push('slow');
  });
  await new Promise((r) => setTimeout(r, 20));
  await expect(b.exclusive(id, async () => {})).rejects.toThrow('busy');
  await new Promise((r) => setTimeout(r, 330));
  const second = b.exclusive(id, async () => {
    await new Promise((r) => setTimeout(r, 500));
    order.push('second');
  });
  await slow;
  await expect(a.exclusive(id, async () => {})).rejects.toThrow('busy'); // slow's release did not free b's lock
  await second;
  expect(order).toEqual(['slow', 'second']);
});
