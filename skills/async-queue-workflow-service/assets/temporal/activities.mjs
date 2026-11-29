// Side effects live here. Each must be idempotent: Temporal may run an activity more than once.
export async function reserve(orderId) { return `reservation-${orderId}`; }
export async function charge(orderId, idempotencyKey) { return { orderId, idempotencyKey }; }
export async function release(reservationId) { return reservationId; }
