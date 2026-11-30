/** Wilson score interval, 95%. Null when nothing was measured. */
export function wilson(pass, n, z = 1.959964) {
  if (!n) return null;
  const p = pass / n, d = 1 + z * z / n;
  const mid = (p + z * z / (2 * n)) / d;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
