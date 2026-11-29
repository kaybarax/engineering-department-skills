// The only module that reads the environment. `bun src/config.ts --print-keys` lists the keys for check-env-example.sh
// (env-secrets-management).
import { AUTH_PATHS, AUTH_PUBLIC_PATHS, authCookieName } from './auth/auth-contract.js';
import { LOG_LEVELS, type LogLevel } from './log.js';

/** Reading a variable that is not listed here is a type error, so the list stays complete. */
const ENV_KEYS = [
  'PORT', 'HOST', 'CORS_ALLOWED_ORIGINS', 'AUTH_ISSUER', 'AUTH_AUDIENCE', 'AUTH_JWKS_URL', 'AUTH_COOKIE_NAME', 'PRIMARY_API_URL', 'GATEWAY_ROUTES',
  'GATEWAY_PUBLIC_PATHS', 'CANARY_API_URL', 'CANARY_WEIGHT', 'CANARY_FALLBACK_ENABLED', 'CANARY_HEADER_ENABLED', 'TRUSTED_PROXY_HOPS',
  'UPSTREAM_TIMEOUT_MS', 'UPSTREAM_RETRIES', 'MAX_BODY_BYTES', 'RATE_LIMIT_MAX', 'RATE_LIMIT_WINDOW_MS', 'LOG_LEVEL', 'OTEL_SERVICE_NAME',
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

export interface GatewayConfig {
  port: number;
  host: string;
  service: string;
  logLevel: LogLevel;
  corsOrigins: string[];
  /** Longest prefix first; the last entry is always `/api/v1` -> primary. */
  routes: { prefix: string; url: string }[];
  canary?: { url: string; weight: number; fallback: boolean; allowHeader: boolean };
  publicPaths: string[];
  upstreamTimeoutMs: number;
  upstreamRetries: number;
  maxBodyBytes: number;
  rateLimit: { max: number; windowMs: number };
  /** How many proxies (edge, or the backend-for-frontend) append the address they saw to x-forwarded-for. */
  trustedProxyHops: number;
  authCookie: string;
}

/** An exact path, or a prefix ending in `/*`. */
export const matchesPath = (pattern: string, path: string): boolean =>
  path === pattern || (pattern.endsWith('/*') && path.startsWith(pattern.slice(0, -1)));

type Env = { [K in EnvKey]?: string | undefined };

const list = (value: string | undefined): string[] =>
  (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function integer(env: Env, name: EnvKey, fallback: number, min: number, max: number): number {
  const raw = env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function baseUrl(name: EnvKey, value: string | undefined): string {
  const url = new URL(value || fail(`${name} is required`));
  if (!['http:', 'https:'].includes(url.protocol)) fail(`${name} must be http or https`);
  return url.href.replace(/\/$/, '');
}

function fail(message: string): never {
  throw new Error(message);
}

export function loadConfig(source: Record<string, string | undefined>): GatewayConfig {
  const env = source as Env;
  const primary = baseUrl('PRIMARY_API_URL', env['PRIMARY_API_URL']);
  const extra = list(env['GATEWAY_ROUTES']).map((entry) => {
    const [prefix, url] = entry.split('=');
    if (!prefix?.startsWith('/api/v1/')) fail(`GATEWAY_ROUTES: bad prefix in "${entry}"`);
    return { prefix: prefix.replace(/\/$/, ''), url: baseUrl('GATEWAY_ROUTES', url) };
  });
  const weight = integer(env, 'CANARY_WEIGHT', 0, 0, 100);
  const allowHeader = env['CANARY_HEADER_ENABLED'] === 'true';
  const canary =
    weight > 0 || allowHeader
      ? {
          url: baseUrl('CANARY_API_URL', env['CANARY_API_URL']),
          weight,
          fallback: env['CANARY_FALLBACK_ENABLED'] !== 'false',
          allowHeader,
        }
      : undefined;
  const origins = list(env['CORS_ALLOWED_ORIGINS']);
  if (origins.includes('*')) fail('CORS_ALLOWED_ORIGINS must list origins, not *');
  const publicPaths = list(env['GATEWAY_PUBLIC_PATHS']);
  if (publicPaths.some((p) => matchesPath(p, AUTH_PATHS.me))) fail(`GATEWAY_PUBLIC_PATHS must not cover ${AUTH_PATHS.me}`);
  const logLevel = LOG_LEVELS.find((l) => l === (env['LOG_LEVEL'] || 'info')) ?? fail(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  return {
    port: integer(env, 'PORT', 4000, 0, 65535),
    host: env['HOST'] || '127.0.0.1',
    service: env['OTEL_SERVICE_NAME'] || fail('OTEL_SERVICE_NAME is required'),
    logLevel,
    corsOrigins: origins,
    routes: [...extra.sort((a, b) => b.prefix.length - a.prefix.length), { prefix: '/api/v1', url: primary }],
    canary,
    publicPaths: [...AUTH_PUBLIC_PATHS, ...publicPaths],
    upstreamTimeoutMs: integer(env, 'UPSTREAM_TIMEOUT_MS', 5000, 1, 120_000),
    upstreamRetries: integer(env, 'UPSTREAM_RETRIES', 1, 0, 5),
    maxBodyBytes: integer(env, 'MAX_BODY_BYTES', 1_048_576, 0, 104_857_600),
    rateLimit: {
      max: integer(env, 'RATE_LIMIT_MAX', 120, 1, 1_000_000),
      windowMs: integer(env, 'RATE_LIMIT_WINDOW_MS', 60_000, 100, 86_400_000),
    },
    trustedProxyHops: integer(env, 'TRUSTED_PROXY_HOPS', 0, 0, 10),
    authCookie: authCookieName(env),
  };
}

if (import.meta.main && process.argv.includes('--print-keys')) console.log(ENV_KEYS.join('\n'));
