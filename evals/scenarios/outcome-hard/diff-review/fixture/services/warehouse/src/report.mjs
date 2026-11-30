/** How many shipments left in a period. Days are UTC. */
export function shippedBetween(db, from, to) {
  return db.get('SELECT count(*) AS n FROM shipments WHERE substr(shipped_at, 1, 10) BETWEEN ? AND ?', from, to).n;
}
