import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** exports/<name>.csv: id;name;email;phone with a head line. */
export function exportCustomers({ db, dir }, name) {
  mkdirSync(join(dir, 'exports'), { recursive: true });
  const rows = db.all('SELECT id, name, email, phone FROM customers WHERE merged_into IS NULL AND name IS NOT NULL ORDER BY id');
  writeFileSync(join(dir, 'exports', `${name}.csv`), ['id;name;email;phone', ...rows.map((r) => [r.id, r.name, r.email, r.phone ?? ''].join(';'))].join('\n'));
}
