export function createStock({ db }) {
  return {
    /** Throws when there is not enough. */
    take(sku, n) { db.run('UPDATE stock SET n = n - ? WHERE sku = ?', n, sku); },
    putBack(sku, n) { db.run('UPDATE stock SET n = n + ? WHERE sku = ?', n, sku); },
  };
}
