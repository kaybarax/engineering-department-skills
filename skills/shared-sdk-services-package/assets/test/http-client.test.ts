import { describe, expect, test, vi } from 'vitest';
import { ApiError, createHttpClient, type ClientConfig } from '../src/index.js';

type Step = Response | Error | ((init: RequestInit) => Promise<Response>);
function client(steps: Step[], over: Partial<ClientConfig> = {}) {
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const step = steps.shift();
    if (step instanceof Error) throw step;
    if (typeof step === 'function') return step(init!);
    return step ?? Response.json({ ok: true });
  });
  const http = createHttpClient({ baseUrl: 'https://api.test/', fetch: fetch as never, sleep: async () => {}, ...over });
  return { http, fetch, header: (call: number, name: string) => (fetch.mock.calls[call]![1]!.headers as Record<string, string>)[name] };
}
const status = (code: number, body = '') => new Response(body, { status: code });
const caught = async (p: Promise<unknown>) => p.then(() => { throw new Error('did not fail'); }, (e: unknown) => e as ApiError);

describe('request', () => {
  test('builds URL, token, request id and JSON body', async () => {
    const { http, fetch, header } = client([], { getToken: () => 't' });
    await http.request('POST', '/api/v1/items', { query: { a: 1, b: undefined, c: 'x y' }, body: { n: 1 } });
    expect(fetch.mock.calls[0]![0]).toBe('https://api.test/api/v1/items?a=1&c=x+y');
    expect(fetch.mock.calls[0]![1]!.body).toBe('{"n":1}');
    expect(header(0, 'authorization')).toBe('Bearer t');
    expect(header(0, 'x-request-id')).toBeTruthy();
  });
  test('204 gives undefined', async () => {
    expect(await client([new Response(null, { status: 204 })]).http.request('DELETE', '/x')).toBeUndefined();
  });
  test('refuses a path that would leave the host', async () => {
    await expect(client([]).http.request('GET', '//evil.test')).rejects.toThrow();
    expect(() => createHttpClient({ baseUrl: '/relative' })).toThrow();
  });
});

describe('retry', () => {
  test('GET is retried with the same request id', async () => {
    const { http, fetch, header } = client([status(503), new TypeError('net')]);
    await http.request('GET', '/x');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(header(0, 'x-request-id')).toBe(header(2, 'x-request-id'));
  });
  test.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s is not', async (method) => {
    for (const step of [status(503), new TypeError('net')]) {
      const { http, fetch } = client([step]);
      await caught(http.request(method, '/x'));
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });
  test('gives up after the limit, and never retries 4xx', async () => {
    const a = client([status(503), status(503), status(503)]);
    expect((await caught(a.http.request('GET', '/x'))).status).toBe(503);
    const b = client([status(404)]);
    expect((await caught(b.http.request('GET', '/x'))).code).toBe('HTTP_404');
    expect(b.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('401', () => {
  test('ten requests share one refresh and succeed', async () => {
    let token = 'old';
    const onUnauthorized = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      token = 'new';
      return true;
    });
    const http = createHttpClient({
      baseUrl: 'https://api.test', getToken: () => token, onUnauthorized,
      fetch: (async (_u: unknown, i?: RequestInit) =>
        (i!.headers as Record<string, string>)['authorization'] === 'Bearer new' ? Response.json(1) : status(401)) as never,
    });
    await Promise.all(Array.from({ length: 10 }, () => http.request('POST', '/x')));
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
  test('a second 401 or a failed refresh ends the request', async () => {
    const a = client([status(401), status(401)], { onUnauthorized: async () => true });
    expect((await caught(a.http.request('GET', '/x'))).status).toBe(401);
    expect(a.fetch).toHaveBeenCalledTimes(2);
    const b = client([status(401)], { onUnauthorized: async () => false });
    expect((await caught(b.http.request('GET', '/x'))).status).toBe(401);
    expect(b.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('errors', () => {
  test('contract body', async () => {
    const body = JSON.stringify({ error: { code: 'X', message: 'm', requestId: 'r', details: { a: 1 } } });
    expect(await caught(client([status(422, body)]).http.request('POST', '/x'))).toMatchObject({ status: 422, code: 'X', message: 'm', requestId: 'r', details: { a: 1 } });
  });
  test.each(['<html>', '', 'null', '[]', '{"error":"text"}'])('survives %j', async (body) => {
    expect(await caught(client([status(400, body)]).http.request('POST', '/x'))).toMatchObject({ status: 400, code: 'HTTP_400' });
  });
  const hang = (init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
  test('timeout and cancel are told apart', async () => {
    expect((await caught(client([hang]).http.request('POST', '/x', { timeoutMs: 20 }))).code).toBe('TIMEOUT');
    const abort = new AbortController();
    const pending = caught(client([hang]).http.request('GET', '/x', { signal: abort.signal }));
    setTimeout(() => abort.abort(), 10);
    expect((await pending).code).toBe('ABORTED');
  });
});
