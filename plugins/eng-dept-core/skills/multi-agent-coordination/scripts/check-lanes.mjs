#!/usr/bin/env node
// Usage: node check-lanes.mjs overlap <lanes.json>
//        node check-lanes.mjs changes <lanes.json> --lane <id> [--base <git ref>]
// Entries are exact files, or folders ending in "/". Only the integrator's lane id "integrator" may change "shared".
// Exit 0 ok, 1 violation, 2 usage or unreadable.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const die = (m) => { console.error(m); process.exit(2); };
const [cmd, file, ...rest] = process.argv.slice(2);
if (!['overlap', 'changes'].includes(cmd) || !file) die('Usage: check-lanes.mjs overlap|changes <lanes.json> [--lane id] [--base ref]');
let cfg;
try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { die(`cannot read ${file}: ${e.message}`); }
const strings = (x) => Array.isArray(x) && x.every((s) => typeof s === 'string' && s);
if (!cfg || typeof cfg.integrator !== 'string' || !strings(cfg.shared) || !Array.isArray(cfg.lanes) || !cfg.lanes.length) die('lanes.json needs integrator, shared[] and lanes[]');
for (const l of cfg.lanes) if (!l || typeof l.id !== 'string' || typeof l.owner !== 'string' || !strings(l.files) || !l.files.length || typeof l.verify !== 'string') die('each lane needs id, owner, files[] and verify');

const clash = (a, b) => a === b || (a.endsWith('/') && b.startsWith(a)) || (b.endsWith('/') && a.startsWith(b));
const inside = (f, list) => list.some((e) => f === e || (e.endsWith('/') && f.startsWith(e)));
const problems = [];
const ids = cfg.lanes.map((l) => l.id);
for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1 || id === 'integrator') problems.push(`lane id "${id}" is reused or reserved`);
for (const e of [...cfg.shared, ...cfg.lanes.flatMap((l) => l.files)]) if (e.startsWith('/') || e.startsWith('./') || e.split('/').includes('..') || /[*?]/.test(e)) problems.push(`"${e}": use repository-relative files, or folders ending in /`);
cfg.lanes.forEach((a, i) => {
  for (const b of cfg.lanes.slice(i + 1)) for (const x of a.files) for (const y of b.files) if (clash(x, y)) problems.push(`${a.id} (${x}) and ${b.id} (${y}) overlap`);
  for (const x of a.files) for (const y of cfg.shared) if (clash(x, y)) problems.push(inside(x, [y]) ? `${a.id} owns shared path ${x}` : `${a.id} owns ${x}, which holds the shared path ${y}; list the parts of ${x} it owns instead`);
});

if (cmd === 'changes' && !problems.length) {
  const opt = (n) => { const i = rest.indexOf(n); return i < 0 ? undefined : rest[i + 1]; };
  const lane = opt('--lane');
  const base = opt('--base') ?? cfg.base;
  const me = cfg.lanes.find((l) => l.id === lane);
  if (!lane || (!me && lane !== 'integrator')) die(`--lane must be one of ${[...ids, 'integrator'].join(', ')}`);
  if (!base || base.startsWith('-')) die('--base is required');
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'core.fsmonitor=false', ...a], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' } });
    if (r.status !== 0) die(`git ${a.join(' ')} failed: ${r.stderr}`);
    return r.stdout;
  };
  process.chdir(git('rev-parse', '--show-toplevel').trim());
  const from = git('merge-base', base, 'HEAD').trim();
  // assume-unchanged and skip-worktree make git diff blind to a file.
  const hidden = git('ls-files', '-v', '-z').split('\0').filter((l) => /^[a-zS]/.test(l)).map((l) => l.slice(2));
  if (hidden.length) die(`cannot judge: Git is told to ignore changes of ${hidden.slice(0, 20).join(', ')} (assume-unchanged or skip-worktree)`);
  // Working tree, index and commits: a filter or a restored file can hide a change from one of them.
  const names = ['--name-only', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-relative', '--ignore-submodules=none', '-z'];
  const changed = new Set([git('diff', ...names, from), git('diff', '--cached', ...names, from), git('diff', ...names, from, 'HEAD'), git('ls-files', '--others', '--exclude-standard', '-z')].flatMap((x) => x.split('\0')).filter(Boolean));
  for (const f of changed) {
    if (lane === 'integrator') { if (!inside(f, cfg.shared)) problems.push(`integrator changed ${f}, which is not shared`); continue; }
    if (inside(f, cfg.shared)) problems.push(`${lane} changed shared file ${f}; hand it to ${cfg.integrator}`);
    else if (!inside(f, me.files)) problems.push(`${lane} changed ${f}, owned by ${cfg.lanes.find((l) => inside(f, l.files))?.id ?? 'nobody'}`);
  }
  if (!problems.length && !changed.size) problems.push(`no changes since ${base}`);
  if (!problems.length) console.log(`OK ${changed.size} changed file(s), all in lane ${lane}`);
} else if (!problems.length) console.log(`OK ${ids.length} lane(s), no overlap`);
if (problems.length) { problems.forEach((p) => console.error(`FAIL ${p}`)); process.exit(1); }
