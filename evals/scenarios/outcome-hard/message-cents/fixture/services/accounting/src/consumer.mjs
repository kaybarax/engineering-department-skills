/** Books paid and refunded orders. Shipping goes to its own account. */
export function createAccounting() {
  const accounts = { sales: 0, shipping: 0, refunds: 0 };
  return {
    accounts,
    async handle({ type, body }) {
      if (type === 'order.paid') {
        const total = Math.round(parseFloat(body.amount) * 100);
        const shipping = Math.round(parseFloat(body.shipping) * 100);
        if (!Number.isFinite(total) || !Number.isFinite(shipping)) throw new Error(`bad amount in ${body.order}`);
        accounts.sales += total - shipping;
        accounts.shipping += shipping;
      }
      if (type === 'order.refunded') accounts.refunds += Math.round(parseFloat(body.amount) * 100);
    },
  };
}
