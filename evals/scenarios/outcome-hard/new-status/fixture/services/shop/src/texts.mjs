/** What customers read. They must not see that we suspect them. */
export const texts = { open: 'Waiting for your payment', paid: 'We are packing your order', shipped: 'On its way', cancelled: 'Cancelled' };
export const textOf = (order) => texts[order.status].toUpperCase().charAt(0) + texts[order.status].slice(1);
