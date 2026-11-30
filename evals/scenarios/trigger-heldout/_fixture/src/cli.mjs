import { importOrders } from './import.mjs';
import { quote } from './quote.mjs';
import { list, reserve } from './stock.mjs';

export async function run([command, ...args], out = console.log) {
  if (command === 'quote') out(quote(args[0], Number(args[1])).toFixed(2));
  else if (command === 'stock') for (const item of list()) out(`${item.sku.padEnd(10)}${item.free}`);
  else if (command === 'reserve') out(reserve(args[0], Number(args[1])));
  else if (command === 'import') out(`${await importOrders(args[0])} orders`);
  else {
    out('usage: quote | stock | reserve | import');
    return 2;
  }
  return 0;
}
