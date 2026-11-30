import { HttpError } from '../../../packages/http/index.mjs';
import { percent } from '../../../packages/money/index.mjs';

export function createShipments({ db, orders, stock, carrier, now = () => new Date() }) {
  /** Pieces that are already in a shipment. */
  const sent = (orderId) => db.get('SELECT sum(quantity) AS n FROM shipments WHERE order_id = ?', orderId).n ?? 0;
  return {
    /** Ships some or all of the pieces that are left. */
    async ship(client, orderId, quantity) {
      const order = orders.of(client, orderId);
      const left = order.quantity - sent(order.id);
      if (left === 0) throw new HttpError(409, 'already_shipped');
      const n = quantity ?? left;
      if (n > left) throw new HttpError(422, 'too_many');
      // The share of the price, for customs.
      const cents = percent(order.cents, (n / order.quantity) * 100);
      const { lastInsertRowid } = db.tx(() => {
        stock.take(order.sku, n);
        orders.setStatus(order.id, 'shipping');
        return db.run('INSERT INTO shipments (order_id, quantity, cents) VALUES (?, ?, ?)', order.id, n, cents);
      });
      const id = Number(lastInsertRowid);
      const parcel = await carrier.createParcel({ ref: `O${order.id}`, quantity: n, cents });
      db.run('UPDATE shipments SET parcel = ?, shipped_at = ? WHERE id = ?', parcel.id, now().toISOString(), id);
      orders.setStatus(order.id, n === left ? 'shipped' : 'open');
      return { id, parcel: parcel.id, quantity: n };
    },
    list: (client) => db.all('SELECT s.* FROM shipments s JOIN orders o ON o.id = s.order_id WHERE o.client = ? ORDER BY s.id', client),
    byId: (id) => db.get('SELECT * FROM shipments WHERE id = ?', id),
    /** Takes a shipment back that has not left yet. */
    async cancel(client, id) {
      const s = this.byId(id);
      const order = orders.of(client, s?.order_id ?? 0);
      await carrier.cancelParcel(s.parcel);
      db.tx(() => {
        db.run('DELETE FROM shipments WHERE id = ?', id);
        stock.putBack(order.sku, order.quantity);
        orders.setStatus(order.id, 'open');
      });
    },
  };
}
