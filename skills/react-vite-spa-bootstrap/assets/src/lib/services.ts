import { QueryClient } from '@tanstack/react-query';
import { createContext, use, useSyncExternalStore } from 'react';

import { type Api, createApi } from './api-client';
import type { Me } from './auth/auth-contract';
import { createSession, type Session } from './auth/session';
import type { AppConfig } from './config';
import { ApiError, createTransport } from './http';

export interface Services {
  readonly config: AppConfig;
  readonly api: Api;
  readonly session: Session;
  readonly queryClient: QueryClient;
}

/** The one place where the parts are put together. Tests pass their own fetch and reload. */
export function createServices(config: AppConfig, fetcher?: typeof fetch, reload = () => window.location.reload()): Services {
  const transport = createTransport(config.apiBaseUrl, fetcher);
  const session = createSession(transport, config.apiBaseUrl);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Repeating a 4xx answer does not change it.
        retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
    },
  });
  // Cached answers belong to the user who fetched them. Router and component state do too: for another user start again.
  let last: Me | null = null;
  session.subscribe(() => {
    const user = session.user();
    const other = last !== null && user !== null && (user.sub !== last.sub || user.tenant_id !== last.tenant_id);
    if (!user || other) queryClient.clear();
    if (other) reload();
    last = user ?? last;
  });
  // Another tab may have signed out or in meanwhile. Pre-rendering has no window.
  if (typeof window !== 'undefined') {
    for (const event of ['focus', 'visibilitychange', 'pageshow']) {
      window.addEventListener(event, () => {
        if (document.visibilityState === 'visible') session.revalidate().catch(() => {}); // unknown: keep the user
      });
    }
  }
  return { config, api: createApi(transport, session), session, queryClient };
}

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const services = use(ServicesContext);
  if (!services) throw new Error('ServicesContext is missing');
  return services;
}

export function useUser(): Me | null {
  const { session } = useServices();
  return useSyncExternalStore(session.subscribe, session.user);
}
