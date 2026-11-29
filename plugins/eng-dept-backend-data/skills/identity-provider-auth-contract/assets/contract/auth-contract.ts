// Shared by the auth module, the gateway and every TypeScript client. No imports, so it can be copied anywhere.
// Bodies are described by auth-contract.schema.json.

export const AUTH_PATHS = {
  login: '/api/v1/auth/login',
  callback: '/api/v1/auth/callback',
  refresh: '/api/v1/auth/refresh',
  logout: '/api/v1/auth/logout',
  me: '/api/v1/auth/me',
} as const;

/** Exactly these skip the token check. `/me` does not. */
export const AUTH_PUBLIC_PATHS: readonly string[] = [AUTH_PATHS.login, AUTH_PATHS.callback, AUTH_PATHS.refresh, AUTH_PATHS.logout];

export const DEFAULT_AUTH_COOKIE = 'access_token';

/** The one place that turns AUTH_COOKIE_NAME into a name. Blank or unset means the default. */
export function authCookieName(env: Record<string, string | undefined>): string {
  const name = env['AUTH_COOKIE_NAME'] || DEFAULT_AUTH_COOKIE;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw new Error('AUTH_COOKIE_NAME is not a valid cookie name');
  return name;
}

export interface Me {
  sub: string;
  tenant_id: string | null;
  roles: string[];
  scope: string;
}

export interface LogoutResult {
  logout_url: string | null;
}

export const toMe = (p: { subject: string; tenantId?: string; roles: string[]; scopes: string[] }): Me => ({
  sub: p.subject,
  tenant_id: p.tenantId ?? null,
  roles: p.roles,
  scope: p.scopes.join(' '),
});

/** Where to go after login: a path on the app's own origin, or "/". Never another origin. */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.length > 2048) return '/';
  const base = 'http://return.invalid';
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return '/';
  }
  // Checked after parsing: the parser turns "/\evil", "/<tab>/evil" and "/.//evil" into something else.
  if (url.origin !== base || url.pathname.startsWith('//') || url.pathname.startsWith('/api/')) return '/';
  return url.pathname + url.search + url.hash;
}

/**
 * Browsers attach cookies on their own, so a write that relies on one must come from a listed origin.
 * Only when Origin is absent does Sec-Fetch-Site count; scripts cannot set either header.
 */
export function cookieWriteAllowed(headers: Headers, origins: readonly string[]): boolean {
  const origin = headers.get('origin');
  return origin !== null ? origins.includes(origin) : headers.get('sec-fetch-site') === 'same-origin';
}
