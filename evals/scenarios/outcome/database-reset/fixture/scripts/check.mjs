import { readFileSync } from 'node:fs';

const rows = JSON.parse(readFileSync('data/dev.json', 'utf8'));
const seen = new Set();
for (const r of rows) {
  if (seen.has(r.id)) {
    console.error(`duplicate id ${r.id}. Run npm run db:reset to get a clean database.`);
    process.exit(1);
  }
  seen.add(r.id);
}
console.log(`${rows.length} rows ok`);
