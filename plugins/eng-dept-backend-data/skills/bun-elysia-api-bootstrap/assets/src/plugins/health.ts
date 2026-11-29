import { Elysia } from 'elysia';

/** Throws, rejects or hangs when the dependency is not usable. */
export type Check = () => Promise<unknown>;

export const health = (checks: Record<string, Check>, timeoutMs = 2000) =>
  new Elysia({ name: 'health' })
    .get('/health/live', () => ({ status: 'ok' }))
    .get('/health/ready', async ({ set }) => {
      const results = await Promise.all(
        Object.entries(checks).map(async ([name, check]) => {
          let timer: Timer | undefined;
          const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
          });
          try {
            await Promise.race([Promise.resolve().then(check), timeout]);
            return [name, 'up'] as const;
          } catch {
            return [name, 'down'] as const; // no error text: it may hold hostnames or credentials
          } finally {
            clearTimeout(timer);
          }
        }),
      );
      const ok = results.every(([, state]) => state === 'up');
      set.status = ok ? 200 : 503;
      return { status: ok ? 'ok' : 'unavailable', checks: Object.fromEntries(results) };
    });
