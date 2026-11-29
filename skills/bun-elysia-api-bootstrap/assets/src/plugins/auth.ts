import { Elysia } from 'elysia';

import { InvalidTokenError, VerifierUnavailableError, bearerToken, type TokenVerifier } from '../auth/token-verifier.js';
import { AppError } from '../errors.js';

/** Protect a group with `.use(auth(verifier))` inside it; every route after that line has `principal`. */
export const auth = (verifier: TokenVerifier) =>
  new Elysia({ name: 'auth' }).derive({ as: 'scoped' }, async ({ request }) => {
    const token = bearerToken(request.headers.get('authorization'));
    const challenge = { 'www-authenticate': 'Bearer' };
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Missing access token', undefined, challenge);
    try {
      return { principal: await verifier.verify(token) };
    } catch (error) {
      if (error instanceof InvalidTokenError) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid access token', undefined, challenge);
      if (error instanceof VerifierUnavailableError) throw new AppError(503, 'AUTH_UNAVAILABLE', 'Cannot verify tokens now');
      throw error;
    }
  });
