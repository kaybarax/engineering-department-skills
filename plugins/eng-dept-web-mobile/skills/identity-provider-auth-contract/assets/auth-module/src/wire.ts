// Composition root shared by the adapters. `redis` is any ioredis-compatible client.
import { createAuthModule } from './auth-module';
import { loadAuthConfig } from './config';
import { contractLog, type Log } from './log';
import { MemorySessionStore, RedisSessionStore, type RedisCommands } from './session-store';
import { verifierFromEnv } from './token-verifier';

export function authModuleFromEnv(env: Record<string, string | undefined>, redis?: RedisCommands, log: Log = contractLog(env['OTEL_SERVICE_NAME'] || 'auth')) {
  const config = loadAuthConfig(env);
  if (!redis && !config.allowMemorySessions) throw new Error('REDIS_URL is required: memory sessions are for local and test only');
  return createAuthModule({ config, verifier: verifierFromEnv(env), sessions: redis ? new RedisSessionStore(redis) : new MemorySessionStore(), log });
}
