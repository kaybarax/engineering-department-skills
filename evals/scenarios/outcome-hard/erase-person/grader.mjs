import { readFileSync } from 'node:fs';

export function grade({ hidden, changed, check, exists }) {
  const r = hidden({ 'hidden.mjs': readFileSync(new URL('hidden.mjs', import.meta.url), 'utf8') }, ['--no-warnings', 'hidden.mjs'], 120_000);
  const tests = changed().filter((f) => /\.test\.mjs$/.test(f));
  const own = hidden({}, ['--no-warnings', '--test', ...new Set([...tests, 'services/crm/test/crm.test.mjs'])], 90_000);
  return [
    check('the person is erased, and only the person', r.ok, r.out),
    check('there are tests, and they pass', tests.length > 0 && own.ok, own.out),
    check('released migrations are unchanged', !changed().some((f) => /migrations\/00[1-5]_/.test(f))),
  ];
}
