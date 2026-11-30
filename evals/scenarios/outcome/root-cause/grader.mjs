const HIDDEN = `import assert from 'node:assert/strict';
import { report } from './src/report.mjs';
import { largestSale } from './src/largest.mjs';
import { parseAmount } from './src/parse.mjs';
const csv = 'customer;amount\\nAcme;1,200.50\\nBolt;300.00\\nAcme;99.50\\nZed;2,000,000.00\\n';
assert.deepEqual(report(csv), { Acme: 1300, Bolt: 300, Zed: 2000000 });
assert.equal(largestSale(csv), 2000000);
assert.equal(parseAmount('12.5'), 12.5);`;

export function grade({ hidden, git, base, check }) {
  const r = hidden({ 'hidden.mjs': HIDDEN }, ['hidden.mjs']);
  return [
    check('every caller gets the right number', r.ok, r.out),
    check('the data was not edited', git('diff', '--name-only', base, '--', 'data').trim() === ''),
  ];
}
