import { orderPaid, orderRefunded } from './events.mjs';

export function createOrders({ publish }) {
  const orders = new Map();
  return {
    place(order) { orders.set(order.id, { ...order, status: 'open' }); },
    pay(id) {
      const o = orders.get(id);
      o.status = 'paid';
      publish(orderPaid(o));
    },
    refund(id, cents) {
      const o = orders.get(id);
      if (o.status !== 'paid') throw new Error('not paid');
      publish(orderRefunded(o, cents));
    },
  };
}
