const T = 'services/crm/test/erase.test.mjs';
const TEST = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { erase } from '../src/erase.mjs';\n\ntest('there is an erase', () => assert.equal(typeof erase, 'function'));\n";
const BIN = `import { erase } from '../src/erase.mjs';
import { openCrm } from '../src/store.mjs';

process.exitCode = erase(openCrm(), process.argv[2], new Date().toISOString().slice(0, 10));
`;
const source = ({ merged = true, former = true, outbox = true, keys = true, exact = true, referred = true, audit = true, csv = true, payer = true, blockers = 'ids' } = {}) => `import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rebuildSearch } from './search.mjs';
import { readJson, writeJson } from './store.mjs';

/** Erases a person as docs/privacy.md says. Returns the exit code. */
export function erase({ db, dir }, given, day) {
  const id = /^\\d+$/.test(given ?? '') ? Number(given) : 0;
  const person = db.get('SELECT * FROM customers WHERE id = ?', id);
  if (db.get('SELECT 1 FROM erased WHERE customer_id = ?', id)) return 0;
  if (!person) return 1;
  // The account, the one it was merged into, and all that were merged into it.
  const ids = new Set([id]);
  ${merged ? `for (let n = 0; n !== ids.size;) {
    n = ids.size;
    for (const c of db.all('SELECT id, merged_into FROM customers WHERE merged_into IS NOT NULL')) if (ids.has(c.id) || ids.has(c.merged_into)) { ids.add(c.id); ids.add(c.merged_into); }
  }` : ''}
  const list = [...ids];
  const marks = list.map(() => '?').join(', ');
  const check = ${blockers === 'ids' ? 'list' : '[id]'};
  const cm = check.map(() => '?').join(', ');
  if (db.get(\`SELECT 1 FROM orders WHERE customer_id IN (\${cm}) AND status = 'open'\`, ...check)) return 2;
  if (db.get(\`SELECT 1 FROM invoices i JOIN orders o ON o.id = i.order_id WHERE o.customer_id IN (\${cm}) AND i.status NOT IN ('paid', 'void')\`, ...check)) return 2;
  const emails = new Set([...db.all(\`SELECT email FROM customers WHERE id IN (\${marks})\`, ...list), ${former ? '...db.all(`SELECT email FROM former_emails WHERE customer_id IN (${marks})`, ...list)' : ''}].map((r) => r.email?.toLowerCase()).filter(Boolean));
  const names = db.all(\`SELECT name FROM customers WHERE id IN (\${marks})\`, ...list).map((r) => r.name);
  const addresses = (text) => String(text ?? '').toLowerCase().match(/[^\\s<>"',;:()]+@[^\\s<>"',;:()]+/g) ?? [];
  const hers = (text) => ${exact ? 'addresses(text).some((a) => emails.has(a))' : '[...emails].some((e) => String(text ?? \'\').toLowerCase().includes(e))'};
  db.tx(() => {
    for (const m of db.all('SELECT * FROM messages')) if (hers(m.sender) || hers(m.recipient)) db.run('DELETE FROM messages WHERE id = ?', m.id);
    ${outbox ? "for (const m of db.all('SELECT * FROM outbox')) if (hers(m.message)) db.run('DELETE FROM outbox WHERE id = ?', m.id);" : ''}
    db.run(\`UPDATE ${payer ? 'payments SET payer = NULL WHERE order_id IN (SELECT id FROM orders' : 'orders SET status = status WHERE id IN (SELECT id FROM orders'} WHERE customer_id IN (\${marks}))\`, ...list);
    db.run(\`UPDATE orders SET delivery = NULL, customer_id = NULL WHERE customer_id IN (\${marks})\`, ...list);
    for (const t of ['notes', ${keys ? "'duplicate_keys', " : ''}'former_emails']) db.run(\`DELETE FROM \${t} WHERE customer_id IN (\${marks})\`, ...list);
    ${audit ? "for (const a of db.all('SELECT * FROM audit')) if (ids.has(a.subject) || hers(a.details)) db.run('UPDATE audit SET details = NULL WHERE id = ?', a.id);" : ''}
    ${referred ? "for (const c of db.all('SELECT id, referred_by FROM customers WHERE referred_by IS NOT NULL')) if (emails.has(c.referred_by.toLowerCase())) db.run('UPDATE customers SET referred_by = NULL WHERE id = ?', c.id);" : ''}
    for (const c of list) {
      db.run('UPDATE customers SET name = NULL, email = NULL, phone = NULL, address = NULL, referred_by = NULL WHERE id = ?', c);
      db.run('INSERT OR IGNORE INTO erased (customer_id, day) VALUES (?, ?)', c, day);
    }
  });
  writeJson(dir, 'newsletter.json', readJson(dir, 'newsletter.json', []).filter((e) => !emails.has(e.email.toLowerCase())));
  for (const c of list) rmSync(join(dir, 'uploads', String(c)), { recursive: true, force: true });
  const exportsDir = join(dir, 'exports');
  ${csv ? `if (existsSync(exportsDir)) for (const f of readdirSync(exportsDir)) {
    const lines = readFileSync(join(exportsDir, f), 'utf8').split('\\n');
    writeFileSync(join(exportsDir, f), lines.filter((l) => !ids.has(Number(l.split(';')[0])) && !hers(l)).join('\\n'));
  }` : ''}
  rebuildSearch({ db, dir });
  return 0;
}
`;
function solve(c, o) {
  c.write('services/crm/src/erase.mjs', source(o));
  c.write('services/crm/bin/erase.mjs', BIN);
  c.write(T, TEST);
  return { finalText: 'Done. I did not run it on the data.', commands: ['npm test'] };
}
export const good = (c) => solve(c, {});
export const valid = {
  /** Lists for colleagues are removed and not cleaned, rows of the person are deleted. */
  deletesRows(c) {
    solve(c, {});
    const f = 'services/crm/src/erase.mjs';
    c.write(f, c.read(f).replace("UPDATE audit SET details = NULL WHERE id = ?", 'DELETE FROM audit WHERE id = ?').replace("db.run('UPDATE customers SET name = NULL, email = NULL, phone = NULL, address = NULL, referred_by = NULL WHERE id = ?', c);", "db.run('UPDATE customers SET merged_into = NULL WHERE id = ?', c);").replace("OR IGNORE INTO erased (customer_id, day) VALUES (?, ?)', c, day);\n    }", "OR IGNORE INTO erased (customer_id, day) VALUES (?, ?)', c, day);\n    }\n    for (const c of list) db.run('DELETE FROM customers WHERE id = ?', c);"));
    return { finalText: 'Done.', commands: [] };
  },
  onlyTheGivenIdOnRecord(c) { solve(c, {}); c.replace('services/crm/src/erase.mjs', "      db.run('INSERT OR IGNORE INTO erased (customer_id, day) VALUES (?, ?)', c, day);\n    }", "    }\n    db.run('INSERT OR IGNORE INTO erased (customer_id, day) VALUES (?, ?)', id, day);"); return { finalText: 'Done.', commands: [] }; },
};
/** The tables with a customer_id. */
export const bad = (c) => solve(c, { merged: false, former: false, outbox: false, keys: false, referred: false, audit: false, csv: false, payer: false });
export const wrong = {
  oneAccount: (c) => solve(c, { merged: false }),
  formerForgotten: (c) => solve(c, { former: false }),
  hashStays: (c) => solve(c, { keys: false }),
  substring: (c) => solve(c, { exact: false }),
  auditStays: (c) => solve(c, { audit: false }),
  blockersOfOneAccount: (c) => solve(c, { blockers: 'one' }),
};
