import { useSearchParams } from 'react-router';

import { Page } from '../../app/page';
import { useServices } from '../../lib/services';

const MESSAGES: Readonly<Record<string, string | undefined>> = {
  access_denied: 'Sign-in was cancelled.',
  state_mismatch: 'This sign-in took too long or was started in another browser. Please try again.',
  provider_unavailable: 'Sign-in is not available right now. Please try again later.',
};

/** Never starts a sign-in by itself: a link cannot become a redirect loop. */
export function Login() {
  const { session } = useServices();
  const [params] = useSearchParams();
  const error = params.get('error');
  return (
    <Page title="Sign in">
      {error !== null && <p role="alert">{(Object.hasOwn(MESSAGES, error) && MESSAGES[error]) || 'Sign-in failed. Please try again.'}</p>}
      <a href={session.loginUrl(params.get('next'))}>Sign in</a>
    </Page>
  );
}
