// REDIS_TEST_URL=redis://app:<password>@127.0.0.1:6379 node --test src/cache/redis.int.test.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Redis } from 'ioredis';
import { createCache } from './cache.mjs';
import { createRateLimiter } from './rate-limiter.mjs';

const url = process.env.REDIS_TEST_URL;
if (!url) throw new Error('REDIS_TEST_URL is required');
const prefix = `app:it:${process.pid}:${Date.now()}`;
const options = { maxRetriesPerRequest: 1, commandTimeout: 1_000, connectTimeout: 1_000 };
let redis;
let down;
before(() => {
  redis = new Redis(url, options);
  down = new Redis('redis://127.0.0.1:1', { ...options, retryStrategy: () => null });
  down.on('error', () => {});
});
after(() => { redis.disconnect(); down.disconnect(); });

test('limits concurrent requests exactly, then recovers after the window', async () => {
  const limit = createRateLimiter(redis, { prefix, limit: 10, windowMs: 1_000, failOpen: false });
  const results = await Promise.all(Array.from({ length: 25 }, () => limit('user-1')));
  assert.equal(results.filter((r) => r.allowed).length, 10);
  assert.ok(results.filter((r) => !r.allowed).every((r) => r.retryAfterSec >= 1));
  assert.equal((await limit('user-2')).allowed, true);
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  assert.equal((await limit('user-1')).allowed, true);
});
test('outage: fail-open allows, fail-closed refuses', async () => {
  const common = { prefix, limit: 1, windowMs: 1_000, onError: () => {} };
  assert.equal((await createRateLimiter(down, { ...common, failOpen: true })('x')).allowed, true);
  assert.equal((await createRateLimiter(down, { ...common, failOpen: false })('x')).allowed, false);
});
test('single flight, hit, and namespace invalidation', async () => {
  const cache = createCache(redis, { prefix });
  let calls = 0;
  const load = async () => ({ n: ++calls });
  const first = await Promise.all(Array.from({ length: 20 }, () => cache.getOrSet('items', 'a', 60, load)));
  assert.ok(first.every((v) => v.n === 1));
  assert.deepEqual(await cache.getOrSet('items', 'a', 60, load), { n: 1 });
  await cache.invalidate('items');
  assert.deepEqual(await cache.getOrSet('items', 'a', 60, load), { n: 2 });
});
test('outage: the loader still answers; loader errors are not hidden', async () => {
  const cache = createCache(down, { prefix, onError: () => {} });
  assert.equal(await cache.getOrSet('items', 'a', 60, async () => 'db'), 'db');
  await assert.rejects(cache.getOrSet('items', 'b', 60, async () => { throw new Error('db down'); }), /db down/);
});
