import { cors } from '@elysiajs/cors';
import { openapi } from '@elysiajs/openapi';
import { Elysia, t } from 'elysia';
import { toMe } from './auth/auth-contract.js';
import type { TokenVerifier } from './auth/token-verifier.js';
import type { AppEnv } from './env.js';
import { auth } from './plugins/auth.js';
import { health, type Check } from './plugins/health.js';
import { requestContext } from './plugins/request-context.js';

export interface Dependencies {
  env: AppEnv;
  verifier: TokenVerifier;
  checks: Record<string, Check>;
  log?: (entry: Record<string, unknown>) => void;
}

export function createApp({ env, verifier, checks, log = (e) => console.log(JSON.stringify(e)) }: Dependencies) {
  const origins = env.CORS_ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  const app = new Elysia({ normalize: false }) // reject unknown fields instead of dropping them
    .use(requestContext(log))
    .use(cors({ origin: origins, credentials: true }))
    .onAfterHandle({ as: 'global' }, ({ set }) => {
      set.headers['x-content-type-options'] = 'nosniff';
      set.headers['referrer-policy'] = 'no-referrer';
    })
    .use(health(checks));
  if (env.OPENAPI_ENABLED) app.use(openapi({ path: '/api/docs', specPath: '/api/docs/json' }));

  return app.group('/api/v1', (v1) =>
    v1
      .use(auth(verifier))
      .get('/me', ({ principal }) => toMe(principal))
      // Example slice: replace with src/modules/<domain>.
      .post('/echo', ({ body, principal }) => ({ ...body, by: principal.subject }), {
        body: t.Object({ name: t.String({ minLength: 1, maxLength: 100 }), count: t.Number({ multipleOf: 1, minimum: 0 }) }),
      }),
  );
}
