import 'server-only';

import { Redis } from 'ioredis';

import { authModuleFromEnv } from '@/lib/auth/wire';

// Only when the login module of identity-provider-auth-contract runs in this app: copy to src/lib/server/auth-ready.ts.
let auth: ReturnType<typeof authModuleFromEnv> | undefined;

/** Rejects on missing or invalid auth configuration, an unreachable session store or an unreachable provider. */
export async function authReady(): Promise<void> {
  auth ??= authModuleFromEnv(process.env, process.env.REDIS_URL ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2 }) : undefined);
  await auth.ready();
}
