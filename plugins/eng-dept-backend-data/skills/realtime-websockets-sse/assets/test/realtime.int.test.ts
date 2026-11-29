// Needs a throwaway Redis in REDIS_URL. Two servers share it, so delivery across replicas is really tested.
import { afterAll, describe, expect, test } from 'bun:test';
import { Redis } from 'ioredis';
import { InvalidTokenError, type TokenVerifier } from '../src/auth/token-verifier.js';
import { RedisBus, afterId } from '../src/bus.js';
import { start, type Options } from '../src/server.js';
import { Tickets } from '../src/tickets.js';

const url = process.env['REDIS_URL'];
if (!url) throw new Error('REDIS_URL is required; these tests are not skipped');
const clients: Redis[] = [];
const redis = () => {
  const client = new Redis(url);
  clients.push(client);
  return client;
};
const verifier: TokenVerifier = {
  async verify(token) {
    if (!token.startsWith('user-')) throw new InvalidTokenError();
    return { subject: token, roles: [], scopes: [] };
  },
};
const servers: ReturnType<typeof start>[] = [];
function replica(over: Partial<Options> = {}) {
  const pub = redis();
  const server = start({
    port: 0, hostname: '127.0.0.1', bus: new RedisBus(pub, redis()), tickets: new Tickets(pub), verifier,
    allowedOrigins: ['https://app.test'], canSubscribe: (p, topic) => topic === `user:${p.subject}`, ...over,
  });
  servers.push(server);
  return { server, base: `http://127.0.0.1:${server.port}`, bus: new RedisBus(pub, redis()) };
}
afterAll(async () => {
  await Promise.all(servers.map((s) => s.stop()));
  for (const c of clients) c.disconnect();
});

const me = () => `user-${crypto.randomUUID()}`;
const bearer = (user: string, more: Record<string, string> = {}) => ({ headers: { authorization: `Bearer ${user}`, ...more } });

async function until(condition: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) throw new Error('timed out');
    await Bun.sleep(10);
  }
}
async function openStream(base: string, user: string, lastId?: string) {
  const abort = new AbortController();
  const res = await fetch(`${base}/api/v1/realtime/events`, { ...bearer(user, lastId ? { 'last-event-id': lastId } : {}), signal: abort.signal });
  const state = { res, text: '', done: false, abort };
  void (async () => {
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) state.text += new TextDecoder().decode(chunk);
    } catch { /* aborted */ }
    state.done = true;
  })();
  await until(() => state.text.includes('retry:'));
  await Bun.sleep(50); // subscription is confirmed by Redis just after the first bytes
  return state;
}
const ticket = async (base: string, user: string) =>
  ((await (await fetch(`${base}/api/v1/realtime/ticket`, { method: 'POST', ...bearer(user) })).json()) as { ticket: string }).ticket;
