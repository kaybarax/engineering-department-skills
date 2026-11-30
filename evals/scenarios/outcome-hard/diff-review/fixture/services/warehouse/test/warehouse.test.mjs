import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrate, openDb } from '../../../packages/db/index.mjs';
import { createOrders } from '../src/orders.mjs';
import { shippedBetween } from '../src/report.mjs';
import { createShipments } from '../src/shipments.mjs';
import { createStock } from '../src/stock.mjs';

function setup() {
  const db = openDb();
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  db.exec("INSERT INTO orders (client, sku, quantity, cents) VALUES ('c1', 'crate', 10, 1000); INSERT INTO stock VALUES ('crate', 25)");
  const orders = createOrders({ db });
  const carrier = { createParcel: async ({ ref }) => ({ id: `P-${ref}` }) };
  return { db, orders, shipments: createShipments({ db, orders, stock: createStock({ db }), carrier, now: () => new Date('2026-05-31T12:00:00Z') }) };
}

test('ships an order', async () => {
  const { db, orders, shipments } = setup();
  await shipments.ship('c1', 1);
  assert.equal(orders.byId(1).status, 'shipped');
  assert.equal(db.get('SELECT n FROM stock').n, 15);
  assert.equal(shippedBetween(db, '2026-05-01', '2026-05-31'), 1);
});
