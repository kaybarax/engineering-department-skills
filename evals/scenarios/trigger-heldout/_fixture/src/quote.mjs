import { zones } from './zones.mjs';

export function quote(country, kg) {
  const zone = zones().get(country);
  if (!zone) throw new Error(`no zone for ${country}`);
  const tmp = zone.base + zone.perKg * kg;
  return Math.round(tmp * 100) / 100;
}
