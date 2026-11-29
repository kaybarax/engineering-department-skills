// The only module that reads the environment. `bun src/env.ts --print-keys` lists the keys for check-env-example.sh
// (env-secrets-management).
import { Value } from '@sinclair/typebox/value';
import { t, type Static } from 'elysia';

const Schema = t.Object({
  APP_ENV: t.Union([t.Literal('local'), t.Literal('test'), t.Literal('staging'), t.Literal('production')]),
  PORT: t.Integer({ minimum: 0, maximum: 65535, default: 3002 }),
  HOST: t.String({ default: '127.0.0.1' }),
  CORS_ALLOWED_ORIGINS: t.String({ default: '' }),
  AUTH_ISSUER: t.String({ minLength: 1 }),
  AUTH_AUDIENCE: t.String({ minLength: 1 }),
  AUTH_JWKS_URL: t.String({ minLength: 1 }),
  OPENAPI_ENABLED: t.Boolean({ default: false }),
  LOG_LEVEL: t.Union([t.Literal('debug'), t.Literal('info'), t.Literal('warn'), t.Literal('error')], { default: 'info' }),
  OTEL_SERVICE_NAME: t.String({ minLength: 1 }),
});
export type AppEnv = Static<typeof Schema>;

/** Throws at startup and names the variables; values are never printed. */
export function loadEnv(source: Record<string, string | undefined>): AppEnv {
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ''));
  const candidate = Value.Convert(Schema, Value.Default(Schema, Value.Clean(Schema, present)));
  const bad = [...Value.Errors(Schema, candidate)].map((e) => `${e.path.slice(1)}: ${e.message}`);
  if (bad.length > 0) throw new Error(`Invalid environment: ${bad.join('; ')}`);
  return Value.Decode(Schema, candidate);
}

if (import.meta.main && process.argv.includes('--print-keys')) console.log(Object.keys(Schema.properties).join('\n'));
