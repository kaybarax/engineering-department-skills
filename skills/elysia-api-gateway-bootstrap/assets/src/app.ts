import { cors } from '@elysiajs/cors';
import { Elysia } from 'elysia';

import { cookieWriteAllowed } from './auth/auth-contract.js';
import {
  InvalidTokenError, VerifierUnavailableError, bearerToken, type Principal, type TokenVerifier,
} from './auth/token-verifier.js';
import { matchesPath, type GatewayConfig } from './config.js';
import { GatewayError, errorResponse, requestIdOf } from './errors.js';
import { clientAddress, clientHeaders, upstreamHeaders } from './headers.js';
import type { Log } from './log.js';
import { forward, readBody, type Fetch } from './proxy.js';
import { MemoryRateLimiter, type RateLimiter } from './rate-limit.js';

export interface Dependencies {
  config: GatewayConfig;
  verifier: TokenVerifier;
  /** `handle` of the auth module when it runs in this process; otherwise route /api/v1/auth to where it runs. */
  authHandler?: (request: Request) => Promise<Response>;
  fetcher?: Fetch;
  limiter?: RateLimiter;
  log: Log;
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createApp({ config, verifier, authHandler, fetcher = fetch, limiter, log }: Dependencies) {
  const limit = limiter ?? new MemoryRateLimiter(config.rateLimit.max, config.rateLimit.windowMs);
  const isPublic = (path: string) => config.publicPaths.some((p) => matchesPath(p, path));

  async function authenticate(request: Request, path: string): Promise<{ principal?: Principal; cookieToken?: string }> {
    let token = bearerToken(request.headers.get('authorization'));
    // Cookies are sent by the browser on its own, so writes that carry one must come from a known origin, public paths
    // such as logout included. A Bearer header cannot be sent cross-site without passing CORS.
    if (!token && !SAFE.has(request.method) && request.headers.has('cookie') && !cookieWriteAllowed(request.headers, config.corsOrigins)) {
      throw new GatewayError(403, 'ORIGIN_NOT_ALLOWED', 'Origin not allowed');
    }
    if (isPublic(path)) return {};
    let cookieToken: string | undefined;
    if (!token) {
      const pair = (request.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${config.authCookie}=`));
      cookieToken = bearerToken(`Bearer ${pair?.slice(config.authCookie.length + 1) ?? ''}`);
      token = cookieToken;
    }
    if (!token) throw new GatewayError(401, 'UNAUTHENTICATED', 'Missing access token', { 'www-authenticate': 'Bearer' });
    try {
      return { principal: await verifier.verify(token), cookieToken };
    } catch (error) {
      if (error instanceof InvalidTokenError) {
        throw new GatewayError(401, 'UNAUTHENTICATED', 'Invalid access token', { 'www-authenticate': 'Bearer error="invalid_token"' });
      }
      if (error instanceof VerifierUnavailableError) throw new GatewayError(503, 'AUTH_UNAVAILABLE', 'Cannot verify tokens now');
      throw error;
    }
  }

  async function handle(request: Request, socketIp: string): Promise<Response> {
    const started = performance.now();
    const requestId = requestIdOf(request);
    const url = new URL(request.url);
    let response: Response;
    try {
      if (/%(2f|5c|00)/i.test(url.pathname)) throw new GatewayError(400, 'BAD_PATH', 'Encoded separators are not allowed');
      if (request.headers.has('upgrade')) throw new GatewayError(501, 'UPGRADE_UNSUPPORTED', 'Route upgrades at the edge');
      const clientIp = clientAddress(socketIp, request.headers.get('x-forwarded-for'), config.trustedProxyHops);
      const count = async (key: string) => {
        const wait = await limit.hit(key);
        if (wait > 0) throw new GatewayError(429, 'RATE_LIMITED', 'Too many requests', { 'retry-after': String(wait) });
      };
      // Signed-in callers are counted by subject, so users behind one backend-for-frontend or office address do not
      // share a limit. Everyone else, failed tokens included, is counted by address.
      const { principal, cookieToken } = await authenticate(request, url.pathname).catch(async (error: unknown) => {
        await count(`ip:${clientIp}`);
        throw error;
      });
      await count(principal ? `sub:${principal.subject}` : `ip:${clientIp}`);
      if (authHandler && url.pathname.startsWith('/api/v1/auth/')) {
        const headers = new Headers(request.headers);
        headers.set('x-request-id', requestId);
        response = await authHandler(new Request(request.url, { method: request.method, headers }));
        log({ requestId, method: request.method, path: url.pathname, status: response.status, durationMs: Math.round(performance.now() - started) });
        return response;
      }
      const upstream = await forward(
        config,
        {
          method: request.method,
          path: url.pathname + url.search,
          headers: upstreamHeaders(request.headers, {
            requestId, clientIp, proto: url.protocol.slice(0, -1), host: url.host,
            principal, cookieToken, authCookie: config.authCookie,
          }),
          body: await readBody(request, config.maxBodyBytes),
          stickyKey: principal?.subject ?? clientIp,
          canaryHeader: request.headers.get('x-canary'),
          signal: request.signal,
        },
        fetcher,
      );
      response = new Response(upstream.body, { status: upstream.status, headers: clientHeaders(upstream.headers, requestId) });
    } catch (error) {
      const known = error instanceof GatewayError ? error : new GatewayError(500, 'INTERNAL', 'Internal error');
      if (known !== error) log({ level: 'error', msg: 'unhandled error', requestId, error: error instanceof Error ? error.stack : `thrown ${typeof error}` });
      response = errorResponse(known, requestId);
    }
    log({ requestId, method: request.method, path: url.pathname, status: response.status, durationMs: Math.round(performance.now() - started) });
    return response;
  }

  async function ready(): Promise<Response> {
    const checks = await Promise.all(
      [...new Set(config.routes.map((r) => r.url))].map(async (url) => {
        try {
          const res = await fetcher(`${url}/health/ready`, { signal: AbortSignal.timeout(2000) });
          await res.body?.cancel();
          return res.ok;
        } catch {
          return false;
        }
      }),
    );
    const ok = checks.every(Boolean);
    return Response.json({ status: ok ? 'ok' : 'unavailable' }, { status: ok ? 200 : 503 });
  }

  return new Elysia()
    // The library's default exposes the names of the request headers instead, so a browser could not read these.
    .use(cors({ origin: config.corsOrigins, credentials: true, exposeHeaders: ['x-request-id', 'idempotent-replayed', 'retry-after'] }))
    .onAfterHandle(({ set }) => {
      set.headers['x-content-type-options'] = 'nosniff';
      set.headers['referrer-policy'] = 'no-referrer';
    })
    .onError(({ code, request }) => {
      const requestId = requestIdOf(request);
      return errorResponse(
        code === 'NOT_FOUND' ? new GatewayError(404, 'NOT_FOUND', 'No route') : new GatewayError(500, 'INTERNAL', 'Internal error'),
        requestId,
      );
    })
    .get('/health/live', () => ({ status: 'ok' }))
    .get('/health/ready', () => ready())
    // parse: 'none' keeps the body unread so it can be forwarded byte for byte.
    .all('/api/v1/*', ({ request, server }) => handle(request, server?.requestIP(request)?.address ?? '127.0.0.1'), { parse: 'none' });
}
