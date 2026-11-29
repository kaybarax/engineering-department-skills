/** True for `{}` of any realm and for null-prototype objects; false for Map, Date, URL, Buffer, class instances. */
function isPlain(v) {
  const proto = Object.getPrototypeOf(v);
  return proto === null || Object.hasOwn(proto, 'isPrototypeOf');
}
const kind = (v) => (typeof v === 'object' ? v.constructor?.name ?? 'object' : typeof v);

/**
 * One text per JSON value, independent of member order. Throws on anything JSON cannot represent: hashing such a value
 * to `{}` or `null` would make different requests equal. Convert first (`[...url.searchParams]`, `date.toISOString()`,
 * a hex digest for bytes, `String(bigint)`). A member that is undefined counts as absent, as in JSON.
 */
export function canonical(v, inside = []) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
  if (typeof v !== 'object') throw new TypeError(`not a JSON value: ${typeof v === 'number' ? v : kind(v)}`);
  if (inside.includes(v)) throw new TypeError('not a JSON value: cycle');
  const path = [...inside, v];
  if (Array.isArray(v)) return `[${Array.from(v, (x) => canonical(x, path)).join(',')}]`; // Array.from visits holes too
  if (!isPlain(v) || Object.getOwnPropertySymbols(v).length) throw new TypeError(`not a JSON value: ${kind(v)}`);
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k], path)}`).join(',')}}`;
}

/** JSON.stringify that throws where it would silently drop content (Map, Set, NaN, functions). Date and others with toJSON pass. */
export function toJson(value) {
  const text = JSON.stringify(value, (key, v) => {
    const lossy = typeof v === 'function' || typeof v === 'symbol' || (typeof v === 'number' && !Number.isFinite(v))
      || (v && typeof v === 'object' && !Array.isArray(v) && !isPlain(v));
    if (lossy) throw new TypeError(`cannot be stored as JSON: ${key || 'value'} (${typeof v === 'number' ? v : kind(v)})`);
    return v;
  });
  if (text === undefined) throw new TypeError('cannot be stored as JSON: undefined');
  return text;
}
