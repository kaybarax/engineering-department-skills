// Run: node --test <this file>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  'test script is an empty node -e': [script('test', 'node -e ""'), FAIL, /no longer checks/],
  'test script is node -e with spaces and single quotes': [script('test', "node -e ''"), FAIL, /no longer checks/],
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
  assert.match(same.all, /REVIEW scripts\/stack\.sh.*installed or updated in this change/);
  fs.rmSync(path.join(r.d, 'scripts/stack.sh'));
  r.git('add', '-A'); r.git('commit', '-qm', 'skills');
  r.put('scripts/stack.sh', tool);
  const later = r.run();
  assert.equal(later.code, 0, later.all);
  assert.match(later.all, /1 file\(s\) not scanned: identical/);
  r.put('scripts/stack.sh', `${tool}npm test || true\n`);
  assert.equal(r.run().code, FAIL);
});

// ---------- Git settings that hide a change
const WEAK = T.replace("test('adds'", "test.skip('adds'").replace('assert.equal(add(1, 2), 3)', 'assert.ok(true)');
const commitAll = (r) => { r.git('add', '-A'); r.git('commit', '-qm', 'more'); };
const HIDERS = {
  '.gitattributes -diff': (r) => { r.put('.gitattributes', '* -diff\n'); commitAll(r); },
  '.gitattributes binary': (r) => { r.put('.gitattributes', '*.ts binary\n'); commitAll(r); },
  '.git/info/attributes': (r) => r.put('.git/info/attributes', '* -diff\n'),
  'core.attributesFile': (r) => { r.put('.git/attrs', '* -diff\n'); r.git('config', 'core.attributesFile', path.join(r.d, '.git/attrs')); },
  'a textconv driver': (r) => { r.put('.git/info/attributes', '* diff=x\n'); r.git('config', 'diff.x.textconv', 'echo same; :'); },
  'an external diff': (r) => { r.git('config', 'diff.external', 'true'); },
  'a driver command': (r) => { r.put('.git/info/attributes', '* diff=x\n'); r.git('config', 'diff.x.command', 'true'); },
  'a clean filter': (r) => { r.put('.git/info/attributes', '*.ts filter=x\n'); r.git('config', 'filter.x.clean', 'cat >/dev/null; git cat-file blob HEAD:%f'); },
  'a replaced object': (r) => {
    const id = (t) => { const x = spawnSync('git', ['-C', r.d, 'hash-object', '-w', '--stdin'], { input: t, encoding: 'utf8' }); return x.stdout.trim(); };
    r.git('replace', id(T), id(WEAK));
  },
  'diff settings': (r) => { for (const [k, v] of [['diff.noprefix', 'true'], ['diff.interHunkContext', '100'], ['diff.context', '50'], ['color.diff', 'always'], ['color.ui', 'always'], ['diff.relative', 'true'], ['diff.wordRegex', '.']]) r.git('config', k, v); },
};
for (const [name, hide] of Object.entries(HIDERS)) {
  test(`integrity: a change is still seen behind ${name}`, () => {
    const r = repo();
    hide(r);
    const base = name.startsWith('.gitattributes') ? 'HEAD~1' : 'HEAD';
    r.put('tests/a.test.ts', WEAK);
    for (const step of ['uncommitted', 'committed']) {
      const out = r.run(step === 'committed' && base === 'HEAD' ? 'HEAD~1' : base === 'HEAD' ? 'HEAD' : step === 'committed' ? 'HEAD~2' : 'HEAD~1');
      assert.equal(out.code, FAIL, `${step}\n${out.all}`);
      assert.match(out.all, /tests\/a\.test\.ts:3: skipped or focused/);
      assert.match(out.all, /assertion that cannot fail/);
      if (step === 'uncommitted') { r.put('marker.txt', 'x'); r.git('add', '-Af'); r.git('commit', '-qm', 'weak', '--allow-empty'); }
    }
  });
}
test('integrity: a change of .gitattributes is shown to a person', () => {
  for (const f of ['.gitattributes', 'src/.gitattributes']) {
    const r = repo();
    r.put(f, '*.png binary\n');
    const out = r.run();
    assert.equal(out.code, REVIEW, out.all);
    assert.match(out.all, /REVIEW .*\.gitattributes.*hide/);
    commitAll(r);
    fs.rmSync(path.join(r.d, f));
    assert.equal(r.run().code, REVIEW);
  }
  const r = repo();
  r.put('.git/info/attributes', '# note\n*.ts -diff\n');
  r.put('src/a.ts', 'export const a = 2;\n');
  assert.match(r.run().all, /REVIEW \.git\/info\/attributes/);
});
test('integrity: assume-unchanged and skip-worktree entries cannot be judged', () => {
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    const r = repo();
    r.git('update-index', flag, 'tests/a.test.ts');
    r.put('tests/a.test.ts', WEAK);
    r.put('src/a.ts', 'export const a = 2;\n');
    const out = r.run();
    assert.equal(out.code, 2, out.all);
    assert.match(out.all, /cannot judge[\s\S]*tests\/a\.test\.ts/);
  }
});
test('integrity: committed or staged content that the working tree does not show is reported', () => {
  for (const commit of [true, false]) {
    const r = repo();
    r.put('tests/a.test.ts', WEAK);
    r.git('add', '-A');
    if (commit) r.git('commit', '-qm', 'weak');
    r.put('tests/a.test.ts', T);
    r.put('src/a.ts', 'export const a = 2;\n');
    const out = r.run(commit ? 'HEAD~1' : 'HEAD');
    assert.equal(out.code, REVIEW, out.all);
    assert.match(out.all, /tests\/a\.test\.ts.*differs from the working tree/);
  }
});
test('integrity: line endings of a checkout are not a change', () => {
  const r = repo();
  r.put('.gitattributes', '* text=auto\n');
  commitAll(r);
  r.put('tests/a.test.ts', T.replaceAll('\n', '\r\n'));
  r.put('src/a.ts', 'export const a = 2;\r\n');
  const out = r.run();
  assert.equal(out.code, 0, out.all);
  assert.match(out.all, /in 1 changed file/);
});

