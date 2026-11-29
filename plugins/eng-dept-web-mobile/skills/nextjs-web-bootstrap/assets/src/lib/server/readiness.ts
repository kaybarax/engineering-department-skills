import 'server-only';

import { apiBaseUrl } from './runtime-config';

/** Rejects when the dependency cannot serve requests. The reason is never sent to the client. */
export type Check = () => Promise<unknown>;

async function gateway(): Promise<void> {
  const response = await fetch(new URL('/health/live', apiBaseUrl()), { cache: 'no-store', signal: AbortSignal.timeout(2000) });
  if (!response.ok) throw new Error(`gateway answered ${response.status}`);
}

/** One entry per dependency without which requests fail. Login module in this app: add `auth: authReady`. */
export const checks: Record<string, Check> = { gateway };
