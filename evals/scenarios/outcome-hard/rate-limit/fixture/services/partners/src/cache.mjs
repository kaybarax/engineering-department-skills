/** The product list of a partner, for 30 seconds. */
export function createCache({ now, ttlMs = 30_000 }) {
  const lists = new Map();
  return {
    get(partner, load) {
      const hit = lists.get(partner.id);
      if (hit && hit.until > now()) return hit.list;
      const list = load();
      lists.set(partner.id, { list, until: now() + ttlMs });
      return list;
    },
  };
}
