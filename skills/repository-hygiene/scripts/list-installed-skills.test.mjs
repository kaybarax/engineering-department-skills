// Run from the pack: node --test list-installed-skills.test.mjs (needs completion-verification beside this skill).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const helper = join(here, '../../completion-verification/scripts/installed-skills.mjs');
const hash = (files) => {
  const h = createHash('sha256');
  for (const [f, text] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) h.update(`${f}\0-\0${Buffer.byteLength(text)}\0`).update(text);
  return `sha256:${h.digest('hex')}`;
};
const SKILL = { 'SKILL.md': '---\nname: demo\n---\n', 'assets/[...p]/a.test.mjs': "it.skip('x', () => {});\n" };

function project({ lock = hash(SKILL), dir = '.claude/skills', extra = {}, commit = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'skills-'));
  const put = (f, text) => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), text); };
  for (const [f, text] of Object.entries(SKILL)) put(`${dir}/demo/${f}`, text);
  if (lock) put('.engineering-skills.lock.json', JSON.stringify({ installs: { [dir]: { demo: { hash: lock } } } }));
  for (const [f, text] of Object.entries(extra)) put(f, text);
  mkdirSync(join(root, 'scripts'), { recursive: true });
  copyFileSync(join(here, 'list-installed-skills.mjs'), join(root, 'scripts/list-installed-skills.mjs'));
  copyFileSync(helper, join(root, 'scripts/installed-skills.mjs'));
  const git = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { stdio: 'ignore' });
  git('init', '-q');
  if (commit) { git('add', '-A'); git('commit', '-qm', 'x'); }
  return root;
}
const run = (root, ...args) => {
  const r = spawnSync(process.execPath, [join(root, 'scripts/list-installed-skills.mjs'), ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split('\n').filter(Boolean);
};

test('lists a genuine skill, escaped for globs, also before the first commit', () => {
  for (const commit of [true, false]) {
    const root = project({ commit });
    assert.equal(run(root).length, 2);
    assert.deepEqual(run(root, '--others'), []);
    assert.ok(run(root, '--format', 'glob').includes('.claude/skills/demo/assets/\\[...p\\]/a.test.mjs'));
  }
});
const hidden = {
  'no lock entry': { lock: null },
  'wrong hash': { lock: `sha256:${'0'.repeat(64)}` },
  'file added to the skill': { extra: { '.claude/skills/demo/extra.test.mjs': 'x' } },
  'file edited': { extra: { '.claude/skills/demo/assets/[...p]/a.test.mjs': 'x' } },
  'folder the installer never uses': { dir: 'src' },
};
for (const [name, options] of Object.entries(hidden)) {
  test(`excludes nothing: ${name}`, () => {
    const root = project(options);
    assert.deepEqual(run(root), []);
    if (options.dir !== 'src') assert.ok(run(root, '--others').length >= 2);
  });
}
test('a project skill beside a genuine one stays project code', () => {
  const root = project({ extra: { '.claude/skills/mine/a.test.mjs': 'x' } });
  assert.equal(run(root).length, 2);
  assert.deepEqual(run(root, '--others'), ['.claude/skills/mine/a.test.mjs']);
});
test('a symlinked skill folder is not trusted', () => {
  const root = project();
  const other = project({ lock: null, dir: 'real' });
  mkdirSync(join(root, '.agents'), { recursive: true });
  symlinkSync(join(other, 'real'), join(root, '.agents/skills'));
  const lock = JSON.parse(readFileSync(join(root, '.engineering-skills.lock.json'), 'utf8'));
  lock.installs['.agents/skills'] = { demo: { hash: hash(SKILL) } };
  writeFileSync(join(root, '.engineering-skills.lock.json'), JSON.stringify(lock));
  assert.equal(run(root).filter((f) => f.startsWith('.agents')).length, 0);
});

test('--copies lists exact copies of genuine installed files, and nothing else', () => {
  const asset = `${'// shipped asset '.repeat(5)}\n`;
  const files = { ...SKILL, 'assets/tool.mjs': asset };
  const make = (lock) => project({ lock, extra: { '.claude/skills/demo/assets/tool.mjs': asset, 'scripts/tool.mjs': asset, 'scripts/(a)/tool.mjs': asset, 'scripts/edited.mjs': `${asset}// mine\n`, 'src/app.mjs': 'export const a = 1; // some project code that is long enough\n' } });
  assert.deepEqual(run(make(hash(files)), '--copies').sort(), ['/scripts/\\(a\\)/tool.mjs', '/scripts/tool.mjs']);
  assert.deepEqual(run(make(hash(SKILL)), '--copies'), []); // folder does not match the lock
  assert.deepEqual(run(make(null), '--copies'), []);
});
