import { ApiError, toApiError } from './errors.js';

/** Everything that differs between browser, React Native, Node and Bun is passed in. */
export interface ClientConfig {
  baseUrl: string;
  getToken?: () => string | undefined | Promise<string | undefined>;
  /** Called once after a 401. Return true when a new token is ready; the request is then sent again. */
  onUnauthorized?: () => Promise<boolean>;
  timeoutMs?: number;
  retries?: number;
  fetch?: typeof globalThis.fetch;
  /** 'include' for browser apps that use the gateway's HttpOnly cookie. */
  credentials?: RequestCredentials;
  newRequestId?: () => string;
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const REPEATABLE = new Set(['GET', 'HEAD']);
const RETRY_STATUS = new Set([429, 502, 503, 504]);

export interface HttpClient {
  request<T>(method: string, path: string, options?: RequestOptions): Promise<T>;
}

export function createHttpClient(config: ClientConfig): HttpClient {
  const base = config.baseUrl.replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) throw new Error('baseUrl must be an absolute http(s) URL');
  const send = config.fetch ?? globalThis.fetch.bind(globalThis);
  const sleep = config.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // React Native has no crypto.randomUUID by default.
  const newRequestId =
    config.newRequestId ?? (() => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
  let refreshing: Promise<boolean> | undefined;

  // Many requests that fail together share one refresh.
  const refresh = (): Promise<boolean> => {
    refreshing ??= config.onUnauthorized!().finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  };

  async function attempt(method: string, url: string, requestId: string, o: RequestOptions): Promise<Response> {
    const token = await config.getToken?.();
    const controller = new AbortController();
    const abort = (): void => controller.abort(o.signal?.reason);
    if (o.signal?.aborted) abort();
    o.signal?.addEventListener('abort', abort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, o.timeoutMs ?? config.timeoutMs ?? 10_000);
    try {
      const response = await send(url, {
        method,
        signal: controller.signal,
        ...(config.credentials && { credentials: config.credentials }),
        ...(o.body !== undefined && { body: JSON.stringify(o.body) }),
        headers: {
          accept: 'application/json',
          ...(o.body !== undefined && { 'content-type': 'application/json' }),
          ...(token && { authorization: `Bearer ${token}` }),
          ...o.headers,
          'x-request-id': requestId,
        },
      });
      // Read inside the timeout: a body can stall too.
      const body = [204, 205, 304].includes(response.status) ? null : await response.arrayBuffer();
      return new Response(body, { status: response.status, headers: response.headers });
    } catch (cause) {
      if (o.signal?.aborted) throw new ApiError(0, 'ABORTED', 'Request was cancelled', requestId, undefined, { cause });
      throw timedOut
        ? new ApiError(0, 'TIMEOUT', 'Request timed out', requestId, undefined, { cause })
        : new ApiError(0, 'NETWORK', 'Network request failed', requestId, undefined, { cause });
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', abort);
    }
  }

  async function request<T>(method: string, path: string, o: RequestOptions = {}): Promise<T> {
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error('path must start with one slash');
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(o.query ?? {})) if (value !== undefined) query.set(key, String(value));
    const search = query.toString();
    const url = base + path + (search && `?${search}`);
    const requestId = newRequestId();
    let retries = REPEATABLE.has(method) ? (config.retries ?? 2) : 0; // writes are never sent twice on failure
    let refreshed = false;

    for (let round = 0; ; round++) {
      let response: Response;
      try {
        response = await attempt(method, url, requestId, o);
      } catch (error) {
        const again = error instanceof ApiError && error.code !== 'ABORTED' && retries-- > 0;
        if (!again) throw error;
        await sleep(Math.random() * 200 * 2 ** round);
        continue;
      }
      if (response.ok) {
        const text = await response.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }
      // A 401 means the server did not act on the request, so one resend is safe for every method.
      if (response.status === 401 && config.onUnauthorized && !refreshed) {
        refreshed = true;
        if (await refresh()) continue;
      }
      if (RETRY_STATUS.has(response.status) && retries-- > 0) {
        const after = Number(response.headers.get('retry-after'));
        await sleep(after > 0 ? Math.min(after * 1000, 10_000) : Math.random() * 200 * 2 ** round);
        continue;
      }
      throw await toApiError(response);
    }
  }
  return { request };
}
