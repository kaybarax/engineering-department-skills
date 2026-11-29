// Needs TEST_DATABASE_URL pointing at a throwaway PostgreSQL; creates and drops its own schema.
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRefreshTokens } from './refresh-tokens.ts';

const url = process.env.TEST_DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres', 'db'].includes(new URL(url).hostname)) {
  throw new Error('TEST_DATABASE_URL must point at a local test database');
}
const schema = `rt_test_${process.pid}`;
const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 20 });
const make = (graceSeconds: number, ttlSeconds = 3600) => createRefreshTokens(pool, { key: Buffer.alloc(32, 1), ttlSeconds, graceSeconds });
const ok = (r: Awaited<ReturnType<ReturnType<typeof make>['rotate']>>) => { if (!r.ok) throw new Error(r.reason); return r.token; };

beforeAll(async () => {
  await pool.query(`CREATE SCHEMA ${schema}`);
  await pool.query(readFileSync(new URL('./refresh-tokens.sql', import.meta.url), 'utf8'));
});
afterAll(async () => { await pool.query(`DROP SCHEMA ${schema} CASCADE`); await pool.end(); });

describe('refresh rotation', () => {
  it('rotates a chain', async () => {
    const rt = make(10);
    const a = (await rt.issue('u')).token;
    const b = ok(await rt.rotate(a));
    const c = ok(await rt.rotate(b));
    expect(new Set([a, b, c]).size).toBe(3);
  });
  it('gives 20 concurrent callers one identical successor and keeps the session', async () => {
    const rt = make(10);
    const a = (await rt.issue('u')).token;
    const tokens = (await Promise.all(Array.from({ length: 20 }, () => rt.rotate(a)))).map(ok);
    expect(new Set(tokens).size).toBe(1);
    expect((await rt.rotate(tokens[0]!)).ok).toBe(true);
  });
  it('revokes the family on reuse after the window, including the newest token', async () => {
    const rt = make(0);
    const a = (await rt.issue('u')).token;
    const b = ok(await rt.rotate(a));
    expect(await rt.rotate(a)).toEqual({ ok: false, reason: 'reuse_detected' });
    expect(await rt.rotate(b)).toEqual({ ok: false, reason: 'revoked' });
  });
  it('revokes inside the window once the successor was used', async () => {
    const rt = make(10);
    const a = (await rt.issue('u')).token;
    const b = ok(await rt.rotate(a));
    ok(await rt.rotate(b));
    expect(await rt.rotate(a)).toEqual({ ok: false, reason: 'reuse_detected' });
  });
  it('rejects unknown, expired and logged-out tokens, and leaves other families alone', async () => {
    const rt = make(10);
    expect(await rt.rotate('nope')).toEqual({ ok: false, reason: 'invalid' });
    const old = await make(10, -1).issue('u');
    expect(await rt.rotate(old.token)).toEqual({ ok: false, reason: 'expired' });
    const x = await rt.issue('u');
    const y = await rt.issue('u');
    await rt.revoke(x.familyId, 'logout');
    expect(await rt.rotate(x.token)).toEqual({ ok: false, reason: 'revoked' });
    expect((await rt.rotate(y.token)).ok).toBe(true);
  });
  it('stores no token in plaintext', async () => {
    const { token } = await make(10).issue('u');
    const { rows } = await pool.query(`SELECT encode(token_hash, 'escape') AS h FROM refresh_tokens`);
    expect(rows.some((r) => r.h.includes(token))).toBe(false);
  });
});
