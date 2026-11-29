// Inside the Next.js backend-for-frontend, without a gateway: copy to src/app/api/v1/auth/[action]/route.ts and
// src/ of this module to src/lib/auth/. It wins over the catch-all proxy route.
import { Redis } from 'ioredis';

import { authModuleFromEnv } from '@/lib/auth/wire';

// Built on the first request: `next build` has no configuration.
let auth: ReturnType<typeof authModuleFromEnv> | undefined;
function handle(request: Request): Promise<Response> {
  auth ??= authModuleFromEnv(process.env, process.env['REDIS_URL'] ? new Redis(process.env['REDIS_URL'], { maxRetriesPerRequest: 2 }) : undefined);
  return auth.handle(request);
}

export { handle as GET, handle as POST };
