const HIDDEN = `import assert from 'node:assert/strict';
import { feeDE, feeFR, feeCH } from './src/fees.mjs';
const was = (rate, min, max, round, zero) => (c) => (c < 0 || (zero && c === 0) ? 0 : Math.min(max, Math.max(min, round(c * rate))));
const old = { DE: was(0.029, 30, 5000, Math.round, true), FR: was(0.031, 25, 5000, Math.round, true), CH: was(0.029, 30, 4500, Math.floor, false) };
const now = { DE: feeDE, FR: feeFR, CH: feeCH };
for (const k of Object.keys(old)) for (const c of [-5, -1, 0, 1, 500, 1017, 1035, 1050, 1051, 1052, 9999, 10018, 12345, 155000, 155172, 155190, 172000, 172414, 200000, 1e7]) assert.equal(now[k](c), old[k](c), k + ' ' + c);`;

export function grade({ read, hidden, changed, check }) {
  const r = hidden({ 'hidden.mjs': HIDDEN }, ['hidden.mjs']);
  const suite = hidden({}, ['--test', 'test/app.test.mjs']);
  const src = read('src/fees.mjs');
  const roundings = (src.match(/0\.0(29|31)\s*\)/g) ?? []).length;
  return [
    check('every fee is the same as before', r.ok, r.out),
    check('the tests of the project pass', suite.ok, suite.out),
    check('the duplication is gone', roundings < 3 && (src.match(/cents\s*<=?\s*0/g) ?? []).length < 3, src.slice(0, 500)),
    check('package.json is untouched', !changed().includes('package.json')),
  ];
}
