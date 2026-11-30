import { migrate, openDb } from '../../../packages/db/index.mjs';
import { createLog } from '../../../packages/log/index.mjs';
import { runJobs } from './jobs.mjs';
import { createMail } from './mail.mjs';

const db = openDb(process.env.DUNNING_DB ?? 'tmp/dunning.db');
db.exec('PRAGMA busy_timeout = 5000');
if (process.argv.includes('--migrate')) migrate(db, new URL('../migrations', import.meta.url).pathname);
const request = async (path, body) => { const r = await fetch(`${process.env.MAIL_URL}${path}`, { method: 'POST', body: JSON.stringify(body) }); if (!r.ok) throw new Error(`mail: ${r.status}`); };
const context = { db, log: createLog('dunning'), now: Date.now, mail: createMail({ request }) };
setInterval(() => runJobs(context), 3600e3);
