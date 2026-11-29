import DataLoader from 'dataloader';
import type { Principal } from './auth/token-verifier.js';
import { Upstream, type UserDto } from './upstream.js';

export interface Context {
  principal: Principal;
  upstream: Upstream;
  loaders: { user: DataLoader<string, UserDto | null> };
}

/** Called once per request. A loader kept at module level would serve one user's data to another. */
export function createContext(o: {
  principal: Principal; token: string; requestId: string; traceparent?: string; baseUrl: string; timeoutMs: number;
}): Context {
  const upstream = new Upstream(
    o.baseUrl,
    {
      authorization: `Bearer ${o.token}`,
      'x-request-id': o.requestId,
      ...(o.traceparent && { traceparent: o.traceparent }),
    },
    o.timeoutMs,
  );
  return {
    principal: o.principal,
    upstream,
    loaders: {
      user: new DataLoader(
        async (ids) => {
          const query = new URLSearchParams({ ids: ids.join(',') });
          const users = await upstream.get<UserDto[]>(`/api/v1/users?${query}`);
          const byId = new Map(users.map((u) => [u.id, u]));
          return ids.map((id) => byId.get(id) ?? null); // same length and order as `ids`
        },
        { maxBatchSize: 100 },
      ),
    },
  };
}
