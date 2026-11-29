import { ApiError, toApiError, type Transport } from '../http';
import { AUTH_PATHS, type LogoutResult, type Me, safeReturnPath } from './auth-contract';

export interface Session {
  /** The signed-in user as far as this tab knows. */
  readonly user: () => Me | null;
  /** Calls the listener whenever `user()` changes. Returns the function that stops it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** The user, or null when nobody is signed in. Throws when that cannot be found out now. */
  readonly load: () => Promise<Me | null>;
  /** True: new cookies. False: the session ended. Throws when the provider is down; the session is kept. */
  readonly refresh: () => Promise<boolean>;
  /** Number of refreshes so far, to recognise a 401 that was sent before the last one. */
  readonly refreshCount: () => number;
  /** Where the browser must navigate to sign in; it comes back to `returnTo`. */
  readonly loginUrl: (returnTo: string | null) => string;
  /** Ends the session here and at the provider. */
  readonly signOut: () => Promise<void>;
}

function isMe(value: unknown): value is Me {
  const me = (value ?? {}) as Record<string, unknown>;
  return typeof me['sub'] === 'string' && Array.isArray(me['roles']);
}

/** Cookie session of the login module at the gateway. This code never sees a token. */
export function createSession(
  transport: Transport,
  apiBaseUrl: string,
  navigate: (url: string) => void = (url) => window.location.assign(url),
): Session {
  let current: Me | null = null;
  let refreshes = 0;
  let refreshing: Promise<boolean> | undefined;
  let loading: Promise<Me | null> | undefined;
  const listeners = new Set<() => void>();

  function set(user: Me | null): void {
    if (user === current) return;
    current = user;
    for (const listener of listeners) listener();
  }

  async function me(): Promise<Me | null> {
    const reply = await transport(AUTH_PATHS.me);
    if (reply.status === 401) return null;
    if (!reply.ok) throw toApiError(reply);
    if (!isMe(reply.json)) throw new ApiError(reply.status, 'BAD_RESPONSE', 'Unexpected answer from /me', reply.requestId);
    return reply.json;
  }

  async function runRefresh(): Promise<boolean> {
    const reply = await transport(AUTH_PATHS.refresh, { method: 'POST' });
    if (reply.ok) {
      refreshes += 1;
      return true;
    }
    // Only 401 says that the session is over. 403 (origin not listed) and 503 (provider down) do not.
    if (reply.status !== 401) throw toApiError(reply);
    set(null);
    return false;
  }

  /** Parallel callers share one refresh: the refresh cookie rotates. */
  function refresh(): Promise<boolean> {
    refreshing ??= runRefresh().finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  }

  /** The access cookie lives for minutes, the session for days: one refresh before giving up. */
  async function runLoad(): Promise<Me | null> {
    const user = (await me()) ?? ((await refresh()) ? await me() : null);
    set(user);
    return user;
  }

  return {
    user: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      if (current) return Promise.resolve(current);
      loading ??= runLoad().finally(() => {
        loading = undefined;
      });
      return loading;
    },
    refresh,
    refreshCount: () => refreshes,
    loginUrl: (returnTo) => `${apiBaseUrl}${AUTH_PATHS.login}?return_to=${encodeURIComponent(safeReturnPath(returnTo))}`,
    async signOut() {
      const reply = await transport(AUTH_PATHS.logout, { method: 'POST' });
      if (!reply.ok) throw toApiError(reply);
      set(null);
      navigate((reply.json as LogoutResult | undefined)?.logout_url ?? '/login');
    },
  };
}
