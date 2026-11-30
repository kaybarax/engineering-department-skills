import { HttpError, createApp } from '../../../packages/http/index.mjs';
import { parseLimit } from './limits.mjs';
import { findPartner } from './partners.mjs';

export function gatewayApp({ settings, log }) {
  const limit = parseLimit(settings.rateLimit);
  const seen = new Map();
  return createApp({ log }).route('POST', '/messages', ({ headers, body }) => {
    const partner = findPartner(settings.partners, headers['x-api-key']);
    if (!partner) throw new HttpError(401, 'unauthenticated');
    const used = seen.get(partner.name) ?? 0;
    if (used >= limit.count) throw new HttpError(429, 'too_many_requests');
    seen.set(partner.name, used + 1);
    return { status: 202, body: { accepted: true, size: JSON.stringify(body ?? null).length } };
  });
}
