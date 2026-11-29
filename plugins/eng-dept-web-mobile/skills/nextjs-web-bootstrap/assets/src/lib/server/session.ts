import 'server-only';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
// Copied from identity-provider-auth-contract: assets/typescript/token-verifier.ts
import { InvalidTokenError, verifierFromEnv, type Principal, type TokenVerifier } from '../auth/token-verifier';
import { authCookieName } from '../auth/auth-contract';

let verifier: TokenVerifier | undefined;

/** Verified once per request. An unavailable key set throws, so it never lets anyone in. */
export const getSession = cache(async (): Promise<Principal | null> => {
  const token = (await cookies()).get(authCookieName(process.env))?.value;
  if (!token) return null;
  await connection(); // verification reads the clock, which must not happen during prerendering
  verifier ??= verifierFromEnv(process.env);
  try {
    return await verifier.verify(token);
  } catch (error) {
    if (error instanceof InvalidTokenError) return null;
    throw error;
  }
});

/** Call this in every protected page, Server Action, Route Handler and data function. */
export async function requireSession(): Promise<Principal> {
  const session = await getSession();
  if (!session) redirect('/login');
  return session;
}

export async function requireRole(role: string): Promise<Principal> {
  const session = await requireSession();
  if (!session.roles.includes(role)) redirect('/forbidden');
  return session;
}
