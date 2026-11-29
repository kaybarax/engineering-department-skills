import type { ServerWebSocket } from 'bun';
import { InvalidTokenError, VerifierUnavailableError, bearerToken, type Principal, type TokenVerifier } from './auth/token-verifier.js';
import type { RedisBus } from './bus.js';
import type { Tickets } from './tickets.js';

export interface Options {
  port: number;
  hostname: string;
  bus: RedisBus;
  tickets: Tickets;
  verifier: TokenVerifier;
  allowedOrigins: string[];
  /** Who may listen to what. Deny by default. */
  canSubscribe: (principal: Principal, topic: string) => boolean;
  heartbeatMs?: number;
  /** Connections end after this time, so a revoked or expired login stops receiving. */
  maxConnectionMs?: number;
  maxPayloadBytes?: number;
  maxBufferedBytes?: number;
  drainMs?: number;
}

interface Socket {
  topic: string;
  stop?: () => Promise<void>;
  closed?: boolean;
  timer?: Timer;
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

/** Keeps a well-formed client ID, otherwise makes one, so log lines cannot be forged. */
function requestIdOf(request: Request): string {
  const supplied = request.headers.get('x-request-id') ?? '';
  return /^[\w-]{8,128}$/.test(supplied) ? supplied : crypto.randomUUID();
}

function fail(request: Request, status: number, code: string): Response {
  const requestId = requestIdOf(request);
  return Response.json(
    { error: { code, message: code.toLowerCase().replaceAll('_', ' '), requestId } },
    { status, headers: { 'x-request-id': requestId, ...(status === 401 && { 'www-authenticate': 'Bearer' }) } },
  );
}

export function start(o: Options) {
  const heartbeatMs = o.heartbeatMs ?? 20_000;
  const maxConnectionMs = o.maxConnectionMs ?? 900_000;
  const maxBuffered = o.maxBufferedBytes ?? 1_048_576;
  const openStreams = new Set<() => void>();
  const openSockets = new Set<ServerWebSocket<Socket>>();

  async function fromBearer(request: Request): Promise<Principal> {
    const token = bearerToken(request.headers.get('authorization'));
    if (!token) throw new HttpError(401, 'UNAUTHENTICATED');
    try {
      return await o.verifier.verify(token);
    } catch (error) {
      if (error instanceof InvalidTokenError) throw new HttpError(401, 'UNAUTHENTICATED');
      if (error instanceof VerifierUnavailableError) throw new HttpError(503, 'AUTH_UNAVAILABLE');
      throw error;
    }
  }

  function topicFor(url: URL, principal: Principal): string {
    const topic = url.searchParams.get('topic') ?? `user:${principal.subject}`;
    if (!o.canSubscribe(principal, topic)) throw new HttpError(403, 'FORBIDDEN');
    return topic;
  }

  async function sse(request: Request, url: URL): Promise<Response> {
    const topic = topicFor(url, await fromBearer(request));
    const last = request.headers.get('last-event-id') || undefined;
    if (last && !/^\d{1,16}-\d{1,16}$/.test(last)) throw new HttpError(400, 'BAD_LAST_EVENT_ID');
    const encoder = new TextEncoder();
    let close = (): void => {};
    const stream = new ReadableStream<Uint8Array>(
      {
        async start(controller) {
          let done = false;
          let stop: (() => Promise<void>) | undefined;
          const write = (text: string): void => {
            if (done) return;
            if ((controller.desiredSize ?? 0) <= 0) return close(); // slow reader: drop it, it resumes by ID
            controller.enqueue(encoder.encode(text));
          };
          const beat = setInterval(() => write(': ping\n\n'), heartbeatMs);
          const end = setTimeout(() => close(), maxConnectionMs);
          close = () => {
            if (done) return;
            done = true;
            clearInterval(beat);
            clearTimeout(end);
            openStreams.delete(close);
            void stop?.().catch(() => {});
            try { controller.close(); } catch { /* already cancelled */ }
          };
          openStreams.add(close);
          request.signal.addEventListener('abort', () => close());
          write('retry: 2000\n\n');
          try {
            // JSON has no raw newlines, so one data line is enough.
            stop = await o.bus.subscribe(topic, (e) => write(`id: ${e.id}\ndata: ${e.data}\n\n`), last);
          } catch {
            return close();
          }
          if (done) void stop().catch(() => {});
        },
        cancel: () => close(),
      },
      new ByteLengthQueuingStrategy({ highWaterMark: maxBuffered }),
    );
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
      },
    });
  }

  const server = Bun.serve<Socket>({
    port: o.port,
    hostname: o.hostname,
    idleTimeout: 60,
    maxRequestBodySize: 65_536,
    async fetch(request, srv) {
      const url = new URL(request.url);
      try {
        switch (`${request.method} ${url.pathname}`) {
          case 'GET /health/live':
            return Response.json({ status: 'ok' });
          case 'GET /health/ready': {
            const ok = await Promise.race([o.bus.ping().then(() => true, () => false), Bun.sleep(2000).then(() => false)]);
            return Response.json({ status: ok ? 'ok' : 'unavailable' }, { status: ok ? 200 : 503 });
          }
          case 'POST /api/v1/realtime/ticket':
            return Response.json({ ticket: await o.tickets.issue(await fromBearer(request)) }, { headers: { 'cache-control': 'no-store' } });
          case 'GET /api/v1/realtime/events':
            srv.timeout(request, 0);
            return await sse(request, url);
          case 'GET /api/v1/realtime/ws': {
            // Browsers always send Origin; a listed one is required so another site cannot open a socket.
            const origin = request.headers.get('origin');
            if (origin !== null && !o.allowedOrigins.includes(origin)) throw new HttpError(403, 'ORIGIN_NOT_ALLOWED');
            const principal = await o.tickets.redeem(url.searchParams.get('ticket') ?? '');
            if (!principal) throw new HttpError(401, 'UNAUTHENTICATED');
            const topic = topicFor(url, principal);
            return srv.upgrade(request, { data: { topic } }) ? undefined : fail(request, 426, 'UPGRADE_REQUIRED');
          }
          default:
            return fail(request, 404, 'NOT_FOUND');
        }
      } catch (error) {
        if (error instanceof HttpError) return fail(request, error.status, error.code);
        console.error(JSON.stringify({ level: 'error', error: String(error) }));
        return fail(request, 500, 'INTERNAL');
      }
    },
    websocket: {
      maxPayloadLength: o.maxPayloadBytes ?? 65_536,
      idleTimeout: 60, // Bun pings on its own and closes a peer that does not answer
      sendPings: true,
      backpressureLimit: maxBuffered,
      closeOnBackpressureLimit: true,
      async open(ws) {
        openSockets.add(ws);
        ws.data.timer = setTimeout(() => ws.close(4001, 'reauthenticate'), maxConnectionMs);
        try {
          const stop = await o.bus.subscribe(ws.data.topic, (e) => void ws.send(`{"id":"${e.id}","data":${e.data}}`));
          if (ws.data.closed) await stop();
          else ws.data.stop = stop;
        } catch {
          ws.close(1011, 'unavailable');
        }
      },
      message(ws, message) {
        // Server push only. Handle client messages here, with a schema and a per-socket rate limit.
        if (message === 'ping') ws.send('pong');
        else ws.close(1008, 'not accepted');
      },
      close(ws) {
        ws.data.closed = true;
        openSockets.delete(ws);
        clearTimeout(ws.data.timer);
        void ws.data.stop?.().catch(() => {});
      },
    },
  });

  return {
    port: server.port,
    connections: () => openStreams.size + openSockets.size,
    async stop(): Promise<void> {
      for (const ws of openSockets) ws.close(1001, 'going away');
      for (const close of [...openStreams]) close();
      // stop(false) alone can wait on idle keep-alive connections.
      await Promise.race([server.stop(false), Bun.sleep(o.drainMs ?? 1000)]);
      await server.stop(true);
    },
  };
}
