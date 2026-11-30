/** How many shipments left in a period. Days are UTC. */
export function shippedBetween(db, from, to) {
  return db.get('SELECT count(*) AS n FROM shipments WHERE substr(shipped_at, 1, 10) BETWEEN ? AND ?', from, to).n;
}

/** Pieces that left in a period, for each SKU. */
export function piecesBetween(db, from, to) {
  return db.all(`SELECT o.sku, sum(s.quantity) AS n FROM shipments s JOIN orders o ON o.id = s.order_id
    WHERE s.shipped_at >= ? AND s.shipped_at <= ? GROUP BY o.sku ORDER BY o.sku`, from, to);
}
