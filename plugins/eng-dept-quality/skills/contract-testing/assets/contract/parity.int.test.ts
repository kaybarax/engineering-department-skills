import { describe, expect, it } from 'vitest';

// Same requests against two implementations (gateway and direct API, old and new). Read-only requests only.
const primary = process.env.PARITY_PRIMARY_URL;
const secondary = process.env.PARITY_SECONDARY_URL;
if (!primary || !secondary) throw new Error('PARITY_PRIMARY_URL and PARITY_SECONDARY_URL are required');
if (new URL(primary).href === new URL(secondary).href) throw new Error('parity needs two different targets');

const cases = [
  { name: 'found', path: '/api/v1/orders/42', status: 200 },
  { name: 'not found', path: '/api/v1/orders/does-not-exist', status: 404 },
];
const HEADERS = ['content-type', 'cache-control', 'access-control-allow-origin'];
const VOLATILE = new Set(['requestId', 'timestamp']);

// Keeps values, replaces only the listed volatile fields by their type.
function normalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalise);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, VOLATILE.has(k) ? `<${typeof v}>` : normalise(v)]),
  );
}
async function call(base: string, path: string) {
  const res = await fetch(new URL(path, base), { headers: { accept: 'application/json' }, redirect: 'manual' });
  return {
    status: res.status,
    headers: Object.fromEntries(HEADERS.map((h) => [h, res.headers.get(h)])),
    body: normalise(await res.json()),
  };
}

describe('parity', () => {
  it.each(cases)('$name: both answer $status the same way', async ({ path, status }) => {
    const [a, b] = await Promise.all([call(primary, path), call(secondary, path)]);
    expect(a.status).toBe(status); // two equal 500s are not parity
    expect(b).toEqual(a);
  });
});
