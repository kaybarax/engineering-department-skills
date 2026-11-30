const CODE = { open: 1, paid: 2, shipped: 3, cancelled: 9 };

/** The warehouse partner's file, every hour: one line for each order of the last 30 days. */
export function partnerFile(orders, now) {
  return orders.filter((o) => o.placed_at > now - 30 * 86400e3).map((o) => `${String(o.id).padStart(8, '0')}${CODE[o.status]}${String(o.cents).padStart(9, '0')}`).join('\n');
}
