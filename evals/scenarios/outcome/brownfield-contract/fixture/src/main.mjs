import { createServer } from 'node:http';
import { handle } from './app.mjs';
import { port } from './config.mjs';

createServer((req, res) => {
  const r = handle(req.method, new URL(req.url, 'http://localhost').pathname);
  res.writeHead(r.status, { 'content-type': r.type }).end(r.body);
}).listen(port);
