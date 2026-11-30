import { rows } from './csv.mjs';

const file = new URL('../data/zones.csv', import.meta.url);
let cache;

export function zones() {
  if (!cache) {
    cache = new Map();
    for (const row of rows(file)) {
      const known = cache.get(row.country);
      cache.set(row.country, { base: Number(row.base) + (known?.base ?? 0), perKg: Number(row.perKg) + (known?.perKg ?? 0) });
    }
  }
  return cache;
}
