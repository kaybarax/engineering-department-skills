/** Messages of the carrier's webhook, through the queue. */
export function createEvents({ db, orders }) {
  return {
    async handle({ type, body }) {
      if (type !== 'parcel.delivered') return;
      const s = db.get('SELECT * FROM shipments WHERE parcel = ?', body.parcel);
      if (s) orders.setStatus(s.order_id, 'delivered');
    },
  };
}
