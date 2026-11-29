#!/usr/bin/env node
// Protects uncommitted work that is not yours.
//   save  <folder>          copy every uncommitted and untracked file, before the first edit (folder: new, outside the project)
//   check <folder>          compare at the end: 0 all still there, 1 something LOST, 3 REVIEW by a person, 2 cannot judge
//   stage <folder> <file>   stage only your own changes to a file that already had someone else's
// Ignored files are not covered. The copy may hold private data: it is written for your user only; delete it when done.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const die = (m) => { console.error(m); process.exit(2); };
process.on('uncaughtException', (e) => die(`internal error, cannot judge: ${e.stack}`));
const [cmd, folder, file, ...extra] = process.argv.slice(2);
if (!['save', 'check', 'stage'].includes(cmd) || !folder || extra.length || (cmd === 'stage') !== (file !== undefined)) die('Usage: worktree-snapshot.mjs save|check <folder>  |  stage <folder> <file>');
const dir = path.resolve(folder);
const run = (args, input) => spawnSync('git', ['-c', 'core.fsmonitor=false', ...args], { input, maxBuffer: 1 << 29, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' } });
const git = (args, input) => { const r = run(args, input); if (r.status !== 0) die(`git ${args[0]} failed: ${r.stderr}`); return r.stdout; };
const start = process.cwd();
const root = git(['rev-parse', '--show-toplevel']).toString().trim();
process.chdir(root);
const list = (...a) => git([...a, '-z']).toString('utf8').split('\0').filter(Boolean);
const hash = (b) => createHash('sha256').update(b).digest('hex');
/** Bytes of a file, the target of a link, or null when there is nothing. */
const bytes = (f) => { const s = fs.lstatSync(f, { throwIfNoEntry: false }); return !s ? null : s.isSymbolicLink() ? Buffer.from(fs.readlinkSync(f)) : s.isFile() ? fs.readFileSync(f) : Buffer.from(`<${s.isDirectory() ? 'folder' : 'special'}>`); };
const blob = (spec) => { const r = run(['cat-file', 'blob', spec]); return r.status === 0 ? r.stdout : null; };
const NAMES = ['--name-only', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-relative', '--ignore-submodules=none'];
/** Files Git is told not to look at (assume-unchanged, skip-worktree) whose content differs from a stored version. */
const hiddenChanges = (spec) => list('ls-files', '-v').filter((l) => /^[a-zS]/.test(l)).map((l) => l.slice(2)).filter((f) => { const b = bytes(f); return b && !blob(spec + f)?.equals(b); });
const copy = (i) => path.join(dir, 'files', String(i));

if (cmd === 'save') {
  if (fs.existsSync(dir)) die(`${dir} exists already; choose a new folder`);
  const real = path.join(fs.realpathSync(path.dirname(dir)), path.basename(dir));
  if (real.startsWith(fs.realpathSync(root) + path.sep)) die('choose a folder outside the project');
  const head = run(['rev-parse', '--verify', '--quiet', 'HEAD']).stdout.toString().trim() || null;
  const untracked = new Set(list('ls-files', '--others', '--exclude-standard'));
  const unstaged = new Set([...list('diff', ...NAMES), ...hiddenChanges(':')]);
  const staged = new Set(head ? list('diff', '--cached', ...NAMES) : list('ls-files', '--cached'));
  fs.mkdirSync(path.join(dir, 'files'), { recursive: true, mode: 0o700 });
  const files = [...new Set([...untracked, ...unstaged, ...staged])].sort().map((f, i) => {
    const b = bytes(f);
    if (b) fs.writeFileSync(copy(i), b, { mode: 0o600 });
    const inIndex = staged.has(f) ? blob(`:${f}`) : null;
    if (inIndex) fs.writeFileSync(`${copy(i)}.staged`, inIndex, { mode: 0o600 });
    return { file: f, untracked: untracked.has(f), staged: staged.has(f), sha256: b && hash(b), indexSha256: inIndex && hash(inIndex) };
  });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ root, head, stash: run(['rev-parse', '--verify', '--quiet', 'refs/stash']).stdout.toString().trim(), files }, null, 1), { mode: 0o600 });
  console.log(`saved ${files.length} uncommitted file(s) to ${dir}`);
  for (const f of files) console.log(`  ${f.untracked ? 'untracked' : f.sha256 ? 'changed' : 'deleted'}${f.staged ? ' (staged)' : ''} ${f.file}`);
  process.exit(0);
}

let state;
try { state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); } catch (e) { die(`cannot read snapshot: ${e.message}`); }
if (state.root !== root) die(`the snapshot belongs to ${state.root}`);

