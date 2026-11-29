// The only module that reads the environment. `node src/config/env.ts --print-keys` lists the keys for
// check-env-example.sh (env-secrets-management). Keep it free of relative imports so Node can run it directly.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const shape = {
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']),
  PORT: z.coerce.number().int().min(0).max(65535).default(3001),
  HOST: z.string().default('127.0.0.1'),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .refine((list) => !list.includes('*'), 'list origins, not *'),
  AUTH_ISSUER: z.url(),
  AUTH_AUDIENCE: z.string().min(1),
  AUTH_JWKS_URL: z.url(),
  OPENAPI_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
};
const Env = z.object(shape);
export type Env = z.infer<typeof Env>;

/** Injection token for the parsed environment. */
export const ENV = Symbol('ENV');

/** Throws at startup and names the variables; values are never printed. */
export function loadEnv(source: Record<string, string | undefined>): Env {
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const result = Env.safeParse(present);
  if (result.success) return result.data;
  const bad = result.error.issues.map((i) => `${i.path.join('.')} (${i.code})`);
  throw new Error(`Invalid environment: ${bad.join(', ')}`);
}

/** Run directly, also through a symlink. In a bundle the source path may not exist: then it is an import, never an error. */
function isMain(): boolean {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (process.argv.includes('--print-keys') && isMain()) {
  console.log(Object.keys(shape).join('\n'));
}
