import { Redis } from 'ioredis';
import { verifierFromEnv } from './auth/token-verifier.js';
import { RedisBus } from './bus.js';
import { start } from './server.js';
import { Tickets } from './tickets.js';

const url = process.env['REDIS_URL'];
if (!url) throw new Error('REDIS_URL is required');
const pub = new Redis(url, { maxRetriesPerRequest: 2 });
const sub = new Redis(url);
for (const client of [pub, sub]) client.on('error', (e) => console.error(JSON.stringify({ level: 'error', redis: e.message })));

const server = start({
  port: Number(process.env['PORT'] ?? 3005),
  hostname: process.env['HOST'] ?? '127.0.0.1',
  bus: new RedisBus(pub, sub),
  tickets: new Tickets(pub),
  verifier: verifierFromEnv(process.env),
  allowedOrigins: (process.env['CORS_ALLOWED_ORIGINS'] ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  canSubscribe: (p, topic) => topic === `user:${p.subject}` || (p.tenantId !== undefined && topic === `tenant:${p.tenantId}`),
});
console.log(JSON.stringify({ msg: 'listening', port: server.port }));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    setTimeout(() => process.exit(1), 10_000).unref();
    await server.stop();
    await Promise.allSettled([pub.quit(), sub.quit()]);
    process.exit(0);
  });
}
