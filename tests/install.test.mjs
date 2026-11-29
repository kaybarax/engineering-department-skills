import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashDir } from '../scripts/lib/skills.mjs';
import { INDEX_END, INDEX_START, setBlock } from '../scripts/lib/installer.mjs';
import { exec, inst, makeRepo, put, putSkill, read, rebuild, standard, tmp } from './helpers.mjs';

const DEPS = ['agent-working-agreement', 'engineering-contract', 'software-engineering-architecture-patterns'];
const SKILL = '.agents/skills/demo-skill/SKILL.md';
const LOCK = '.engineering-skills.lock.json';
const lockOf = (t) => JSON.parse(read(t, LOCK));

/** Every file and its content, to prove that nothing changed. */
function snapshot(dir, base = '') {
  const out = {};
  for (const e of readdirSync(join(dir, base), { withFileTypes: true })) {
    const rel = join(base, e.name);
    if (e.isDirectory()) { out[`${rel}/`] = ''; Object.assign(out, snapshot(dir, rel)); } else out[rel] = e.isSymbolicLink() ? 'link' : read(dir, rel);
  }
  return out;
}
function setup() {
  const root = makeRepo();
  const t = tmp('eds-target-');
  put(t, 'src/app.txt', 'mine');
  return { root, t, run: (...a) => inst(root, ...a, '--target', t) };
}

test('M-05: one skill brings everything it requires', () => {
  const { t, run } = setup();
  const r = run('--skill', 'demo-skill');
  assert.equal(r.code, 0, r.all);
  for (const n of ['demo-skill', ...DEPS]) assert.ok(existsSync(join(t, '.agents/skills', n, 'SKILL.md')), n);
  assert.equal(read(t, 'src/app.txt'), 'mine');
  assert.ok(!existsSync(join(t, 'package.json')));
});

test('M-06: unknown skills, bundles, agents, commands and options fail without writing', () => {
  const { t, run } = setup();
  const before = snapshot(t);
  for (const args of [['--skill', 'nope'], ['--skill', 'demo-skill', '--skill', 'nope'], ['--bundle', 'nope'], ['--skill', 'demo-skill', '--agent', 'nope'], ['--skill', 'demo-skill', '--wat'], []]) {
    const r = run(...args);
    assert.equal(r.code, 2, `${args}: ${r.all}`);
  }
  assert.equal(run('frobnicate').code, 2);
  assert.deepEqual(snapshot(t), before);
});

test('M-07: local edits are never overwritten without --force, and --force keeps a backup', () => {
  const { root, t, run } = setup();
  run('--skill', 'demo-skill');
  put(t, SKILL, 'my edits');
  const before = snapshot(t);
  const r = run('--skill', 'demo-skill');
  assert.equal(r.code, 1);
  assert.match(r.err, /was edited locally; not overwritten/);
  assert.deepEqual(snapshot(t), before);

  const f = run('--skill', 'demo-skill', '--force');
  assert.equal(f.code, 0, f.all);
  assert.equal(read(t, SKILL), read(root, 'skills/demo-skill/SKILL.md'));
  const [stamp] = readdirSync(join(t, '.engineering-skills-backup')).filter((f) => f !== '.gitignore');
  assert.equal(read(t, `.engineering-skills-backup/${stamp}/agents__skills/demo-skill/SKILL.md`), 'my edits');
});

test('M-07: extra files count as edits, and foreign folders are protected', () => {
  const { t, run } = setup();
  run('--skill', 'demo-skill');
  put(t, '.agents/skills/demo-skill/references/mine.md', 'x');
  assert.equal(run('--skill', 'demo-skill').code, 1);
  const b = setup();
  put(b.t, SKILL, 'someone else\'s skill');
  const r = b.run('--skill', 'demo-skill');
  assert.equal(r.code, 1);
  assert.match(r.err, /was not installed by this tool/);
  assert.equal(read(b.t, SKILL), 'someone else\'s skill');
  assert.ok(!existsSync(join(b.t, LOCK)));
});

