import { ApiError, toApiError, type Transport } from '../http';
import { AUTH_PATHS, type LogoutResult, type Me, safeReturnPath } from './auth-contract';

export interface Session {
  /** The signed-in user as far as this tab knows. */
  readonly user: () => Me | null;
  /** Calls the listener whenever `user()` changes. Returns the function that stops it. */
  readonly subscribe: (listener: () => void) => () => void;
  /** The user, or null when nobody is signed in. Throws when that cannot be found out now. */
  readonly load: () => Promise<Me | null>;
  /** Asks again who is signed in: all tabs share the cookies. Throws, and keeps the user, when that cannot be found out now. */
  readonly revalidate: () => Promise<void>;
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

/** The provider's logout page or a path of this site. `javascript:` and the like would run in this page. */
function logoutTarget(url: unknown): string {
  const allowed = typeof url === 'string' && url !== '' && /^https?:$/.test(URL.parse(url, 'http://site.invalid')?.protocol ?? '');
  return allowed ? url : '/login';
}

/** Cookie session of the login module at the gateway. This code never sees a token. */
export function createSession(
  transport: Transport,
  apiBaseUrl: string,
  navigate: (url: string) => void = (url) => window.location.assign(url),
): Session {
  let current: Me | null = null;
  /** Counts changes of `current`, so a late answer cannot bring back a user who has gone. */
  let changes = 0;
  let refreshes = 0;
  let refreshing: Promise<boolean> | undefined;
  let loading: Promise<Me | null> | undefined;
  const listeners = new Set<() => void>();

  function set(user: Me | null): void {
    if (JSON.stringify(user) === JSON.stringify(current)) return;
    current = user;
    changes += 1;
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
    const before = changes;
    const user = (await me()) ?? ((await refresh()) ? await me() : null);
    if (before === changes) set(user);
    return current;
  }

  function ask(): Promise<Me | null> {
    loading ??= runLoad().finally(() => {
      loading = undefined;
    });
    return loading;
  }

  return {
    user: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      return current ? Promise.resolve(current) : ask();
    },
    async revalidate() {
      // `changes` is 0 for a visitor who never signed in here.
      if (changes > 0) await ask();
    },
    refresh,
    refreshCount: () => refreshes,
    loginUrl: (returnTo) => `${apiBaseUrl}${AUTH_PATHS.login}?return_to=${encodeURIComponent(safeReturnPath(returnTo))}`,
    async signOut() {
      const reply = await transport(AUTH_PATHS.logout, { method: 'POST' });
      if (!reply.ok) throw toApiError(reply);
      set(null);
      navigate(logoutTarget((reply.json as LogoutResult | undefined)?.logout_url));
    },
  };
}
