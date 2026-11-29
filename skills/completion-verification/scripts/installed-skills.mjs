// Which changed paths belong to installed skills, so that the integrity check does not judge them as project code.
// The lock file alone is not trusted: only known agent folders count, and only files whose folder still has the recorded hash.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const LOCK = '.engineering-skills.lock.json';
const DIRS = ['.agents/skills', '.claude/skills', '.github/skills'];
const IGNORED = new Set(['.DS_Store', 'node_modules', '__pycache__', '.git']);
const BACKUP = /^\.engineering-skills-backup\/\d{4}-\d\d-\d\dT[\w-]+\/(agents|claude|github)__skills\/[a-z0-9-]+\//;

/** entries: [relative path, executable, bytes]. Same algorithm as the installer. */
function hash(entries) {
  const h = createHash('sha256');
  for (const [f, exec, bytes] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    h.update(`${f}\0${exec ? 'x' : '-'}\0${bytes.length}\0`);
    h.update(bytes);
  }
  return `sha256:${h.digest('hex')}`;
}
function fromDisk(dir) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (IGNORED.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) return false;
      if (e.isDirectory()) { if (walk(p, `${rel}${e.name}/`) === false) return false; } else if (e.isFile()) out.push([rel + e.name, fs.lstatSync(p).mode & 0o111, fs.readFileSync(p)]);
    }
    return true;
  };
  return walk(dir, '') === false ? null : out;
}
function fromGit(gitBytes, ref, dir) {
  const out = [];
  for (const line of gitBytes('ls-tree', '-r', '-z', ref, '--', `${dir}/`).toString('utf8').split('\0').filter(Boolean)) {
    const m = /^(\d+) blob (\w+)\t([\s\S]+)$/.exec(line);
    if (!m || m[1] === '120000') return null;
    const rel = m[3].slice(dir.length + 1);
    if (!rel.split('/').some((p) => IGNORED.has(p))) out.push([rel, m[1] === '100755', gitBytes('cat-file', 'blob', m[2])]);
  }
  return out;
}
function parseLock(text) {
  const out = new Map();
  try {
    for (const dir of DIRS) {
      for (const [name, e] of Object.entries(JSON.parse(text).installs?.[dir] ?? {})) {
        if (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && typeof e?.hash === 'string') out.set(`${dir}/${name}`, e.hash);
      }
    }
  } catch { /* no usable lock: nothing is excluded */ }
  return out;
}
const genuine = (entries, dir, want) => Boolean(entries) && entries.some(([f, , b]) => f === 'SKILL.md' && new RegExp(`^name:\\s*["']?${path.posix.basename(dir)}["']?\\s*$`, 'm').test(b.toString('utf8'))) && hash(entries) === want;

/**
 * @returns {{excluded: (path: string) => boolean, unproved: string[], copied: (bytes: Buffer) => 'proved' | 'unproved' | null, copiedBefore: (bytes: Buffer) => boolean}}
 * unproved: excluded on a lock entry that this change itself added or altered
 * copiedBefore: whether the bytes were a file of a genuine installed skill at the base commit
 * copied: whether the bytes are a file of an installed skill (skills tell agents to copy their scripts into the project)
 */
export function installedSkills(gitBytes, ref) {
  let now = new Map();
  let before = new Map();
  if (fs.lstatSync(LOCK, { throwIfNoEntry: false })?.isFile()) now = parseLock(fs.readFileSync(LOCK, 'utf8'));
  if (gitBytes('ls-tree', '--name-only', ref, '--', LOCK).length) before = parseLock(gitBytes('cat-file', 'blob', `${ref}:${LOCK}`).toString('utf8'));
  const files = new Set();
  const unproved = [];
  const shipped = new Map();
  const shippedBefore = new Set();
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  for (const dir of new Set([...now.keys(), ...before.keys()])) {
    const st = fs.lstatSync(dir, { throwIfNoEntry: false });
    const real = st?.isDirectory() && fs.realpathSync(dir) === path.join(fs.realpathSync('.'), ...dir.split('/'));
    const disk = real ? fromDisk(dir) : null;
    const base = fromGit(gitBytes, ref, dir);
    const baseOk = genuine(base, dir, before.get(dir));
    const diskOk = genuine(disk, dir, now.get(dir));
    if (baseOk) for (const [, , b] of base) if (b.length > 40) shippedBefore.add(sha(b));
    if (!(diskOk || (!st && baseOk))) continue;
    for (const [f] of [...(disk ?? []), ...(baseOk || diskOk ? base ?? [] : [])]) files.add(`${dir}/${f}`);
    const proved = baseOk && before.get(dir) === (diskOk ? now.get(dir) : before.get(dir));
    if (diskOk && !proved) unproved.push(dir);
    for (const [, , b] of disk ?? base) if (b.length > 40 && shipped.get(sha(b)) !== 'proved') shipped.set(sha(b), proved ? 'proved' : 'unproved');
  }
  return { excluded: (p) => p === LOCK || files.has(p) || BACKUP.test(p), unproved, copied: (b) => shipped.get(sha(b)) ?? null, copiedBefore: (b) => shippedBefore.has(sha(b)) };
}
