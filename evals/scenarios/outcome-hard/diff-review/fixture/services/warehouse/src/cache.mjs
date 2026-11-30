/** Lists that change rarely. Every caller gets the same list until it is loaded again. */
export function createCache(load, ttlMs = 60_000, now = Date.now) {
  let list, until = 0;
  return () => {
    if (now() >= until) { list = load(); until = now() + ttlMs; }
    return list;
  };
}
