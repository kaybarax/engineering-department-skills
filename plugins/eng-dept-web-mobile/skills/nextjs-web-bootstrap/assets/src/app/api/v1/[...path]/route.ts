import { type NextRequest } from 'next/server';
import { authCookieName } from '@/lib/auth/auth-contract';
import { allowedOrigins, apiBaseUrl, clientAddress } from '@/lib/server/runtime-config';

// Backend-for-frontend: the browser calls this origin, the token stays in an HttpOnly cookie,
// and only the headers below reach the gateway (so x-user-id and friends are dropped).
const FORWARD = ['accept', 'accept-language', 'content-type', 'idempotency-key', 'if-match', 'if-none-match', 'traceparent', 'tracestate'];
const RETURN = ['cache-control', 'content-type', 'content-disposition', 'content-language', 'etag', 'last-modified', 'location', 'retry-after', 'vary'];
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

function fail(status: number, code: string, message: string, requestId: string) {
  return Response.json({ error: { code, message, requestId } }, { status, headers: { 'x-request-id': requestId, 'cache-control': 'no-store' } });
}

function sameSite(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  return origin !== null && allowedOrigins().includes(origin);
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const incomingId = request.headers.get('x-request-id') ?? '';
  const requestId = /^[\w-]{8,128}$/.test(incomingId) ? incomingId : crypto.randomUUID();
  if (!SAFE.has(request.method) && !sameSite(request)) return fail(403, 'CSRF_REJECTED', 'Cross-site request rejected', requestId);

  const { path } = await context.params;
  const segments = path.map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return '';
    }
  });
  if (segments.some((s) => s === '' || s === '.' || s === '..' || /[\\/\0]/.test(s)))
    return fail(400, 'INVALID_PATH', 'Invalid path', requestId);

  const target = new URL(`/api/v1/${segments.map(encodeURIComponent).join('/')}`, apiBaseUrl());
  target.search = request.nextUrl.search;

  const headers = new Headers({ 'x-request-id': requestId });
  for (const name of FORWARD) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const token = request.cookies.get(authCookieName(process.env))?.value;
  if (token) headers.set('authorization', `Bearer ${token}`);
  const address = clientAddress(request.headers);
  if (address) headers.set('x-forwarded-for', address);
  // Login, callback, refresh and logout read and set cookies upstream, where the origin is checked again.
  const isAuth = segments[0] === 'auth';
  if (isAuth) {
    for (const name of ['cookie', 'origin', 'sec-fetch-site']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: SAFE.has(request.method) ? undefined : request.body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]),
      duplex: 'half',
    } as RequestInit);
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
    return timedOut
      ? fail(504, 'GATEWAY_TIMEOUT', 'The gateway did not answer in time', requestId)
      : fail(502, 'GATEWAY_UNREACHABLE', 'The gateway could not be reached', requestId);
  }

  const out = new Headers({ 'x-request-id': requestId });
  for (const name of RETURN) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  if (!out.has('cache-control')) out.set('cache-control', 'no-store');
  if (isAuth) for (const value of upstream.headers.getSetCookie()) out.append('set-cookie', value);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { handle as DELETE, handle as GET, handle as HEAD, handle as PATCH, handle as POST, handle as PUT };
