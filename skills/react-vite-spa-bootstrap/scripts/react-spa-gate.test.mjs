// node --test react-spa-gate.test.mjs  (needs the engineering-contract skill beside this one)
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

const skills = join(import.meta.dirname, '../..');
const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const ALL = ['typecheck', 'lint', 'test', 'test:unit', 'build'];
const pkg = (names = ALL, fail = '') =>
  JSON.stringify({ scripts: Object.fromEntries(names.map((n) => [n, n === fail ? 'exit 1' : `echo "ran $PWD ${n}"`])) });
const CONFIG = 'public/app-config.json';
const gate = (script) => `exec node scripts/each-package.mjs script:${script} --parent-covers -- true\n`;
const LINT = { 'scripts/verify.d/20-lint.sh': gate('lint') };
const TYPES = { 'scripts/verify.d/30-typecheck.sh': gate('typecheck') };
const UNIT = { 'scripts/verify.d/40-unit-tests.sh': gate('test:unit') };

function run(files) {
  const root = mkdtempSync(join(tmpdir(), 'spa-gate-'));
  made.push(root);
  const put = (f, text) => {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  };
  for (const [f, text] of Object.entries(files)) put(f, text);
  put('scripts/each-package.mjs', readFileSync(join(skills, 'engineering-contract/assets/each-package.mjs')));
  mkdirSync(join(root, 'scripts/verify.d'), { recursive: true });
  copyFileSync(join(import.meta.dirname, '../assets/verify.d/70-react-spa.sh'), join(root, 'scripts/verify.d/70-react-spa.sh'));
  execFileSync('git', ['init', '-q', root]);
  const r = spawnSync('bash', ['scripts/verify.d/70-react-spa.sh'], { cwd: root, encoding: 'utf8' });
  const base = execFileSync('pwd', ['-P'], { cwd: root, encoding: 'utf8' }).trim();
  const ran = [...r.stdout.matchAll(/^ran (\S+) (\S+)$/gm)].map((m) => `${m[1].replace(base, '').replace(root, '') || '.'}:${m[2]}`);
  return { status: r.status, out: r.stdout + r.stderr, ran };
}
const of = (dir, ...names) => names.map((n) => `${dir}:${n}`);

test('finds the app in every router mode', () => {
  for (const file of ['src/app/router.tsx', 'app/routes.ts', 'src/routes/__root.tsx', 'src/index.jsx']) {
    const r = run({ 'package.json': pkg(), [CONFIG]: '{}', [file]: '' });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.ran, of('.', 'typecheck', 'lint', 'test', 'build'));
  }
});
test('finds it in services and apps, and leaves other packages alone', () => {
  const r = run({ 'package.json': pkg(), 'apps/web/package.json': pkg(), [`apps/web/${CONFIG}`]: '{}', 'services/a/package.json': pkg(), [`services/a/${CONFIG}`]: '{}', 'packages/ui/package.json': pkg(), 'packages/ui/vite.config.ts': '' });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.ran.filter((x) => x.endsWith(':build')), ['/apps/web:build', '/services/a:build']);
});
test('no app fails', () => {
  assert.notEqual(run({ 'package.json': pkg() }).status, 0);
  assert.notEqual(run({ 'README.md': '' }).status, 0);
});
test('an Angular app is not ours, and does not stand in for a missing React app', () => {
  const angular = { 'apps/ng/package.json': pkg(), [`apps/ng/${CONFIG}`]: '{}', 'apps/ng/angular.json': '{}' };
  assert.notEqual(run(angular).status, 0);
  const both = run({ ...angular, 'apps/web/package.json': pkg(), [`apps/web/${CONFIG}`]: '{}' });
  assert.equal(both.status, 0, both.out);
  assert.deepEqual(both.ran, of('/apps/web', 'typecheck', 'lint', 'test', 'build'));
});
test('an app that lost its runtime configuration is not left out silently', () => {
  const r = run({ 'apps/a/package.json': pkg(), [`apps/a/${CONFIG}`]: '{}', 'apps/b/package.json': pkg(), 'apps/b/container/csp-hashes.mjs': '' });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /apps\/b has/);
});
test('each step that fails, or is not defined, fails the gate', () => {
  for (const step of ['typecheck', 'lint', 'test', 'build']) {
    assert.notEqual(run({ 'package.json': pkg(ALL, step), [CONFIG]: '{}' }).status, 0, `${step} fails`);
    assert.notEqual(run({ 'package.json': pkg(ALL.filter((n) => n !== step)), [CONFIG]: '{}' }).status, 0, `${step} missing`);
  }
});
test('a step that another installed gate runs is left to it', () => {
  const app = { 'package.json': pkg(), [CONFIG]: '{}' };
  assert.deepEqual(run({ ...app, ...LINT }).ran, of('.', 'typecheck', 'test', 'build'));
  assert.deepEqual(run({ ...app, ...TYPES }).ran, of('.', 'lint', 'test', 'build'));
  assert.deepEqual(run({ ...app, ...UNIT }).ran, of('.', 'typecheck', 'lint', 'build'));
  assert.deepEqual(run({ ...app, ...LINT, ...TYPES, ...UNIT }).ran, of('.', 'build'));
  assert.deepEqual(run({ ...app, 'scripts/verify.d/21-my-lint.sh': gate('lint') }).ran, of('.', 'typecheck', 'test', 'build'));
});
test('a gate that does not cover this package does not count', () => {
  const left = (files, names = ALL) => run({ 'package.json': pkg(names), [CONFIG]: '{}', ...files }).ran.map((x) => x.split(':').slice(1).join(':'));
  assert.ok(left({ ...UNIT }, ALL.filter((n) => n !== 'test:unit')).includes('test'), 'no test:unit in the package');
  assert.ok(left({ 'scripts/verify.d/20-lint.sh': '# node scripts/each-package.mjs script:lint -- eslint .\n' }).includes('lint'), 'commented out');
  assert.ok(left({ 'scripts/verify.d/20-lint.sh': 'golangci-lint run\n' }).includes('lint'), 'another linter');
  assert.ok(left({ 'scripts/verify.d/20-lint.sh': gate('lint:css') }).includes('lint'), 'another script');
  assert.ok(left({ 'scripts/verify.d/20-lint.sh.off': gate('lint') }).includes('lint'), 'not a gate');
});
test('a lint or type gate of the workspace root covers the apps below it; unit tests are per package', () => {
  const r = run({ 'package.json': pkg(), 'apps/web/package.json': pkg(['test', 'build']), [`apps/web/${CONFIG}`]: '{}', ...LINT, ...TYPES, ...UNIT });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.ran, of('/apps/web', 'test', 'build'));
});
