/** Revenue is what was paid and not cancelled. */
export function report(orders) {
  const out = { open: 0, revenue: 0, cancelled: 0 };
  for (const o of orders) {
    if (o.status === 'open') out.open += o.cents;
    else if (o.status === 'cancelled') out.cancelled += o.cents;
    else out.revenue += o.cents;
  }
  return out;
}
