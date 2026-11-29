// Own service behind the gateway or BFF: GATEWAY_ROUTES=/api/v1/auth=http://auth:3019
import { Redis } from 'ioredis';

import { contractLog } from '../src/log';
import { authModuleFromEnv } from '../src/wire';

const log = contractLog(process.env['OTEL_SERVICE_NAME'] || 'auth');
const redis = process.env['REDIS_URL'] ? new Redis(process.env['REDIS_URL'], { maxRetriesPerRequest: 2 }) : undefined;
redis?.on('error', (e: Error) => log({ level: 'error', msg: 'redis error', error: e.message }));
const auth = authModuleFromEnv(process.env, redis, log);

const server = Bun.serve({
  port: Number(process.env['PORT'] ?? 3019),
  hostname: process.env['HOST'] ?? '127.0.0.1',
  maxRequestBodySize: 16_384,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/health/live') return Response.json({ status: 'ok' });
    if (pathname === '/health/ready') {
      const ok = await auth.ready().then(() => true, () => false);
      return Response.json({ status: ok ? 'ok' : 'unavailable' }, { status: ok ? 200 : 503 });
    }
    return auth.handle(request);
  },
});
log({ msg: 'listening', port: server.port });
async function stop(): Promise<never> {
  await Promise.race([server.stop(false), Bun.sleep(10_000)]);
  redis?.disconnect();
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void stop());
