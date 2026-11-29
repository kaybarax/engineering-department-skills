// RFC 8058 one-click unsubscribe. No cookies, no login, no redirect. GET never unsubscribes: mail scanners follow links.
import { createHmac, timingSafeEqual } from 'node:crypto';

const mac = (secret, payload) => createHmac('sha256', secret).update(`unsubscribe:v1:${payload}`).digest();
const need = (secret) => { if (!secret || Buffer.byteLength(secret) < 32) throw new Error('UNSUBSCRIBE_SECRET must be at least 32 bytes'); };

export function makeToken({ tenantId, recipientId, category }, secret) {
  need(secret);
  const p = Buffer.from(JSON.stringify([tenantId, recipientId, category])).toString('base64url'); // recipientId, not the address
  return `${p}.${mac(secret, p).toString('base64url')}`;
}
// Accepts several secrets so old mail keeps working after rotation.
export function readToken(token, secrets) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const [p, sig, extra] = token.split('.');
  if (!p || !sig || extra !== undefined) return null;
  const given = Buffer.from(sig, 'base64url');
  const ok = secrets.some((s) => { need(s); const want = mac(s, p); return given.length === want.length && timingSafeEqual(given, want); });
  if (!ok) return null;
  try {
    const [tenantId, recipientId, category] = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    return [tenantId, recipientId, category].every((x) => typeof x === 'string' && x) ? { tenantId, recipientId, category } : null;
  } catch { return null; }
}
// Both headers must be covered by the DKIM signature (h= tag) or receivers ignore them.
export const unsubscribeHeaders = (baseUrl, token) => {
  const u = new URL('/api/v1/unsubscribe', baseUrl);
  if (u.protocol !== 'https:') throw new Error('unsubscribe URL must be https');
  u.searchParams.set('t', token);
  return { 'List-Unsubscribe': `<${u}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
};

const page = (body) => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }, body: `<!doctype html><meta charset="utf-8"><title>Unsubscribe</title>${body}` });
// req: { method, url, body: string }. suppress() must be idempotent. Works for multipart and urlencoded bodies.
export async function handleUnsubscribe(req, { secrets, suppress }) {
  const token = new URL(req.url, 'http://x').searchParams.get('t');
  const who = readToken(token, secrets);
  if (!who) return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'invalid link' };
  if (req.method === 'GET') return page('<form method="post"><input type="hidden" name="List-Unsubscribe" value="One-Click"><button>Unsubscribe</button></form>');
  if (req.method !== 'POST') return { status: 405, headers: { allow: 'GET, POST' }, body: '' };
  if (!/(^|&)List-Unsubscribe=One-Click(&|$|\r?\n)/.test(req.body ?? '') && !/name="?List-Unsubscribe"?\r?\n(?:[^\r\n]+\r?\n)*\r?\nOne-Click\r?\n/.test(req.body ?? ''))
    return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'bad request' };
  await suppress(who);
  return page('<p>You are unsubscribed.</p>');
}
