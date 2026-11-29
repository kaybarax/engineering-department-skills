import { createApp } from './app.js';
import { verifierFromEnv } from './auth/token-verifier.js';
import { loadConfig } from './config.js';
import { createLog } from './log.js';

const config = loadConfig(process.env);
const log = createLog(config.service, config.logLevel);
// Auth module in this process: copy it to src/auth/ and pass authHandler: authModuleFromEnv(process.env, redis).handle
const app = createApp({ config, verifier: verifierFromEnv(process.env), log }).listen({
  port: config.port,
  hostname: config.host,
  maxRequestBodySize: config.maxBodyBytes,
  idleTimeout: 120,
});
log({ msg: 'listening', port: app.server?.port });

async function shutDown(): Promise<void> {
  // Stop accepting and let running requests finish; idle keep-alive connections are cut after 10 s.
  await Promise.race([app.server?.stop(false), Bun.sleep(10_000)]);
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void shutDown());
