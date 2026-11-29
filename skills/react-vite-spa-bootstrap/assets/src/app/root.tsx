import { useState } from 'react';
import { Link, Outlet, useRouteError } from 'react-router';

import { ApiError } from '../lib/http';
import { useServices, useUser } from '../lib/services';
import { Page } from './page';

export function Root() {
  const user = useUser();
  return (
    <>
      <a href="#main">Skip to content</a>
      <header>
        <nav aria-label="Main">
          <Link to="/">Home</Link>
        </nav>
        {user && <SignOut />}
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}

function SignOut() {
  const { session } = useServices();
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button type="button" onClick={() => void session.signOut().catch(() => setFailed(true))}>
        Sign out
      </button>
      {failed && <p role="alert">You are still signed in. Please try again.</p>}
    </>
  );
}

export function Loading() {
  return <p role="status">Loading…</p>;
}

export function NotFound() {
  return (
    <Page title="Page not found">
      <Link to="/">Go to the start page</Link>
    </Page>
  );
}

/** Shown inside the layout when a loader, a lazy page or a component fails. */
export function PageError() {
  const error = useRouteError();
  return (
    <Page title="Something went wrong">
      <p role="alert">This page is not available right now.</p>
      {error instanceof ApiError && error.requestId && <p>Reference: {error.requestId}</p>}
      <button type="button" onClick={() => window.location.reload()}>
        Try again
      </button>
    </Page>
  );
}