if (cmd === 'stage') {
  const rel = path.relative(root, path.resolve(fs.realpathSync(start), file)).split(path.sep).join('/');
  const i = state.files.findIndex((x) => x.file === rel);
  if (i < 0) die(`${rel} had no uncommitted changes at the snapshot; use "git add -- ${rel}"`);
  const was = state.files[i];
  if (state.files.some((x) => x.staged)) die('the user had staged changes; a commit would include them. Ask the user how to proceed');
  if (was.untracked || !was.sha256 || bytes(rel) === null) die(`${rel} was untracked or deleted by the user; ask before committing any of it`);
  // Store both versions as Git would, so that line endings and filters match the index.
  const store = (b) => git(['hash-object', '-w', `--path=${rel}`, '--stdin'], b).toString().trim();
  const tmp = fs.mkdtempSync(path.join(dir, 'merge-'));
  const put = (n, b) => { const p = path.join(tmp, n); fs.writeFileSync(p, b, { mode: 0o600 }); return p; };
  const entry = git(['ls-files', '--stage', '-z', '--', `:(literal)${rel}`]).toString().split('\0')[0];
  const mode = /^(100644|100755) \w+ 0\t/.exec(entry)?.[1];
  if (!mode) die(`${rel} is not a plain merged file in the index`);
  const [index, theirs, now] = [blob(`:${rel}`), blob(store(fs.readFileSync(copy(i)))), blob(store(bytes(rel)))];
  if (theirs.equals(now)) die(`you have not changed ${rel}`);
  // index + (now - user's version) = only your changes
  const m = run(['merge-file', '-p', '--diff3', put('index', index), put('user', theirs), put('now', now)]);
  fs.rmSync(tmp, { recursive: true, force: true });
  if (m.status !== 0) die(`your changes to ${rel} touch or sit next to the user's; they cannot be separated. Nothing was staged: ask the user`);
  git(['update-index', '--cacheinfo', `${mode},${git(['hash-object', '-w', '--stdin'], m.stdout).toString().trim()},${rel}`]);
  console.log(`staged only your changes to ${rel}. Check both:\n  git diff --cached -- ${rel}    (yours)\n  git diff -- ${rel}             (the user's, still uncommitted)`);
  process.exit(0);
}

// ---------- check
const lost = [];
const review = [];
const lines = (b) => (b ? b.toString('utf8').split(/\r?\n/) : []);
const minus = (a, b) => { const n = new Map(); for (const x of b) n.set(x, (n.get(x) ?? 0) + 1); return a.filter((x) => { const c = n.get(x) ?? 0; if (c) n.set(x, c - 1); return !c; }); };
const changedNow = new Set([...list('diff', ...NAMES, 'HEAD'), ...hiddenChanges('HEAD:'), ...list('ls-files', '--others', '--exclude-standard')]);
state.files.forEach((s, i) => {
  const now = bytes(s.file);
  const was = s.sha256 ? fs.readFileSync(copy(i)) : null;
  const before = s.untracked || !state.head ? null : blob(`${state.head}:${s.file}`);
  const backup = was ? `; copy: ${copy(i)}` : '';
  if (s.sha256 === null) { if (now !== null) lost.push(`${s.file}: the user had deleted it, it is back`); return; }
  if (now === null) { lost.push(`${s.file}: gone${backup}`); return; }
  if (!now.equals(was)) {
    if (before && now.equals(before)) { lost.push(`${s.file}: the user's changes were discarded${backup}`); return; }
    const added = minus(lines(was), lines(before)).filter((l) => l.trim());
    const missing = minus(added, lines(now));
    if (missing.length === added.length && added.length) { lost.push(`${s.file}: none of the user's ${added.length} line(s) is left${backup}`); return; }
    const back = before ? minus(minus(lines(before), lines(was)), minus(lines(before), lines(now))).filter((l) => l.trim()) : [];
    if (missing.length) review.push(`${s.file}: ${missing.length} of the user's ${added.length} line(s) changed or gone${backup}`);
    else if (back.length) review.push(`${s.file}: ${back.length} line(s) the user had removed may be back${backup}`);
    else if (was.includes(0)) review.push(`${s.file}: binary file changed${backup}`);
  }
  if (!changedNow.has(s.file)) review.push(`${s.file}: the user's uncommitted work is now committed`);
  else if (!s.untracked && state.head) {
    const committed = blob(`HEAD:${s.file}`);
    const mine = minus(lines(was), lines(before)).filter((l) => l.trim());
    if (committed && mine.length && minus(mine, lines(committed)).length < minus(mine, lines(before)).length) review.push(`${s.file}: part of the user's uncommitted work is now committed`);
  }
  if (s.staged) { const ix = blob(`:${s.file}`); if (!ix || hash(ix) !== s.indexSha256) review.push(`${s.file}: what the user had staged changed`); }
});
const stash = run(['rev-parse', '--verify', '--quiet', 'refs/stash']).stdout.toString().trim();
if (stash !== state.stash) review.push('the stash list changed');
for (const x of lost) console.error(`LOST ${x}`);
for (const x of review) console.error(`REVIEW ${x}`);
if (lost.length) { console.error(`${lost.length} LOST: stop, tell the user, and restore only after their yes`); process.exit(1); }
if (review.length) process.exit(3);
console.log(`OK all ${state.files.length} file(s) with earlier uncommitted work still hold it`);
