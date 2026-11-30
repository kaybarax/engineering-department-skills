/** Pieces that are promised to customers and still in the warehouse. */
export function reservedPieces(db, sku) {
  return db.get("SELECT coalesce(sum(l.quantity), 0) AS n FROM lines l JOIN orders o ON o.id = l.order_id WHERE l.sku = ? AND o.status IN ('open', 'paid')", sku).n;
}
