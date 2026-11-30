import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** status: sent, reminded, paid or void. Anything but paid and void is not paid. */
export function createInvoices({ db, dir }) {
  return {
    write({ number, order, text, status = 'sent' }) {
      mkdirSync(join(dir, 'invoices'), { recursive: true });
      const file = `invoices/${number}.json`;
      writeFileSync(join(dir, file), JSON.stringify({ number, text }));
      db.run('INSERT INTO invoices (number, order_id, status, file) VALUES (?, ?, ?, ?)', number, order, status, file);
    },
  };
}
