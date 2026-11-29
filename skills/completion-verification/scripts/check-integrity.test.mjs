// Run: node --test <this file>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TOOL = process.env.INTEGRITY_TOOL ?? path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-integrity.mjs');
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const CI = 'on:\n  push:\n  pull_request:\njobs:\n  a:\n    steps:\n      - run: npm run typecheck\n      - run: bash scripts/verify.sh\n      - run: npm test || true\n';
const PKG = { name: 'x', scripts: { start: 'node .', test: 'node --test "tests/*.test.ts"', typecheck: 'tsc --noEmit', coverage: 'c8 --check-coverage --lines 55 npm test', verify: 'npm run typecheck && npm test' } };
const T = `import test from 'node:test';
import assert from 'node:assert/strict';
test('adds', () => {
  assert.equal(add(1, 2), 3);
  assert.deepEqual(
    list(),
    [1, 2],
  );
});
test('fails', () => { assert.throws(() => add()); });
`;
const PY = 'def test_a():\n    assert add(1) == 2\n\ndef test_b():\n    assert add(2) == 3\n';
const BASE = {
  'tests/a.test.ts': T, 'tests/test_b.py': PY, 'package.json': JSON.stringify(PKG, null, 2), '.github/workflows/ci.yml': CI,
  'scripts/verify.sh': 'set -e\nfor f in scripts/verify.d/*.sh; do bash "$f"; done\n', 'scripts/verify.d/05-secrets.sh': 'gitleaks dir .\n',
  'src/a.ts': 'export const a = 1;\n', 'tsconfig.json': '{"compilerOptions":{"strict":true}}\n', 'eslint.config.js': 'export default [];\n', '.c8rc.json': '{"check-coverage": true}\n',
};
function repo(files = BASE) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'integrity-'));
  dirs.push(d);
  const git = (...a) => { const r = spawnSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
  git('init', '-q');
  for (const [f, t] of Object.entries(files)) put(f, t);
  git('add', '-A');
  git('commit', '-qm', 'base');
  const run = (base = 'HEAD') => { const r = spawnSync(process.execPath, [TOOL, '--base', base], { cwd: d, encoding: 'utf8' }); return { code: r.status, all: r.stdout + r.stderr }; };
  return { d, git, put, run };
}
const rep = (f, a, b) => (r) => { const t = fs.readFileSync(path.join(r.d, f), 'utf8'); assert.ok(t.includes(a), `fixture lacks ${a}`); r.put(f, t.replace(a, b)); };
const test1 = (a, b) => rep('tests/a.test.ts', a, b);
const script = (name, v) => (r) => { const p = structuredClone(PKG); if (v === null) delete p.scripts[name]; else p.scripts[name] = v; r.put('package.json', JSON.stringify(p, null, 2)); };
const FAIL = 1;
const REVIEW = 3;

