// What changed since a commit, read from bytes instead of from "git diff", because attributes, filters, diff drivers,
// index flags, replaced objects and settings can all make git diff show nothing.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Options that keep git diff independent of settings, also for the few answers still taken from it. */
export const PLAIN = ['--text', '--no-textconv', '--no-ext-diff', '--no-renames', '--no-color', '--no-relative', '--ignore-submodules=none'];
export const gitEnv = () => {
  const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' };
  for (const k of ['GIT_EXTERNAL_DIFF', 'GIT_DIFF_OPTS', 'GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']) delete env[k];
  return env;
};

/** Index entries whose working file Git has been told not to look at. */
export function hiddenEntries(gitBytes) {
  return gitBytes('ls-files', '-v', '-z').toString('utf8').split('\0').filter(Boolean).filter((l) => /^[a-zS]/.test(l)).map((l) => l.slice(2));
}

const toLf = (b) => (b.includes('\r\n') ? Buffer.from(b.toString('latin1').replaceAll('\r\n', '\n'), 'latin1') : b);
const oid = (b, like) => createHash(like.length === 64 ? 'sha256' : 'sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
/** Stored content that a working file legitimately never equals: Git LFS pointers and git-crypt files. */
const isEncoded = (b) => /^version https:\/\/git-lfs\.github\.com\/spec\//.test(b.subarray(0, 60).toString('latin1')) || b.subarray(0, 10).toString('latin1') === '\0GITCRYPT\0';

/**
 * @returns {{ modified: string[], added: string[], deleted: string[], unseen: string[] }}
 * unseen: committed or staged content differs from the commit, but the working file shows the old content
 */
export function changesSince(gitBytes, from, untracked) {
  const list = (...a) => gitBytes(...a).toString('utf8').split('\0').filter(Boolean);
  const base = new Map();
  for (const l of list('ls-tree', '-r', '-z', '--full-tree', from)) { const m = /^(\d+) (\w+) (\w+)\t([\s\S]+)$/.exec(l); base.set(m[4], { mode: m[1], type: m[2], id: m[3] }); }
  const reported = new Set(list('diff', '--name-only', ...PLAIN, '-z', from));
  const stored = new Set([...list('diff-tree', '-r', '--name-only', '--no-renames', '-z', from, 'HEAD'), ...list('diff-index', '--cached', '--name-only', '--no-renames', '--ignore-submodules=none', '-z', from)]);
  const out = { modified: [], added: [], deleted: [], unseen: [] };
  for (const [f, { mode, type, id }] of base) {
    const st = fs.lstatSync(f, { throwIfNoEntry: false });
    if (!st) { out.deleted.push(f); continue; }
    if (type !== 'blob') { if (reported.has(f)) out.modified.push(f); continue; }
    if (st.isSymbolicLink() !== (mode === '120000') || !(st.isFile() || st.isSymbolicLink())) { out.modified.push(f); continue; }
    const now = st.isSymbolicLink() ? Buffer.from(fs.readlinkSync(f)) : fs.readFileSync(f);
    const same = oid(now, id) === id || (st.isFile() && oid(toLf(now), id) === id);
    const differs = !same && (reported.has(f) || !sameText(now, gitBytes('cat-file', 'blob', id)));
    // A mode change has the same bytes.
    if (differs || (reported.has(f) && same && st.isFile() && Boolean(st.mode & 0o111) !== (mode === '100755'))) out.modified.push(f);
    else if (stored.has(f)) out.unseen.push(f);
  }
  const tracked = list('ls-files', '-z').filter((f) => !base.has(f));
  out.added = [...new Set([...tracked, ...untracked])].filter((f) => !base.has(f) && fs.lstatSync(f, { throwIfNoEntry: false }));
  for (const f of stored) if (!base.has(f) && !fs.lstatSync(f, { throwIfNoEntry: false })) out.unseen.push(f);
  return out;
}
/** Line endings of the checkout aside. An encoded file that git diff does not report has not changed. */
const sameText = (now, old) => isEncoded(old) || toLf(now).equals(toLf(old));

/** Added and removed lines between two texts. Runs outside any repository, so no attributes and no local settings apply. */
export function lineDiff(old, now) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integrity-diff-'));
  try {
    const put = (n, t) => fs.writeFileSync(path.join(dir, n), t.replaceAll('\r\n', '\n'));
    put('a', old); put('b', now);
    const env = { ...gitEnv(), GIT_CEILING_DIRECTORIES: path.dirname(fs.realpathSync(dir)), GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1' };
    for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|CONFIG_COUNT|CONFIG_PARAMETERS|CONFIG_(KEY|VALUE)_\d+|PREFIX)$/.test(k)) delete env[k];
    const r = spawnSync('git', ['diff', '--no-index', '--unified=0', '--inter-hunk-context=0', ...PLAIN.filter((o) => !/relative|submodules/.test(o)), 'a', 'b'], { cwd: dir, env, maxBuffer: 1 << 29 });
    if (r.status !== 0 && r.status !== 1) throw new Error(`git diff failed: ${r.stderr}`);
    const add = [];
    const del = [];
    let n = 0;
    let inHunk = false;
    for (const line of r.stdout.toString('utf8').split('\n')) {
      const h = /^@@ -\S+ \+(\d+)/.exec(line);
      if (h) { inHunk = true; n = Number(h[1]); continue; }
      if (!inHunk) continue;
      if (line[0] === '+') add.push([n++, line.slice(1)]);
      else if (line[0] === '-') del.push(line.slice(1));
    }
    return { add, del };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
