'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { refresh } from '@/lib/api-client';
import { AUTH_PATHS, safeReturnPath } from '@/lib/auth/auth-contract';

const MESSAGES: Readonly<Record<string, string>> = {
  access_denied: 'Sign-in was cancelled.',
  state_mismatch: 'This sign-in took too long or was started in another browser. Please try again.',
  provider_unavailable: 'Sign-in is not available right now. Please try again later.',
};

export function SignIn() {
  const params = useSearchParams();
  const error = params.get('error');
  const next = safeReturnPath(params.get('next'));

  // The access cookie lives for minutes, the session for days: try to continue it before asking the user.
  useEffect(() => {
    if (error) return;
    const last = Number(sessionStorage.getItem('login-resumed') ?? 0);
    if (Date.now() - last < 10_000) return; // the page refused the fresh session; do not loop
    void refresh().then((ok) => {
      if (!ok) return;
      sessionStorage.setItem('login-resumed', String(Date.now()));
      window.location.replace(next);
    });
  }, [error, next]);

  return (
    <>
      {error && <p role="alert">{MESSAGES[error] ?? 'Sign-in failed. Please try again.'}</p>}
      {/* A plain link on purpose: next/link would prefetch it and start a login. */}
      <a href={`${AUTH_PATHS.login}?return_to=${encodeURIComponent(next)}`}>Sign in</a>
    </>
  );
}
