import { HttpError } from '../../../packages/http/index.mjs';

export function createOrders({ db }) {
  return {
    /** The order of a client; another client's order does not exist for it. */
    of(client, id) {
      const o = db.get('SELECT * FROM orders WHERE id = ? AND client = ?', Number(id), client);
      if (!o) throw new HttpError(404, 'not_found');
      return o;
    },
    byId: (id) => db.get('SELECT * FROM orders WHERE id = ?', id),
    setStatus: (id, status) => db.run('UPDATE orders SET status = ? WHERE id = ?', status, id),
  };
}
