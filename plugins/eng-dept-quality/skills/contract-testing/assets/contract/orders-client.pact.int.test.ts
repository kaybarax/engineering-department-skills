import path from 'node:path';
import { Matchers, Pact, SpecificationVersion } from '@pact-foundation/pact';
import { describe, expect, it } from 'vitest';
import { getOrder, OrderNotFound } from '../../src/orders-client'; // the real client code, never a copy

const provider = new Pact({
  consumer: 'web',
  provider: 'orders-api',
  dir: path.resolve('pacts'),
  spec: SpecificationVersion.SPECIFICATION_VERSION_V4,
});

describe('orders client', () => {
  it('reads an order', async () => {
    await provider
      .addInteraction()
      .given('order 42 exists')
      .uponReceiving('a request for order 42')
      .withRequest('GET', '/api/v1/orders/42', (b) => {
        b.headers({ Accept: 'application/json' });
      })
      // Match only what the client uses, by type. Extra provider fields must not break it.
      .willRespondWith(200, (b) => {
        b.headers({ 'Content-Type': Matchers.regex('application/json.*', 'application/json') });
        b.jsonBody({ id: Matchers.string('42'), totalMinor: Matchers.integer(1999), currency: Matchers.string('EUR') });
      })
      .executeTest(async (server) => {
        const order = await getOrder(server.url, '42');
        expect(order).toEqual({ id: '42', totalMinor: 1999, currency: 'EUR' });
      });
  });

  it('turns the shared error shape into OrderNotFound', async () => {
    await provider
      .addInteraction()
      .given('order 99 does not exist')
      .uponReceiving('a request for order 99')
      .withRequest('GET', '/api/v1/orders/99', (b) => {
        b.headers({ Accept: 'application/json' });
      })
      .willRespondWith(404, (b) => {
        b.jsonBody({ error: { code: Matchers.string('NOT_FOUND'), message: Matchers.string('x'), requestId: Matchers.string('r1') } });
      })
      .executeTest(async (server) => {
        await expect(getOrder(server.url, '99')).rejects.toBeInstanceOf(OrderNotFound);
      });
  });
});
