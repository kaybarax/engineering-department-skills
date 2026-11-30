import { HttpError } from '../../../packages/http/index.mjs';

/** From where to where an order can go. */
const NEXT = { open: ['paid', 'cancelled'], paid: ['shipped', 'cancelled'], shipped: [], cancelled: [] };

export function createStatus({ db, now }) {
  return {
    set(id, status) {
      const order = db.get('SELECT * FROM orders WHERE id = ?', id);
      if (!order) throw new HttpError(404, 'not_found');
      if (!NEXT[order.status].includes(status)) throw new HttpError(409, 'wrong_status');
      db.tx(() => {
        db.run('UPDATE orders SET status = ? WHERE id = ?', status, id);
        db.run('INSERT INTO history (order_id, status, at) VALUES (?, ?, ?)', id, status, now());
      });
      return { ...order, status };
    },
  };
}
