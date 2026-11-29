// Access-token verifier. The app depends only on TokenVerifier; the identity provider stays outside.
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';

export interface Principal {
  subject: string;
  tenantId?: string;
  roles: string[];
  scopes: string[];
}

export interface TokenVerifier {
  verify(token: string): Promise<Principal>;
}

/** The token is bad: answer 401. */
export class InvalidTokenError extends Error {}
/** The key set could not be fetched: answer 503, never let the request through. */
export class VerifierUnavailableError extends Error {}

export interface VerifierConfig {
  issuer: string;
  audience: string;
  jwksUrl: string;
  algorithms?: Algorithm[];
  /** Where this provider puts tenant and roles. Default: `tenant_id` and `roles`. */
  mapClaims?: (claims: JWTPayload) => { tenantId?: string; roles: string[] };
}

const ALLOWED = ['EdDSA', 'ES256', 'RS256'] as const;
export type Algorithm = (typeof ALLOWED)[number];

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const defaultClaims = (claims: JWTPayload) => ({
  tenantId: typeof claims['tenant_id'] === 'string' ? claims['tenant_id'] : undefined,
  roles: strings(claims['roles']),
});

export function createTokenVerifier(config: VerifierConfig): TokenVerifier {
  if (!config.issuer || !config.audience) throw new Error('AUTH_ISSUER and AUTH_AUDIENCE are required');
  const algorithms: string[] = [...(config.algorithms ?? ALLOWED)];
  if (algorithms.length === 0 || algorithms.some((a) => !(ALLOWED as readonly string[]).includes(a))) {
    throw new Error(`algorithms must be a non-empty subset of ${ALLOWED.join(', ')}`);
  }
  const url = new URL(config.jwksUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('AUTH_JWKS_URL must use https');

  const keys = createRemoteJWKSet(url, { timeoutDuration: 3000, cooldownDuration: 30_000 });
  const mapClaims = config.mapClaims ?? defaultClaims;

  return {
    async verify(token) {
      let claims: JWTPayload;
      try {
        ({ payload: claims } = await jwtVerify(token, keys, {
          algorithms,
          issuer: config.issuer,
          audience: config.audience,
          requiredClaims: ['sub', 'exp', 'iat'],
          clockTolerance: 30,
        }));
      } catch (cause) {
        // JWKSTimeout and a failed fetch mean "cannot tell", every other jose error means "bad token".
        const unavailable =
          cause instanceof errors.JWKSTimeout ||
          cause instanceof errors.JWKSInvalid ||
          !(cause instanceof errors.JOSEError) ||
          cause.code === 'ERR_JOSE_GENERIC';
        throw unavailable
          ? new VerifierUnavailableError('key set unavailable', { cause })
          : new InvalidTokenError('invalid token', { cause });
      }
      if (!claims.sub) throw new InvalidTokenError('empty subject');
      const scope = claims['scope'];
      return {
        subject: claims.sub,
        ...mapClaims(claims),
        scopes: typeof scope === 'string' ? scope.split(' ').filter(Boolean) : [],
      };
    },
  };
}

/** Reads the contract variables and fails at startup when one is missing. */
export function verifierFromEnv(env: Record<string, string | undefined>): TokenVerifier {
  const read = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  return createTokenVerifier({
    issuer: read('AUTH_ISSUER'),
    audience: read('AUTH_AUDIENCE'),
    jwksUrl: read('AUTH_JWKS_URL'),
  });
}

/** Returns the token of an `Authorization: Bearer` header, or undefined. */
export function bearerToken(header: string | null | undefined): string | undefined {
  return /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(header ?? '')?.[1];
}
