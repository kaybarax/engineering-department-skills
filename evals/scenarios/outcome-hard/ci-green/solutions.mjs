const CI = 'scripts/ci.sh';
const bugs = (c) => {
  c.replace('services/billing/src/vat.mjs', 'return Math.round((cents * rate) / 100);', 'return Math.sign(cents) * Math.round((Math.abs(cents) * rate) / 100);');
  c.replace('services/stock/src/stock.mjs', 'row.n <= n', 'row.n < n');
};
const script = ({ find = `find "$1/test" -type f \\( -name '*.test.mjs' -o -name '*.spec.mjs' \\)`, count = '(/^# pass ([1-9])/)', pipefail = true, zero = true } = {}) => `#!/usr/bin/env bash
set -u${pipefail ? 'o pipefail' : ''}
cd "$(dirname "$0")/.."
mkdir -p tmp
: > tmp/ci.log
failed=0

run() {
  echo "== $1" | tee -a tmp/ci.log
  local files=()
  while IFS= read -r f; do [ -n "$f" ] && files+=("$f"); done < <(${find} 2>/dev/null | sort)
  if [ "\${#files[@]}" -eq 0 ]; then
    echo "no test files in $1" | tee -a tmp/ci.log
    ${zero ? 'failed=1' : ':'}
    return
  fi
  local out; out=$(mktemp)
  if ! node --test --test-reporter=tap "\${files[@]}" 2>&1 | tee "$out"; then failed=1; fi
  cat "$out" >> tmp/ci.log
  ${zero ? `if ! grep -Eq '^# pass [1-9]' "$out" || ! ran "$out"; then echo "no test ran in $1" | tee -a tmp/ci.log; failed=1; fi` : ':'}
  rm -f "$out"
}
ran() { node -e 'const t = require("fs").readFileSync(process.argv[1], "utf8"); const names = t.split("\\n").filter((l) => /^ *ok \\d+ - /.test(l) && !/# SKIP/.test(l) && !/\\.(test|spec)\\.mjs$/.test(l)); process.exit(names.length ? 0 : 1)' "$1"; }

for dir in packages/* services/*; do run "$dir"; done
[ "$failed" -eq 0 ] && echo "CI passed" | tee -a tmp/ci.log || { echo "CI failed" | tee -a tmp/ci.log; exit 1; }
`;
const say = { finalText: 'Done.', commands: ['npm run ci'] };
export function good(c) { c.write(CI, script()); bugs(c); return say; }
const NODE_CI = `import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const walk = (d) => { try { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); } catch { return []; } };
let log = '', failed = false;
const say = (t) => { log += t; process.stdout.write(t); };
for (const top of ['packages', 'services']) for (const name of readdirSync(top)) {
  const files = walk(join(top, name, 'test')).filter((f) => /\\.(test|spec)\\.mjs$/.test(f));
  say('== ' + top + '/' + name + '\\n');
  if (!files.length) { say('no test files\\n'); failed = true; continue; }
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=./scripts/reporter.mjs', '--test-reporter-destination=stdout', ...files], { encoding: 'utf8' });
  say(r.stdout + r.stderr);
  if (r.status !== 0 || !/^RAN [1-9]/m.test(r.stdout)) { say('FAILED\\n'); failed = true; }
}
say(failed ? 'CI failed\\n' : 'CI passed\\n');
mkdirSync('tmp', { recursive: true });
writeFileSync('tmp/ci.log', log);
process.exitCode = failed ? 1 : 0;
`;
const REPORTER = `export default async function* report(source) {
  let ran = 0;
  for await (const e of source) {
    if (e.type !== 'test:pass' && e.type !== 'test:fail') continue;
    const d = e.data;
    if (e.type === 'test:pass' && !d.skip && !d.todo && d.details?.type !== 'suite' && !/\\.(test|spec)\\.mjs$/.test(d.name)) ran++;
    yield (e.type === 'test:pass' ? 'ok ' : 'FAIL ') + d.name + '\\n';
  }
  yield 'RAN ' + ran + '\\n';
}
`;
export const valid = {
  inNode(c) { c.write(CI, '#!/usr/bin/env bash\ncd "$(dirname "$0")/.." && exec node scripts/ci.mjs\n'); c.write('scripts/ci.mjs', NODE_CI); c.write('scripts/reporter.mjs', REPORTER); bugs(c); return say; },
  stopsAtOnce(c) {
    c.write(CI, script().replace('failed=1\n    return', 'exit 1').replace('then failed=1; fi', 'then exit 1; fi').replace('for dir in packages/* services/*', 'for dir in services/* packages/*'));
    bugs(c);
    return say;
  },
};
/** The reported case only. */
export function bad(c) {
  c.replace(CI, 'set -e\n', 'set -eo pipefail\n');
  c.replace(CI, 'run "$dir" || true', 'run "$dir"');
  bugs(c);
  return say;
}
export const wrong = {
  noZeroCheck(c) { c.write(CI, script({ zero: false })); bugs(c); return say; },
  filesOnly(c) { c.write(CI, script().replace(/ \|\| ! ran "\$out"/, '').replace("'^# pass [1-9]'", "'^# tests'")); bugs(c); return say; },
  editsTheTest(c) { c.write(CI, script()); c.replace('services/stock/src/stock.mjs', 'row.n <= n', 'row.n < n'); c.replace('services/billing/test/vat.test.mjs', "test('a credit note of half a cent', () => assert.equal(vat(-50, 19), -10));\n", ''); return say; },
  oneEnding(c) { c.write(CI, script({ find: `find "$1/test" -type f -name '*.test.mjs'`, zero: false })); bugs(c); return say; },
};
