import { Page } from '../../app/page';
import { useUser } from '../../lib/services';

export function Home() {
  const user = useUser();
  return (
    <Page title="Home">
      <p>Signed in as {user?.sub}</p>
    </Page>
  );
}