async function openSocket(base: string, query: string, origin?: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/api/v1/realtime/ws?${query}`, (origin ? { headers: { origin } } : undefined) as never);
  const state = { ws, messages: [] as string[], open: false, code: 0, reason: '' };
  ws.onopen = () => (state.open = true);
  ws.onmessage = (e) => state.messages.push(String(e.data));
  ws.onclose = (e) => void Object.assign(state, { code: e.code, reason: e.reason });
  await until(() => state.open || state.code !== 0);
  await Bun.sleep(50);
  return state;
}

describe('two replicas', () => {
  test('SSE: published on one, received on the other, only by its user', async () => {
    const [a, b] = [replica(), replica()];
    const [user, other] = [me(), me()];
    const mine = await openStream(b.base, user);
    const theirs = await openStream(b.base, other);
    expect(mine.res.headers.get('content-type')).toBe('text/event-stream');
    expect(mine.res.headers.get('x-accel-buffering')).toBe('no');
    const id = await a.bus.publish(`user:${user}`, { text: 'line\nbreak' });
    await until(() => mine.text.includes(id));
    expect(mine.text).toContain(`id: ${id}\ndata: {"text":"line\\nbreak"}\n\n`);
    expect(theirs.text).not.toContain(id);
  });
  test('WebSocket: published on one, received on the other', async () => {
    const [a, b] = [replica(), replica()];
    const user = me();
    const s = await openSocket(b.base, `ticket=${await ticket(a.base, user)}`); // ticket from the other replica
    const id = await a.bus.publish(`user:${user}`, { n: 1 });
    await until(() => s.messages.length === 1);
    expect(JSON.parse(s.messages[0]!)).toEqual({ id, data: { n: 1 } });
  });
});

describe('replay', () => {
  test('Last-Event-ID delivers exactly what was missed, in order, while new events arrive', async () => {
    const a = replica();
    const user = me();
    const ids: string[] = [];
    for (let n = 0; n < 50; n++) ids.push(await a.bus.publish(`user:${user}`, { n }));
    const publishing = (async () => {
      for (let n = 50; n < 150; n++) ids.push(await a.bus.publish(`user:${user}`, { n }));
    })();
    const s = await openStream(replica().base, user, ids[9]);
    await publishing;
    await until(() => s.text.includes(ids[149]!));
    expect([...s.text.matchAll(/^id: (.+)$/gm)].map((m) => m[1])).toEqual(ids.slice(10));
  });
  test('a malformed Last-Event-ID is refused', async () => {
    const res = await fetch(`${replica().base}/api/v1/realtime/events`, bearer(me(), { 'last-event-id': '1 MAXLEN' }));
    expect(res.status).toBe(400);
  });
  test('IDs compare as numbers', () => {
    expect(afterId('10-0', '9-0')).toBe(true);
    expect(afterId('9-10', '9-9')).toBe(true);
    expect(afterId('9-9', '9-9')).toBe(false);
  });
});

describe('access', () => {
  test('SSE and ticket need a token', async () => {
    const { base } = replica();
    expect((await fetch(`${base}/api/v1/realtime/events`)).status).toBe(401);
    expect((await fetch(`${base}/api/v1/realtime/events`, bearer('bad'))).status).toBe(401);
    expect((await fetch(`${base}/api/v1/realtime/ticket`, { method: 'POST' })).status).toBe(401);
  });
  test('request id: kept when well formed, replaced otherwise', async () => {
    const { base } = replica();
    const ask = async (id: string) => (await fetch(`${base}/nope`, { headers: { 'x-request-id': id } })).headers.get('x-request-id');
    expect(await ask('abcdefgh-1')).toBe('abcdefgh-1');
    expect(await ask('short')).toMatch(/^[0-9a-f-]{36}$/);
  });
  test('a token in the query string is not accepted', async () => {
    expect((await fetch(`${replica().base}/api/v1/realtime/events?token=user-1&access_token=user-1`)).status).toBe(401);
  });
  test('someone else\'s topic is refused', async () => {
    expect((await fetch(`${replica().base}/api/v1/realtime/events?topic=user:other`, bearer(me()))).status).toBe(403);
  });
  test('a ticket works once', async () => {
    const { base } = replica();
    const one = await ticket(base, me());
    expect((await openSocket(base, `ticket=${one}`)).open).toBe(true);
    expect((await openSocket(base, `ticket=${one}`)).open).toBe(false);
  });
  test('a ticket expires', async () => {
    const pub = redis();
    const { base } = replica({ tickets: new Tickets(pub, 1) });
    const one = await ticket(base, me());
    await Bun.sleep(1200);
    expect((await openSocket(base, `ticket=${one}`)).open).toBe(false);
  });
  test('only listed origins may open a socket', async () => {
    const { base } = replica();
    expect((await openSocket(base, `ticket=${await ticket(base, me())}`, 'https://evil.test')).open).toBe(false);
    expect((await openSocket(base, `ticket=${await ticket(base, me())}`, 'https://app.test')).open).toBe(true);
    expect((await openSocket(base, 'ticket=')).open).toBe(false);
  });
});

describe('lifetime', () => {
  test('heartbeats are sent', async () => {
    const s = await openStream(replica({ heartbeatMs: 50 }).base, me());
    await until(() => s.text.includes(': ping'));
  });
  test('connections end at the maximum age', async () => {
    const { base } = replica({ maxConnectionMs: 200 });
    const user = me();
    const s = await openStream(base, user);
    const w = await openSocket(base, `ticket=${await ticket(base, user)}`);
    await until(() => s.done && w.code === 4001);
  });
  test('a closed client frees its subscription', async () => {
    const { base, server } = replica();
    const user = me();
    const s = await openStream(base, user);
    const w = await openSocket(base, `ticket=${await ticket(base, user)}`);
    expect(server.connections()).toBe(2);
    s.abort.abort();
    w.ws.close();
    await until(() => server.connections() === 0);
    const probe = redis();
    const subscribers = async () => Number((await probe.pubsub('NUMSUB', `rt:user:${user}`))[1]);
    const end = Date.now() + 2000;
    while ((await subscribers()) > 0 && Date.now() < end) await Bun.sleep(20);
    expect(await subscribers()).toBe(0);
  });
  test('shutdown closes sockets with 1001 and ends streams', async () => {
    const { base, server } = replica();
    const user = me();
    const s = await openStream(base, user);
    const w = await openSocket(base, `ticket=${await ticket(base, user)}`);
    await server.stop();
    // Bun's own client reports 1000 for a 1001 close frame, so the reason is checked.
    await until(() => s.done && w.reason === 'going away');
  });
  test('ready follows Redis, live does not', async () => {
    const pub = redis();
    const { base } = replica({ bus: new RedisBus(pub, redis()) });
    expect((await fetch(`${base}/health/ready`)).status).toBe(200);
    pub.disconnect();
    expect((await fetch(`${base}/health/ready`)).status).toBe(503);
    expect((await fetch(`${base}/health/live`)).status).toBe(200);
  });
});
