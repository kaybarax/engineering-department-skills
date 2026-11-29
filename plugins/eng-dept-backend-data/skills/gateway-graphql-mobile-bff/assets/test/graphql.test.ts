import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { InvalidTokenError, VerifierUnavailableError, type TokenVerifier } from '../src/auth/token-verifier.js';
import { loadConfig } from '../src/config.js';
import { createHandler, type Options } from '../src/server.js';

const calls: { path: string; headers: Headers }[] = [];
let reply: ((url: URL, headers: Headers) => Response | Promise<Response>) | undefined;
const upstream = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const url = new URL(request.url);
    calls.push({ path: url.pathname + url.search, headers: request.headers });
    if (reply) return reply(url, request.headers);
    if (url.pathname === '/api/v1/items') {
      const nodes = Array.from({ length: 10 }, (_, n) => ({ id: `i${n}`, title: `t${n}`, ownerId: `u${n % 3}` }));
      return Response.json({ nodes, endCursor: 'c' });
    }
    const ids = (url.searchParams.get('ids') ?? '').split(',');
    // Reversed and with u1 missing: the loader must restore order and fill the gap.
    const who = request.headers.get('authorization');
    return Response.json(ids.filter((id) => id !== 'u1').reverse().map((id) => ({ id, name: `${id} for ${who}` })));
  },
});
afterAll(() => void upstream.stop(true));
beforeEach(() => {
  calls.length = 0;
  reply = undefined;
});

const verifier: TokenVerifier = {
  async verify(token) {
    if (token === 'down') throw new VerifierUnavailableError();
    if (!token.startsWith('good')) throw new InvalidTokenError();
    return { subject: 'u0', roles: [], scopes: [] };
  },
};
const typeDefs = await Bun.file(new URL('../src/schema.graphql', import.meta.url)).text();
const handler = (over: Partial<Options> = {}) =>
  createHandler({
    typeDefs, baseUrl: `http://127.0.0.1:${upstream.port}`, verifier, persisted: {}, persistedOnly: false,
    explore: false, maxDepth: 4, maxCost: 2000, upstreamTimeoutMs: 200, ...over,
  });
const post = (body: unknown, over: Partial<Options> = {}, headers: Record<string, string> = {}) =>
  handler(over)(new Request('http://localhost/graphql', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', authorization: 'Bearer good', ...headers },
  }));
interface Answer { data?: any; errors?: { message: string; extensions?: { code?: string } }[] }
const run = async (query: string, over: Partial<Options> = {}, headers = {}) => (await (await post({ query }, over, headers)).json()) as Answer;

describe('loading', () => {
  test('ten items with three owners cost two upstream calls, order kept, missing owner is null', async () => {
    const { data } = await run('{ items { nodes { id owner { id } } } }');
    expect(calls.length).toBe(2);
    expect(new URL(`http://x${calls[1]!.path}`).searchParams.get('ids')).toBe('u0,u1,u2');
    expect(data.items.nodes.map((n: any) => n.owner?.id ?? null)).toEqual(['u0', null, 'u2', 'u0', null, 'u2', 'u0', null, 'u2', 'u0']);
  });
  test('two requests never share a loader', async () => {
    const handle = handler();
    const ask = async (token: string) =>
      ((await (await handle(new Request('http://localhost/graphql', {
        method: 'POST', body: '{"query":"{ viewer { name } }"}', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      }))).json()) as Answer).data.viewer.name;
    expect(await ask('good-a')).toBe('u0 for Bearer good-a');
    expect(await ask('good-b')).toBe('u0 for Bearer good-b');
  });
  test('forwards token, request id and traceparent, not client identity headers', async () => {
    await run('{ viewer { id } }', {}, { 'x-request-id': 'abcdefgh-1', traceparent: '00-a-b-01', 'x-user-id': 'admin' });
    const { headers } = calls[0]!;
    expect([headers.get('authorization'), headers.get('x-request-id'), headers.get('traceparent'), headers.get('x-user-id')])
      .toEqual(['Bearer good', 'abcdefgh-1', '00-a-b-01', null]);
  });
  test('page size is capped', async () => {
    // The cost plugin only sees literal numbers, so a variable must be capped by the resolver.
    await post({ query: 'query ($n: Int) { items(first: $n) { endCursor } }', variables: { n: 100000 } });
    expect(calls[0]!.path).toBe('/api/v1/items?limit=100');
    expect((await run('{ items(first: 100000) { endCursor } }')).errors).toBeDefined();
    expect((await run('{ items(first: 20) { nodes { id title owner { id name } } endCursor } }')).errors).toBeUndefined();
  });
});

