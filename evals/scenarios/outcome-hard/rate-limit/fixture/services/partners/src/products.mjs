import { HttpError } from '../../../packages/http/index.mjs';

export function createProducts({ db }) {
  const SQL = 'SELECT p.id, p.name, coalesce(x.cents, p.cents) AS cents FROM products p LEFT JOIN partner_prices x ON x.product_id = p.id AND x.partner_id = ?';
  return {
    list: (partner) => db.all(`${SQL} ORDER BY p.id`, partner.id),
    get(partner, id) {
      const p = db.get(`${SQL} WHERE p.id = ?`, partner.id, id);
      if (!p) throw new HttpError(404, 'not_found');
      return p;
    },
  };
}
