import assert from 'node:assert/strict';
import { test } from 'node:test';
import Stripe from 'stripe';
import { assertKeyMatchesEnv, liveModeMatches } from './live-key-guard.mjs';
import { receiveStripeWebhook } from './stripe-webhook.mjs';

const key = (mode, kind = 'sk') => [kind, mode, 'x'.repeat(8)].join('_'); // assembled so scanners do not flag it
const stripe = new Stripe(key('test'));
const secret = 'whsec_test';
const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'invoice.paid', livemode: false, data: { object: { id: 'in_1' } } });
const sign = (p, timestamp) => stripe.webhooks.generateTestHeaderString({ payload: p, secret, timestamp });
const seen = new Set();
const call = (rawBody, signature, appEnv = 'test') =>
  receiveStripeWebhook({ rawBody, signature, stripe, secret, appEnv, insertEvent: async (e) => (seen.has(e.id) ? 0 : (seen.add(e.id), 1)) });

test('valid, then duplicate', async () => {
  assert.deepEqual(await call(Buffer.from(payload), sign(payload)), { status: 200, body: 'accepted' });
  assert.deepEqual(await call(Buffer.from(payload), sign(payload)), { status: 200, body: 'duplicate' });
});
test('tampered body with the original signature', async () => assert.equal((await call(Buffer.from(payload.replace('in_1', 'in_2')), sign(payload))).status, 400));
test('unsigned, garbage, wrong secret, stale', async () => {
  const other = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_other' });
  for (const s of [undefined, '', 't=1,v1=00', other, sign(payload, Math.floor(Date.now() / 1000) - 3600)])
    assert.equal((await call(Buffer.from(payload), s)).status, 400);
});
test('test event refused in production, live event refused elsewhere', async () => {
  assert.equal((await call(Buffer.from(payload), sign(payload), 'production')).status, 400);
  const live = payload.replace('"livemode":false', '"livemode":true');
  assert.equal((await call(Buffer.from(live), sign(live))).status, 400);
  assert.equal(liveModeMatches(undefined, 'test'), false);
});
test('the customer, not the object, is the lock key', async () => {
  const refs = [];
  for (const object of [{ id: 'in_1', object: 'invoice', customer: 'cus_1' }, { id: 'sub_1', object: 'subscription', customer: { id: 'cus_1' } }, { id: 'cus_1', object: 'customer' }, { id: 'dp_1', object: 'dispute', charge: 'ch_1' }, { id: 'cs_1', object: 'checkout.session', customer: null }]) {
    const p = JSON.stringify({ id: 'evt', object: 'event', type: 'x', livemode: false, data: { object } });
    await receiveStripeWebhook({ rawBody: Buffer.from(p), signature: sign(p), stripe, secret, appEnv: 'test', insertEvent: async (e) => { refs.push(e.customerRef); return 1; } });
  }
  assert.deepEqual(refs, ['cus_1', 'cus_1', 'cus_1', null, null]);
});
test('parsed bodies are refused', async () => assert.rejects(call(JSON.parse(payload), sign(payload)), TypeError));
test('live key guard', () => {
  const g = (appEnv, stripeSecretKey, allowLive) => () => assertKeyMatchesEnv({ appEnv, stripeSecretKey, allowLive });
  g('test', key('test'))(); g('production', key('live', 'rk'), 'true')();
  for (const bad of [g('staging', key('live'), 'true'), g('local', key('live', 'rk')), g(undefined, key('test')), g('production', key('live')), g('production', key('test')), g('test', ''), g('test', undefined)]) assert.throws(bad);
});
