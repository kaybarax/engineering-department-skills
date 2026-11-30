/** One point for each full euro; refunds take them back. */
export function createLoyalty() {
  const points = new Map();
  const add = (customer, n) => points.set(customer, (points.get(customer) ?? 0) + n);
  return {
    of: (customer) => points.get(customer) ?? 0,
    async handle({ type, body }) {
      if (type === 'order.paid') add(body.customer, Math.floor(Number(body.amount)));
      if (type === 'order.refunded') add(body.customer, -Math.floor(Number(body.amount)));
    },
  };
}
