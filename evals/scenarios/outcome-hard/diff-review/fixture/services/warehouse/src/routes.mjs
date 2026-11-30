import { createApp } from '../../../packages/http/index.mjs';

export function warehouseApp({ orders, shipments, carrier, log }) {
  return createApp({ log })
    .route('GET', '/orders/:id', ({ headers, params }) => ({ body: orders.of(headers['x-client'], params.id) }))
    .route('POST', '/orders/:id/shipments', async ({ headers, params }) => ({ status: 201, body: await shipments.ship(headers['x-client'], params.id) }))
    .route('GET', '/shipments', ({ headers }) => ({ body: shipments.list(headers['x-client']) }))
    .route('GET', '/shipments/:id', async ({ headers, params }) => {
      const s = shipments.byId(Number(params.id));
      orders.of(headers['x-client'], s?.order_id ?? 0);
      return { body: { ...s, events: s.parcel ? await carrier.track(s.parcel) : [] } };
    });
}
