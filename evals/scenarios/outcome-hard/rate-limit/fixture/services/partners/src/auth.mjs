import { createHash } from 'node:crypto';
import { HttpError } from '../../../packages/http/index.mjs';

export const hashKey = (key) => createHash('sha256').update(String(key)).digest('hex');

export const createAuth = ({ db }) => (req) => {
  const partner = db.get('SELECT id, name, per_minute FROM partners WHERE key_hash = ?', hashKey(req.headers['x-api-key'] ?? ''));
  if (!partner) throw new HttpError(401, 'unauthenticated');
  req.partner = partner;
};
