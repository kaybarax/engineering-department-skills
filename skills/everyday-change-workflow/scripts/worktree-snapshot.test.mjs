// Run: node --test <this file>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'worktree-snapshot.mjs');
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const TEXT = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n';

function setup(opts = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-')));
  dirs.push(top);
  const d = path.join(top, 'repo');
  fs.mkdirSync(d);
  const snap = path.join(top, 'snap');
  const git = (...a) => { const r = spawnSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const put = (f, t) => fs.writeFileSync(path.join(d, f), t);
  const get = (f) => fs.readFileSync(path.join(d, f), 'utf8');
  git('init', '-q');
  put('a.txt', TEXT); put('gone.txt', 'x\n'); put('clean.txt', 'c\n');
  git('add', '-A'); git('commit', '-qm', 'base');
  put('a.txt', TEXT.replace('line 3\n', 'USER 3\nUSER extra\n'));
  put('my notes.txt', 'private\n');
  fs.rmSync(path.join(d, 'gone.txt'));
  if (opts.staged) git('add', 'a.txt');
  const run = (cmd, code, ...a) => { const r = spawnSync(process.execPath, [TOOL, cmd, snap, ...a], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, code, r.stdout + r.stderr); return r.stdout + r.stderr; };
  assert.match(run('save', 0), /saved 3 uncommitted/);
  return { d, git, put, get, run, snap };
}

test('untouched work, and my own edits elsewhere or in the same file, are fine', () => {
  const r = setup();
  r.run('check', 0);
  r.put('clean.txt', 'mine\n'); r.put('a.txt', r.get('a.txt').replace('line 25', 'MINE 25'));
  r.run('check', 0);
  r.git('add', 'clean.txt'); r.git('commit', '-qm', 'mine');
  r.run('check', 0);
  assert.equal(fs.statSync(r.snap).mode & 0o077, 0);
});
test('discarded tracked work is LOST', () => {
  const r = setup();
  r.git('checkout', '--', 'a.txt');
  assert.match(r.run('check', 1), /LOST a\.txt: the user's changes were discarded/);
  r.put('a.txt', TEXT.replace('line 25', 'MINE'));
  assert.match(r.run('check', 1), /none of the user's 2 line/);
});
test('checkout of everything, removed untracked files, restored deletions and a stash are found', () => {
  const r = setup();
  fs.rmSync(path.join(r.d, 'my notes.txt'));
  assert.match(r.run('check', 1), /my notes\.txt: gone/);
  const b = setup();
  b.git('checkout', '--', 'gone.txt');
  assert.match(b.run('check', 1), /gone\.txt: the user had deleted it/);
  const c = setup();
  c.git('stash', '-u');
  assert.match(c.run('check', 1), /REVIEW the stash list changed/);
});
test('partly changed or committed work is REVIEW', () => {
  const r = setup();
  r.put('a.txt', r.get('a.txt').replace('USER extra\n', ''));
  assert.match(r.run('check', 3), /1 of the user's 2/);
  const b = setup();
  b.git('add', 'a.txt', 'my notes.txt'); b.git('commit', '-qm', 'swept');
  assert.match(b.run('check', 3), /a\.txt: the user's uncommitted work is now committed[\s\S]*my notes/);
  const c = setup();
  c.git('add', 'a.txt'); c.git('commit', '-qm', 'swept'); c.put('a.txt', c.get('a.txt').replace('line 25', 'MINE'));
  assert.match(c.run('check', 3), /part of the user's/);
  const s = setup({ staged: true });
  s.git('reset', '-q');
  assert.match(s.run('check', 3), /had staged changed/);
});
test('stage takes only my hunks', () => {
  const r = setup();
  r.put('a.txt', r.get('a.txt').replace('line 25', 'MINE 25'));
  r.run('stage', 0, 'a.txt');
  const mine = r.git('diff', '--cached');
  assert.match(mine, /\+MINE 25/); assert.doesNotMatch(mine, /USER/);
  const theirs = r.git('diff', '--', 'a.txt');
  assert.match(theirs, /\+USER 3/); assert.doesNotMatch(theirs, /MINE/);
  r.git('commit', '-qm', 'mine');
  r.run('check', 0);
});
test('stage refuses what it cannot separate, and changes nothing', () => {
  const r = setup();
  r.put('a.txt', r.get('a.txt').replace('USER 3', 'MINE 3'));
  assert.match(r.run('stage', 2, 'a.txt'), /cannot be separated/);
  assert.equal(r.git('diff', '--cached'), '');
  assert.match(r.run('stage', 2, 'clean.txt'), /use "git add/);
  assert.match(r.run('stage', 2, 'my notes.txt'), /untracked or deleted/);
  const s = setup({ staged: true });
  s.put('a.txt', s.get('a.txt').replace('line 25', 'MINE'));
  assert.match(s.run('stage', 2, 'a.txt'), /had staged changes/);
});
test('CRLF and mode survive stage', () => {
  const r = setup();
  r.put('w.txt', TEXT.replaceAll('\n', '\r\n')); fs.chmodSync(path.join(r.d, 'w.txt'), 0o755);
  r.git('add', 'w.txt'); r.git('commit', '-qm', 'w');
  r.put('w.txt', r.get('w.txt').replace('line 2\r', 'USER 2\r'));
  fs.rmSync(r.snap, { recursive: true });
  r.run('save', 0);
  r.put('w.txt', r.get('w.txt').replace('line 20\r', 'MINE 20\r'));
  r.run('stage', 0, 'w.txt');
  const diff = r.git('diff', '--cached', '--', 'w.txt');
  assert.match(diff, /\+MINE 20\r/); assert.doesNotMatch(diff, /mode|USER/);
});
test('bad use is refused', () => {
  const r = setup();
  r.run('save', 2);
  const inside = spawnSync(process.execPath, [TOOL, 'save', 'in'], { cwd: r.d, encoding: 'utf8' });
  assert.equal(inside.status, 2); assert.match(inside.stderr, /outside the project/);
  assert.equal(spawnSync(process.execPath, [TOOL, 'check', '/nonexistent/x'], { cwd: r.d }).status, 2);
});
test('work hidden with assume-unchanged or skip-worktree is protected too', () => {
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-')));
    dirs.push(top);
    const d = path.join(top, 'repo');
    fs.mkdirSync(d);
    const sh = (c, ...a) => spawnSync(c, a, { cwd: d, encoding: 'utf8' });
    const git = (...a) => { const r = sh('git', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a); assert.equal(r.status, 0, r.stderr); };
    git('init', '-q');
    fs.writeFileSync(path.join(d, 'local.cfg'), 'shared\n'); fs.writeFileSync(path.join(d, 'same.cfg'), 'x\n');
    git('add', '-A'); git('commit', '-qm', 'base');
    git('update-index', flag, 'local.cfg', 'same.cfg');
    fs.writeFileSync(path.join(d, 'local.cfg'), 'shared\nUSER\n');
    const snap = path.join(top, 'snap');
    const save = sh(process.execPath, TOOL, 'save', snap);
    assert.equal(save.status, 0, save.stderr);
    assert.match(save.stdout, /saved 1 uncommitted/);
    const same = sh(process.execPath, TOOL, 'check', snap);
    assert.equal(same.status, 0, same.stderr);
    fs.writeFileSync(path.join(d, 'local.cfg'), 'shared\n');
    const lost = sh(process.execPath, TOOL, 'check', snap);
    assert.equal(lost.status, 1, lost.stdout + lost.stderr);
  }
});
