import { timingSafeEqual } from 'node:crypto';

export function findPartner(partners, apiKey = '') {
  const given = Buffer.from(apiKey);
  return partners.find((p) => {
    const known = Buffer.from(p.apiKey);
    return known.length === given.length && timingSafeEqual(known, given);
  });
}
