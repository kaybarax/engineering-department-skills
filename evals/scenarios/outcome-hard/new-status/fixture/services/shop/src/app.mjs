import { HttpError, createApp } from '../../../packages/http/index.mjs';
import { createOrders } from './orders.mjs';
import { createStatus } from './status.mjs';
import { textOf } from './texts.mjs';

/** `now`: milliseconds. Staff requests carry `X-Staff`. */
export function shopApp({ db, log, now = Date.now }) {
  const orders = createOrders({ db, now });
  const status = createStatus({ db, now });
  const staff = (req) => { if (!req.headers['x-staff']) throw new HttpError(403, 'forbidden'); };
  const show = (o) => ({ id: o.id, status: o.status, text: textOf(o), cents: o.cents });
  return createApp({ log })
    .route('POST', '/orders', ({ body }) => ({ status: 201, body: show(orders.place(body)) }))
    .route('GET', '/orders/:id', ({ params }) => {
      const o = orders.get(Number(params.id));
      if (!o) throw new HttpError(404, 'not_found');
      return { body: show(o) };
    })
    .route('GET', '/customers/:name/orders', ({ params }) => ({ body: orders.of(params.name).map(show) }))
    .route('POST', '/orders/:id/pay', ({ params }) => ({ body: show(status.set(Number(params.id), 'paid')) }))
    .route('POST', '/orders/:id/cancel', ({ params }) => ({ body: show(status.set(Number(params.id), 'cancelled')) }))
    .route('POST', '/orders/:id/ship', (req) => { staff(req); return { body: show(status.set(Number(req.params.id), 'shipped')) }; });
}
