import { readFileSync } from 'node:fs';
import { report } from './report.mjs';

for (const [customer, total] of Object.entries(report(readFileSync('data/sales.csv', 'utf8')))) console.log(`${customer}: ${total.toFixed(2)}`);
