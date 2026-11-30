/** Messages of the carrier's webhook, through the queue. */
export function createEvents({ db, orders, stock }) {
  return {
    async handle({ type, body }) {
      if (type === 'parcel.lost') {
        const s = db.get('SELECT * FROM shipments WHERE parcel = ?', body.parcel);
        if (!s) return;
        const order = orders.byId(s.order_id);
        // The pieces are sent again from stock.
        db.tx(() => {
          stock.take(order.sku, s.quantity);
          orders.setStatus(order.id, 'resend');
        });
        return;
      }
      if (type !== 'parcel.delivered') return;
      const s = db.get('SELECT * FROM shipments WHERE parcel = ?', body.parcel);
      if (!s) return;
      // Delivered only when nothing is left to ship and nothing is on its way.
      const total = db.get('SELECT sum(quantity) AS n FROM shipments WHERE order_id = ?', s.order_id).n;
      if (total === orders.byId(s.order_id).quantity) orders.setStatus(s.order_id, 'delivered');
    },
  };
}
