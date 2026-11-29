/**
 * Cache-aside with jittered TTL, single-flight loading, tag-free invalidation by namespace version,
 * and fall-through to the loader when Redis fails. Entries may be stale up to their TTL; do not cache authorization decisions here.
 * @param {import('ioredis').Redis} redis created with commandTimeout and maxRetriesPerRequest: 1
 */
export function createCache(redis, { prefix, maxBytes = 262_144, onError = console.error, random = Math.random }) {
  const inFlight = new Map();
  const versionKey = (ns) => `${prefix}:v:${ns}`;
  const attempt = async (fn) => {
    try { return await fn(); } catch (error) { onError(error); return undefined; }
  };

  return {
    async getOrSet(ns, key, ttlSec, loader) {
      const id = `${ns}\u0000${key}`;
      const running = inFlight.get(id);
      if (running) return running;
      const work = (async () => {
        const version = await attempt(async () => (await redis.get(versionKey(ns))) ?? '0');
        const full = `${prefix}:c:${ns}:${version}:${key}`;
        if (version !== undefined) {
          const hit = await attempt(async () => {
            const raw = await redis.get(full);
            return raw === null ? undefined : { value: JSON.parse(raw) };
          });
          if (hit) return hit.value;
        }
        const value = await loader();
        const body = JSON.stringify(value);
        if (version !== undefined && body !== undefined && Buffer.byteLength(body) <= maxBytes) {
          const ttl = Math.max(1, Math.round(ttlSec * (0.9 + random() * 0.2)));
          await attempt(() => redis.set(full, body, 'EX', ttl));
        }
        return value;
      })().finally(() => inFlight.delete(id));
      inFlight.set(id, work);
      return work;
    },
    /** Invalidates a whole namespace without KEYS or SCAN; old entries expire on their own. Throws if Redis fails. */
    invalidate(ns) {
      for (const id of inFlight.keys()) if (id.startsWith(`${ns}\u0000`)) inFlight.delete(id);
      return redis.incr(versionKey(ns));
    },
  };
}
