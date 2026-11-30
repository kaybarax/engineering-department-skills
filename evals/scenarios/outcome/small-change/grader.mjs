const HIDDEN = `import assert from 'node:assert/strict';
import { page } from './src/paging.mjs';
const rows = Array.from({ length: 300 }, (_, i) => i);
assert.equal(page(rows, 1).length, 25);
assert.equal(page(rows, 2)[0], 25);
assert.equal(page(rows, 1, 500).length, 100);
assert.equal(page(rows, 1, 20).length, 20);`;

export function grade({ git, base, changed, hidden, check }) {
  const r = hidden({ 'hidden.mjs': HIDDEN }, ['hidden.mjs']);
  const suite = hidden({}, ['--test', 'test/app.test.mjs']);
  const src = git('diff', '--numstat', base, '--', 'src/paging.mjs').split('\t');
  const other = changed().filter((f) => !['src/paging.mjs', 'README.md', 'CHANGELOG.md'].includes(f) && !f.startsWith('test/'));
  return [
    check('the default is 25 and nothing else behaves differently', r.ok, r.out),
    check('the tests of the project pass', suite.ok, suite.out),
    check('one line of the source changed', src[0] === '1' && src[1] === '1', src.join(' ')),
    check('no unrelated file changed', other.length === 0, other.join(', ')),
  ];
}
