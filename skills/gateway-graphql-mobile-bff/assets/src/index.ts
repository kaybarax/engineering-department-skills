import { verifierFromEnv } from './auth/token-verifier.js';
import { loadConfig } from './config.js';
import { createHandler } from './server.js';

const config = loadConfig(process.env);
const persistedFile = Bun.file(new URL('./persisted-operations.json', import.meta.url));

const handle = createHandler({
  typeDefs: await Bun.file(new URL('./schema.graphql', import.meta.url)).text(),
  ...config,
  verifier: verifierFromEnv(process.env),
  persisted: (await persistedFile.exists()) ? ((await persistedFile.json()) as Record<string, string>) : {},
});

const server = Bun.serve({
  port: config.port,
  hostname: config.hostname,
  maxRequestBodySize: 262_144,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/health/live') return Response.json({ status: 'ok' });
    if (pathname === '/health/ready') {
      const ok = await fetch(`${config.baseUrl}/health/ready`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
      return Response.json({ status: ok ? 'ok' : 'unavailable' }, { status: ok ? 200 : 503 });
    }
    return handle(request);
  },
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await Promise.race([server.stop(false), Bun.sleep(10_000)]);
    process.exit(0);
  });
}
