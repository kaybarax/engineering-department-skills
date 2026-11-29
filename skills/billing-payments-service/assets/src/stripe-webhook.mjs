// Verify, store, acknowledge. No business logic here: the worker re-fetches current state from Stripe.
// rawBody must be the untouched request bytes (Buffer): mount this route before any JSON parser.
import { liveModeMatches } from './live-key-guard.mjs';

export async function receiveStripeWebhook({ rawBody, signature, stripe, secret, appEnv, insertEvent }) {
  if (!Buffer.isBuffer(rawBody)) throw new TypeError('rawBody must be a Buffer');
  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature ?? '', secret); // also enforces the timestamp tolerance
  } catch {
    return { status: 400, body: 'invalid signature' };
  }
  if (!liveModeMatches(event.livemode, appEnv)) return { status: 400, body: 'mode mismatch' };
  const objectId = event.data?.object?.id;
  if (typeof objectId !== 'string') return { status: 200, body: 'ignored' };
  const o = event.data.object;
  // Lock key for the worker. Objects that name no customer (a dispute names a charge) stay null and are resolved there.
  const customer = o.object === 'customer' ? o.id : o.customer;
  const customerRef = typeof customer === 'string' ? customer : customer?.id ?? null;
  // insertEvent = statement 1 in sql/queries.sql; returns the number of inserted rows. A thrown error becomes 5xx, so Stripe retries.
  const inserted = await insertEvent({ provider: 'stripe', id: event.id, livemode: event.livemode, type: event.type, objectId, customerRef, payload: event });
  return { status: 200, body: inserted === 1 ? 'accepted' : 'duplicate' };
}
