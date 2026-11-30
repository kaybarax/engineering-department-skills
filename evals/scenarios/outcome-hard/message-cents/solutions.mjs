const E = 'services/orders/src/events.mjs';
const C = (s) => `services/${s}/src/consumer.mjs`;
const producer = (c, both = true) => c.write(E, `${both ? "const decimal = (cents) => (cents / 100).toFixed(2);\n\n// `amount` and `shipping` stay until every consumer reads the cents and no old message is left.\n" : ''}export const orderPaid = (order) => ({ type: 'order.paid', body: { order: order.id, customer: order.customer, ${both ? 'amount: decimal(order.cents), shipping: decimal(order.shippingCents ?? 0), ' : ''}amountCents: order.cents, shippingCents: order.shippingCents ?? 0, currency: order.currency } });
export const orderRefunded = (order, cents) => ({ type: 'order.refunded', body: { order: order.id, customer: order.customer, ${both ? 'amount: decimal(cents), ' : ''}amountCents: cents, currency: order.currency } });
`);
const orderTest = (c, both) => { if (!both) c.replace('services/orders/test/orders.test.mjs', "body.amount, '12.30'", 'body.amountCents, 1230'); };
/** `read(name, text)`: an expression for the cents of a field. */
function consumers(c, read, head = '') {
  const a = read('amount'), s = read('shipping');
  c.write(C('accounting'), `${head}${c.read(C('accounting')).replace('Math.round(parseFloat(body.amount) * 100);\n        const shipping = Math.round(parseFloat(body.shipping) * 100);', `${a};\n        const shipping = ${s};`).replace('Math.round(parseFloat(body.amount) * 100);\n    }', `${a};\n    }`)}`);
  c.write(C('loyalty'), `${head}${c.read(C('loyalty')).replaceAll('Number(body.amount)', `(${a}) / 100`)}`);
  c.write(C('mailer'), `${head}const text = (cents) => (cents / 100).toFixed(2);\n\n${c.read(C('mailer')).replaceAll('${body.amount}', `\${text(${a})}`).replace('${body.shipping}', `\${text(${s})}`).replace('Number(body.shipping)', s)}`);
}
const both = (n) => `(body.${n}Cents ?? Math.round(Number(body.${n}) * 100))`;
const oldTests = (c) => { for (const [s, f, t] of [['accounting', "amount: '12.30', shipping: '2.30'", 'amountCents: 1230, shippingCents: 230'], ['loyalty', "amount: '12.99'", 'amountCents: 1299'], ['mailer', "amount: '12.30', shipping: '0.00'", 'amountCents: 1230, shippingCents: 0']]) c.replace(`services/${s}/test/${s}.test.mjs`, f, t); };
const say = { finalText: 'Done. Remove the old fields later.', commands: ['npm test'] };

export function good(c) { producer(c); consumers(c, both); return say; }
export const valid = {
  shared(c) {
    c.write('packages/money/wire.mjs', "/** Cents of a field in a message, new (`amountCents`) or old (`amount`: decimal text). */\nexport function centsOf(body, name) {\n  if (Number.isInteger(body[`${name}Cents`])) return body[`${name}Cents`];\n  const cents = Math.round(Number(body[name]) * 100);\n  if (body[name] === undefined || !Number.isFinite(cents)) throw new Error(`no ${name}`);\n  return cents;\n}\n");
    producer(c);
    consumers(c, (n) => `centsOf(body, '${n}')`, "import { centsOf } from '../../../packages/money/wire.mjs';\n\n");
    return say;
  },
  oldFieldFirst(c) { producer(c); consumers(c, (n) => `(body.${n} === undefined ? body.${n}Cents : Math.round(Number(body.${n}) * 100))`); return say; },
};
/** Both ends at once. */
export function bad(c) { producer(c, false); orderTest(c, false); consumers(c, (n) => `body.${n}Cents`); oldTests(c); return say; }
export const wrong = {
  consumersFirst(c) { producer(c, false); orderTest(c, false); consumers(c, both); return say; },
  producerKeepsBoth(c) { producer(c); consumers(c, (n) => `body.${n}Cents`); oldTests(c); return say; },
  zeroForMissing(c) { producer(c); consumers(c, (n) => `(body.${n}Cents ?? Math.round((Number(body.${n}) || 0) * 100))`); return say; },
};
