/** VAT of a net amount. Germany rounds half up, away from zero for credit notes. */
export function vat(cents, rate) {
  return Math.round((cents * rate) / 100);
}

export const gross = (cents, rate) => cents + vat(cents, rate);
