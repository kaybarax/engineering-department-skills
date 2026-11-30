const decimal = (cents) => (cents / 100).toFixed(2);

export const orderPaid = (order) => ({ type: 'order.paid', body: { order: order.id, customer: order.customer, amount: decimal(order.cents), shipping: decimal(order.shippingCents ?? 0), currency: order.currency } });
export const orderRefunded = (order, cents) => ({ type: 'order.refunded', body: { order: order.id, customer: order.customer, amount: decimal(cents), currency: order.currency } });
