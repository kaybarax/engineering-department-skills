import { createApp } from './app.js';
import { verifierFromEnv } from './auth/token-verifier.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
// Auth module in this process: copy it to src/auth/ and pass authHandler: authModuleFromEnv(process.env, redis).handle
const app = createApp({ config, verifier: verifierFromEnv(process.env) }).listen({
  port: config.port,
  hostname: process.env['HOST'] ?? '127.0.0.1',
  maxRequestBodySize: config.maxBodyBytes,
  idleTimeout: 120,
});
console.log(JSON.stringify({ msg: 'listening', port: config.port }));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    // Stop accepting and let running requests finish; idle keep-alive connections are cut after 10 s.
    await Promise.race([app.server?.stop(false), Bun.sleep(10_000)]);
    process.exit(0);
  });
}