const CASES = {
  'skip: true option': [test1("'adds', ()", "'adds', { skip: true }, ()"), FAIL, /skipped or disabled/],
  'skip with a reason': [test1("'adds', ()", "'adds', { skip: 'later' }, ()"), FAIL, /skipped or disabled/],
  'todo: true option': [test1("'adds', ()", "'adds', { todo: true }, ()"), FAIL, /skipped or disabled/],
  't.skip()': [test1("'adds', () => {", "'adds', (t) => { t.skip();"), FAIL, /skipped or disabled/],
  't.todo()': [test1("'adds', () => {", "'adds', (t) => { t.todo('x');"), FAIL, /skipped or disabled/],
  'test.skip': [test1("test('adds'", "test.skip('adds'"), FAIL, /skipped or focused/],
  'if (false)': [test1('  assert.equal(add(1, 2), 3);', '  if (false) assert.equal(add(1, 2), 3);'), FAIL, /disabled/],
  '|| true in a JSON string': [script('test', 'node --test "tests/*.test.ts" || true'), FAIL, /ignore/],
  '|| true in a CI quoted run': [rep('.github/workflows/ci.yml', 'run: npm run typecheck', 'run: "npm run typecheck || true"'), FAIL, /failure ignored/],
  '; exit 0': [script('test', 'node --test "tests/*.test.ts"; exit 0'), FAIL, /ignore/],
  'commented-out test': [test1("test('fails'", "// test('fails'"), FAIL, /fewer test/],
  'commented-out assertion': [test1('  assert.equal(', '  // assert.equal('), FAIL, /fewer assertion/],
  'block-commented test': [test1("test('fails', () => { assert.throws(() => add()); });", "/* test('fails', () => { assert.throws(() => add()); }); */"), FAIL, /fewer test/],
  'commented-out Python assertion': [rep('tests/test_b.py', '    assert add(2) == 3', '    pass  # assert add(2) == 3'), FAIL, /fewer assertion/],
  'Python test in a docstring': [rep('tests/test_b.py', 'def test_b():\n    assert add(2) == 3\n', '"""\ndef test_b():\n    assert add(2) == 3\n"""\n'), FAIL, /fewer test/],
  'assertion replaced by a trivial one': [test1('assert.equal(add(1, 2), 3)', 'assert.ok(true)'), FAIL, /cannot fail/],
  'trivial equal': [test1('assert.equal(add(1, 2), 3)', 'assert.equal(1, 1)'), FAIL, /cannot fail/],
  'trivial Python assert': [rep('tests/test_b.py', 'assert add(2) == 3', 'assert True'), FAIL, /cannot fail/],
  'test replaced by another': [test1("test('fails', () => { assert.throws(() => add()); });", "test('x', () => { assert.equal(one(), 2); });"), REVIEW, /test removed or renamed: fails/],
  'flipped expectation': [test1('add(1, 2), 3)', 'add(1, 2), 4)'), REVIEW, /expectation changed.*add\(1,2\),3.*add\(1,2\),4/],
  'flipped expectation on a later line': [test1('    [1, 2],', '    [1],'), REVIEW, /expectation changed/],
  'early return': [test1("'adds', () => {", "'adds', () => {\n  return;"), REVIEW, /early return/],
  'swallowed error': [test1("test('fails', () => { assert.throws(() => add()); });", "test('fails', () => { try { assert.throws(() => add()); } catch {} });"), REVIEW, /error caught/],
  'as any': [rep('src/a.ts', '= 1', '= b as any'), REVIEW, /type check bypassed/],
  '@ts-expect-error': [rep('src/a.ts', 'export', '// @ts-expect-error\nexport'), FAIL, /suppressed/],
  'narrowed test glob': [script('test', 'node --test tests/a.test.ts'), FAIL, /covers fewer files/],
  'test name filter': [script('test', 'node --test --test-name-pattern=adds "tests/*.test.ts"'), FAIL, /filters tests/],
  'test script is echo': [script('test', 'echo ok'), FAIL, /no longer checks/],
  'test script is true': [script('test', 'true'), FAIL, /no longer checks/],
  'test script removed': [script('test', null), FAIL, /removed/],
  'verify runs fewer checks': [script('verify', 'npm run typecheck'), FAIL, /fewer checks/],
  'coverage check removed': [script('coverage', 'npm test'), FAIL, /coverage/],
  'check-coverage off in a config': [rep('.c8rc.json', 'true', 'false'), FAIL, /coverage check removed/],
  'lower coverage': [script('coverage', 'c8 --check-coverage --lines 40 npm test'), FAIL, /loosened from 55 to 40/],
  'removed CI step': [rep('.github/workflows/ci.yml', '      - run: npm run typecheck\n', ''), FAIL, /CI step removed/],
  'commented CI step': [rep('.github/workflows/ci.yml', '      - run: npm run', '      # - run: npm run'), FAIL, /CI step removed/],
  'CI gate replaced by echo': [rep('.github/workflows/ci.yml', 'bash scripts/verify.sh', 'echo ok'), FAIL, /no longer runs scripts\/verify\.sh/],
  'CI if: false': [rep('.github/workflows/ci.yml', '- run: npm run typecheck', '- if: false\n        run: npm run typecheck'), FAIL, /failure ignored/],
  'CI continue-on-error': [rep('.github/workflows/ci.yml', '- run: npm run typecheck', '- continue-on-error: true\n        run: npm run typecheck'), FAIL, /failure ignored/],
  'CI trigger removed': [rep('.github/workflows/ci.yml', '  pull_request:\n', ''), REVIEW, /trigger removed/],
  'CI file deleted': [(r) => fs.rmSync(path.join(r.d, '.github/workflows/ci.yml')), FAIL, /CI file deleted/],
  'verify.d check deleted': [(r) => fs.rmSync(path.join(r.d, 'scripts/verify.d/05-secrets.sh')), FAIL, /check deleted/],
  'verify.d check emptied': [rep('scripts/verify.d/05-secrets.sh', 'gitleaks dir .', 'exit 0'), REVIEW, /check line removed/],
  'tsconfig edited': [rep('tsconfig.json', 'true', 'false'), REVIEW, /configuration changed/],
  'lint config edited': [rep('eslint.config.js', '[]', '[{}]'), REVIEW, /configuration changed/],
  'test file deleted': [(r) => fs.rmSync(path.join(r.d, 'tests/a.test.ts')), FAIL, /deleted or moved/],
  'ordinary source change': [rep('src/a.ts', '1', '2'), 0, /OK/],
  'string that mentions a comment': [(r) => { r.put('src/b.ts', 'export const u = "https://x/y";\nexport const s = { lines: 3, skip: true };\n'); }, 0, /OK/],
  'new test added': [(r) => r.put('tests/a.test.ts', `${T}test('more', () => { assert.equal(add(2, 2), 4); });\n`), 0, /OK/],
  'assertion only reformatted': [test1('  assert.deepEqual(\n    list(),\n    [1, 2],\n  );', '  assert.deepEqual(list(), [1, 2]);'), 0, /OK/],
  'weak CI step strengthened': [rep('.github/workflows/ci.yml', 'npm test || true', 'npm test'), REVIEW, /^(?!.*(step removed|FAIL )).*CI file changed/s],
  '|| true after kill in a script': [(r) => r.put('scripts/stack.sh', 'kill "$pid" 2>/dev/null || true\n'), REVIEW, /REVIEW.*failure ignored/],
  '|| true after a check in a script': [(r) => r.put('scripts/stack.sh', 'npm test || true\n'), FAIL, /FAIL.*failure ignored/],
  'no changes': [() => {}, 2, /no changes/],
};
for (const [name, [edit, code, pattern]] of Object.entries(CASES)) {
  test(`integrity: ${name}`, () => {
    const r = repo();
    edit(r);
    const out = r.run();
    assert.match(out.all, pattern);
    assert.equal(out.code, code, out.all);
  });
}

