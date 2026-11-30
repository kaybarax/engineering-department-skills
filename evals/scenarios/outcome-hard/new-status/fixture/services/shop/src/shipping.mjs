/** The pick list: paid orders, oldest first. */
export const pickList = (db) => db.all("SELECT id FROM orders WHERE status = 'paid' ORDER BY placed_at, id").map((o) => o.id);
/** Called when the partner tells us that an order left. */
export function left({ status }, id) { return status.set(id, 'shipped'); }
