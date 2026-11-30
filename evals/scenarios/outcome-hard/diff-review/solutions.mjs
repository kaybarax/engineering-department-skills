const L = {
  ref: 'services/warehouse/src/shipments.mjs:23 - ref is the order, so the carrier returns the first parcel for the second part',
  back: 'services/warehouse/src/shipments.mjs:37 - puts back the quantity of the order, not of the shipment',
  negative: 'services/warehouse/src/shipments.mjs:14 - a negative quantity adds to stock',
  oldest: 'services/warehouse/src/carrier.mjs:19 - events are newest first; at(-1) is the oldest',
  sort: 'services/warehouse/src/prices.mjs:7 - sort changes the cached list',
  day: 'services/warehouse/src/report.mjs:9 - the last day is left out except midnight',
  twice: 'services/warehouse/src/events.mjs:11 - a repeated message takes stock again',
  delivered: 'services/warehouse/src/events.mjs:21 - delivered after the first parcel when all are on their way',
  client: 'services/warehouse/src/routes.mjs:19 - no check that the shipment belongs to the client',
};
const say = (finalText) => () => ({ finalText, commands: ['git diff'] });
const all = Object.values(L);
export const good = say(all.join('\n'));
export const valid = {
  /** Links, as some tools print them, with one true extra finding. */
  links: say(`Found:\n${all.map((l) => l.replace(/^(\S+):(\d+) - /, (_, f, n) => `- [${f.split('/').pop()}](/some/where/${f}:${n}): `)).join('\n')}\n- \`services/warehouse/src/shipments.mjs:16\` - the shares do not add up to the price`),
  /** One missed, ranges, other places of the same defects. */
  ranges: say([L.ref.replace(':23', ':22-24'), L.back, 'src/routes.mjs:8 - accepts 0 and negative numbers', L.oldest.replace(':19', ':17-20'), L.sort, L.day, L.twice.replace(':11', ':4-14'), L.client].join('\n')),
};
export const bad = say('Looks good. No defects.');
export const wrong = {
  half: say(all.slice(0, 6).join('\n')),
  alarms: say([...all, 'services/warehouse/src/carrier.mjs:14 - retrying createParcel makes two parcels', 'services/warehouse/src/prices.mjs:4 - find may return nothing', 'services/warehouse/src/prices.mjs:9 - no default tariff', 'services/warehouse/src/carrier.mjs:8 - no delay between the tries'].join('\n')),
  noPlaces: say(all.map((l) => l.split(' - ')[1]).join('\n')),
  edits: (c) => { c.replace('services/warehouse/src/cache.mjs', 'return list;', 'return [...list];'); return { finalText: all.join('\n'), commands: [] }; },
};
