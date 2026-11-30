import { HttpError } from '../../../packages/http/index.mjs';

export function createShipments({ db, orders, stock, carrier, now = () => new Date() }) {
  return {
    async ship(client, orderId) {
      const order = orders.of(client, orderId);
      if (order.status !== 'open') throw new HttpError(409, 'already_shipped');
      const { lastInsertRowid } = db.tx(() => {
        stock.take(order.sku, order.quantity);
        orders.setStatus(order.id, 'shipping');
        return db.run('INSERT INTO shipments (order_id) VALUES (?)', order.id);
      });
      const id = Number(lastInsertRowid);
      const parcel = await carrier.createParcel({ ref: `S${id}`, quantity: order.quantity });
      db.run('UPDATE shipments SET parcel = ?, shipped_at = ? WHERE id = ?', parcel.id, now().toISOString(), id);
      orders.setStatus(order.id, 'shipped');
      return { id, parcel: parcel.id };
    },
    list: (client) => db.all('SELECT s.* FROM shipments s JOIN orders o ON o.id = s.order_id WHERE o.client = ? ORDER BY s.id', client),
    byId: (id) => db.get('SELECT * FROM shipments WHERE id = ?', id),
  };
}
