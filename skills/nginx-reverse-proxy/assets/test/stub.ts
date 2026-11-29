// Test upstream: echoes request headers; port 3001 is API and web, port 3005 realtime, which upgrades /api/v1/realtime/ws.
const servers = [3001, 3005].map((port) => Bun.serve({
  port,
  fetch(req, srv) {
    if (port === 3005 && new URL(req.url).pathname === '/api/v1/realtime/ws' && srv.upgrade(req)) return;
    return Response.json({ ...Object.fromEntries(req.headers), 'served-by': String(port) }, { headers: { 'cache-control': 'no-store' } });
  },
  websocket: { message(ws, m) { ws.send(m); } },
}));
process.on('SIGTERM', () => Promise.all(servers.map((s) => s.stop(true))).then(() => process.exit(0)));
