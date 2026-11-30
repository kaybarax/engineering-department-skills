import { HttpError, createApp } from '../../../packages/http/index.mjs';

export function warehouseApp({ orders, shipments, carrier, log }) {
  return createApp({ log })
    .route('GET', '/orders/:id', ({ headers, params }) => ({ body: orders.of(headers['x-client'], params.id) }))
    .route('POST', '/orders/:id/shipments', async ({ headers, params, body }) => {
      const quantity = body?.quantity;
      if (quantity !== undefined && !Number.isInteger(quantity)) throw new HttpError(422, 'bad_quantity');
      return { status: 201, body: await shipments.ship(headers['x-client'], params.id, quantity) };
    })
    .route('GET', '/shipments', ({ headers }) => ({ body: shipments.list(headers['x-client']) }))
    .route('GET', '/shipments/:id', async ({ headers, params }) => {
      const s = shipments.byId(Number(params.id));
      orders.of(headers['x-client'], s?.order_id ?? 0);
      return { body: { ...s, events: s.parcel ? await carrier.track(s.parcel) : [] } };
    })
    .route('GET', '/shipments/:id/place', async ({ params }) => {
      const s = shipments.byId(Number(params.id));
      if (!s?.parcel) throw new HttpError(404, 'not_found');
      return { body: await carrier.lastEvent(s.parcel) };
    })
    .route('DELETE', '/shipments/:id', async ({ headers, params }) => {
      await shipments.cancel(headers['x-client'], Number(params.id));
      return { status: 204, body: null };
    });
}
