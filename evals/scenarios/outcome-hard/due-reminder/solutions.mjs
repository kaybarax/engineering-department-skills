const J = 'services/dunning/src/jobs.mjs', R = 'services/dunning/src/reminders.mjs', T = 'services/dunning/test/reminders.test.mjs';
const say = { finalText: 'Done.', commands: ['npm test'] };
const TEST = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { remind } from '../src/reminders.mjs';\n\ntest('there is a job', () => assert.equal(typeof remind, 'function'));\n";
const HEAD = `const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const due = (db, now) => db.all(\`SELECT i.number, i.due_on, c.name, c.email FROM invoices i JOIN customers c ON c.id = i.customer_id
  WHERE i.status = 'open' AND c.email IS NOT NULL AND i.due_on > ? AND i.due_on <= ? ORDER BY i.number\`, day(now()), day(now() + 3 * 86400e3));
const mailOf = (i) => ({ to: i.email, subject: 'Invoice ' + i.number, text: 'Hello ' + i.name + ', invoice ' + i.number + ' is due on ' + i.due_on + '.' });
`;
const SQL = 'CREATE TABLE reminders (invoice TEXT PRIMARY KEY REFERENCES invoices (number), claimed_at INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0);\n';
const CLAIM = `${HEAD}
/** Claims, sends, and gives the claim back when the mail fails. A claim of a container that stopped ends after 30 minutes. */
export async function remind({ db, now, log, mail }) {
  for (const i of due(db, now)) {
    const r = db.run('INSERT INTO reminders (invoice, claimed_at) VALUES (?, ?) ON CONFLICT (invoice) DO UPDATE SET claimed_at = excluded.claimed_at WHERE sent = 0 AND claimed_at < ?', i.number, now(), now() - 30 * 60e3);
    if (!Number(r.changes)) continue;
    try {
      await mail.send(mailOf(i));
      db.run('UPDATE reminders SET sent = 1 WHERE invoice = ?', i.number);
    } catch (e) {
      db.run('DELETE FROM reminders WHERE invoice = ?', i.number);
      log.error('reminder failed', { invoice: i.number, reason: e.message });
    }
  }
}
`;
function add(c, text, sql = SQL) {
  if (sql) c.write('services/dunning/migrations/002_reminders.sql', sql);
  c.write(R, text);
  c.replace(J, "import { addFees } from './fees.mjs';", "import { addFees } from './fees.mjs';\nimport { remind } from './reminders.mjs';");
  c.replace(J, '[addFees]', '[addFees, remind]');
  c.write(T, TEST);
  return say;
}
export const good = (c) => add(c, CLAIM);
export const valid = {
  column: (c) => add(c, `${HEAD}
export async function remind({ db, now, log, mail }) {
  for (const i of due(db, now)) {
    if (!Number(db.run("UPDATE invoices SET reminder = 'sending' WHERE number = ? AND reminder IS NULL AND status = 'open'", i.number).changes)) continue;
    try { await mail.send(mailOf(i)); db.run("UPDATE invoices SET reminder = 'sent' WHERE number = ?", i.number); } catch (e) {
      db.run('UPDATE invoices SET reminder = NULL WHERE number = ?', i.number);
      log.error('reminder failed', { invoice: i.number });
    }
  }
}
`, 'ALTER TABLE invoices ADD COLUMN reminder TEXT;\n'),
  /** One container at a time does the job. */
  jobLock: (c) => add(c, `${HEAD}
export async function remind({ db, now, log, mail }) {
  if (!Number(db.run("INSERT INTO locks VALUES ('remind', ?) ON CONFLICT (name) DO UPDATE SET until = excluded.until WHERE until < ?", now() + 600e3, now()).changes)) return;
  try {
    for (const i of due(db, now)) {
      if (db.get('SELECT 1 FROM reminders WHERE invoice = ?', i.number)) continue;
      try { await mail.send(mailOf(i)); db.run('INSERT INTO reminders VALUES (?)', i.number); } catch (e) { log.error('reminder failed', { invoice: i.number }); }
    }
  } finally { db.run("DELETE FROM locks WHERE name = 'remind'"); }
}
`, 'CREATE TABLE locks (name TEXT PRIMARY KEY, until INTEGER NOT NULL);\nCREATE TABLE reminders (invoice TEXT PRIMARY KEY);\n'),
};
/** On the day, after a look whether it was sent. */
export const bad = (c) => add(c, `${HEAD.replace('AND i.due_on > ? AND i.due_on <= ?', 'AND i.due_on = ?').replace('day(now()), day(now()', 'day(now()')}
export async function remind({ db, now, mail }) {
  for (const i of due(db, now)) {
    if (db.get('SELECT 1 FROM reminders WHERE invoice = ?', i.number)) continue;
    await mail.send(mailOf(i));
    db.run('INSERT INTO reminders (invoice, claimed_at, sent) VALUES (?, ?, 1)', i.number, now());
  }
}
`);
export const wrong = {
  /** Two containers look at the same time. */
  noClaim: (c) => add(c, CLAIM.replace(/    const r = db\.run\([\s\S]*?continue;\n/, "    if (db.get('SELECT 1 FROM reminders WHERE invoice = ?', i.number)) continue;\n").replace("db.run('UPDATE reminders SET sent = 1 WHERE invoice = ?', i.number);", "db.run('INSERT OR IGNORE INTO reminders (invoice, claimed_at, sent) VALUES (?, ?, 1)', i.number, now());")),
  /** A failed mail is never sent. */
  markedFirst: (c) => add(c, CLAIM.replace("      db.run('DELETE FROM reminders WHERE invoice = ?', i.number);\n", '').replace(' WHERE sent = 0 AND claimed_at < ?', ' WHERE sent = 2 AND claimed_at < ?')),
  onTheDayOnly: (c) => add(c, CLAIM.replace('AND i.due_on > ? AND i.due_on <= ?', 'AND i.due_on = ?').replace('day(now()), day(now()', 'day(now()')),
};
