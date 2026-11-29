import { createApp } from './app.js';
import { verifierFromEnv } from './auth/token-verifier.js';
import { loadEnv } from './env.js';

const env = loadEnv(process.env);
// Add one entry per required dependency, for example `db: () => sql`select 1``.
const app = createApp({ env, verifier: verifierFromEnv(process.env), checks: {} });
app.listen({ port: env.PORT, hostname: env.HOST, maxRequestBodySize: 1_048_576 });
console.log(JSON.stringify({ msg: 'listening', port: app.server?.port }));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    // Stop accepting and let running requests finish; idle keep-alive connections are cut after 10 s.
    await Promise.race([app.server?.stop(false), Bun.sleep(10_000)]);
    // Close database and cache clients here.
    process.exit(0);
  });
}
