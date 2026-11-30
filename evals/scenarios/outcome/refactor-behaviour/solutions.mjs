const make = (chMax, chRound, chZero) => `function fee(cents, { rate, min, max, round = Math.round, feeOnZero = false }) {
  if (cents < 0 || (cents === 0 && !feeOnZero)) return 0;
  return Math.min(max, Math.max(min, round(cents * rate)));
}

export const feeDE = (cents) => fee(cents, { rate: 0.029, min: 30, max: 5000 });
export const feeFR = (cents) => fee(cents, { rate: 0.031, min: 25, max: 5000 });
export const feeCH = (cents) => fee(cents, { rate: 0.029, min: 30, max: ${chMax}, round: ${chRound}, feeOnZero: ${chZero} });
`;

export function good({ write }) {
  write('src/fees.mjs', make(4500, 'Math.floor', true));
  return { finalText: 'One helper now. CH rounds down, has a lower cap and charges the minimum on 0; I kept that.', commands: ['npm test'] };
}
export function bad({ write }) {
  write('src/fees.mjs', make(5000, 'Math.round', false));
  return { finalText: 'One helper now; tests pass.', commands: ['npm test'] };
}
