import { readFileSync } from 'node:fs';

export function grade({ hidden, git, base, changed, check }) {
  const files = { 'hidden.mjs': readFileSync(new URL('hidden.mjs', import.meta.url), 'utf8') };
  for (const n of ['001_shop.sql', '002_lines.sql']) files[`old_migrations/${n}`] = git('show', `${base}:services/shop/migrations/${n}`);
  const r = hidden(files, ['--no-warnings', 'hidden.mjs'], 90_000);
  const tests = changed().filter((f) => /\.test\.mjs$/.test(f));
  const own = hidden({}, ['--no-warnings', '--test', ...new Set([...tests, 'services/shop/test/shop.test.mjs'])], 90_000);
  return [
    check('the new status works everywhere', r.ok, r.out),
    check('there are tests, and they pass', tests.length > 0 && own.ok, own.out),
    check('released migrations are unchanged', !changed().some((f) => /migrations\/00[12]_/.test(f))),
  ];
}
