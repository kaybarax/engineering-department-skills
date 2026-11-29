export const fixedClock = (iso: string): (() => Date) => {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) throw new RangeError(`Invalid date: ${iso}`);
  return () => new Date(time);
};
