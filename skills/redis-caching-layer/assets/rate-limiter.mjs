import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const LUA = readFileSync(new URL('./rate-limit.lua', import.meta.url), 'utf8');

/**
 * @param {{ eval: (script: string, numKeys: number, ...args: (string|number)[]) => Promise<any> }} redis ioredis client
 * @param {{ prefix: string, limit: number, windowMs: number, failOpen: boolean, onError?: (e: Error) => void }} options
 *   failOpen: true keeps serving when Redis is down; use false for login, payment and abuse limits.
 * Apply it to business routes. Health and metrics routes stay exempt.
 */
export function createRateLimiter(redis, { prefix, limit, windowMs, failOpen, onError = console.error }) {
  return async (subject) => {
    try {
      const [allowed, remaining, retryMs] = await redis.eval(LUA, 1, `${prefix}:rl:${subject}`, limit, windowMs, randomUUID());
      return { allowed: allowed === 1, remaining, retryAfterSec: Math.ceil(retryMs / 1000) };
    } catch (error) {
      onError(error);
      return { allowed: failOpen, remaining: 0, retryAfterSec: failOpen ? 0 : 1 };
    }
  };
}
