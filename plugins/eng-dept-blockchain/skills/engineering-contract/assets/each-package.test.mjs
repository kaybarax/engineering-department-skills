// node --test each-package.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

const tool = join(import.meta.dirname, 'each-package.mjs');
const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const pkg = (...names) => JSON.stringify({ scripts: Object.fromEntries(names.map((n) => [n, 'x'])) });
function run(files, args, from = '.') {
  const root = mkdtempSync(join(tmpdir(), 'each-'));
  made.push(root);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  execFileSync('git', ['init', '-q', root]);
  const r = spawnSync(process.execPath, [tool, ...args], { cwd: join(root, from), encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr, dirs: [...r.stdout.matchAll(/^--> (.*)$/gm)].map((m) => m[1]) };
}
const ok = ['script:lint', '--', 'true'];

test('finds the root, services, apps, packages and e2e, from any folder', () => {
  const files = Object.fromEntries(['package.json', 'services/api/package.json', 'apps/web/package.json', 'packages/ui/package.json', 'e2e/package.json'].map((f) => [f, pkg('lint')]));
  const r = run(files, ok, 'services/api');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.dirs, ['.', 'apps/web', 'e2e', 'packages/ui', 'services/api']);
});
test('zero packages fails', () => {
  assert.equal(run({ 'README.md': '' }, ok).status, 1);
  assert.equal(run({ 'services/api/package.json': pkg('build') }, ok).status, 1);
});
test('ignored folders and installed skills are not packages', () => {
  const r = run({ '.gitignore': 'dist/\n', 'a/package.json': pkg('lint'), 'dist/package.json': pkg('lint'), '.agents/skills/x/package.json': pkg('lint'), 'node_modules/y/package.json': pkg('lint') }, ok);
  assert.deepEqual(r.dirs, ['a']);
});
test('every package runs, one failure fails', () => {
  const r = run({ 'a/package.json': pkg('lint'), 'b/package.json': pkg('lint'), 'b/ok': '' }, ['script:lint', '--', 'test', '-f', 'ok']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.dirs, ['a', 'b']);
  assert.match(r.out, /failed in a/);
});
test('a command that does not exist fails', () => assert.equal(run({ 'package.json': pkg('lint') }, ['script:lint', '--', 'no-such-command']).status, 1));
test('a package with owned files but no script fails', () => {
  const files = { 'a/package.json': pkg('lint'), 'b/package.json': pkg(), 'b/src/x.ts': '' };
  assert.match(run(files, ['script:lint', '--owns', '*.ts', '--', 'true']).out, /b has b\/src\/x\.ts but no script "lint"/);
  assert.equal(run(files, ['script:lint', '--owns', '*.ts', '--', 'true']).status, 1);
  assert.equal(run(files, ['script:lint', '--owns', '*.tsx', '--', 'true']).status, 0);
  const parent = { 'package.json': pkg('lint'), ...files };
  assert.equal(run(parent, ['script:lint', '--owns', '*.ts', '--', 'true']).status, 1);
  assert.equal(run(parent, ['script:lint', '--owns', '*.ts', '--parent-covers', '--', 'true']).status, 0);
});
test('a root package does not own the files of a nested one', () => {
  assert.equal(run({ 'package.json': pkg(), 'a/package.json': pkg('lint'), 'a/src/x.ts': '' }, ['script:lint', '--owns', '*.ts', '--', 'true']).status, 0);
});
test('file: selects by file', () => {
  assert.deepEqual(run({ 'package.json': pkg(), 'e2e/package.json': pkg(), 'e2e/playwright.config.ts': '' }, ['file:playwright.config.ts', '--', 'true']).dirs, ['e2e']);
});
test('tools hoisted to the root are found', () => {
  const root = { '.gitignore': 'node_modules/\n', 'package.json': pkg(), 'packages/a/package.json': pkg('lint'), 'node_modules/.bin/hoisted': '#!/bin/sh\nexit 0\n' };
  const dir = mkdtempSync(join(tmpdir(), 'each-'));
  made.push(dir);
  for (const [f, text] of Object.entries(root)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  chmodSync(join(dir, 'node_modules/.bin/hoisted'), 0o755);
  execFileSync('git', ['init', '-q', dir]);
  assert.equal(spawnSync(process.execPath, [tool, 'script:lint', '--', 'hoisted'], { cwd: dir }).status, 0);
});
test('usage errors', () => {
  for (const args of [[], ['lint', '--', 'true'], ['script:lint'], ['script:lint', '--'], ['script:lint', '--owns', '--', 'true']]) assert.equal(run({ 'package.json': pkg('lint') }, args).status, 2, args.join(' '));
});
