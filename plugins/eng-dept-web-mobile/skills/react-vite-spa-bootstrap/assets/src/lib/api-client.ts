import type { Session } from './auth/session';
import { ApiError, toApiError, type Transport } from './http';

export interface ApiInit extends RequestInit {
  /** Sent as the JSON body. Other bodies go in `body` and must be a string or FormData, because they may be sent twice. */
  json?: unknown;
}
export type Api = <T>(path: `/${string}`, init?: ApiInit) => Promise<T>;

/** `path` starts with "/" and excludes /api/v1. Throws ApiError. Cookies carry the session; there is no token here. */
export function createApi(transport: Transport, session: Pick<Session, 'refresh' | 'refreshCount'>): Api {
  return async <T>(path: `/${string}`, { json, ...init }: ApiInit = {}): Promise<T> => {
    const headers = new Headers(init.headers);
    if (json !== undefined) headers.set('content-type', 'application/json');
    const send = () => transport(`/api/v1${path}`, { ...init, headers, ...(json !== undefined && { body: JSON.stringify(json) }) });

    const before = session.refreshCount();
    let reply = await send();
    // At most one retry. If another call refreshed meanwhile, the new cookie is already there.
    if (reply.status === 401 && !path.startsWith('/auth/') && (session.refreshCount() !== before || (await session.refresh()))) {
      reply = await send();
    }
    if (!reply.ok) throw toApiError(reply);
    if (reply.json === undefined && !reply.empty) throw new ApiError(reply.status, 'BAD_RESPONSE', 'The answer is not JSON', reply.requestId);
    return reply.json as T;
  };
}
