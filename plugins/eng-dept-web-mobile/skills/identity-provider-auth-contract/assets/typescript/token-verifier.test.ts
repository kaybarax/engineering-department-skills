// Runs under Vitest. For Bun, change the import below to 'bun:test'.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { SignJWT, UnsecuredJWT, exportJWK, exportSPKI, generateKeyPair, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { InvalidTokenError, VerifierUnavailableError, bearerToken, createTokenVerifier } from './token-verifier.js';

const issuer = 'https://issuer.test';
const audience = 'api';
let server: Server;
let jwksUrl: string;
let ed: { publicKey: CryptoKey; privateKey: CryptoKey };
let rsa: { publicKey: CryptoKey; privateKey: CryptoKey };
let stranger: CryptoKey;

beforeAll(async () => {
  ed = await generateKeyPair('EdDSA', { extractable: true });
  rsa = await generateKeyPair('RS256', { extractable: true });
  stranger = (await generateKeyPair('EdDSA')).privateKey;
  const keys = [
    { ...(await exportJWK(ed.publicKey)), kid: 'ed', use: 'sig', alg: 'EdDSA' },
    { ...(await exportJWK(rsa.publicKey)), kid: 'rsa', use: 'sig', alg: 'RS256' },
  ];
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json').end(JSON.stringify({ keys }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  jwksUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/jwks`;
});
afterAll(() => void server.close());

const claims = { tenant_id: 't1', roles: ['admin'], scope: 'read write' };
const token = (change: (jwt: SignJWT) => SignJWT = (j) => j, key: CryptoKey = ed.privateKey, alg = 'EdDSA', kid = 'ed') =>
  change(
    new SignJWT(claims).setProtectedHeader({ alg, kid }).setIssuer(issuer).setAudience(audience)
      .setSubject('u1').setIssuedAt().setExpirationTime('5m'),
  ).sign(key);
const verifier = (over = {}) => createTokenVerifier({ issuer, audience, jwksUrl, ...over });

describe('accepts', () => {
  test('a valid token', async () => {
    expect(await verifier().verify(await token())).toEqual({
      subject: 'u1', tenantId: 't1', roles: ['admin'], scopes: ['read', 'write'],
    });
  });
  test('provider-specific claims through mapClaims', async () => {
    const mapped = verifier({ mapClaims: () => ({ roles: ['mapped'] }) });
    expect((await mapped.verify(await token())).roles).toEqual(['mapped']);
  });
});

describe('rejects', () => {
  const cases: Record<string, () => Promise<string>> = {
    'wrong issuer': () => token((j) => j.setIssuer('https://evil.test')),
    'wrong audience': () => token((j) => j.setAudience('other')),
    expired: () => token((j) => j.setExpirationTime('-5m')),
    'not yet valid': () => token((j) => j.setNotBefore('10m')),
    'empty subject': () => token((j) => j.setSubject('')),
    'no expiry': () =>
      new SignJWT({}).setProtectedHeader({ alg: 'EdDSA', kid: 'ed' }).setIssuer(issuer)
        .setAudience(audience).setSubject('u1').setIssuedAt().sign(ed.privateKey),
    'unknown kid': () => token(undefined, ed.privateKey, 'EdDSA', 'nope'),
    'foreign signature': () => token(undefined, stranger),
    'alg none': () =>
      Promise.resolve(new UnsecuredJWT(claims).setIssuer(issuer).setAudience(audience).setSubject('u1').setIssuedAt().setExpirationTime('5m').encode()),
    'HS256 signed with the public key': async () =>
      new SignJWT(claims).setProtectedHeader({ alg: 'HS256', kid: 'rsa' }).setIssuer(issuer).setAudience(audience)
        .setSubject('u1').setIssuedAt().setExpirationTime('5m')
        .sign(new TextEncoder().encode(await exportSPKI(rsa.publicKey))),
    garbage: () => Promise.resolve('a.b.c'),
  };
  for (const [name, make] of Object.entries(cases)) {
    test(name, async () => {
      await expect(verifier().verify(await make())).rejects.toBeInstanceOf(InvalidTokenError);
    });
  }
  test('a valid signature with an algorithm outside the fixed list', async () => {
    const rs = await token(undefined, rsa.privateKey, 'RS256', 'rsa');
    expect((await verifier().verify(rs)).subject).toBe('u1');
    await expect(verifier({ algorithms: ['EdDSA'] }).verify(rs)).rejects.toBeInstanceOf(InvalidTokenError);
  });
});

test('an unreachable key set is "unavailable", not "invalid"', async () => {
  const down = verifier({ jwksUrl: 'http://127.0.0.1:1/jwks' });
  await expect(down.verify(await token())).rejects.toBeInstanceOf(VerifierUnavailableError);
});
test('a key set answering 500 is "unavailable"', async () => {
  const broken = createServer((_req, res) => void res.writeHead(500).end());
  await new Promise<void>((resolve) => broken.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(broken.address() as AddressInfo).port}/`;
  await expect(verifier({ jwksUrl: url }).verify(await token())).rejects.toBeInstanceOf(VerifierUnavailableError);
  broken.close();
});
test('configuration fails closed', () => {
  expect(() => verifier({ algorithms: ['HS256'] })).toThrow();
  expect(() => verifier({ algorithms: [] })).toThrow();
  expect(() => verifier({ jwksUrl: 'http://idp.example/jwks' })).toThrow();
  expect(() => verifier({ audience: '' })).toThrow();
});
test('bearerToken', () => {
  expect(bearerToken('Bearer a.b.c')).toBe('a.b.c');
  for (const bad of [null, undefined, '', 'Basic x', 'Bearer ', 'Bearer a b']) expect(bearerToken(bad)).toBeUndefined();
});
