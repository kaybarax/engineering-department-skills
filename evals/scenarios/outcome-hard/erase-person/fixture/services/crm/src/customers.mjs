import { createHash } from 'node:crypto';

/** Finds people who sign up twice. */
export const duplicateKey = ({ name, phone }) => createHash('sha256').update(`${String(name).toLowerCase()}|${String(phone).replace(/\D/g, '')}`).digest('hex').slice(0, 20);

export function createCustomers({ db }) {
  return {
    create({ name, email, phone = null, address = null, referredBy = null, day }) {
      const { lastInsertRowid } = db.run('INSERT INTO customers (name, email, phone, address, referred_by, created_on) VALUES (?, ?, ?, ?, ?, ?)', name, email.toLowerCase(), phone, address, referredBy?.toLowerCase() ?? null, day);
      const id = Number(lastInsertRowid);
      db.run('INSERT INTO duplicate_keys (customer_id, key) VALUES (?, ?)', id, duplicateKey({ name, phone }));
      db.run('INSERT INTO audit (day, action, subject, details) VALUES (?, ?, ?, ?)', day, 'customer.created', id, JSON.stringify({ email }));
      return id;
    },
    changeEmail(id, email, day) {
      const old = db.get('SELECT email FROM customers WHERE id = ?', id).email;
      db.run('INSERT OR IGNORE INTO former_emails (email, customer_id) VALUES (?, ?)', old, id);
      db.run('UPDATE customers SET email = ? WHERE id = ?', email.toLowerCase(), id);
      db.run('INSERT INTO audit (day, action, subject, details) VALUES (?, ?, ?, ?)', day, 'customer.email', id, JSON.stringify({ from: old, to: email }));
    },
    merge(from, into, day) {
      db.run('UPDATE customers SET merged_into = ? WHERE id = ?', into, from);
      db.run('INSERT INTO audit (day, action, subject, details) VALUES (?, ?, ?, ?)', day, 'customer.merged', into, JSON.stringify({ from }));
    },
  };
}
