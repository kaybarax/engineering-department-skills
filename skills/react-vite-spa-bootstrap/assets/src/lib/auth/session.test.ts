import { describe, expect, it, vi } from 'vitest';

import { createTransport } from '../http';
import { createSession } from './session';

const origin = 'https://api.example.test';
const user = { sub: 'u1', tenant_id: null, roles: ['reader'], scope: 'read' };

/** Answers per path, in order; the last one repeats. */
function setup(answers: Record<string, (number | [number, unknown])[]>) {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname.replace('/api/v1/auth/', '');
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    expect(init?.credentials).toBe('include');
    const list = answers[path] ?? [];
    const next = list.length > 1 ? list.shift() : list[0];
    const [status, body] = typeof next === 'number' ? [next, null] : (next ?? [500, null]);
    return Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }));
  };
  const navigate = vi.fn<(url: string) => void>();
  return { calls, navigate, session: createSession(createTransport(origin, fetcher), origin, navigate) };
}

describe('load', () => {
  it('signed in: reads the contract shape once, also for parallel callers', async () => {
    const { session, calls } = setup({ me: [[200, user]] });
    await expect(Promise.all([session.load(), session.load()])).resolves.toEqual([user, user]);
    await session.load();
    expect(session.user()).toEqual(user);
    expect(calls).toEqual(['GET me']);
  });

  it('continues the session when only the access cookie expired', async () => {
    const { session, calls } = setup({ me: [401, [200, user]], refresh: [204] });
    await expect(session.load()).resolves.toEqual(user);
    expect(calls).toEqual(['GET me', 'POST refresh', 'GET me']);
  });

  it('signed out: one refresh, then stop, and look again next time', async () => {
    const { session, calls } = setup({ me: [401], refresh: [401] });
    await expect(session.load()).resolves.toBeNull();
    expect(calls).toEqual(['GET me', 'POST refresh']);
    await session.load();
    expect(calls).toHaveLength(4);
  });

  it('does not loop when the new access token is refused too', async () => {
    const { session, calls } = setup({ me: [401], refresh: [204] });
    await expect(session.load()).resolves.toBeNull();
    expect(calls).toEqual(['GET me', 'POST refresh', 'GET me']);
  });

  it.each([
    ['the provider is down', { me: [401, [200, user]], refresh: [503] }],
    ['the origin is refused', { me: [401], refresh: [403] }],
    ['/me fails', { me: [500] }],
    ['/me has another shape', { me: [[200, { id: 'u1' }]] }],
  ] as [string, Record<string, (number | [number, unknown])[]>][])('is an error, not a sign-out, when %s', async (_name, answers) => {
    const { session } = setup(answers);
    await expect(session.load()).rejects.toMatchObject({ name: 'ApiError' });
  });

  it('keeps the user while the provider is down, and recovers', async () => {
    const { session } = setup({ me: [[200, user]], refresh: [503, 204] });
    await session.load();
    await expect(session.refresh()).rejects.toMatchObject({ status: 503 });
    expect(session.user()).toEqual(user);
    await expect(session.refresh()).resolves.toBe(true);
  });
});

describe('refresh', () => {
  it('runs once for parallel callers, and again later', async () => {
    const { session, calls } = setup({ refresh: [204] });
    await expect(Promise.all([session.refresh(), session.refresh(), session.refresh()])).resolves.toEqual([true, true, true]);
    expect(calls).toEqual(['POST refresh']);
    await session.refresh();
    expect(calls).toHaveLength(2);
  });

  it('forgets the user and tells listeners when the session ended', async () => {
    const { session } = setup({ me: [[200, user]], refresh: [401] });
    await session.load();
    const listener = vi.fn();
    const stop = session.subscribe(listener);
    await expect(session.refresh()).resolves.toBe(false);
    expect(session.user()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    await session.load();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('sign-in and sign-out', () => {
  it('never sends the user to another site after login', () => {
    const { session } = setup({});
    expect(session.loginUrl('/a?b=c')).toBe(`${origin}/api/v1/auth/login?return_to=%2Fa%3Fb%3Dc`);
    for (const evil of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '/\t/evil.example']) {
      expect(session.loginUrl(evil)).toBe(`${origin}/api/v1/auth/login?return_to=%2F`);
    }
  });

  it('ends the session here and at the provider', async () => {
    const { session, navigate, calls } = setup({ me: [[200, user]], logout: [[200, { logout_url: 'https://idp.example/end' }]] });
    await session.load();
    await session.signOut();
    expect(calls).toEqual(['GET me', 'POST logout']);
    expect(session.user()).toBeNull();
    expect(navigate).toHaveBeenCalledWith('https://idp.example/end');
  });

  it('goes to the sign-in page when the provider has no logout', async () => {
    const { session, navigate } = setup({ logout: [[200, { logout_url: null }]] });
    await session.signOut();
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('stays signed in when the logout failed', async () => {
    const { session, navigate } = setup({ me: [[200, user]], logout: [403] });
    await session.load();
    await expect(session.signOut()).rejects.toMatchObject({ status: 403 });
    expect(session.user()).toEqual(user);
    expect(navigate).not.toHaveBeenCalled();
  });
});
