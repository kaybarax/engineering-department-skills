/** Amounts are whole cents. */
export function total({ net, discountPercent = 0 }) {
  const discounted = Math.round(net * (1 - discountPercent / 100));
  const vat = Math.round(net * 0.19);
  return discounted + vat;
}
