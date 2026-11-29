// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requireSession } from '../lib/auth/require-session';
import { createServices, ServicesContext } from '../lib/services';
import { appRoutes } from './router';

const user = { sub: 'user-1', tenant_id: null, roles: ['reader'], scope: 'read' };
afterEach(cleanup);

function open(path: string, answer: (path: string) => [number, unknown?]) {
  const calls: string[] = [];
  const fetcher: typeof fetch = (input) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    calls.push(pathname.replace('/api/v1/auth/', ''));
    const [status, body = null] = answer(calls.at(-1) ?? '');
    return Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }));
  };
  const reload = vi.fn();
  const services = createServices({ appEnv: 'test', apiBaseUrl: 'https://api.example.test' }, fetcher, reload);
  const router = createMemoryRouter(appRoutes(services), { initialEntries: [path] });
  render(
    <ServicesContext value={services}>
      <RouterProvider router={router} />
    </ServicesContext>,
  );
  return { calls, router, services, reload };
}
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('protected routes', () => {
  it('shows the page to a signed-in user', async () => {
    open('/', () => [200, user]);
    await heading('Home');
    expect(screen.getByText(/user-1/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Home'));
  });

  it('sends a signed-out visitor to /login with the way back, and stays there', async () => {
    const { router, calls } = open('/?tab=2', () => [401]);
    await heading('Sign in');
    expect(router.state.location.pathname + router.state.location.search).toBe('/login?next=%2F%3Ftab%3D2');
    const href = screen.getByRole('link', { name: 'Sign in' }).getAttribute('href') ?? '';
    expect(href).toBe('https://api.example.test/api/v1/auth/login?return_to=%2F%3Ftab%3D2');
    const settled = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls.length).toBe(settled);
    expect(calls.filter((c) => c === 'refresh').length).toBeLessThanOrEqual(2);
  });

  it('checks again on every navigation, not only on the first one', async () => {
    let signedIn = true;
    const { router, services } = open('/', (p) => (signedIn && p === 'me' ? [200, user] : [401]));
    await heading('Home');
    signedIn = false;
    await services.session.refresh();
    await heading('Your session has ended');
    await router.navigate('/?again');
    await heading('Sign in');
    expect(router.state.location.search).toBe('?next=%2F%3Fagain');
  });

  it('hides private content when the session ends while the page is open, and drops cached data', async () => {
    const { services } = open('/', (p) => (p === 'me' ? [200, user] : [401]));
    await heading('Home');
    services.queryClient.setQueryData(['private'], 'secret');
    await services.session.refresh();
    await heading('Your session has ended');
    expect(screen.queryByText(/user-1/)).toBeNull();
    expect(services.queryClient.getQueryData(['private'])).toBeUndefined();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toContain('return_to=%2F');
  });

  it('runs no loader of a private page before the session is known', async () => {
    const { services } = open('/login', () => [401]);
    const loader = vi.fn(() => null);
    const router = createMemoryRouter(
      [
        { middleware: [requireSession(services.session)], children: [{ path: '/private', loader, element: 'private' }] },
        { path: '/login', element: 'sign in' },
      ],
      { initialEntries: ['/private'] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByText('sign in');
    expect(loader).not.toHaveBeenCalled();
  });

  it('shows an error, not the sign-in page, when the provider is down', async () => {
    const { router } = open('/', (p) => (p === 'refresh' ? [503] : [401]));
    await heading('Something went wrong');
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('another tab', () => {
  const back = (event: string) => window.dispatchEvent(new Event(event));

  it.each(['focus', 'visibilitychange', 'pageshow'])('signed in as someone else: cached data is dropped and the page starts again on %s', async (event) => {
    let sub = 'user-1';
    const { services, reload } = open('/', () => [200, { ...user, sub }]);
    await heading('Home');
    services.queryClient.setQueryData(['private'], 'secret');
    back(event);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reload).not.toHaveBeenCalled();
    sub = 'user-2';
    back(event);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(services.queryClient.getQueryData(['private'])).toBeUndefined();
    expect(screen.queryByText(/user-1/)).toBeNull();
  });

  it('the same person in another tenant starts again too', async () => {
    let tenant_id = 't1';
    const { reload } = open('/', () => [200, { ...user, tenant_id }]);
    await heading('Home');
    tenant_id = 't2';
    back('focus');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('signed out, then in as someone else: the old pages do not come back', async () => {
    let answer: [number, unknown?] = [200, user];
    const { services, reload } = open('/', () => answer);
    await heading('Home');
    answer = [401];
    back('focus');
    await heading('Your session has ended');
    expect(reload).not.toHaveBeenCalled();
    answer = [200, { ...user, sub: 'user-2' }];
    await services.session.load();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('is not asked while this tab is hidden', async () => {
    const { calls } = open('/', () => [200, user]);
    await heading('Home');
    const before = calls.length;
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    back('visibilitychange');
    hidden.mockRestore();
    expect(calls.length).toBe(before);
  });
});

describe('sign-in page', () => {
  it('continues an existing session to a path on this site only', async () => {
    const { router } = open('/login?next=//evil.example', () => [200, user]);
    await heading('Home');
    expect(router.state.location.pathname).toBe('/');
  });

  it('does not bounce back to itself', async () => {
    const { router } = open('/login?next=%2Flogin%3Fnext%3D%252F', () => [200, user]);
    await heading('Home');
    expect(router.state.location.pathname).toBe('/');
  });

  it('shows why sign-in failed, even with a session', async () => {
    open('/login?error=access_denied', () => [200, user]);
    await heading('Sign in');
    expect(screen.getByRole('alert').textContent).toBe('Sign-in was cancelled.');
  });

  it('never shows text from the address bar', async () => {
    open('/login?error=%3Cb%3Ecall%20this%20number', () => [401]);
    await heading('Sign in');
    expect(screen.getByRole('alert').textContent).toBe('Sign-in failed. Please try again.');
  });
});

describe('every page', () => {
  it('has one main, one h1 and a title; the heading gets focus after a navigation but not on the first load', async () => {
    const { router } = open('/login', () => [401]);
    await heading('Sign in');
    expect(document.activeElement).toBe(document.body);
    await router.navigate('/nowhere');
    const found = await heading('Page not found');
    await waitFor(() => expect(document.activeElement).toBe(found));
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    await waitFor(() => expect(document.title).toBe('Page not found'));
  });
});