test('M-08: traversal in --skill, --bundle and --dest is refused', () => {
  const { t, run } = setup();
  put(t, 'scripts/keep.sh', 'keep');
  const before = snapshot(t);
  for (const n of ['../scripts', '..', '.', 'a/b', '/etc', 'Demo', 'a--b', '-a', 'a_b']) {
    assert.equal(run('--skill', n, '--dest', 'src').code, 2, n);
    assert.equal(run('--bundle', n).code, 2, n);
  }
  for (const d of ['../out', '/tmp/x', '.', 'a/../b', './a', 'a//b', '.git', '.git/skills', '.GIT/x', 'a\\b']) assert.equal(run('--skill', 'demo-skill', '--dest', d).code, 2, d);
  assert.deepEqual(snapshot(t), before);
});

test('M-08: symlinks cannot redirect writes outside the target', () => {
  for (const link of ['.agents', '.agents/skills']) {
    const { t, run } = setup();
    const outside = tmp('eds-outside-');
    if (link.includes('/')) mkdirSync(join(t, '.agents'));
    symlinkSync(outside, join(t, link));
    const r = run('--skill', 'demo-skill');
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /outside the target/);
    assert.deepEqual(readdirSync(outside), []);
  }
  const { t, run } = setup();
  symlinkSync(join(t, 'nowhere'), join(t, '.agents'));
  assert.match(run('--skill', 'demo-skill').err, /broken symbolic link/);
});

test('M-08: symlinked skill folder, AGENTS.md and .git are refused', () => {
  const a = setup();
  const outside = tmp();
  mkdirSync(join(a.t, '.agents/skills'), { recursive: true });
  symlinkSync(outside, join(a.t, '.agents/skills/demo-skill'));
  const r = a.run('--skill', 'demo-skill', '--force');
  assert.equal(r.code, 1);
  assert.match(r.err, /not a regular folder/);
  assert.deepEqual(readdirSync(outside), []);

  const b = setup();
  put(outside, 'victim.md', 'victim');
  symlinkSync(join(outside, 'victim.md'), join(b.t, 'AGENTS.md'));
  assert.equal(b.run('--skill', 'demo-skill').code, 1);
  assert.equal(read(outside, 'victim.md'), 'victim');
  assert.ok(!existsSync(join(b.t, '.agents')), 'nothing is installed when the index cannot be written');

  const c = setup();
  mkdirSync(join(c.t, '.git'));
  symlinkSync('.git', join(c.t, 'x'));
  assert.match(c.run('--skill', 'demo-skill', '--dest', 'x/skills').err, /inside \.git/);
});

test('M-09: missing values print usage and exit 2', () => {
  const { root, t } = setup();
  for (const args of [['--target'], ['--target', t, '--skill'], ['--target', '--skill', 'demo-skill'], ['--target', t, '--skill', ''], ['--skill', 'demo-skill'], ['--target', join(t, 'missing'), '--skill', 'demo-skill'], ['--target', t, '--target', t, '--skill', 'demo-skill']]) {
    const r = inst(root, ...args);
    assert.equal(r.code, 2, `${args}: ${r.all}`);
    assert.match(r.err, /Usage:/);
    assert.doesNotMatch(r.err, /unbound variable/);
  }
  assert.equal(inst(root, '--help').code, 0);
});

test('M-10: a missing Node gives a clear message', () => {
  const { root, t } = setup();
  const r = exec('/bin/bash', [join(root, 'scripts/install-skills.sh'), '--target', t, '--skill', 'demo-skill'], { PATH: '/usr/bin:/bin' });
  if (r.code === 0) return; // a system Node is on the minimal path
  assert.match(r.err, /Node\.js 20 or newer is required/);
});

