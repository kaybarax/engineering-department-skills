import { createBrowserRouter, type LoaderFunctionArgs, redirect, type RouteObject } from 'react-router';

import { safeReturnPath } from '../lib/auth/auth-contract';
import { requireSession } from '../lib/auth/require-session';
import type { Services } from '../lib/services';
import { Loading, NotFound, PageError, Root } from './root';

export function appRoutes({ session }: Services): RouteObject[] {
  /** Skips the sign-in page when there is a session. Not after a failed sign-in, so its reason is shown. */
  async function loginLoader({ request }: LoaderFunctionArgs) {
    const params = new URL(request.url).searchParams;
    if (params.has('error')) return null;
    // When the provider is down the page still opens.
    if (!(await session.load().catch(() => null))) return null;
    return redirect(safeReturnPath(params.get('next')));
  }

  return [
    {
      Component: Root,
      HydrateFallback: Loading,
      children: [
        {
          ErrorBoundary: PageError,
          children: [
            { path: 'login', loader: loginLoader, lazy: { Component: async () => (await import('../features/auth/login')).Login } },
            {
              // Private pages go here. Each is one lazy import, so its code is loaded when it is opened.
              middleware: [requireSession(session)],
              lazy: { Component: async () => (await import('../features/auth/signed-in')).SignedIn },
              children: [{ index: true, lazy: { Component: async () => (await import('../features/home/home')).Home } }],
            },
            { path: '*', Component: NotFound },
          ],
        },
      ],
    },
  ];
}

export const createAppRouter = (services: Services) => createBrowserRouter(appRoutes(services));
