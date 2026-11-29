import { describe, expect, it, vi } from 'vitest';

import { createApi } from './api-client';
import { createSession } from './auth/session';
import { ApiError, createTransport } from './http';

const origin = 'https://api.example.test';
const json = (status: number, body: unknown = null, headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers });

interface Call {
  path: string;
  init: RequestInit;
}
/** `answer` sees every call; calls are recorded. */
function setup(answer: (call: Call, count: number) => Response | Promise<Response>, timeoutMs?: number) {
  const calls: Call[] = [];
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    expect(url.origin).toBe(origin);
    const call = { path: url.pathname + url.search, init };
    calls.push(call);
    return answer(call, calls.filter((c) => c.path === call.path).length);
  };
  const transport = createTransport(origin, fetcher, timeoutMs);
  const session = createSession(transport, origin, vi.fn());
  return { calls, session, api: createApi(transport, session), paths: () => calls.map((c) => c.path) };
}
const failure = async (promise: Promise<unknown>): Promise<ApiError> => {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
};

describe('where requests go', () => {
  it('sends cookies and a request id to the gateway, and no Authorization header', async () => {
    const { api, calls } = setup(() => json(200, { ok: true }));
    await expect(api('/items?q=1')).resolves.toEqual({ ok: true });
    const headers = new Headers(calls[0]?.init.headers);
    expect(calls[0]?.path).toBe('/api/v1/items?q=1');
    expect(calls[0]?.init.credentials).toBe('include');
    expect(headers.get('x-request-id')).toMatch(/^[\w-]{8,128}$/);
    expect(headers.has('authorization')).toBe(false);
  });

  it.each(['/../../admin', '/..\\..\\admin', '/%2e%2e/%2e%2e/admin', '/..'])('refuses %s, which leaves the API prefix', async (path) => {
    const { api, calls } = setup(() => json(200));
    await expect(api(path as '/')).rejects.toThrow(TypeError);
    expect(calls).toEqual([]);
  });

  it.each(['@evil.example/api/v1/x', '.evil.example/api/v1/x', ':8443/api/v1/x', '//evil.example/api/v1/x'])('refuses another origin: %s', async (path) => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(createTransport(origin, fetcher)(path)).rejects.toThrow(TypeError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('sends JSON bodies', async () => {
    const { api, calls } = setup(() => json(204));
    await expect(api('/items', { method: 'POST', json: { a: 1 } })).resolves.toBeUndefined();
    expect(calls[0]?.init.body).toBe('{"a":1}');
    expect(new Headers(calls[0]?.init.headers).get('content-type')).toBe('application/json');
  });
});

describe('expired access cookie', () => {
  it('shares one refresh between parallel 401 responses and retries each once', async () => {
    const { api, paths } = setup(({ path }, count) =>
      path.endsWith('/refresh') ? json(204) : count === 1 ? json(401) : json(200, path),
    );
    await expect(Promise.all([api('/a'), api('/b'), api('/c')])).resolves.toEqual(['/api/v1/a', '/api/v1/b', '/api/v1/c']);
    expect(paths().filter((p) => p.endsWith('/refresh'))).toHaveLength(1);
  });

  it('does not refresh again for a 401 that arrives after the refresh', async () => {
    let late: (response: Response) => void = () => undefined;
    const { api, paths } = setup(({ path }, count) => {
      if (path.endsWith('/refresh')) return json(204);
      if (count > 1) return json(200, path);
      return path.endsWith('/slow') ? new Promise<Response>((resolve) => (late = resolve)) : json(401);
    });
    const slow = api('/slow');
    await api('/fast');
    late(json(401));
    await expect(slow).resolves.toBe('/api/v1/slow');
    expect(paths().filter((p) => p.endsWith('/refresh'))).toHaveLength(1);
  });

  it('stops after one retry when the gateway still answers 401', async () => {
    const { api, paths } = setup(({ path }) => (path.endsWith('/refresh') ? json(204) : json(401)));
    expect((await failure(api('/a'))).status).toBe(401);
    expect(paths()).toEqual(['/api/v1/a', '/api/v1/auth/refresh', '/api/v1/a']);
  });

  it('ends the session when the refresh is refused', async () => {
    const { api, session, paths } = setup(({ path }, count) =>
      path.endsWith('/me') && count === 1 ? json(200, { sub: 'u1', tenant_id: null, roles: [], scope: '' }) : json(401),
    );
    await session.load();
    expect(session.user()?.sub).toBe('u1');
    expect((await failure(api('/a'))).status).toBe(401);
    expect(session.user()).toBeNull();
    expect(paths().filter((p) => p.endsWith('/refresh'))).toHaveLength(1);
  });

  it('keeps the session when the provider is down', async () => {
    const { api, session } = setup(({ path }) => {
      if (path.endsWith('/me')) return json(200, { sub: 'u1', tenant_id: null, roles: [], scope: '' });
      return path.endsWith('/refresh') ? json(503, { error: { code: 'AUTH_UNAVAILABLE', message: 'down' } }) : json(401);
    });
    await session.load();
    expect(await failure(api('/a'))).toMatchObject({ status: 503, code: 'AUTH_UNAVAILABLE' });
    expect(session.user()?.sub).toBe('u1');
  });

  it('does not refresh for auth calls', async () => {
    const { api, paths } = setup(() => json(401));
    await failure(api('/auth/me'));
    expect(paths()).toEqual(['/api/v1/auth/me']);
  });
});

describe('errors', () => {
  it('maps the error envelope', async () => {
    const details = { fields: [{ path: 'a', message: 'required' }] };
    const { api } = setup(() => json(422, { error: { code: 'VALIDATION_FAILED', message: 'bad', requestId: 'r-12345678', details } }));
    expect(await failure(api('/a'))).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', message: 'bad', requestId: 'r-12345678', details });
  });

  it('copes with a body that is not the envelope', async () => {
    const { api, calls } = setup(() => new Response('<html>bad gateway</html>', { status: 502 }));
    const error = await failure(api('/a'));
    expect(error).toMatchObject({ status: 502, code: 'UNKNOWN' });
    expect(error.requestId).toBe(new Headers(calls[0]?.init.headers).get('x-request-id'));
  });

  it('does not take a web page for data', async () => {
    const { api } = setup(() => new Response('<!doctype html>', { status: 200 }));
    expect(await failure(api('/a'))).toMatchObject({ code: 'BAD_RESPONSE' });
  });

  it('reports an unreachable gateway', async () => {
    const { api } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await failure(api('/a'))).toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('gives up after the timeout, also while the body is read', async () => {
    const hang = ({ init }: Call) =>
      new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    expect(await failure(setup(hang, 20).api('/a'))).toMatchObject({ status: 0, code: 'TIMEOUT' });

    const stuckBody = ({ init }: Call) =>
      Object.assign(json(200), {
        text: () => new Promise<string>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')))),
      });
    expect(await failure(setup(stuckBody, 20).api('/a'))).toMatchObject({ status: 0, code: 'TIMEOUT' });
  });

  it('passes the caller\'s own cancellation through', async () => {
    const controller = new AbortController();
    const { api } = setup(
      ({ init }) => new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('stop', 'AbortError')))),
    );
    const pending = api('/a', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
