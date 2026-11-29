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

/** The one place where the parts are put together. Tests pass their own fetch. */
export function createServices(config: AppConfig, fetcher?: typeof fetch): Services {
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
  // Cached answers belong to the user who fetched them.
  session.subscribe(() => {
    if (!session.user()) queryClient.clear();
  });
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
