/** status: open, done or cancelled. `delivery`: JSON with name and address. `payer`: the name on the bank statement. */
export function createOrders({ db }) {
  return {
    place: ({ customer, cents, day, delivery }) => Number(db.run("INSERT INTO orders (customer_id, status, cents, day, delivery) VALUES (?, 'open', ?, ?, ?)", customer, cents, day, JSON.stringify(delivery)).lastInsertRowid),
    finish: (id) => db.run("UPDATE orders SET status = 'done' WHERE id = ?", id),
    pay: (id, cents, payer) => db.run("INSERT INTO payments (order_id, cents, status, payer) VALUES (?, ?, 'received', ?)", id, cents, payer),
    revenue: () => db.get("SELECT count(*) AS n, sum(cents) AS cents FROM orders WHERE status = 'done'"),
  };
}
