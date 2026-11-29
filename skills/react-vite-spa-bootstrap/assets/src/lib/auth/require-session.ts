import { redirect } from 'react-router';

import type { Session } from './session';

/**
 * Route middleware: runs before every navigation into the route and before its loaders. A parent loader would run once
 * and in parallel with the child loaders. Convenience only: the gateway decides what a user may read or change.
 */
export function requireSession(session: Session): (args: { request: Request }) => Promise<void> {
  return async ({ request }) => {
    if (await session.load()) return;
    const { pathname, search } = new URL(request.url);
    const toLogin: unknown = redirect(`/login?next=${encodeURIComponent(pathname + search)}`);
    throw toLogin;
  };
}
