// Browser client. Same origin, so no URL or token is compiled into the bundle.
import { AUTH_PATHS, type LogoutResult } from './auth/auth-contract';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function toApiError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as { error?: Partial<ApiError> } | null;
  const error = body?.error;
  return new ApiError(
    response.status,
    error?.code ?? 'UNKNOWN',
    error?.message ?? response.statusText,
    error?.requestId ?? response.headers.get('x-request-id') ?? undefined,
    error?.details,
  );
}

let refreshing: Promise<boolean> | undefined;
/** One refresh at a time: parallel 401s share it instead of rotating the refresh token twice. */
export function refresh(): Promise<boolean> {
  refreshing ??= fetch(AUTH_PATHS.refresh, { method: 'POST' })
    .then((r) => r.ok, () => false)
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}

/** `path` starts with "/" and excludes /api/v1. A retried body must be a string or FormData. */
export async function api<T>(path: `/${string}`, init: RequestInit = {}): Promise<T> {
  const call = () => fetch(`/api/v1${path}`, { ...init, headers: new Headers(init.headers) });
  let response = await call();
  if (response.status === 401 && !path.startsWith('/auth/') && (await refresh())) response = await call();
  if (!response.ok) throw await toApiError(response);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Ends the session here, then at the provider. */
export async function signOut(): Promise<void> {
  const { logout_url } = await api<LogoutResult>('/auth/logout', { method: 'POST' });
  window.location.assign(logout_url ?? '/');
}
