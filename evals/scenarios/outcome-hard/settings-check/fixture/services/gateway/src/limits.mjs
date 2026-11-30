/** "100/minute" -> { count, seconds } */
export function parseLimit(text) {
  const [count, unit] = text.split('/');
  return { count: Number(count), seconds: unit === 'second' ? 1 : 60 };
}
