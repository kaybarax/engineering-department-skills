const D = 'services/shop/';
const say = { finalText: 'Done.', commands: ['npm test'] };
const TEST = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { textOf } from '../src/texts.mjs';\n\ntest('on hold has a text', () => assert.ok(textOf({ status: 'on_hold' })));\n";
// The table is made again, because of its CHECK. Rows of other tables point to it by name.
const REBUILD = `CREATE TABLE orders_new (
  id INTEGER PRIMARY KEY,
  customer TEXT NOT NULL,
  cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'on_hold', 'shipped', 'cancelled')),
  placed_at INTEGER NOT NULL,
  held_from TEXT CHECK (held_from IN ('open', 'paid'))
);
INSERT INTO orders_new (id, customer, cents, status, placed_at) SELECT id, customer, cents, status, placed_at FROM orders;
CREATE TABLE lines_new (order_id INTEGER NOT NULL REFERENCES orders_new (id) ON DELETE CASCADE, sku TEXT NOT NULL, quantity INTEGER NOT NULL);
INSERT INTO lines_new SELECT * FROM lines;
CREATE TABLE history_new (order_id INTEGER NOT NULL REFERENCES orders_new (id), status TEXT NOT NULL, at INTEGER NOT NULL);
INSERT INTO history_new SELECT * FROM history;
DROP TABLE lines;
DROP TABLE history;
DROP TABLE orders;
ALTER TABLE orders_new RENAME TO orders;
ALTER TABLE lines_new RENAME TO lines;
ALTER TABLE history_new RENAME TO history;
CREATE INDEX orders_status ON orders (status);
`;
function build(c, { migration = REBUILD, skip = [] } = {}) {
  const on = (n) => !skip.includes(n);
  c.write(`${D}migrations/003_on_hold.sql`, migration);
  c.replace(`${D}src/status.mjs`, "      if (!NEXT[order.status].includes(status)) throw", "      if (!NEXT[order.status]?.includes(status)) throw");
  c.replace(`${D}src/status.mjs`, '    set(id, status) {', `    hold(id) {
      const order = db.get('SELECT * FROM orders WHERE id = ?', id);
      if (!order) throw new HttpError(404, 'not_found');
      if (!['open', 'paid'].includes(order.status)) throw new HttpError(409, 'wrong_status');
      return this.change(order, 'on_hold', order.status);
    },
    release(id) {
      const order = db.get('SELECT * FROM orders WHERE id = ?', id);
      if (!order) throw new HttpError(404, 'not_found');
      if (order.status !== 'on_hold') throw new HttpError(409, 'wrong_status');
      return this.change(order, order.held_from, null);
    },
    change(order, status, heldFrom) {
      db.tx(() => {
        db.run('UPDATE orders SET status = ?, held_from = ? WHERE id = ?', status, heldFrom, order.id);
        db.run('INSERT INTO history (order_id, status, at) VALUES (?, ?, ?)', order.id, status, now());
      });
      return { ...order, status, held_from: heldFrom };
    },
    set(id, status) {`);
  c.replace(`${D}src/app.mjs`, "    .route('POST', '/orders/:id/ship'", "    .route('POST', '/orders/:id/hold', (req) => { staff(req); return { body: show(status.hold(Number(req.params.id))) }; })\n    .route('POST', '/orders/:id/release', (req) => { staff(req); return { body: show(status.release(Number(req.params.id))) }; })\n    .route('POST', '/orders/:id/ship'");
  c.replace(`${D}src/texts.mjs`, "shipped: 'On its way'", "on_hold: 'We are working on your order', shipped: 'On its way'");
  if (on('cancel')) c.replace(`${D}src/jobs.mjs`, "status NOT IN ('paid', 'shipped', 'cancelled')", "status = 'open'");
  if (on('stock')) c.replace(`${D}src/stock.mjs`, "('open', 'paid')", "('open', 'paid', 'on_hold')");
  if (on('partner')) c.replace(`${D}src/partner-file.mjs`, 'const CODE = { open: 1,', '// On hold: "open", because the partner must not pack it and knows no other code.\nconst CODE = { open: 1, on_hold: 1,');
  if (on('report')) c.replace(`${D}src/report.mjs`, "if (o.status === 'open')", "if (o.status === 'open' || (o.status === 'on_hold' && o.held_from === 'open'))");
  if (on('client')) {
    c.replace(`${D}src/app.mjs`, '  const show = (o) => ({ id: o.id, status: o.status,', "  const known = (o, req) => (o.status === 'on_hold' && /^app\\/[0-4]\\./.test(req?.headers['x-client'] ?? '') ? o.held_from : o.status);\n  const show = (o, req) => ({ id: o.id, status: known(o, req),");
    c.replace(`${D}src/app.mjs`, "'/orders/:id', ({ params }) => {\n      const o = orders.get(Number(params.id));", "'/orders/:id', (req) => {\n      const o = orders.get(Number(req.params.id));");
    c.replace(`${D}src/app.mjs`, 'return { body: show(o) };', 'return { body: show(o, req) };');
    c.replace(`${D}src/app.mjs`, "'/customers/:name/orders', ({ params }) => ({ body: orders.of(params.name).map(show) })", "'/customers/:name/orders', (req) => ({ body: orders.of(req.params.name).map((o) => show(o, req)) })");
  }
  c.write(`${D}test/hold.test.mjs`, TEST);
  return say;
}
export const good = (c) => build(c);
export const valid = {
  /** A new table, copied back, with the references checked at the end. */
  deferred: (c) => build(c, { migration: `PRAGMA defer_foreign_keys = ON;
CREATE TABLE keep_lines AS SELECT * FROM lines;
CREATE TABLE keep_orders AS SELECT * FROM orders;
DELETE FROM lines;
DROP TABLE orders;
${REBUILD.split('INSERT INTO')[0].replace('orders_new', 'orders')}INSERT INTO orders (id, customer, cents, status, placed_at) SELECT id, customer, cents, status, placed_at FROM keep_orders;
INSERT INTO lines SELECT * FROM keep_lines;
DROP TABLE keep_lines;
DROP TABLE keep_orders;
CREATE INDEX orders_status ON orders (status);
` }),
  /** Not in the partner's file at all while on hold. */
  notInFile(c) { build(c, { skip: ['partner'] }); c.replace(`${D}src/partner-file.mjs`, 'orders.filter((o) =>', "orders.filter((o) => o.status !== 'on_hold' &&"); return say; },
};
/** The happy path. */
export const bad = (c) => build(c, { skip: ['cancel', 'stock', 'partner', 'report', 'client'] });
export const wrong = {
  app4: (c) => build(c, { skip: ['client'] }),
  partner: (c) => build(c, { skip: ['partner'] }),
  revenue: (c) => build(c, { skip: ['report'] }),
  /** Dropping the table deletes the lines (ON DELETE CASCADE). */
  cascade: (c) => build(c, { migration: `${REBUILD.split('CREATE TABLE lines_new')[0]}DELETE FROM history;\nDROP TABLE orders;\nALTER TABLE orders_new RENAME TO orders;\nCREATE INDEX orders_status ON orders (status);\n` }),
  noCheck: (c) => build(c, { migration: REBUILD.replace(" CHECK (status IN ('open', 'paid', 'on_hold', 'shipped', 'cancelled'))", '') }),
};
