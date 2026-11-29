/** Every failed call ends as this error. `status` is 0 when there was no answer (`NETWORK`, `TIMEOUT`). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | undefined;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, requestId?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export interface Reply {
  readonly status: number;
  readonly ok: boolean;
  /** Parsed body; undefined when there is none or it is not JSON. */
  readonly json: unknown;
  readonly empty: boolean;
  readonly requestId: string;
}
export type Transport = (path: string, init?: RequestInit) => Promise<Reply>;

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The only place that calls fetch. It sends cookies, so it refuses every URL outside `<gateway>/api/v1/`. */
export function createTransport(apiBaseUrl: string, fetcher: typeof fetch = (...args) => fetch(...args), timeoutMs = 15_000): Transport {
  return async (path, init = {}) => {
    const url = URL.parse(apiBaseUrl + path);
    // Checked after parsing: "@evil.example" or "/../" change what the text seems to say.
    if (url?.origin !== apiBaseUrl || !url.pathname.startsWith('/api/v1/')) throw new TypeError('Not an API path of the gateway');
    const headers = new Headers(init.headers);
    const requestId = crypto.randomUUID();
    headers.set('x-request-id', requestId);
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    try {
      const response = await fetcher(url, { ...init, headers, credentials: 'include', signal });
      const text = await response.text();
      return {
        status: response.status,
        ok: response.ok,
        json: parse(text),
        empty: text === '',
        requestId: response.headers.get('x-request-id') ?? requestId,
      };
    } catch (error) {
      if (init.signal?.aborted) throw error;
      if (timeout.aborted) throw new ApiError(0, 'TIMEOUT', 'The server took too long to answer', requestId);
      throw new ApiError(0, 'NETWORK', 'The server could not be reached', requestId);
    }
  };
}

/** Maps the error envelope of the gateway. */
export function toApiError(reply: Reply): ApiError {
  const body = reply.json as { error?: Partial<ApiError> } | null | undefined;
  const error = body?.error;
  return new ApiError(
    reply.status,
    error?.code ?? 'UNKNOWN',
    error?.message ?? `HTTP ${reply.status}`,
    error?.requestId ?? reply.requestId,
    error?.details,
  );
}
