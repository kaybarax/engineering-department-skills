import type { GatewayConfig } from './config.js';
import { GatewayError } from './errors.js';

/** Methods that may be sent twice: retry, and canary -> primary fallback. Nothing else is ever replayed. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const replayable = (request: ProxyRequest): boolean =>
  SAFE_METHODS.has(request.method) && !request.path.startsWith('/api/v1/auth/'); // the login callback carries a one-time code
const RETRYABLE = new Set([502, 503, 504]);

export type Fetch = (url: string, init: BunFetchRequestInit) => Promise<Response>;

export interface ProxyRequest {
  method: string;
  path: string;
  headers: Headers;
  body?: ArrayBuffer;
  /** Stable per caller, so one caller stays on one side of the canary. */
  stickyKey: string;
  canaryHeader?: string | null;
  signal?: AbortSignal;
}

const bucket = (key: string): number => Number(BigInt(Bun.hash(key)) % 100n);

export function chooseTargets(config: GatewayConfig, request: ProxyRequest): string[] {
  const pathname = request.path.split('?')[0] ?? '';
  const route = config.routes.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  if (!route) throw new GatewayError(404, 'NOT_FOUND', 'No route');
  const { canary } = config;
  const isPrimary = route === config.routes.at(-1);
  if (!canary || !isPrimary) return [route.url];
  const forced = canary.allowHeader && request.canaryHeader === 'true';
  if (!forced && bucket(request.stickyKey) >= canary.weight) return [route.url];
  // A failed write may already have happened on the canary: only safe methods fall back.
  return canary.fallback && replayable(request) ? [canary.url, route.url] : [canary.url];
}

async function once(config: GatewayConfig, target: string, request: ProxyRequest, fetcher: Fetch): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('upstream timeout', 'TimeoutError')), config.upstreamTimeoutMs);
  const signal = request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal;
  try {
    // The timer covers headers only, so long streams are not cut. `decompress: false` passes bytes through untouched.
    return await fetcher(target + request.path, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'manual',
      decompress: false,
      signal,
    });
  } catch (cause) {
    if (controller.signal.aborted) throw new GatewayError(504, 'UPSTREAM_TIMEOUT', 'Upstream did not answer in time');
    throw new GatewayError(502, 'UPSTREAM_UNREACHABLE', 'Upstream is not reachable');
  } finally {
    clearTimeout(timer);
  }
}

export async function forward(config: GatewayConfig, request: ProxyRequest, fetcher: Fetch = fetch): Promise<Response> {
  const safe = replayable(request);
  const attempts = chooseTargets(config, request).flatMap((target) =>
    Array.from({ length: safe ? config.upstreamRetries + 1 : 1 }, () => target),
  );
  let failure: Response | GatewayError = new GatewayError(502, 'UPSTREAM_UNREACHABLE', 'No upstream');
  for (const [index, target] of attempts.entries()) {
    if (request.signal?.aborted) break;
    const last = index === attempts.length - 1;
    const nextIsOther = !last && attempts[index + 1] !== target;
    if (index > 0 && attempts[index - 1] === target) {
      await Bun.sleep(Math.random() * Math.min(1000, 50 * 2 ** index));
    }
    try {
      const response = await once(config, target, request, fetcher);
      // Any 5xx from the canary sends a safe request to the primary; otherwise only 502/503/504 are retried.
      const failed = nextIsOther ? response.status >= 500 : RETRYABLE.has(response.status);
      if (!failed || last) return response;
      await response.body?.cancel();
      failure = response;
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
      failure = error;
    }
  }
  if (failure instanceof GatewayError) throw failure;
  throw new GatewayError(502, 'UPSTREAM_ERROR', 'Upstream failed');
}

/** Reads the body with a hard limit that also holds for chunked requests without content-length. */
export async function readBody(request: Request, limit: number): Promise<ArrayBuffer | undefined> {
  if (!request.body) return undefined;
  const tooLarge = new GatewayError(413, 'BODY_TOO_LARGE', `Body exceeds ${limit} bytes`);
  if (Number(request.headers.get('content-length') ?? 0) > limit) throw tooLarge;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) throw tooLarge;
    chunks.push(chunk);
  }
  return Bun.concatArrayBuffers(chunks);
}
