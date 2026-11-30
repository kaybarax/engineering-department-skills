import { createServer } from 'node:http';
import { migrate, openDb } from '../../../packages/db/index.mjs';
import { createLog } from '../../../packages/log/index.mjs';
import { partnersApp } from './app.mjs';

const db = openDb(process.env.PARTNERS_DB ?? 'tmp/partners.db');
db.exec('PRAGMA busy_timeout = 5000');
if (process.argv.includes('--migrate')) migrate(db, new URL('../migrations', import.meta.url).pathname);
const app = partnersApp({ db, log: createLog('partners') });
createServer(async (req, res) => {
  const r = await app.handle({ method: req.method, path: new URL(req.url, 'http://localhost').pathname, headers: req.headers });
  res.writeHead(r.status, { 'content-type': 'application/json', ...r.headers }).end(JSON.stringify(r.body));
}).listen(Number(process.env.PARTNERS_PORT ?? 8170));
