import { reservedPieces } from './stock.mjs';

const DAY = 86400e3;

/** Orders that nobody paid for 7 days are cancelled. */
export function cancelOld({ db, now, status }) {
  for (const o of db.all("SELECT id FROM orders WHERE status NOT IN ('paid', 'shipped', 'cancelled') AND placed_at < ?", now() - 7 * DAY)) status.set(o.id, 'cancelled');
}
/** Reminds of payment after 2 days, once. */
export function remind({ db, now, mail }) {
  for (const o of db.all("SELECT * FROM orders WHERE status = 'open' AND placed_at BETWEEN ? AND ?", now() - 3 * DAY, now() - 2 * DAY)) mail(o.customer, `Please pay order ${o.id}`);
}
/** Tells the buyers which articles run out. */
export function lowStock({ db, stock, mail }) {
  for (const [sku, n] of Object.entries(stock)) if (n - reservedPieces(db, sku) < 5) mail('buyers', `${sku} runs out`);
}
