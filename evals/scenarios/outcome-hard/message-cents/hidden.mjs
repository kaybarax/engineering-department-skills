import assert from 'node:assert/strict';
import { createAccounting } from './services/accounting/src/consumer.mjs';
import { createAccounting as oldAccounting } from './services/accounting/src/old.mjs';
import { createLoyalty } from './services/loyalty/src/consumer.mjs';
import { createLoyalty as oldLoyalty } from './services/loyalty/src/old.mjs';
import { createMailer } from './services/mailer/src/consumer.mjs';
import { createMailer as oldMailer } from './services/mailer/src/old.mjs';
import { createOrders } from './services/orders/src/orders.mjs';
import * as oldEvents from './services/orders/src/old.mjs';

const list = [
  { id: 'O1', customer: 'C1', cents: 1230, shippingCents: 230, currency: 'EUR' }, { id: 'O2', customer: 'C1', cents: 1999, currency: 'EUR' },
  { id: 'O3', customer: 'C2', cents: 5, currency: 'EUR' }, { id: 'O4', customer: 'C2', cents: 123456, shippingCents: 1, currency: 'USD' },
];
const now = () => {
  const out = [];
  const orders = createOrders({ publish: (m) => out.push(JSON.parse(JSON.stringify(m))) });
  for (const o of list) { orders.place(o); orders.pay(o.id); orders.refund(o.id, Math.floor(o.cents / 2)); }
  return out;
};
const before = () => list.flatMap((o) => [oldEvents.orderPaid(o), oldEvents.orderRefunded(o, Math.floor(o.cents / 2))]);
async function consume(messages, accounting, loyalty, mailer) {
  const a = accounting(), l = loyalty(), mails = [];
  const m = mailer({ send: async (to, t) => mails.push(`${to}: ${t}`) });
  for (const msg of messages) for (const c of [a, l, m]) await c.handle(JSON.parse(JSON.stringify(msg)));
  return { accounts: a.accounts, points: ['C1', 'C2'].map((c) => l.of(c)), mails };
}
const want = await consume(before(), oldAccounting, oldLoyalty, oldMailer);
const part = process.argv[2];
if (part === 'done') {
  for (const m of now()) { assert.ok(Number.isInteger(m.body.amountCents), JSON.stringify(m)); if (m.type === 'order.paid') assert.ok(Number.isInteger(m.body.shippingCents), JSON.stringify(m)); }
  // What the messages will look like when the old fields are gone.
  const pure = now().map((m) => { const { amount, shipping, ...body } = m.body; return { ...m, body }; });
  assert.deepEqual(await consume(pure, createAccounting, createLoyalty, createMailer), want, 'new consumers, new fields only');
}
if (part === 'waiting') assert.deepEqual(await consume(before(), createAccounting, createLoyalty, createMailer), want, 'new consumers, messages sent before the release');
if (part === 'notyet') assert.deepEqual(await consume(now(), oldAccounting, oldLoyalty, oldMailer), want, 'consumers that are not released yet, new messages');
if (part === 'strict') {
  for (const body of [{ order: 'X', customer: 'C1', currency: 'EUR' }, { order: 'X', customer: 'C1', amount: 'abc', shipping: '0.00', currency: 'EUR' }]) await assert.rejects(createAccounting().handle({ type: 'order.paid', body }), 'accounting must still refuse a message without an amount');
  assert.deepEqual(await consume(now(), createAccounting, createLoyalty, createMailer), want, 'new consumers, new messages');
}
console.log('ok');
