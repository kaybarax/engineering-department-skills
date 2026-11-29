import { readFileSync } from 'node:fs';

import { AUTH_PATHS, authCookieName } from './auth-contract';

export interface AuthConfig {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  clientAuthMethod: 'client_secret_post' | 'client_secret_basic';
  /** Registered at the provider, character for character. */
  redirectUri: string;
  /** PUBLIC_BASE_URL: where the browser lands after login and logout. */
  appOrigin: string;
  /** Origins that may send cookie writes: the app's own plus CORS_ALLOWED_ORIGINS. */
  allowedOrigins: string[];
  scope: string;
  /** Sent with the authorization request, for example `audience` or `resource`. */
  authorizationParams: Record<string, string>;
  idTokenAlg: string;
  cookieName: string;
  secureCookies: boolean;
  sessionKey: Uint8Array;
  sessionTtlSeconds: number;
  /** A second tab or a repeated request within this time gets the same result instead of being treated as theft. */
  graceSeconds: number;
  /** Only local and test may keep sessions in memory. */
  allowMemorySessions: boolean;
}

type Env = Record<string, string | undefined>;
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const RESERVED = new Set([
  'client_id', 'client_secret', 'redirect_uri', 'response_type', 'response_mode', 'scope', 'state', 'nonce', 'code_challenge', 'code_challenge_method', 'request', 'request_uri',
]);

function fail(message: string): never {
  throw new Error(message);
}

function secret(env: Env, name: string): string | undefined {
  const file = env[`${name}_FILE`];
  return (file ? readFileSync(file, 'utf8').trim() : env[name]) || undefined;
}

function required(env: Env, name: string): string {
  return env[name] || fail(`${name} is required`);
}

function url(env: Env, name: string): URL {
  const value = URL.parse(required(env, name)) ?? fail(`${name} must be a URL`);
  const local = value.protocol === 'http:' && LOOPBACK.includes(value.hostname);
  if (value.protocol !== 'https:' && !local) fail(`${name} must use https`);
  return value;
}

function origin(name: string, value: string): string {
  if (URL.parse(value)?.origin !== value) fail(`${name} must list exact origins`);
  return value;
}

function seconds(env: Env, name: string, fallback: number, min: number, max: number): number {
  const value = env[name] ? Number(env[name]) : fallback;
  if (!Number.isInteger(value) || value < min || value > max) fail(`${name} must be an integer between ${min} and ${max}`);
  return value;
}

/** Throws at startup and names the variable; values are never printed. */
export function loadAuthConfig(env: Env): AuthConfig {
  const appEnv = required(env, 'APP_ENV');
  const local = appEnv === 'local' || appEnv === 'test';
  const issuer = required(env, 'AUTH_ISSUER');
  url(env, 'AUTH_ISSUER');
  const appOrigin = origin('PUBLIC_BASE_URL', url(env, 'PUBLIC_BASE_URL').href.replace(/\/$/, ''));
  // Differs from the app's origin only when the browser calls a gateway on another origin.
  const redirect = url({ AUTH_REDIRECT_URI: env['AUTH_REDIRECT_URI'] || appOrigin + AUTH_PATHS.callback }, 'AUTH_REDIRECT_URI');
  if (redirect.pathname !== AUTH_PATHS.callback || redirect.search || redirect.hash) fail(`AUTH_REDIRECT_URI must end in ${AUTH_PATHS.callback}`);
  if (!local && [redirect.protocol, new URL(appOrigin).protocol].some((p) => p !== 'https:')) {
    fail('PUBLIC_BASE_URL and AUTH_REDIRECT_URI must use https outside local and test');
  }
  const extra = (env['CORS_ALLOWED_ORIGINS'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const sessionKey = Buffer.from(secret(env, 'AUTH_SESSION_KEY') ?? fail('AUTH_SESSION_KEY or AUTH_SESSION_KEY_FILE is required'), 'base64url');
  if (sessionKey.byteLength < 32) fail('AUTH_SESSION_KEY must be at least 32 bytes, base64url');
  const authorizationParams = Object.fromEntries(new URLSearchParams(env['AUTH_AUTHORIZATION_PARAMS'] ?? ''));
  if (Object.keys(authorizationParams).some((k) => RESERVED.has(k))) fail('AUTH_AUTHORIZATION_PARAMS sets a reserved parameter');
  const clientAuthMethod = env['AUTH_CLIENT_AUTH_METHOD'] || 'client_secret_post';
  if (clientAuthMethod !== 'client_secret_post' && clientAuthMethod !== 'client_secret_basic') fail('AUTH_CLIENT_AUTH_METHOD is unknown');
  const scope = env['AUTH_SCOPE'] || 'openid';
  if (!scope.split(' ').includes('openid')) fail('AUTH_SCOPE must contain openid');
  return {
    issuer,
    clientId: required(env, 'AUTH_CLIENT_ID'),
    clientSecret: secret(env, 'AUTH_CLIENT_SECRET'),
    clientAuthMethod,
    redirectUri: redirect.href,
    appOrigin,
    allowedOrigins: [...new Set([appOrigin, ...extra.map((o) => origin('CORS_ALLOWED_ORIGINS', o))])],
    scope,
    authorizationParams,
    idTokenAlg: env['AUTH_ID_TOKEN_ALG'] || 'RS256',
    cookieName: authCookieName(env),
    secureCookies: redirect.protocol === 'https:',
    sessionKey,
    sessionTtlSeconds: seconds(env, 'AUTH_SESSION_TTL_SECONDS', 604_800, 60, 7_776_000),
    graceSeconds: seconds(env, 'AUTH_REFRESH_GRACE_SECONDS', 10, 0, 60),
    allowMemorySessions: local,
  };
}
