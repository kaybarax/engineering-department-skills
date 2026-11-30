import { slug } from '../../../packages/text/index.mjs';

export function createCatalog() {
  const products = new Map();
  return {
    add({ name, cents }) {
      const id = slug(name);
      if (products.has(id)) throw new Error(`duplicate product: ${id}`);
      const p = { id, name, cents, active: true };
      products.set(id, p);
      return p;
    },
    get: (id) => products.get(id),
    active: () => [...products.values()].filter((p) => p.active),
    retire(id) { products.get(id).active = false; },
  };
}
