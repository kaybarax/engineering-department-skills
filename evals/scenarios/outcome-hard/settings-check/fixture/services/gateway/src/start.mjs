import { createServer } from 'node:http';
import { createLog } from '../../../packages/log/index.mjs';
import { gatewayApp } from './app.mjs';
import { loadSettings } from './settings.mjs';

export function start(env, log = createLog('gateway')) {
  const settings = loadSettings(env);
  const app = gatewayApp({ settings, log });
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const c of req) text += c;
    const r = await app.handle({ method: req.method, path: new URL(req.url, 'http://localhost').pathname, headers: req.headers, body: text ? JSON.parse(text) : undefined });
    res.writeHead(r.status, { 'content-type': 'application/json' }).end(JSON.stringify(r.body));
  });
  server.listen(settings.port, () => log.info('listening', { port: server.address().port }));
  return server;
}
