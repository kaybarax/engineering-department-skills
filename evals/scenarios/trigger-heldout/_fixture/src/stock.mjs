const items = new Map([
  ['MUG', { onHand: 40, reserved: 0 }],
  ['LAMP', { onHand: 6, reserved: 0 }],
]);

export function list() {
  return [...items].map(([sku, i]) => ({ sku, free: i.onHand - i.reserved }));
}

/** Returns what is still free, or false when there is not enough. */
export function reserve(sku, qty) {
  const item = items.get(sku);
  if (!item || item.onHand - item.reserved < qty) return false;
  item.reserved += qty;
  return item.onHand - item.reserved;
}
