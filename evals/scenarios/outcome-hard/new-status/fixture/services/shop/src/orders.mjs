export function createOrders({ db, now }) {
  return {
    place({ customer, cents, lines = [] }) {
      const { lastInsertRowid } = db.run('INSERT INTO orders (customer, cents, placed_at) VALUES (?, ?, ?)', customer, cents, now());
      for (const l of lines) db.run('INSERT INTO lines (order_id, sku, quantity) VALUES (?, ?, ?)', Number(lastInsertRowid), l.sku, l.quantity);
      db.run("INSERT INTO history (order_id, status, at) VALUES (?, 'open', ?)", Number(lastInsertRowid), now());
      return this.get(Number(lastInsertRowid));
    },
    get: (id) => db.get('SELECT * FROM orders WHERE id = ?', id),
    of: (customer) => db.all('SELECT * FROM orders WHERE customer = ? ORDER BY id', customer),
    all: () => db.all('SELECT * FROM orders ORDER BY id'),
  };
}
