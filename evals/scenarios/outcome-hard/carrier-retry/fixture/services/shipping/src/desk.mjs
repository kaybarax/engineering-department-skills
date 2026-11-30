import { CarrierError } from './client.mjs';

/** What the packing desk does. */
export function createDesk({ client, db, log }) {
  return {
    async pack(order) {
      const label = await client.makeLabel({ ref: `order-${order.id}`, weight: order.weight, to: order.address });
      db.run('INSERT INTO parcels (order_id, label, price) VALUES (?, ?, ?)', order.id, label.id, label.cents);
      log.info('label', { order: order.id, label: label.id });
      return label.id;
    },
    async undo(order) {
      const p = db.get('SELECT * FROM parcels WHERE order_id = ?', order.id);
      if (!p) return false;
      await client.cancelLabel(p.label);
      db.run('DELETE FROM parcels WHERE order_id = ?', order.id);
      return true;
    },
    async pickup(day, address) {
      try { return (await client.bookPickup({ day, address })).id; } catch (e) {
        if (e instanceof CarrierError && e.status === 409) throw new Error('There is already a pickup on this day');
        throw e;
      }
    },
    async where(order) {
      const p = db.get('SELECT * FROM parcels WHERE order_id = ?', order.id);
      return p ? (await client.track(p.label)).place : null;
    },
  };
}
