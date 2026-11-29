// Rotating refresh tokens with reuse detection and a short grace window (PostgreSQL).
// Two tabs, or a retry after a lost response, present the same token twice within seconds. Inside
// the grace window both get the SAME successor, derived from a server key and a stored nonce, so
// the chain never forks. After the window, or once the successor was used, it is theft: the family is revoked.
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';

export interface Queryable {
  query<R = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}
export interface Pool { connect(): Promise<Queryable & { release(): void }> }
export type RotateResult =
  | { ok: true; token: string; userId: string; familyId: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'revoked' | 'reuse_detected' };

const hash = (t: string) => createHash('sha256').update(t).digest();

export function createRefreshTokens(pool: Pool, o: { key: Buffer; ttlSeconds: number; graceSeconds: number }) {
  if (o.key.byteLength < 32) throw new Error('successor key must be at least 32 bytes');
  if (o.graceSeconds < 0 || o.graceSeconds > 60) throw new Error('graceSeconds must be 0..60');

  async function tx<T>(fn: (c: Queryable) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const result = await fn(c);
      await c.query('COMMIT'); // a revocation must be committed, so results are returned, never thrown
      return result;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
  const insert = (c: Queryable, token: string, familyId: string) =>
    c.query('INSERT INTO refresh_tokens (token_hash, family_id, nonce) VALUES ($1, $2, $3)', [hash(token), familyId, randomBytes(32)]);

  return {
    issue: (userId: string) => tx(async (c) => {
      const token = randomBytes(32).toString('base64url');
      const familyId = randomUUID();
      await c.query(`INSERT INTO refresh_families (id, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))`,
        [familyId, userId, o.ttlSeconds]);
      await insert(c, token, familyId);
      return { token, familyId };
    }),

    rotate: (token: string): Promise<RotateResult> => tx(async (c) => {
      // Lock the family first: every rotation in a family is serialised.
      const { rows: [f] } = await c.query<{ id: string; user_id: string; revoked: boolean; expired: boolean }>(
        `SELECT f.id, f.user_id, f.revoked_at IS NOT NULL AS revoked, f.expires_at <= now() AS expired
         FROM refresh_families f WHERE f.id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1) FOR UPDATE`, [hash(token)]);
      if (!f) return { ok: false, reason: 'invalid' };
      if (f.revoked) return { ok: false, reason: 'revoked' };
      if (f.expired) return { ok: false, reason: 'expired' };
      const { rows: [t] } = await c.query<{ nonce: Buffer; used: boolean; in_grace: boolean }>(
        `SELECT nonce, used_at IS NOT NULL AS used,
                coalesce(used_at > clock_timestamp() - make_interval(secs => $2), false) AS in_grace
         FROM refresh_tokens WHERE token_hash = $1`, [hash(token), o.graceSeconds]);
      const next = createHmac('sha256', o.key).update(t!.nonce).update(token).digest('base64url');
      const success = { ok: true as const, token: next, userId: f.user_id, familyId: f.id };
      if (!t!.used) {
        await c.query('UPDATE refresh_tokens SET used_at = clock_timestamp() WHERE token_hash = $1', [hash(token)]);
        await insert(c, next, f.id);
        return success;
      }
      const { rows: [s] } = await c.query<{ used: boolean }>(
        'SELECT used_at IS NOT NULL AS used FROM refresh_tokens WHERE token_hash = $1', [hash(next)]);
      if (t!.in_grace && s && !s.used) return success;
      await c.query(`UPDATE refresh_families SET revoked_at = now(), revoke_reason = 'reuse' WHERE id = $1`, [f.id]);
      return { ok: false, reason: 'reuse_detected' }; // caller writes a security event
    }),

    revoke: (familyId: string, reason: string) => tx(async (c) => {
      await c.query('UPDATE refresh_families SET revoked_at = now(), revoke_reason = $2 WHERE id = $1 AND revoked_at IS NULL', [familyId, reason]);
    }),
  };
}
