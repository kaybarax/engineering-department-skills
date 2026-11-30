export function payrun({ expenses, pay, day }) {
  const done = [];
  for (const e of expenses.waiting()) {
    pay(e.by, e.cents, `Expense ${e.id}`);
    e.status = 'paid';
    e.paidAt = day;
    done.push(e.id);
  }
  return done;
}
