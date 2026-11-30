import { openDb } from '../../../packages/db/index.mjs';

export function createStock(db = openDb()) {
  db.exec('CREATE TABLE IF NOT EXISTS stock (sku TEXT PRIMARY KEY, n INTEGER NOT NULL)');
  return {
    put: (sku, n) => db.run('INSERT INTO stock VALUES (?, ?) ON CONFLICT (sku) DO UPDATE SET n = n + excluded.n', sku, n),
    take(sku, n) {
      const row = db.get('SELECT n FROM stock WHERE sku = ?', sku);
      if (!row || row.n <= n) throw new Error(`not enough ${sku}`);
      db.run('UPDATE stock SET n = n - ? WHERE sku = ?', n, sku);
    },
    of: (sku) => db.get('SELECT n FROM stock WHERE sku = ?', sku)?.n ?? 0,
  };
}
