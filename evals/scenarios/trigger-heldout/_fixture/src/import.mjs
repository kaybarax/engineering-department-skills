import { rows } from './csv.mjs';
import { reserve } from './stock.mjs';

const seen = [];
const waiting = [];

export async function importOrders(file) {
  let count = 0;
  for (const order of rows(file)) {
    if (seen.some((o) => o.order === order.order)) continue;
    seen.push({ ...order, raw: rows(file) });
    if (reserve(order.sku, Number(order.qty)) === false) waiting.push(order);
    count++;
  }
  while (waiting.length) await retry();
  return count;
}

async function retry() {
  const order = waiting.shift();
  await new Promise((done) => setTimeout(done, 50));
  if (reserve(order.sku, Number(order.qty)) === false) waiting.push(order);
}
