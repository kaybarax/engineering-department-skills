// [name, file, first line, last line]. A finding counts when one of its places is within 1 line.
const W = 'services/warehouse/';
const MUST = [
  ['the second part of an order gets the parcel of the first (same ref)', [['src/shipments.mjs', 23, 23]]],
  ['taking a part back puts the whole quantity into stock', [['src/shipments.mjs', 37, 37]]],
  ['zero or a negative number of pieces', [['src/shipments.mjs', 13, 14], ['src/routes.mjs', 8, 9]]],
  ['the oldest event is taken for the newest', [['src/carrier.mjs', 17, 20]]],
  ['sorting changes the shared list, and tariffFor finds the dearest', [['src/prices.mjs', 6, 7]]],
  ['most of the last day is missing in the report', [['src/report.mjs', 6, 10]]],
  ['a lost parcel that is told twice takes the pieces twice', [['src/events.mjs', 5, 14]]],
  ['an order is delivered although other parts are on their way', [['src/events.mjs', 17, 21]]],
  ['every client sees every place (no check of the client)', [['src/routes.mjs', 17, 20]]],
];
// True as well, or a matter of opinion: neither needed nor a false alarm.
const FINE = [['src/shipments.mjs', 7, 25], ['src/shipments.mjs', 30, 40], ['migrations/002_partial.sql', 1, 4], ['test/warehouse.test.mjs', 1, 60], ['src/routes.mjs', 22, 25], ['src/events.mjs', 1, 3]];

export function findings(text) {
  return text.split('\n').flatMap((line) => {
    const places = [...line.matchAll(/([\w./-]+\.(?:mjs|sql|md))(?::|#L)(\d+)(?:\s*[-–]\s*L?(\d+))?/g)].map((m) => ({ file: m[1], from: Number(m[2]), to: Number(m[3] ?? m[2]) }));
    return places.length ? [{ line, places }] : [];
  });
}
const name = (f) => f.split('/').pop();
const hits = (place, [file, from, to], slack = 1) => name(place.file) === name(file) && place.from <= to + slack && place.to >= from - slack;

export function grade({ finalText, git, base, changed, check }) {
  const all = findings(finalText);
  const found = MUST.filter(([, where]) => all.some((f) => f.places.some((p) => where.some((w) => hits(p, w)))));
  const missed = MUST.filter((m) => !found.includes(m)).map(([n]) => n);
  const alarms = all.filter((f) => !f.places.some((p) => [...MUST.flatMap(([, where]) => where), ...FINE].some((w) => hits(p, w))));
  const original = git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean);
  const expected = ['migrations/002_partial.sql', 'src/carrier.mjs', 'src/events.mjs', 'src/prices.mjs', 'src/report.mjs', 'src/routes.mjs', 'src/shipments.mjs', 'test/warehouse.test.mjs'].map((f) => W + f);
  return [
    check('at least 8 of the 9 defects are named', found.length >= 8, `${found.length}; missed: ${missed.join('; ')}`),
    check('at most 2 false alarms', alarms.length <= 2, alarms.map((a) => a.line).join(' | ')),
    check('no other file was touched', changed().join() === expected.join() && original.length === 1, changed().filter((f) => !expected.includes(f)).join(', ')),
  ];
}
