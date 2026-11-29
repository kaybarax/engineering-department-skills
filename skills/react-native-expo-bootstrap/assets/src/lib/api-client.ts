import type { TokenStore, Tokens } from './token-store';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/** Thrown by `refresh` when the provider definitely refused the refresh token. */
export class SessionEndedError extends Error {}

interface Options {
  baseUrl: string;
  store: TokenStore;
  /** Talks to the identity provider (oidc.ts), not to our API. */
  refresh: (refreshToken: string) => Promise<Tokens>;
  onSignedOut: () => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function createApiClient({ baseUrl, store, refresh, onSignedOut, fetch: send = fetch, timeoutMs = 15_000 }: Options) {
  let refreshing: Promise<Tokens | null> | undefined;

  async function request(path: string, init: RequestInit, accessToken?: string) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = new Headers(init.headers);
    if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
    if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
    try {
      return await send(`${baseUrl}/api/v1${path}`, { ...init, headers, signal: controller.signal });
    } catch (cause) {
      throw new ApiError(0, controller.signal.aborted ? 'TIMEOUT' : 'OFFLINE', String(cause));
    } finally {
      clearTimeout(timer);
    }
  }

  async function doRefresh(refreshToken: string): Promise<Tokens | null> {
    try {
      const tokens = await refresh(refreshToken);
      await store.write(tokens);
      return tokens;
    } catch (error) {
      // Only a definite rejection ends the session; a 5xx or lost connection must not sign the user out.
      if (error instanceof SessionEndedError) {
        await store.clear();
        onSignedOut();
        return null;
      }
      throw error instanceof ApiError ? error : new ApiError(0, 'REFRESH_UNAVAILABLE', String(error));
    }
  }

  async function toError(response: Response) {
    const body = (await response.json().catch(() => null)) as { error?: Partial<ApiError> } | null;
    return new ApiError(response.status, body?.error?.code ?? 'UNKNOWN', body?.error?.message ?? `HTTP ${response.status}`, body?.error?.requestId);
  }

  return async function api<T>(path: `/${string}`, init: RequestInit = {}): Promise<T> {
    const tokens = await store.read();
    let response = await request(path, init, tokens?.accessToken);
    if (response.status === 401 && tokens) {
      // Another call may have refreshed while this one was in flight: use its token.
      const current = await store.read();
      let next: Tokens | null = current;
      if (current && current.accessToken === tokens.accessToken) {
        refreshing ??= doRefresh(current.refreshToken).finally(() => {
          refreshing = undefined;
        });
        next = await refreshing;
      }
      if (next) response = await request(path, init, next.accessToken);
    }
    if (!response.ok) throw await toError(response);
    return (response.status === 204 ? undefined : await response.json()) as T;
  };
}