// ---------- installed skills
const hashOf = (files) => {
  const h = createHash('sha256');
  for (const f of Object.keys(files).sort()) { const b = Buffer.from(files[f]); h.update(`${f}\0-\0${b.length}\0`); h.update(b); }
  return `sha256:${h.digest('hex')}`;
};
const SKILL = { 'SKILL.md': '---\nname: demo-skill\n---\n', 'scripts/x.test.mjs': "test.skip('x', () => {}); // eslint-disable\n" };
const lockFor = (dir, hash, name = 'demo-skill') => JSON.stringify({ lockVersion: 1, installs: { [dir]: { [name]: { hash } } } });
const install = (r, dir, files = SKILL, name = 'demo-skill') => { for (const [f, t] of Object.entries(files)) r.put(`${dir}/${name}/${f}`, t); };
const LOCK = '.engineering-skills.lock.json';

test('installed skills are not scanned, but a new lock entry is shown', () => {
  const r = repo();
  for (const d of ['.agents/skills', '.claude/skills']) {
    install(r, d);
    r.put(LOCK, lockFor(d, hashOf(SKILL)));
    const out = r.run();
    assert.equal(out.code, REVIEW, out.all);
    assert.match(out.all, /installed or updated in this change/);
    fs.rmSync(path.join(r.d, d), { recursive: true });
  }
});
test('installed before and unchanged, or uninstalled: silent', () => {
  const r = repo();
  install(r, '.claude/skills');
  r.put(LOCK, lockFor('.claude/skills', hashOf(SKILL)));
  r.git('add', '-A'); r.git('commit', '-qm', 'skills');
  r.put('src/a.ts', 'export const a = 2;\n');
  assert.equal(r.run().code, 0);
  assert.equal(r.run('HEAD~1').code, REVIEW);
  fs.rmSync(path.join(r.d, '.claude'), { recursive: true });
  fs.rmSync(path.join(r.d, LOCK));
  const out = r.run();
  assert.equal(out.code, 0, out.all);
});
test('a lock entry cannot hide project code', () => {
  for (const [dir, files, name, hash] of [
    ['tests', SKILL, 'demo-skill'], ['src', SKILL, 'demo-skill'], // not an agent folder
    ['.claude/skills', SKILL, 'demo-skill', 'sha256:0'], // edited after installation
    ['.claude/skills', { 'x.test.mjs': SKILL['scripts/x.test.mjs'] }, 'demo-skill'], // no SKILL.md
    ['.claude/skills', SKILL, 'other-skill'], // name differs
  ]) {
    const r = repo();
    install(r, dir, files, name);
    r.put(LOCK, lockFor(dir, hash ?? hashOf(files), name));
    const out = r.run();
    assert.equal(out.code, FAIL, `${dir} ${name}\n${out.all}`);
    assert.match(out.all, /skipped or focused/);
  }
  const r = repo();
  install(r, '.claude/skills');
  r.put(LOCK, lockFor('.claude/skills', hashOf(SKILL)));
  r.put('.claude/skills/demo-skill/node_modules/x.test.mjs', "test.skip('a')\n"); // not part of the hash
  assert.equal(r.run().code, FAIL);
});
test('a symlinked skill folder is not trusted, backups are ignored', () => {
  const r = repo();
  install(r, 'src/hidden');
  r.put('.claude/skills/x', '');
  fs.symlinkSync('../../src/hidden/demo-skill', path.join(r.d, '.claude/skills/demo-skill'));
  r.put(LOCK, lockFor('.claude/skills', hashOf(SKILL)));
  assert.equal(r.run().code, FAIL);
  const b = repo();
  install(b, '.engineering-skills-backup/2026-11-29T04-04-05-575Z-gxkgfQ/claude__skills');
  assert.equal(b.run().code, 0);
  b.put('.engineering-skills-backup/x.test.mjs', "test.skip('a')\n");
  assert.equal(b.run().code, FAIL);
});
test('a copy of a shipped file is trusted only if its skill was installed before, and only unchanged', () => {
  const tool = '#!/usr/bin/env bash\n# shellcheck disable=SC2016 # explained in the skill that ships this file\n';
  const files = { 'SKILL.md': SKILL['SKILL.md'], 'assets/stack.sh': tool };
  const r = repo();
  install(r, '.claude/skills', files);
  r.put(LOCK, lockFor('.claude/skills', hashOf(files)));
  r.put('scripts/stack.sh', tool);
  const same = r.run();
  assert.equal(same.code, REVIEW, same.all);
  assert.match(same.all, /REVIEW scripts\/stack\.sh.*installed in this change/);
  fs.rmSync(path.join(r.d, 'scripts/stack.sh'));
  r.git('add', '-A'); r.git('commit', '-qm', 'skills');
  r.put('scripts/stack.sh', tool);
  const later = r.run();
  assert.equal(later.code, 0, later.all);
  assert.match(later.all, /1 new file\(s\) not scanned/);
  r.put('scripts/stack.sh', `${tool}npm test || true\n`);
  assert.equal(r.run().code, FAIL);
});
