// Webhook authenticity, per provider. Returns true only for an authentic request. rawBody is the untouched Buffer.
import { createHmac, timingSafeEqual } from 'node:crypto';

const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);

// Resend and other Svix / Standard Webhooks senders.
export function verifySvix({ rawBody, headers, secret, toleranceSeconds = 300, now = Date.now() }) {
  const id = headers['svix-id'] ?? headers['webhook-id'];
  const ts = headers['svix-timestamp'] ?? headers['webhook-timestamp'];
  const sigs = headers['svix-signature'] ?? headers['webhook-signature'];
  if (!Buffer.isBuffer(rawBody) || !id || !/^\d{1,12}$/.test(ts ?? '') || !sigs || !/^whsec_[A-Za-z0-9+/=]{24,}$/.test(secret ?? '')) return false;
  if (Math.abs(now / 1000 - Number(ts)) > toleranceSeconds) return false;
  const want = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${ts}.`).update(rawBody).digest();
  return sigs.split(' ').some((s) => s.startsWith('v1,') && same(Buffer.from(s.slice(3), 'base64'), want));
}

// Postmark does not sign webhooks. Use HTTP Basic credentials over HTTPS (and its published IP ranges at the edge).
export function verifyBasic({ headers, user, password }) {
  if (!user || !password || password.length < 24) return false;
  const want = createHmac('sha256', 'cmp').update(`Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`).digest();
  return same(createHmac('sha256', 'cmp').update(headers.authorization ?? '').digest(), want);
}

// Amazon SES publishes through SNS. Verify the SNS signature, the certificate host and the topic. `validate` is the
// `sns-validator` package's promisified validate(); confirm a subscription only for an expected topic.
export async function verifySns({ message, expectedTopicArn, validate }) {
  if (!message || message.TopicArn !== expectedTopicArn || message.SignatureVersion !== '2') return false;
  let u;
  try { u = new URL(message.SigningCertURL); } catch { return false; }
  if (u.protocol !== 'https:' || !/^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(u.hostname)) return false;
  try { await validate(message); return true; } catch { return false; }
}