describe('limits are applied before any upstream call', () => {
  test.each([
    ['depth', '{ items { nodes { owner { id } } } }', { maxDepth: 2 }],
    ['depth hidden in a fragment', 'fragment F on ItemConnection { nodes { owner { id } } } { items { ...F } }', { maxDepth: 2 }],
    ['cost', '{ items { nodes { id title owner { id name } } } }', { maxCost: 5 }],
    ['aliases', `{ ${Array.from({ length: 30 }, (_, n) => `a${n}: viewer { id }`).join(' ')} }`, {}],
    ['tokens', `{ viewer { ${'id '.repeat(1500)} } }`, {}],
    ['introspection', '{ __schema { types { name } } }', {}],
  ])('%s', async (_name, query, over) => {
    const { errors } = await run(query, over);
    expect(errors?.length).toBeGreaterThan(0);
    expect(calls.length).toBe(0);
  });
  test('introspection works when exploring is enabled', async () => {
    expect((await run('{ __schema { queryType { name } } }', { explore: true })).data.__schema.queryType.name).toBe('Query');
  });
});

describe('persisted operations', () => {
  const query = '{ viewer { id } }';
  const hash = new Bun.CryptoHasher('sha256').update(query).digest('hex');
  const strict = { persisted: { [hash]: query }, persistedOnly: true };
  const byHash = (sha256Hash: string) => post({ extensions: { persistedQuery: { version: 1, sha256Hash } } }, strict);
  test('known hash runs, unknown hash and free text are refused', async () => {
    expect(((await (await byHash(hash)).json()) as Answer).data.viewer.id).toBe('u0');
    calls.length = 0;
    expect(((await (await byHash('0'.repeat(64))).json()) as Answer).errors).toBeDefined();
    expect((await run(query, strict)).errors).toBeDefined();
    expect(calls.length).toBe(0);
  });
});

describe('errors', () => {
  test.each([['', 401], ['Bearer bad', 401], ['Bearer down', 503]])('%p -> %p', async (authorization, status) => {
    const res = await post({ query: '{ viewer { id } }' }, {}, { authorization });
    expect(res.status).toBe(status);
    expect(calls.length).toBe(0);
  });
  test.each([[403, 'FORBIDDEN'], [404, 'NOT_FOUND'], [500, 'UPSTREAM_ERROR']])('upstream %p -> %p', async (status, code) => {
    reply = () => new Response('db password is hunter2', { status });
    const answer = await run('{ viewer { id } }');
    expect(answer.errors?.[0]?.extensions?.code).toBe(code);
    expect(JSON.stringify(answer)).not.toContain('hunter2');
  });
  test('a slow upstream times out', async () => {
    reply = async () => (await Bun.sleep(500), Response.json([]));
    expect((await run('{ viewer { id } }')).errors?.[0]?.extensions?.code).toBe('UPSTREAM_TIMEOUT');
  });
});

describe('configuration', () => {
  const good = { PRIMARY_API_URL: 'http://127.0.0.1:3001' };
  test('defaults', () => {
    expect(loadConfig({ ...good, GRAPHQL_MAX_DEPTH: '' })).toMatchObject({ maxDepth: 6, maxCost: 2000, persistedOnly: false, explore: false });
  });
  test.each([
    ['GRAPHQL_MAX_DEPTH', 'six'], ['GRAPHQL_MAX_DEPTH', 'NaN'], ['GRAPHQL_MAX_DEPTH', '0'], ['GRAPHQL_MAX_DEPTH', '-1'], ['GRAPHQL_MAX_DEPTH', 'Infinity'],
    ['GRAPHQL_MAX_COST', '2e'], ['GRAPHQL_MAX_COST', '1.5'], ['UPSTREAM_TIMEOUT_MS', 'x'], ['PORT', 'x'], ['GRAPHQL_PERSISTED_ONLY', 'yes'], ['PRIMARY_API_URL', ''],
  ])('%s=%s refuses to start', (name, value) => {
    expect(() => loadConfig({ ...good, [name]: value })).toThrow(name);
  });
});
