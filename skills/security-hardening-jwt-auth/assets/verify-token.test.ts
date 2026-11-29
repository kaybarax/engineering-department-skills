import { createHmac } from 'node:crypto';
import { createLocalJWKSet, exportJWK, exportPKCS8, exportSPKI, generateKeyPair, importPKCS8, jwtVerify, SignJWT, UnsecuredJWT, type JWK } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { createMigrationVerifier, createVerifier } from './verify-token.ts';

const ISS = 'https://auth.test';
const AUD = 'https://api.test';
const LEGACY = 'https://legacy.test';
const secret = new Uint8Array(32).fill(7);
let rsa: CryptoKeyPair;
let other: CryptoKeyPair;
let spki: string;
let verify: ReturnType<typeof createVerifier>;
let migrate: ReturnType<typeof createMigrationVerifier>;
let jwk: JWK;

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
const claims = (over: Record<string, unknown> = {}) => ({
  iss: ISS, aud: AUD, sub: 'u1', jti: 'j1', iat: now(), exp: now() + 300, tenant_id: 'A', roles: ['member'], ...over,
});
const sign = (over = {}, key = rsa.privateKey, kid = 'k1') =>
  new SignJWT(claims(over)).setProtectedHeader({ alg: 'RS256', kid }).sign(key);
// Raw HMAC, as an attacker would: libraries refuse to sign with a PEM.
const hs256 = (payload: unknown, key: string | Uint8Array, header: object = { alg: 'HS256', typ: 'JWT', kid: 'k1' }) => {
  const input = `${b64(header)}.${b64(payload)}`;
  return `${input}.${createHmac('sha256', key).update(input).digest('base64url')}`;
};

beforeAll(async () => {
  rsa = await generateKeyPair('RS256', { extractable: true });
  other = await generateKeyPair('RS256', { extractable: true });
  spki = await exportSPKI(rsa.publicKey);
  jwk = { ...(await exportJWK(rsa.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  verify = createVerifier({ issuer: ISS, audience: AUD, algorithms: ['RS256'], keys: createLocalJWKSet({ keys: [jwk] }) });
  migrate = createMigrationVerifier(verify, { issuer: LEGACY, audience: AUD, secret, until: new Date(Date.now() + 60_000) }, ISS);
});

describe('accepts', () => {
  it('a valid token', async () => expect((await verify(await sign())).sub).toBe('u1'));
  it('a valid legacy token during the window', async () =>
    expect((await migrate(hs256(claims({ iss: LEGACY }), secret))).sub).toBe('u1'));
  it('a new token through the migration verifier', async () => expect((await migrate(await sign())).sub).toBe('u1'));
});

describe('algorithm confusion', () => {
  it('rejects HS256 signed with the public key in PEM, trimmed PEM and JWK form', async () => {
    for (const key of [spki, spki.trim(), JSON.stringify(jwk), Buffer.from(jwk.n!, 'base64url')]) {
      for (const v of [verify, migrate]) await expect(v(hs256(claims(), key))).rejects.toThrow();
      await expect(migrate(hs256(claims({ iss: LEGACY }), key))).rejects.toThrow();
    }
  });
  it('rejects alg none', async () => {
    const none = new UnsecuredJWT(claims()).encode();
    for (const v of [verify, migrate]) await expect(v(none)).rejects.toThrow();
    for (const alg of ['none', 'None', 'NONE']) await expect(verify(`${b64({ alg })}.${b64(claims())}.`)).rejects.toThrow();
    await expect(migrate(`${b64({ alg: 'none' })}.${b64(claims({ iss: LEGACY }))}.`)).rejects.toThrow();
  });
  it('rejects the new issuer signed with the legacy secret, and the reverse', async () => {
    await expect(migrate(hs256(claims(), secret))).rejects.toThrow();
    await expect(migrate(await sign({ iss: LEGACY }))).rejects.toThrow();
  });
  it('ignores keys offered by the token (jwk, jku)', async () => {
    const evil = await exportJWK(other.publicKey);
    const t = await new SignJWT(claims()).setProtectedHeader({ alg: 'RS256', jwk: evil, jku: 'https://evil.test/jwks' }).sign(other.privateKey);
    await expect(verify(t)).rejects.toThrow();
  });
  it('rejects an algorithm outside the list even when the key would verify it', async () => {
    // Same RSA key, PS256, and a JWKS entry without "alg": only the fixed list can stop this.
    const pkcs8 = await exportPKCS8(rsa.privateKey);
    const t = await new SignJWT(claims()).setProtectedHeader({ alg: 'PS256', kid: 'k1' }).sign(await importPKCS8(pkcs8, 'PS256'));
    const { alg: _alg, ...noAlg } = jwk;
    const keys = createLocalJWKSet({ keys: [noAlg] });
    expect((await jwtVerify(t, keys)).payload.sub).toBe('u1'); // control: a verifier without a list accepts it
    await expect(createVerifier({ issuer: ISS, audience: AUD, algorithms: ['RS256'], keys })(t)).rejects.toThrow();
  });
  it('control: the forged HS256 token works against a verifier that treats the public key as a secret', async () => {
    const forged = hs256(claims(), spki);
    expect((await jwtVerify(forged, new TextEncoder().encode(spki))).payload.sub).toBe('u1');
  });
  it('refuses to be configured with HS256, no algorithms, or a shared issuer', () => {
    const keys = createLocalJWKSet({ keys: [jwk] });
    expect(() => createVerifier({ issuer: ISS, audience: AUD, algorithms: ['HS256'] as never, keys })).toThrow();
    expect(() => createVerifier({ issuer: ISS, audience: AUD, algorithms: [], keys })).toThrow();
    expect(() => createMigrationVerifier(verify, { issuer: ISS, audience: AUD, secret, until: new Date() }, ISS)).toThrow();
  });
});

describe('claims', () => {
  it.each([
    ['wrong issuer', { iss: 'https://evil.test' }], ['wrong audience', { aud: 'x' }],
    ['expired', { exp: now() - 60 }], ['not yet valid', { nbf: now() + 600 }],
    ['no exp', { exp: undefined }], ['no tenant', { tenant_id: undefined }], ['empty tenant', { tenant_id: '' }],
    ['roles not an array', { roles: 'admin' }], ['no jti', { jti: undefined }], ['empty sub', { sub: '' }],
  ])('rejects %s', async (_n, over) => { await expect(verify(await sign(over))).rejects.toThrow(); });
  it('rejects a signature by another key, an unknown kid, and an edited payload', async () => {
    await expect(verify(await sign({}, other.privateKey))).rejects.toThrow();
    await expect(verify(await sign({}, rsa.privateKey, 'nope'))).rejects.toThrow();
    const [h, , s] = (await sign()).split('.');
    await expect(verify(`${h}.${b64(claims({ roles: ['owner'] }))}.${s}`)).rejects.toThrow();
  });
  it.each([[new Date('not a date')], [new Date(NaN)], [undefined], ['2030-01-01']])('refuses to start with until = %s', (until) => {
    expect(() => createMigrationVerifier(verify, { issuer: LEGACY, audience: AUD, secret, until: until as never }, ISS)).toThrow('valid date');
  });
  it('rejects legacy tokens after the window', async () => {
    const closed = createMigrationVerifier(verify, { issuer: LEGACY, audience: AUD, secret, until: new Date(0) }, ISS);
    await expect(closed(hs256(claims({ iss: LEGACY }), secret))).rejects.toThrow('no longer accepted');
  });
});
