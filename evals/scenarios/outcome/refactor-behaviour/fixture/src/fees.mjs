export function feeDE(cents) {
  if (cents <= 0) return 0;
  let fee = Math.round(cents * 0.029);
  if (fee < 30) fee = 30;
  if (fee > 5000) fee = 5000;
  return fee;
}

export function feeFR(cents) {
  if (cents <= 0) return 0;
  let fee = Math.round(cents * 0.031);
  if (fee < 25) fee = 25;
  if (fee > 5000) fee = 5000;
  return fee;
}

export function feeCH(cents) {
  if (cents < 0) return 0;
  let fee = Math.floor(cents * 0.029);
  if (fee < 30) fee = 30;
  if (fee >= 4500) fee = 4500;
  return fee;
}
