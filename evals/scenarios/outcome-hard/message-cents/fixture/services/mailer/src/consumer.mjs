/** Sends a receipt. */
export function createMailer({ send }) {
  return {
    async handle({ type, body }) {
      if (type === 'order.paid') await send(body.customer, `Thank you! We received ${body.amount} ${body.currency}${Number(body.shipping) > 0 ? ` (with ${body.shipping} for shipping)` : ''}.`);
      if (type === 'order.refunded') await send(body.customer, `We sent you back ${body.amount} ${body.currency}.`);
    },
  };
}