test('M-11: lock file, index block, update and uninstall round trip', () => {
  const { root, t, run } = setup();
  const original = '# My project\n\nKeep this.\n';
  put(t, 'AGENTS.md', original);
  const start = snapshot(t);
  assert.equal(run('--skill', 'demo-skill').code, 0);
  const lock = lockOf(t);
  assert.equal(lock.source.version, '1.2.3');
  const entry = lock.installs['.agents/skills']['demo-skill'];
  assert.match(entry.hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(entry.reason, 'requested');
  assert.equal(lock.installs['.agents/skills']['engineering-contract'].reason, 'dependency');
  const agents = read(t, 'AGENTS.md');
  assert.ok(agents.startsWith(original));
  assert.match(agents, /`demo-skill`/);

  const again = snapshot(t);
  assert.equal(run('--skill', 'demo-skill').code, 0);
  assert.deepEqual(snapshot(t), again, 'second install changes nothing');

  putSkill(root, 'demo-skill', standard('demo-skill', { extra: 'New text.' }));
  const u = run('update');
  assert.equal(u.code, 0, u.all);
  assert.match(read(t, SKILL), /New text/);
  assert.equal(lockOf(t).installs['.agents/skills']['demo-skill'].reason, 'requested');

  const x = run('uninstall', '--skill', 'demo-skill');
  assert.equal(x.code, 0, x.all);
  assert.deepEqual(snapshot(t), start, 'uninstall restores the project exactly');
});

test('update skips edited skills, updates the rest and exits 1; --force replaces with backup', () => {
  const { root, t, run } = setup();
  put(root, 'shared/working-rules.md', read(root, 'shared/working-rules.md'));
  run('--skill', 'demo-skill');
  put(t, SKILL, 'edited');
  putSkill(root, 'agent-working-agreement', `${read(root, 'skills/agent-working-agreement/SKILL.md')}\nNewer.\n`);
  const r = run('update');
  assert.equal(r.code, 1);
  assert.equal(read(t, SKILL), 'edited');
  assert.match(read(t, '.agents/skills/agent-working-agreement/SKILL.md'), /Newer/);
  assert.equal(run('update', '--force').code, 0);
  assert.notEqual(read(t, SKILL), 'edited');
});

test('update restores missing skills, adds new requirements and reports removed ones', () => {
  const { root, t, run } = setup();
  run('--skill', 'demo-skill');
  rmSync(join(t, '.agents/skills/demo-skill'), { recursive: true });
  putSkill(root, 'extra-skill', standard('extra-skill'));
  putSkill(root, 'demo-skill', standard('demo-skill', { requires: `${DEPS.join(' ')} extra-skill` }));
  assert.equal(run('update').code, 0);
  assert.ok(existsSync(join(t, SKILL)));
  assert.ok(existsSync(join(t, '.agents/skills/extra-skill/SKILL.md')));
  putSkill(root, 'demo-skill', standard('demo-skill'));
  rmSync(join(root, 'skills/extra-skill'), { recursive: true });
  const r = run('update');
  assert.match(r.err, /extra-skill no longer exists upstream/);
  assert.ok(existsSync(join(t, '.agents/skills/extra-skill/SKILL.md')));
  assert.equal(run('update', '--skill', 'nope').code, 2);
});

test('update without a lock file fails', () => assert.equal(setup().run('update').code, 2));

test('uninstall keeps edited skills, needed skills and foreign skills', () => {
  const { t, run } = setup();
  run('--skill', 'demo-skill');
  put(t, '.agents/skills/mine/SKILL.md', 'mine');
  const needed = run('uninstall', '--skill', 'engineering-contract');
  assert.equal(needed.code, 1);
  assert.match(needed.err, /required by/);
  assert.equal(run('uninstall', '--skill', 'mine').code, 2);
  put(t, SKILL, 'edited');
  const r = run('uninstall', '--all');
  assert.equal(r.code, 1);
  assert.match(r.err, /demo-skill was edited locally .*not removed/);
  assert.equal(read(t, SKILL), 'edited');
  assert.equal(read(t, '.agents/skills/mine/SKILL.md'), 'mine');
  for (const n of DEPS) assert.ok(existsSync(join(t, '.agents/skills', n)), `${n} is still required by the kept skill`);
  assert.deepEqual(Object.keys(lockOf(t).installs['.agents/skills']), ['agent-working-agreement', 'demo-skill', ...DEPS.slice(1)]);
});

test('uninstall keeps dependencies another skill still needs', () => {
  const { root, t, run } = setup();
  putSkill(root, 'extra-skill', standard('extra-skill'));
  run('--skill', 'demo-skill', '--skill', 'extra-skill');
  assert.equal(run('uninstall', '--skill', 'demo-skill').code, 0);
  assert.ok(!existsSync(join(t, SKILL)));
  for (const n of ['extra-skill', ...DEPS]) assert.ok(existsSync(join(t, '.agents/skills', n)), n);
  assert.doesNotMatch(read(t, 'AGENTS.md'), /demo-skill/);
});

test('a tampered lock file cannot point outside the target', () => {
  const { t, run } = setup();
  put(t, 'src/skills/x/SKILL.md', 'x');
  for (const installs of [{ '../out': { a: { hash: 'h' } } }, { '.agents/skills': { '../../src': { hash: 'h' } } }, { '.git/x': {} }, { '.agents/skills': { a: {} } }]) {
    put(t, LOCK, JSON.stringify({ lockVersion: 1, installs }));
    const r = run('uninstall', '--all');
    assert.notEqual(r.code, 0, JSON.stringify(installs));
    assert.equal(read(t, 'src/app.txt'), 'mine');
  }
  put(t, LOCK, '{');
  assert.match(run('update').err, /not valid JSON/);
  put(t, LOCK, '{"lockVersion":9,"installs":{}}');
  assert.match(run('--skill', 'demo-skill').err, /unsupported format/);
});

test('M-12: --agent maps to the folder each harness reads', () => {
  const map = { claude: '.claude/skills', copilot: '.github/skills' };
  for (const a of ['claude', 'codex', 'antigravity', 'cursor', 'devin', 'windsurf', 'gemini', 'copilot', 'opencode']) {
    const { t, run } = setup();
    const r = run('--skill', 'demo-skill', '--agent', a);
    assert.equal(r.code, 0, r.all);
    assert.deepEqual(Object.keys(lockOf(t).installs), [map[a] ?? '.agents/skills'], a);
    assert.equal(existsSync(join(t, 'CLAUDE.md')), a === 'claude');
    assert.equal(existsSync(join(t, 'GEMINI.md')), a === 'gemini');
    assert.equal(/reads \.claude\/skills/.test(r.out), a !== 'claude');
  }
  const { t, run } = setup();
  const before = snapshot(t);
  assert.equal(run('--skill', 'demo-skill', '--agent', 'all').code, 0);
  assert.deepEqual(Object.keys(lockOf(t).installs), ['.agents/skills', '.claude/skills', '.github/skills']);
  assert.equal(run('uninstall', '--all').code, 0);
  assert.deepEqual(snapshot(t), before);
  assert.equal(run('--skill', 'demo-skill', '--agent', 'claude', '--dest', 'x').code, 2);
});

test('pointers: existing content, existing import and symlinked CLAUDE.md are respected', () => {
  const a = setup();
  put(a.t, 'CLAUDE.md', '# Mine\n');
  a.run('--skill', 'demo-skill', '--agent', 'claude');
  assert.ok(read(a.t, 'CLAUDE.md').startsWith('# Mine\n\n'));
  assert.match(read(a.t, 'CLAUDE.md'), /^@AGENTS\.md$/m);
  a.run('uninstall', '--all');
  assert.equal(read(a.t, 'CLAUDE.md'), '# Mine\n');

  const b = setup();
  put(b.t, 'CLAUDE.md', '# Mine\n@AGENTS.md\n');
  b.run('--skill', 'demo-skill', '--agent', 'claude');
  assert.equal(read(b.t, 'CLAUDE.md'), '# Mine\n@AGENTS.md\n');

  const c = setup();
  put(c.t, 'AGENTS.md', '# Shared\n');
  symlinkSync('AGENTS.md', join(c.t, 'CLAUDE.md'));
  assert.equal(c.run('--skill', 'demo-skill', '--agent', 'claude').code, 0);
  assert.equal(read(c.t, 'CLAUDE.md').split(INDEX_START).length, 2);
});

test('a .claude/skills symlink to .agents/skills is installed once', () => {
  const { t, run } = setup();
  mkdirSync(join(t, '.agents/skills'), { recursive: true });
  mkdirSync(join(t, '.claude'));
  symlinkSync('../.agents/skills', join(t, '.claude/skills'));
  const r = run('--skill', 'demo-skill', '--agent', 'codex', '--agent', 'claude');
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(Object.keys(lockOf(t).installs), ['.agents/skills']);
  assert.ok(existsSync(join(t, '.claude/skills/demo-skill/SKILL.md')));
});

test('index block keeps content on both sides and refuses malformed markers', () => {
  const { t, run } = setup();
  put(t, 'AGENTS.md', `top\n${INDEX_START}\nold\n${INDEX_END}\nbottom, no newline`);
  run('--skill', 'demo-skill');
  const text = read(t, 'AGENTS.md');
  assert.ok(text.startsWith('top\n') && text.endsWith('\nbottom, no newline') && !text.includes('old'));
  const b = setup();
  put(b.t, 'AGENTS.md', `${INDEX_START}\nno end\n`);
  const r = b.run('--skill', 'demo-skill');
  assert.equal(r.code, 1);
  assert.match(r.err, /malformed/);
  assert.ok(!existsSync(join(b.t, '.agents')));
  assert.throws(() => setBlock(`${INDEX_END}${INDEX_START}`, 'x', 'f'));
  assert.equal(setBlock('a\r\n', 'B\nC', 'f'), 'a\r\n\r\nB\r\nC\r\n');
});

test('--dry-run writes nothing for every command', () => {
  const { root, t, run } = setup();
  const before = snapshot(t);
  const r = run('--skill', 'demo-skill', '--dry-run');
  assert.equal(r.code, 0);
  assert.match(r.out, /\[dry-run\] install \.agents\/skills\/demo-skill/);
  assert.match(r.out, /\[dry-run\] create AGENTS\.md/);
  assert.deepEqual(snapshot(t), before);
  run('--skill', 'demo-skill');
  putSkill(root, 'demo-skill', standard('demo-skill', { extra: 'x' }));
  const installed = snapshot(t);
  run('update', '--dry-run');
  run('uninstall', '--all', '--dry-run');
  assert.deepEqual(snapshot(t), installed);
});

test('H-02: warns when the listing budget is exceeded, counting skills already there', () => {
  const { root, t, run } = setup();
  assert.doesNotMatch(run('--skill', 'demo-skill').err, /characters of names/);
  for (let i = 0; i < 60; i += 1) putSkill(root, `bulk-${i}`, standard(`bulk-${i}`, { descriptionLine: `description: "Use when bulk ${i} ${'x'.repeat(180)}"` }));
  rebuild(root);
  const r = run('--all');
  assert.equal(r.code, 0);
  assert.match(r.err, /lists 64 skills, about \d+ characters/);
  const b = setup();
  for (let i = 0; i < 60; i += 1) put(b.t, `.agents/skills/own-${i}/SKILL.md`, `---\nname: own-${i}\ndescription: "${'y'.repeat(180)}"\n---\n`);
  assert.match(b.run('--skill', 'demo-skill').err, /characters of names/);
});

test('bundles, repeated options, executable bits and spaces in the target path', () => {
  const root = makeRepo();
  chmodSync(join(root, 'skills/demo-skill/scripts/run.sh'), 0o755);
  const t = join(tmp(), 'my project');
  mkdirSync(t);
  assert.equal(inst(root, '--target', t, '--bundle', 'demo', '--skill', 'demo-skill').code, 0);
  assert.ok(statSync(join(t, '.agents/skills/demo-skill/scripts/run.sh')).mode & 0o111);
  assert.ok(!readdirSync(t).some((f) => f.includes('staging') || f.includes('.tmp-')));
});

test('broken sources and this repository as target are refused', () => {
  const { root, t, run } = setup();
  assert.equal(inst(root, '--target', root, '--skill', 'demo-skill').code, 2);
  assert.equal(inst(root, '--target', join(root, 'skills'), '--skill', 'demo-skill').code, 2);
  put(root, 'skills/half-done/notes.md', 'x');
  assert.equal(run('--skill', 'half-done').code, 2);
  assert.equal(inst(root, '--target', tmp(), '--all').code, 0, '--all skips a folder without SKILL.md');
  putSkill(root, 'demo-skill', standard('demo-skill', { top: ['license: [x]'] }));
  assert.match(run('--skill', 'demo-skill').err, /"demo-skill" is not valid/);
  putSkill(root, 'demo-skill', standard('demo-skill', { requires: 'gone-skill' }));
  assert.match(run('--skill', 'demo-skill').err, /requires unknown skill "gone-skill"/);
  putSkill(root, 'demo-skill', standard('demo-skill'));
  symlinkSync('/etc/hosts', join(root, 'skills/demo-skill/link'));
  assert.equal(run('--skill', 'demo-skill').code, 1);
  put(root, 'bundles/bad.json', JSON.stringify({ name: 'bad', skills: ['../x'] }));
  assert.equal(run('--bundle', 'bad').code, 1);
  assert.ok(!existsSync(join(t, '.agents')));
});

// ---------- field-test findings
const ORIGINALS = {
  'no newline at the end': '# Notes\n\ttab  \nlast',
  'one newline': 'a\n',
  'blank line at the end': 'a\n\n',
  'many blank lines': 'a\n\n\n\n',
  'CRLF': '# Claude notes\r\n\r\nAnswer.\r\n',
  'CRLF without end': 'a\r\nb',
  'mixed line endings': 'a\r\nb\r\nc\n',
  'only blank': '\n \n',
  empty: '',
  'byte order mark': '﻿# a\n',
  'bytes that are not UTF-8': Buffer.from([0x23, 0x20, 0xff, 0xfe, 0xc3, 0x28, 0x0a, 0xe9]),
};
for (const [name, text] of Object.entries(ORIGINALS)) {
  test(`16, 17, C: index keeps line endings and uninstall restores the bytes: ${name}`, () => {
    const { root, t, run } = setup();
    const raw = (f) => readFileSync(join(t, f));
    for (const f of ['AGENTS.md', 'CLAUDE.md']) writeFileSync(join(t, f), text);
    const original = raw('AGENTS.md');
    assert.equal(run('--skill', 'demo-skill', '--agent', 'claude').code, 0);
    for (const f of ['AGENTS.md', 'CLAUDE.md']) assert.deepEqual(raw(f).subarray(0, original.length), original, f);
    if (name.startsWith('CRLF')) for (const f of ['AGENTS.md', 'CLAUDE.md']) assert.doesNotMatch(raw(f).toString('latin1'), /[^\r]\n/, f);
    putSkill(root, 'demo-skill', standard('demo-skill', { meta: { department: 'security' } }));
    assert.equal(run('update').code, 0);
    if (name.startsWith('CRLF')) assert.doesNotMatch(raw('AGENTS.md').toString('latin1'), /[^\r]\n/);
    assert.equal(run('uninstall', '--all').code, 0);
    for (const f of ['AGENTS.md', 'CLAUDE.md']) assert.deepEqual(raw(f), original, f);
  });
}

test('17: text added after the block survives uninstall', () => {
  const { t, run } = setup();
  put(t, 'AGENTS.md', 'mine');
  run('--skill', 'demo-skill');
  put(t, 'AGENTS.md', `${read(t, 'AGENTS.md')}later\n`);
  run('uninstall', '--all');
  assert.equal(read(t, 'AGENTS.md'), 'mine\n\nlater\n');
});

test('17: the index of a kept edited skill names nothing that is gone; --force removes it with a backup', () => {
  const { t, run } = setup();
  put(t, 'AGENTS.md', 'mine');
  run('--skill', 'demo-skill');
  put(t, SKILL, `${read(t, SKILL)}\nedited\n`);
  const dry = run('uninstall', '--all', '--force', '--dry-run');
  assert.equal(dry.code, 0, dry.all);
  assert.match(read(t, SKILL), /edited/);
  assert.equal(run('uninstall', '--all').code, 1);
  for (const m of read(t, 'AGENTS.md').matchAll(/`([a-z]+(?:-[a-z]+)+)`/g)) assert.ok(existsSync(join(t, '.agents/skills', m[1])), m[1]);
  const r = run('uninstall', '--all', '--force');
  assert.equal(r.code, 0, r.all);
  assert.equal(read(t, 'AGENTS.md'), 'mine');
  assert.ok(!existsSync(join(t, '.agents')) && !existsSync(join(t, LOCK)));
  const [stamp] = readdirSync(join(t, '.engineering-skills-backup')).filter((f) => f !== '.gitignore');
  assert.match(read(t, `.engineering-skills-backup/${stamp}/agents__skills/demo-skill/SKILL.md`), /edited/);
});

test('18: the backup folder ignores itself', () => {
  const { t, run } = setup();
  run('--skill', 'demo-skill');
  exec('git', ['-C', t, 'init', '-q']);
  exec('git', ['-C', t, 'add', '-A']);
  put(t, SKILL, 'edited');
  run('--skill', 'demo-skill', '--force');
  assert.equal(exec('git', ['-C', t, 'status', '--porcelain', '-uall']).out.split('\n').filter((l) => l.includes('backup')).join(), '');
  assert.ok(!existsSync(join(t, '.gitignore')));
});

test('19: installing from a source with uncommitted changes warns', () => {
  const { root, t, run } = setup();
  const git = (...a) => exec('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a]);
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x');
  assert.doesNotMatch(run('--skill', 'demo-skill').err, /uncommitted/);
  putSkill(root, 'demo-skill', standard('demo-skill', { extra: 'x' }));
  assert.match(run('update').err, /uncommitted changes/);
  assert.match(lockOf(t).source.commit, /-dirty$/);
});

test('B: files the hash does not cover are never deleted', () => {
  for (const extra of ['.git/config', 'node_modules/x/mine.js', 'assets/node_modules/y', '__pycache__/notes.txt', 'empty/']) {
    const { root, t, run } = setup();
    run('--skill', 'demo-skill');
    const p = `.agents/skills/demo-skill/${extra}`;
    if (extra.endsWith('/')) mkdirSync(join(t, p)); else put(t, p, 'mine');
    assert.equal(run('--skill', 'demo-skill').code, 0, 'nothing to write');
    const u = run('uninstall', '--skill', 'demo-skill');
    assert.equal(u.code, 1, extra);
    putSkill(root, 'demo-skill', standard('demo-skill', { extra: 'New.' }));
    assert.equal(run('update').code, 1, extra);
    assert.ok(existsSync(join(t, p)), extra);
    assert.equal(run('update', '--force').code, 0);
    const [stamp] = readdirSync(join(t, '.engineering-skills-backup')).filter((f) => f !== '.gitignore');
    assert.ok(existsSync(join(t, '.engineering-skills-backup', stamp, 'agents__skills/demo-skill', extra)), extra);
  }
  const { t, run } = setup();
  run('--skill', 'demo-skill');
  put(t, '.agents/skills/demo-skill/.DS_Store', 'x');
  put(t, '.agents/skills/demo-skill/scripts/__pycache__/a.cpython-313.pyc', 'x');
  assert.equal(run('uninstall', '--all').code, 0, 'generated files do not block');
});

test('D: a folder reached through two destinations stays while one is installed', () => {
  const { t, run } = setup();
  run('--skill', 'demo-skill', '--agent', 'claude');
  mkdirSync(join(t, '.agents'));
  renameSync(join(t, '.claude/skills'), join(t, '.agents/skills'));
  symlinkSync('../.agents/skills', join(t, '.claude/skills'));
  run('--skill', 'demo-skill', '--agent', 'codex');
  assert.deepEqual(Object.keys(lockOf(t).installs), ['.agents/skills', '.claude/skills']);
  const r = run('uninstall', '--agent', 'claude', '--all');
  assert.equal(r.code, 0, r.all);
  assert.ok(existsSync(join(t, SKILL)));
  assert.deepEqual(Object.keys(lockOf(t).installs), ['.agents/skills']);
  assert.equal(run('uninstall', '--all').code, 0);
  assert.ok(!existsSync(join(t, SKILL)));
});

test('D: destinations that differ only in case, on a case-insensitive disk', (c) => {
  const { t, run } = setup();
  run('--skill', 'demo-skill', '--agent', 'codex');
  if (!existsSync(join(t, '.AGENTS'))) { c.skip('case-sensitive disk'); return; }
  run('--skill', 'demo-skill', '--dest', '.AGENTS/skills');
  run('uninstall', '--dest', '.AGENTS/skills', '--all');
  assert.ok(existsSync(join(t, SKILL)));
});

test('E: .git anywhere in a path, targets inside .git, and reserved names are refused', () => {
  const { t, run, root } = setup();
  const before = snapshot(t);
  for (const d of ['a/.git/skills', 'sub/.GIT', '__proto__', 'x/constructor', 'prototype']) assert.equal(run('--skill', 'demo-skill', '--dest', d).code, 2, d);
  assert.deepEqual(snapshot(t), before);
  mkdirSync(join(t, '.git/hooks'), { recursive: true });
  for (const d of ['.git', '.git/hooks']) assert.equal(inst(root, '--skill', 'demo-skill', '--target', join(t, d)).code, 2, d);
  for (const installs of ['{"__proto__":{"a":{"hash":"h"}}}', '{".agents/skills":{"__proto__":{"hash":"h"}}}', '{"constructor":{"a":{"hash":"h"}}}', '{".agents/skills":{"constructor":{"hash":"h"}}}']) {
    put(t, LOCK, `{"lockVersion":1,"installs":${installs}}`);
    assert.notEqual(run('uninstall', '--all').code, 0, installs);
  }
});

test('G: a hand-written lock entry cannot delete project folders', () => {
  const { t, run } = setup();
  put(t, 'src/auth/index.js', 'mine');
  put(t, '.agents/skills/notes/a.md', 'mine');
  put(t, '.agents/skills/other/SKILL.md', '---\nname: another\n---\n');
  put(t, 'src/real/SKILL.md', '---\nname: real\n---\n');
  const h = (d) => ({ hash: hashDir(join(t, d)), reason: 'requested' });
  put(t, LOCK, JSON.stringify({ lockVersion: 1, installs: { src: { auth: h('src/auth'), real: h('src/real') }, '.agents/skills': { notes: h('.agents/skills/notes'), other: h('.agents/skills/other') } } }));
  const r = run('uninstall', '--all');
  assert.equal(r.code, 1);
  for (const f of ['src/auth/index.js', '.agents/skills/notes/a.md', '.agents/skills/other/SKILL.md', 'src/real/SKILL.md']) assert.ok(existsSync(join(t, f)), f);
  assert.equal(run('uninstall', '--all', '--dest', 'src').code, 1);
  assert.equal(read(t, 'src/auth/index.js'), 'mine');
});

test('a custom --dest is uninstalled when it is named', () => {
  const { t, run } = setup();
  const before = snapshot(t);
  assert.equal(run('--skill', 'demo-skill', '--dest', 'tools/skills').code, 0);
  assert.equal(run('uninstall', '--all').code, 1);
  const r = run('uninstall', '--all', '--dest', 'tools/skills');
  assert.equal(r.code, 0, r.all);
  assert.deepEqual(snapshot(t), before);
});
