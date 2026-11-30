const LIMIT = 200_000;

/** Large travel costs do not wait for the pay run. */
export function payAtOnce({ expense, pay, day }) {
  if (expense.kind !== 'travel' || expense.cents <= LIMIT) return false;
  pay(expense.by, expense.cents, `Advance ${expense.id}`);
  Object.assign(expense, { status: 'paid', paidAt: day });
  return true;
}
