import { parseSales } from './parse.mjs';

export function largestSale(csv) {
  return Math.max(...parseSales(csv).map((s) => s.amount));
}
