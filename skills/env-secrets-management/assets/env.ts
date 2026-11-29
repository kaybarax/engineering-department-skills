// Config boundary: the only module that reads process.env. Import it first.
// `node <compiled path> --print-keys` lists declared keys for check-env-example.sh.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const shape = {
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']),
  PORT: z.coerce.number().int().min(1).max(65535),
  DATABASE_URL: z.url(),
  CORS_ALLOWED_ORIGINS: z.string().transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  AUTH_ISSUER: z.url(),
  AUTH_AUDIENCE: z.string().min(1),
  AUTH_JWKS_URL: z.url(),
};
// Every other key is shown by toSafeConfig; list anything that carries a credential.
const secretKeys = new Set<string>(['DATABASE_URL']);

const schema = z.object(shape).superRefine((c, ctx) => {
  if (c.APP_ENV === 'production' && !c.AUTH_JWKS_URL.startsWith('https://')) {
    ctx.addIssue({ code: 'custom', path: ['AUTH_JWKS_URL'], message: 'must use https in production' });
  }
});

export type Env = Readonly<z.infer<typeof schema>>;

export class ConfigError extends Error {}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const raw: Record<string, string | undefined> = {};
  const problems: string[] = [];
  for (const key of Object.keys(shape)) {
    const file = source[`${key}_FILE`];
    // A blank value means "not set", as in .env.example.
    const direct = source[key] === '' ? undefined : source[key];
    if (direct !== undefined && file) problems.push(`${key}: set either ${key} or ${key}_FILE, not both`);
    else if (file) {
      try {
        raw[key] = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
      } catch {
        problems.push(`${key}_FILE: cannot read file`);
      }
    } else raw[key] = direct;
  }
  const result = schema.safeParse(raw);
  // Names and rules only. Never print received values.
  if (!result.success) {
    for (const i of result.error.issues) {
      if (!problems.some((p) => p.startsWith(String(i.path[0])))) problems.push(`${i.path.join('.')}: ${i.message}`);
    }
  }
  if (problems.length || !result.success) throw new ConfigError(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  return Object.freeze(result.data);
}

export function toSafeConfig(env: Env): Record<string, unknown> {
  return Object.fromEntries(Object.entries(env).map(([k, v]) => [k, secretKeys.has(k) ? '[redacted]' : v]));
}

/** Run directly, also through a symlink. In a bundle the source path may not exist: then it is an import, never an error. */
function isMain(): boolean {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  if (process.argv.includes('--print-keys')) console.log(Object.keys(shape).join('\n'));
  else {
    try {
      console.log(JSON.stringify(toSafeConfig(loadEnv())));
    } catch (e) {
      console.error(e instanceof ConfigError ? e.message : 'configuration failed to load');
      process.exit(1);
    }
  }
}
