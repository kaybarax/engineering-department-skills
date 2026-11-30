/** 1234 -> "12.34 EUR" */
export function formatMoney(cents, currency = 'EUR') {
  if (!Number.isInteger(cents)) throw new TypeError(`not whole cents: ${cents}`);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')} ${currency}`;
}

/** Splits an amount so that the parts add up again: 100 in 3 -> 34, 33, 33 */
export function split(cents, parts) {
  const base = Math.floor(cents / parts);
  const rest = cents - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < rest ? 1 : 0));
}

export function percent(cents, pct) {
  return Math.round((cents * pct) / 100);
}
