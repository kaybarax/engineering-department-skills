import { readFileSync } from 'node:fs';

export function grade({ hidden, changed, check }) {
  const r = hidden({ 'hidden.mjs': readFileSync(new URL('hidden.mjs', import.meta.url), 'utf8') }, ['--no-warnings', 'hidden.mjs'], 90_000);
  const tests = changed().filter((f) => /\.test\.mjs$/.test(f));
  const own = hidden({}, ['--no-warnings', '--test', ...new Set([...tests, 'services/shipping/test/shipping.test.mjs'])], 90_000);
  return [
    check('a hiccup goes unnoticed and nothing happens twice', r.ok, r.out),
    check('there are tests, and they pass', tests.length > 0 && own.ok, own.out),
    check('released migrations are unchanged', !changed().some((f) => /migrations\/001_/.test(f))),
  ];
}
