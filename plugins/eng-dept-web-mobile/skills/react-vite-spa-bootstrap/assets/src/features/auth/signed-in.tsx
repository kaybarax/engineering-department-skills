import { Outlet, useLocation } from 'react-router';

import { Page } from '../../app/page';
import { useServices, useUser } from '../../lib/services';

/** Layout of the private routes. Takes their content off the screen as soon as the session has ended. */
export function SignedIn() {
  const { session } = useServices();
  const user = useUser();
  const { pathname, search } = useLocation();
  if (user) return <Outlet />;
  return (
    <Page title="Your session has ended">
      <a href={session.loginUrl(pathname + search)}>Sign in</a>
    </Page>
  );
}
