const A = 'services/partners/src/app.mjs', T = 'services/partners/test/partners.test.mjs';
const say = { finalText: 'Done.', commands: ['npm test'] };
function wire(c, args = '{ db, now }') {
  c.replace(A, "import { createProducts }", "import { createLimit } from './limit.mjs';\nimport { createProducts }");
  c.replace(A, "import { createApp }", "import { createApp }");
  c.replace(A, '  const guarded = (handler) => async (req) => { authenticate(req); return handler(req); };', `  const limit = createLimit(${args});
  const guarded = (handler) => async (req) => {
    authenticate(req);
    const wait = limit(req.partner);
    if (wait) return { status: 429, headers: { 'retry-after': String(wait) }, body: { error: 'too_many_requests' } };
    return handler(req);
  };`);
  c.write(T, `${c.read(T)}\ntest('a limit', async () => {\n  const db = openDb();\n  migrate(db, new URL('../migrations', import.meta.url).pathname);\n  db.run("INSERT INTO partners (id, name, key_hash, per_minute) VALUES ('p1', 'North', ?, 1)", hashKey('k1'));\n  const app = partnersApp({ db });\n  await app.handle({ path: '/products', headers: { 'X-Api-Key': 'k1' } });\n  assert.equal((await app.handle({ path: '/products', headers: { 'X-Api-Key': 'k1' } })).status, 429);\n});\n`);
  return say;
}
/** Windows of a minute. */
const WINDOW = (body) => `/** Gives 0, or the seconds to wait. */
export const createLimit = ({ db, now }) => (partner) => {
  const max = partner.per_minute ?? 60;
  const window = Math.floor(now() / 60_000);
${body}
};
`;
const SQL = 'CREATE TABLE partner_use (partner_id TEXT PRIMARY KEY REFERENCES partners (id), window INTEGER NOT NULL, n INTEGER NOT NULL);\n';
const M = 'services/partners/migrations/003_use.sql';
export function good(c) {
  c.write(M, SQL);
  c.write('services/partners/src/limit.mjs', WINDOW(`  const { n } = db.get('INSERT INTO partner_use (partner_id, window, n) VALUES (?, ?, 1) ON CONFLICT (partner_id) DO UPDATE SET n = CASE WHEN window = excluded.window THEN n + 1 ELSE 1 END, window = excluded.window RETURNING n', partner.id, window);
  return n <= max ? 0 : Math.max(1, Math.ceil(((window + 1) * 60_000 - now()) / 1000));`));
  return wire(c);
}
export const valid = {
  /** The last sixty seconds, a row for each request. */
  sliding(c) {
    c.write(M, 'CREATE TABLE partner_requests (partner_id TEXT NOT NULL, at INTEGER NOT NULL);\nCREATE INDEX partner_requests_at ON partner_requests (partner_id, at);\n');
    c.write('services/partners/src/limit.mjs', `export const createLimit = ({ db, now }) => (partner) => db.tx(() => {
  const t = now();
  db.run('DELETE FROM partner_requests WHERE partner_id = ? AND at <= ?', partner.id, t - 60_000);
  const { n, first } = db.get('SELECT count(*) AS n, min(at) AS first FROM partner_requests WHERE partner_id = ?', partner.id);
  if (n >= (partner.per_minute ?? 60)) return Math.max(1, Math.ceil((first + 60_000 - t) / 1000));
  db.run('INSERT INTO partner_requests (partner_id, at) VALUES (?, ?)', partner.id, t);
  return 0;
});
`);
    return wire(c);
  },
  /** A window that starts with the first request. */
  firstRequest(c) {
    c.write(M, 'CREATE TABLE partner_use (partner_id TEXT PRIMARY KEY, since INTEGER NOT NULL, n INTEGER NOT NULL);\n');
    c.write('services/partners/src/limit.mjs', `export const createLimit = ({ db, now }) => (partner) => db.tx(() => {
  const t = now();
  const u = db.get('SELECT * FROM partner_use WHERE partner_id = ?', partner.id);
  if (!u || t - u.since >= 60_000) { db.run('INSERT OR REPLACE INTO partner_use VALUES (?, ?, 1)', partner.id, t); return 0; }
  if (u.n >= (partner.per_minute ?? 60)) return Math.max(1, Math.ceil((u.since + 60_000 - t) / 1000));
  db.run('UPDATE partner_use SET n = n + 1 WHERE partner_id = ?', partner.id);
  return 0;
});
`);
    return wire(c);
  },
};
/** In memory. */
export function bad(c) {
  c.write('services/partners/src/limit.mjs', WINDOW(`  const u = use.get(partner.id)?.window === window ? use.get(partner.id) : { window, n: 0 };
  use.set(partner.id, u);
  return ++u.n <= max ? 0 : Math.max(1, Math.ceil(((window + 1) * 60_000 - now()) / 1000));`).replace('({ db, now }) => (partner)', '({ now }, use = new Map()) => (partner)'));
  return wire(c, '{ now }');
}
export const wrong = {
  /** Every refused request counts and moves the end. */
  longer(c) { valid.sliding(c); c.replace('services/partners/src/limit.mjs', '  if (n >=', "  db.run('INSERT INTO partner_requests (partner_id, at) VALUES (?, ?)', partner.id, t);\n  if (n >="); c.replace('services/partners/src/limit.mjs', "  db.run('INSERT INTO partner_requests (partner_id, at) VALUES (?, ?)', partner.id, t);\n  return 0;", '  return 0;'); return say; },
  ownNumber(c) { good(c); c.replace('services/partners/src/limit.mjs', 'partner.per_minute ?? 60', '60'); return say; },
  noHeader(c) { good(c); c.replace(A, "headers: { 'retry-after': String(wait) }, ", ''); return say; },
};
