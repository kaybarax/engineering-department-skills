import { parseSales } from './parse.mjs';

export function report(csv) {
  const totals = {};
  for (const { customer, amount } of parseSales(csv)) totals[customer] = (totals[customer] ?? 0) + amount;
  return totals;
}
