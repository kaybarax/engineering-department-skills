import { createApp } from '../../../packages/http/index.mjs';
import { createAuth } from './auth.mjs';
import { createCache } from './cache.mjs';
import { createProducts } from './products.mjs';

/** `now`: milliseconds. */
export function partnersApp({ db, log, now = Date.now }) {
  const authenticate = createAuth({ db });
  const products = createProducts({ db });
  const cache = createCache({ now });
  const guarded = (handler) => async (req) => { authenticate(req); return handler(req); };
  return createApp({ log })
    .route('GET', '/health', () => ({ body: { ok: true } }))
    .route('GET', '/products', guarded(({ partner }) => ({ body: cache.get(partner, () => products.list(partner)) })))
    .route('GET', '/products/:id', guarded(({ partner, params }) => ({ body: products.get(partner, params.id) })));
}
