// Access-token verifier. One algorithm list, fixed here: the token's header never chooses it.
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';

export const ALGORITHMS = ['EdDSA', 'ES256', 'RS256'] as const;

export interface VerifierConfig {
  issuer: string;
  audience: string;
  /** Only the algorithms your issuer really signs with. */
  algorithms: readonly (typeof ALGORITHMS)[number][];
  keys: JWTVerifyGetKey;
}
export interface AccessClaims extends JWTPayload {
  sub: string;
  jti: string;
  tenant_id: string;
  roles: string[];
}

export const remoteKeys = (jwksUrl: string): JWTVerifyGetKey =>
  createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 3000, cooldownDuration: 30_000, cacheMaxAge: 300_000 });

export function createVerifier(c: VerifierConfig) {
  if (!c.issuer || !c.audience) throw new Error('issuer and audience are required');
  // Also guards untyped callers: a shared secret or HS* here would allow algorithm confusion.
  if (c.algorithms.length === 0 || c.algorithms.some((a) => !ALGORITHMS.includes(a))) {
    throw new Error('algorithms must be a non-empty list of asymmetric algorithms');
  }
  if (typeof c.keys !== 'function') throw new Error('keys must be a JWKS key resolver');
  const algorithms = [...c.algorithms];
  return async (token: string): Promise<AccessClaims> => {
    const { payload } = await jwtVerify(token, c.keys, {
      issuer: c.issuer,
      audience: c.audience,
      algorithms,
      clockTolerance: 5,
      requiredClaims: ['exp', 'iat', 'sub', 'jti', 'tenant_id', 'roles'],
    });
    if (
      typeof payload.sub !== 'string' || payload.sub === '' || typeof payload.jti !== 'string' ||
      typeof payload.tenant_id !== 'string' || payload.tenant_id === '' ||
      !Array.isArray(payload.roles) || !payload.roles.every((r) => typeof r === 'string')
    ) throw new Error('invalid claims');
    return payload as AccessClaims;
  };
}

/**
 * Migration from a legacy HS256 issuer only. The two schemes use different keys AND different
 * issuers; the unverified issuer picks which complete verifier runs, never an algorithm for a key.
 * Delete after `until`.
 */
export function createMigrationVerifier(
  modern: (t: string) => Promise<AccessClaims>,
  legacy: { issuer: string; audience: string; secret: Uint8Array; until: Date },
  modernIssuer: string,
) {
  if (legacy.issuer === modernIssuer) throw new Error('legacy and new issuer must differ');
  // NaN compares false with everything, so an invalid date would never end the window.
  if (!(legacy.until instanceof Date) || !Number.isFinite(legacy.until.getTime())) throw new Error('until must be a valid date');
  if (legacy.secret.byteLength < 32) throw new Error('legacy secret must be at least 32 bytes');
  const until = legacy.until.getTime(); // copied: a Date can be changed later
  return async (token: string): Promise<JWTPayload> => {
    let iss: unknown;
    try {
      iss = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')).iss;
    } catch {
      throw new Error('malformed token');
    }
    if (iss !== legacy.issuer) return modern(token);
    if (Date.now() >= until) throw new Error('legacy tokens are no longer accepted');
    const { payload } = await jwtVerify(token, legacy.secret, {
      issuer: legacy.issuer, audience: legacy.audience, algorithms: ['HS256'], requiredClaims: ['exp', 'sub'],
    });
    return payload;
  };
}