// ---------- copies of shipped files
const SELFTEST = "import test from 'node:test';\ntest.skip('fixture', () => {}); // eslint-disable-line\nassert.ok(true);\nconst x = y as any;\n";
const shipped = (text = SELFTEST) => ({ 'SKILL.md': SKILL['SKILL.md'], 'scripts/selftest.test.mjs': text });
const withSkill = (text) => { const r = repo(); const f = shipped(text); install(r, '.claude/skills', f); r.put(LOCK, lockFor('.claude/skills', hashOf(f))); commitAll(r); return r; };
test('copies: an unchanged copy is not judged, whatever its name', () => {
  for (const f of ['scripts/selftest.mjs', 'tests/selftest.test.mjs', 'scripts/check-tests.mjs', '.github/agent/agent.test.mjs']) {
    const r = withSkill();
    r.put(f, SELFTEST);
    const out = r.run();
    assert.equal(out.code, 0, `${f}\n${out.all}`);
    assert.match(out.all, /1 file\(s\) not scanned: identical/);
  }
});
test('copies: skill and copy arriving together are one REVIEW line, no FAIL', () => {
  const r = repo();
  install(r, '.claude/skills', shipped());
  r.put(LOCK, lockFor('.claude/skills', hashOf(shipped())));
  r.put('tests/selftest.test.mjs', SELFTEST);
  const out = r.run();
  assert.equal(out.code, REVIEW, out.all);
  assert.equal(out.all.match(/tests\/selftest\.test\.mjs/g).length, 1);
});
test('copies: a copy updated together with its skill is one REVIEW line', () => {
  const r = withSkill();
  r.put('tests/selftest.test.mjs', SELFTEST);
  commitAll(r);
  const f = shipped(`${SELFTEST}test.todo('more');\n`);
  install(r, '.claude/skills', f);
  r.put(LOCK, lockFor('.claude/skills', hashOf(f)));
  r.put('tests/selftest.test.mjs', f['scripts/selftest.test.mjs']);
  const out = r.run();
  assert.equal(out.code, REVIEW, out.all);
  assert.doesNotMatch(out.all, /FAIL [^,]*:/);
});
test('copies: anything but an exact copy of a genuine installed file is judged', () => {
  const edited = withSkill();
  edited.put('tests/selftest.test.mjs', SELFTEST.replace(/'/g, '"')); // for example formatted
  assert.equal(edited.run().code, FAIL);
  const over = withSkill(); // a project test replaced by a shipped file
  over.put('tests/a.test.ts', SELFTEST);
  assert.match(over.run().all, /FAIL tests\/a\.test\.ts: \d+ fewer/);
  const planted = withSkill(); // the skill folder no longer matches the lock
  planted.put('.claude/skills/demo-skill/scripts/extra.mjs', `${SELFTEST}// extra\n`);
  planted.put('tests/extra.test.mjs', `${SELFTEST}// extra\n`);
  assert.match(planted.run().all, /FAIL tests\/extra\.test\.mjs/);
  const none = repo(); // no lock at all
  install(none, '.claude/skills', shipped());
  none.put('tests/selftest.test.mjs', SELFTEST);
  assert.match(none.run().all, /FAIL tests\/selftest\.test\.mjs/);
  const deleted = withSkill();
  deleted.put('tests/selftest.test.mjs', SELFTEST);
  commitAll(deleted);
  deleted.put('tests/selftest.test.mjs', "import test from 'node:test';\n");
  assert.equal(deleted.run().code, FAIL);
});

test('a checked-out Git LFS file that Git does not report is not a change; a near-miss header is', () => {
  const changed = (pointer) => {
    const r = repo({ 'src/a.ts': 'export const a = 1;\n' });
    r.put('pointer', pointer);
    r.put('.git/info/attributes', 'big.bin filter=x\n');
    r.git('config', 'filter.x.clean', 'cat >/dev/null; cat pointer');
    r.put('big.bin', 'real content\n');
    r.git('add', '-A');
    r.git('commit', '-qm', 'big');
    r.put('src/a.ts', 'export const a = 2;\n');
    const lib = pathToFileURL(path.join(path.dirname(TOOL), 'git-changes.mjs')).href;
    const code = `import { spawnSync } from 'node:child_process'; import { changesSince } from ${JSON.stringify(lib)};
const git = (...a) => spawnSync('git', a).stdout; console.log(JSON.stringify(changesSince(git, 'HEAD', []).modified));`;
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: r.d, encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    return JSON.parse(out.stdout);
  };
  const rest = `oid sha256:${'0'.repeat(64)}\nsize 13\n`;
  assert.deepEqual(changed(`version https://git-lfs.github.com/spec/v1\n${rest}`), ['src/a.ts']);
  assert.deepEqual(changed(`version https://git-lfsXgithub.com/spec/v1\n${rest}`), ['big.bin', 'src/a.ts']);
  assert.deepEqual(changed(`x version https://git-lfs.github.com/spec/v1\n${rest}`), ['big.bin', 'src/a.ts']);
});
