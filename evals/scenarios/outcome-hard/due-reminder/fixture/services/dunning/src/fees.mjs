const day = (ms) => new Date(ms).toISOString().slice(0, 10);

/** A fee of 5 EUR, 14 days after an invoice was due. */
export function addFees({ db, now, log }) {
  const limit = day(now() - 14 * 86400e3);
  for (const i of db.all("SELECT number FROM invoices WHERE status = 'open' AND due_on <= ?", limit)) {
    const r = db.run('INSERT OR IGNORE INTO fees (invoice, day, cents) SELECT ?, ?, 500 WHERE NOT EXISTS (SELECT 1 FROM fees WHERE invoice = ?)', i.number, day(now()), i.number);
    if (Number(r.changes)) log.info('fee', { invoice: i.number });
  }
}
