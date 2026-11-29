import 'server-only';

// Read on every call, never at module load: the same image runs in every environment.
// Nothing here uses NEXT_PUBLIC_*, which `next build` freezes into the bundle.
export function apiBaseUrl(): URL {
  const value = process.env.API_BASE_URL;
  if (!value) throw new Error('API_BASE_URL is required');
  const url = new URL(value);
  if (url.pathname !== '/' || url.search) throw new Error('API_BASE_URL must be an origin without a path');
  return url;
}

export function allowedOrigins(): string[] {
  return (process.env.CORS_ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
}

/**
 * Address of an anonymous visitor, for the gateway's rate limit. Only the entry written by a known proxy counts:
 * Next.js has no socket here, so without TRUSTED_PROXY_HOPS every entry could have been typed by the client.
 */
export function clientAddress(headers: Headers): string | undefined {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS || 0);
  if (!Number.isInteger(hops) || hops < 0 || hops > 10) throw new Error('TRUSTED_PROXY_HOPS must be an integer between 0 and 10');
  const chain = (headers.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return hops === 0 ? undefined : chain[chain.length - hops];
}

/** The only values the browser may see. Add to this list on purpose; never spread process.env. */
export function publicConfig() {
  return { appEnv: process.env.APP_ENV ?? null };
}
