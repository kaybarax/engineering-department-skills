// Plan-then-apply installer. A plan is computed and checked in full before anything is written.
import { execFileSync } from 'node:child_process';
import {
  chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, posix, sep } from 'node:path';
import { UsageError } from './cli.mjs';
import { AGENT_DIRS, AGENT_POINTERS, CATALOG_NAME, DEFAULT_DEST, LISTING_BUDGET_CHARS } from './config.mjs';
import { loadBundles, readVersion } from './catalog.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { hashDir, holdsExtras, isSkillName, listFiles, loadSkills, resolveRequires } from './skills.mjs';

export const LOCK_NAME = '.engineering-skills.lock.json';
export const BACKUP_DIR = '.engineering-skills-backup';
export const INDEX_START = '<!-- engineering-department-skills:start -->';
export const INDEX_END = '<!-- engineering-department-skills:end -->';

const RESERVED = new Set(['__proto__', 'prototype', 'constructor']); // would reach Object.prototype when used as a key
const KNOWN_DESTS = new Set([DEFAULT_DEST, ...Object.values(AGENT_DIRS)]);
const nullProto = (o) => Object.assign(Object.create(null), o);
const cloneInstalls = (installs) => nullProto(Object.fromEntries(Object.entries(installs).map(([d, s]) => [d, nullProto(structuredClone({ ...s }))])));
const lstat = (p) => lstatSync(p, { throwIfNoEntry: false });
const isInside = (parent, child) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** Skills that can be installed: a folder without SKILL.md is not one. */
function sourceSkills(root) {
  const skills = loadSkills(root);
  for (const [name, s] of skills) if (!s.text) skills.delete(name);
  return skills;
}

/** Dependencies come from the frontmatter, so a skill with broken frontmatter is not installed. */
function resolveSound(skills, names) {
  const order = resolveRequires(skills, names);
  for (const n of order) if (skills.get(n).errors.length) throw new Error(`skill "${n}" is not valid: ${skills.get(n).errors.join('; ')}`);
  return order;
}

// ---------- paths ----------

export function checkTarget(target, sourceRoot) {
  if (!target) throw new UsageError('--target is required');
  if (!statSync(target, { throwIfNoEntry: false })?.isDirectory()) throw new UsageError(`target is not an existing directory: ${target}`);
  const real = realpathSync(target);
  if (real.split(sep).some((p) => p.toLowerCase() === '.git')) throw new UsageError('target is inside a .git folder; choose the project directory');
  if (isInside(realpathSync(sourceRoot), real)) throw new UsageError('target is inside this repository; choose a project directory');
  return real;
}

export function checkDest(dest) {
  if (typeof dest !== 'string' || !dest || isAbsolute(dest) || /[\\\0]/.test(dest)) throw new UsageError(`--dest must be a relative path inside the target: "${dest}"`);
  const parts = dest.split('/').filter((p, i, a) => !(p === '' && i === a.length - 1));
  if (!parts.length || parts.some((p) => p === '' || p === '.' || p === '..')) throw new UsageError(`--dest must not contain empty, "." or ".." segments: "${dest}"`);
  if (parts.some((p) => p.toLowerCase() === '.git')) throw new UsageError('--dest must not contain .git');
  if (parts.some((p) => RESERVED.has(p))) throw new UsageError(`--dest must not contain a reserved name: "${dest}"`);
  return parts.join('/');
}

/** Refuses any path whose existing part resolves outside the target (symlink escape). Returns the resolved path. */
export function safeJoin(target, rel) {
  const full = join(target, ...rel.split('/'));
  let probe = full;
  const rest = [];
  while (!lstat(probe)) { rest.unshift(probe.slice(dirname(probe).length).replace(/^[/\\]/, '')); probe = dirname(probe); }
  let real;
  try { real = realpathSync(probe); } catch { throw new Error(`${rel} is a broken symbolic link; refusing to write through it`); }
  if (!isInside(target, real)) throw new Error(`${rel} resolves outside the target through a symbolic link; refusing`);
  const resolved = join(real, ...rest);
  if (resolved.slice(target.length).split(sep).some((p) => p.toLowerCase() === '.git')) throw new Error(`${rel} resolves inside .git; refusing`);
  return resolved;
}

// ---------- lock ----------

export function readLock(target) {
  const p = join(target, LOCK_NAME);
  const st = lstat(p);
  if (!st) return { lockVersion: 1, source: null, agents: [], index: {}, installs: nullProto({}) };
  if (!st.isFile()) throw new Error(`${LOCK_NAME} is not a regular file; refusing`);
  let lock;
  try { lock = JSON.parse(readFileSync(p, 'utf8')); } catch (e) { throw new Error(`${LOCK_NAME} is not valid JSON: ${e.message}`); }
  if (lock?.lockVersion !== 1 || !lock.installs || typeof lock.installs !== 'object') throw new Error(`${LOCK_NAME} has an unsupported format`);
  lock.agents = Array.isArray(lock.agents) ? lock.agents.filter((a) => Object.hasOwn(AGENT_DIRS, a)) : [];
  for (const [dest, skills] of Object.entries(lock.installs)) {
    if (checkDest(dest) !== dest) throw new Error(`${LOCK_NAME} has an invalid destination "${dest}"`);
    if (!skills || typeof skills !== 'object') throw new Error(`${LOCK_NAME} has an invalid entry for "${dest}"`);
    for (const [name, e] of Object.entries(skills)) {
      if (!isSkillName(name)) throw new Error(`${LOCK_NAME} has an invalid skill name "${name}"`);
      if (typeof e?.hash !== 'string') throw new Error(`${LOCK_NAME} has no hash for "${name}"`);
    }
  }
  lock.installs = cloneInstalls(lock.installs);
  const index = {};
  for (const file of ['AGENTS.md', ...Object.values(AGENT_POINTERS)]) {
    const e = lock.index && Object.hasOwn(lock.index, file) ? lock.index[file] : null;
    if (e && typeof e.created === 'boolean' && /^[\r\n]{0,4}$/.test(e.gap) && /^\r?\n$/.test(e.tail)) index[file] = { created: e.created, gap: e.gap, tail: e.tail };
  }
  lock.index = index;
  return lock;
}

const sortObject = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

function writeLock(target, lock) {
  const installs = {};
  for (const [dest, skills] of Object.entries(sortObject(lock.installs))) if (Object.keys(skills).length) installs[dest] = sortObject(skills);
  const p = join(target, LOCK_NAME);
  if (!Object.keys(installs).length) { rmSync(p, { force: true }); return; }
  atomicWrite(p, `${JSON.stringify({ lockVersion: 1, source: lock.source, agents: [...lock.agents].sort(), index: sortObject(lock.index ?? {}), installs }, null, 2)}\n`);
}

function atomicWrite(path, text) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text, { flag: 'wx' });
  if (existsSync(path)) chmodSync(tmp, statSync(path).mode & 0o777);
  renameSync(tmp, path);
}

function sourceInfo(root) {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let commit = null;
  try {
    commit = git('rev-parse', '--verify', 'HEAD');
    if (git('status', '--porcelain', '--', 'skills')) commit += '-dirty';
  } catch { commit = null; }
  return { repository: CATALOG_NAME, version: readVersion(root), commit };
}

// ---------- index blocks ----------

/** The line ending most of the text uses. */
export function eolOf(text) {
  const crlf = text.split('\r\n').length - 1;
  return crlf > 0 && crlf * 2 >= text.split('\n').length - 1 ? '\r\n' : '\n';
}

/** What goes between the existing text and a new block. */
function gapFor(text) {
  const nl = eolOf(text);
  return text === '' || /\n\r?\n$/.test(text) ? '' : text.endsWith('\n') ? nl : nl + nl;
}

/**
 * Replaces the marked block in text, or appends it, using the line ending of the text. block === null removes it.
 * placed: what was written around the block when it was added ({ gap, tail }); with it, removal restores the exact text.
 */
export function setBlock(text, block, file, placed) {
  const starts = text.split(INDEX_START).length - 1;
  const ends = text.split(INDEX_END).length - 1;
  const a = text.indexOf(INDEX_START);
  const b = text.indexOf(INDEX_END);
  if (starts !== ends || starts > 1 || b < a) throw new Error(`${file} has malformed ${CATALOG_NAME} markers; fix them by hand first`);
  const nl = eolOf(starts ? text.slice(0, a) + text.slice(b + INDEX_END.length) || text : text);
  const own = block?.replaceAll('\n', nl);
  if (starts === 0) return block === null ? text : `${text}${gapFor(text)}${own}${nl}`;
  const to = b + INDEX_END.length;
  if (block !== null) return text.slice(0, a) + own + text.slice(to);
  const head = text.slice(0, a);
  if (placed && head.endsWith(placed.gap)) {
    const rest = text.slice(to);
    if (rest === placed.tail || rest === '') return head.slice(0, head.length - placed.gap.length);
    return head + (rest.startsWith(placed.tail) ? rest.slice(placed.tail.length) : rest);
  }
  const tail = text.slice(to).replace(/^\r?\n/, '');
  return tail.trim() === '' ? (head.trim() === '' ? '' : head.replace(/\n(\r?\n)$/, '\n')) : head + tail;
}

function indexBlock(lock, skills) {
  const dests = Object.entries(lock.installs).filter(([, s]) => Object.keys(s).length);
  const groups = new Map();
  for (const name of new Set(dests.flatMap(([, s]) => Object.keys(s)))) {
    const dep = skills.get(name)?.data.metadata?.department ?? 'other';
    groups.set(dep, [...(groups.get(dep) ?? []), name].sort());
  }
  const names = new Set([...groups.values()].flat());
  const first = ['agent-working-agreement', 'engineering-contract'].filter((n) => names.has(n)).map((n) => `\`${n}\``).join(' and ');
  const folders = dests.map(([d]) => `\`${d}/\``).sort().join(', ');
  return [
    INDEX_START,
    '## Engineering skills',
    '',
    `Skills are installed in ${folders} as \`<name>/SKILL.md\`. ${first ? `Before engineering work, read ${first}, then` : 'Read'} the skill that matches the task. If your tool does not load a named skill on its own, open its \`SKILL.md\` directly.`,
    '',
    ...[...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, names]) => `- ${d}: ${names.map((n) => `\`${n}\``).join(', ')}`),
    '',
    `Generated by the skills installer (\`${LOCK_NAME}\`). Changes between these markers are overwritten.`,
    INDEX_END,
  ].join('\n');
}

const POINTER_BODY = '@AGENTS.md';
const pointerBlock = () => [INDEX_START, POINTER_BODY, INDEX_END].join('\n');

/**
 * File edits needed for the index and pointers, computed before anything is written. Files are handled as bytes
 * (latin1 maps each byte to one character), so text outside the block survives whatever its encoding.
 */
function planIndex(target, lock, skills) {
  const any = Object.values(lock.installs).some((s) => Object.keys(s).length);
  const edits = [];
  const index = { ...lock.index };
  const edit = (file, makeBlock) => {
    const path = safeJoin(target, file);
    const st = lstat(path);
    if (st && !st.isFile()) throw new Error(`${file} is not a regular file; refusing`);
    const before = st ? readFileSync(path, 'latin1') : '';
    const block = makeBlock(before);
    const after = setBlock(before, block === null ? null : Buffer.from(block, 'utf8').toString('latin1'), file, index[file]);
    const created = index[file] ? index[file].created : after.trim() === '';
    if (block !== null && !before.includes(INDEX_START)) index[file] = { created: !st, gap: gapFor(before), tail: eolOf(before) };
    if (block === null) delete index[file];
    if (after !== before) edits.push({ file, path, after, existed: Boolean(st), remove: block === null && created && after.trim() === '' });
    return path;
  };
  const agentsPath = edit('AGENTS.md', () => (any ? indexBlock(lock, skills) : null));
  for (const [agent, file] of Object.entries(AGENT_POINTERS)) {
    const want = any && lock.agents.includes(agent);
    if (!want && !lstat(join(target, file))) { delete index[file]; continue; }
    if (safeJoin(target, file) === agentsPath) continue; // symlink to AGENTS.md: it already reads the index
    edit(file, (before) => {
      const outside = setBlock(before, null, file);
      return want && !/^@(\.\/)?AGENTS\.md\s*$/m.test(outside) ? pointerBlock() : null;
    });
  }
  return { edits, index };
}

function applyIndex(edits) {
  for (const e of edits) {
    if (e.remove) rmSync(e.path, { force: true });
    else atomicWrite(e.path, Buffer.from(e.after, 'latin1'));
  }
}

// ---------- selection ----------

function selectNames(root, skills, { skill = [], bundle = [], all = false }) {
  if (!skill.length && !bundle.length && !all) throw new UsageError('choose at least one of --skill, --bundle or --all');
  const names = new Set();
  for (const n of skill) {
    if (!isSkillName(n)) throw new UsageError(`invalid skill name "${n}"`);
    if (!skills.has(n)) throw new UsageError(`unknown skill "${n}"`);
    names.add(n);
  }
  const bundles = loadBundles(root);
  for (const b of bundle) {
    if (!isSkillName(b)) throw new UsageError(`invalid bundle name "${b}"`);
    const found = bundles.find((x) => x.stem === b);
    if (!found) throw new UsageError(`unknown bundle "${b}" (available: ${bundles.map((x) => x.stem).join(', ') || 'none'})`);
    if (!Array.isArray(found.data?.skills)) throw new Error(`bundle "${b}" is not valid: ${found.error ?? 'no skills list'}`);
    for (const n of found.data.skills) {
      if (!isSkillName(n) || !skills.has(n)) throw new Error(`bundle "${b}" names unknown skill "${n}"`);
      names.add(n);
    }
  }
  if (all) for (const n of skills.keys()) names.add(n);
  return [...names];
}

function selectDests({ dest, agent = [] }) {
  if (dest !== undefined && agent.length) throw new UsageError('use either --dest or --agent, not both');
  if (dest !== undefined) return { dests: [checkDest(dest)], agents: [] };
  if (!agent.length) return { dests: [DEFAULT_DEST], agents: [] };
  const agents = new Set();
  for (const a of agent) {
    if (a === 'all') for (const k of Object.keys(AGENT_DIRS)) agents.add(k);
    else if (Object.hasOwn(AGENT_DIRS, a)) agents.add(a);
    else throw new UsageError(`unknown agent "${a}" (available: ${Object.keys(AGENT_DIRS).join(', ')}, all)`);
  }
  return { dests: [...new Set([...agents].map((a) => AGENT_DIRS[a]))], agents: [...agents] };
}

// ---------- plan ----------

const readable = (dir) => { try { return hashDir(dir); } catch { return null; } };
/** Exactly what was installed: the hash matches and nothing the hash leaves out (.git, node_modules, empty folders) was added. */
const pristine = (dir, hash) => readable(dir) === hash && !holdsExtras(dir);
/** A folder that really is the skill called name; a lock entry alone does not prove that. */
function isSkillFolder(dir, name) {
  const f = join(dir, 'SKILL.md');
  return Boolean(lstat(f)?.isFile()) && parseFrontmatter(readFileSync(f, 'utf8')).data.name === name;
}
const sameFolder = (a, b) => { const [x, y] = [lstat(a), lstat(b)]; return Boolean(x && y && x.dev === y.dev && x.ino === y.ino); };

/** What to do for one skill in one destination. */
function planSkill(target, destPath, dest, skill, locked, sourceHash) {
  const path = join(destPath, skill.name);
  const st = lstat(path);
  const base = { dest, name: skill.name, path, sourceHash, skill };
  if (!st) return { ...base, action: 'add' };
  if (st.isSymbolicLink() || !st.isDirectory()) return { ...base, action: 'blocked', why: 'exists but is not a regular folder' };
  const current = readable(path);
  if (current === sourceHash) return { ...base, action: 'same' };
  if (locked && isSkillFolder(path, skill.name) && pristine(path, locked.hash)) return { ...base, action: 'replace' };
  return { ...base, action: 'conflict', why: locked ? 'was edited locally' : 'exists and was not installed by this tool' };
}

function copySkill(from, to) {
  for (const f of listFiles(from)) {
    const dst = join(to, ...f.split('/'));
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(join(from, ...f.split('/')), dst);
    chmodSync(dst, lstatSync(join(from, f)).mode & 0o111 ? 0o755 : 0o644);
  }
}

function applyItems(target, items, log) {
  const writes = items.filter((i) => ['add', 'replace', 'overwrite'].includes(i.action));
  if (!writes.length) return null;
  const staging = mkdtempSync(join(target, '.engineering-skills-staging-'));
  let backupRoot = null;
  try {
    // Copy everything first, so a failed copy changes nothing.
    writes.forEach((i, n) => {
      i.staged = join(staging, String(n));
      mkdirSync(i.staged);
      copySkill(i.skill.dir, i.staged);
      if (hashDir(i.staged) !== i.sourceHash) throw new Error(`copy of "${i.name}" does not match its source`);
    });
    for (const i of writes) {
      mkdirSync(dirname(i.path), { recursive: true });
      const old = join(staging, `old-${writes.indexOf(i)}`);
      if (i.action === 'overwrite') {
        backupRoot ??= newBackupRoot(target);
        backUp(i, backupRoot, log);
      } else if (i.action === 'replace') renameSync(i.path, old);
      try {
        renameSync(i.staged, i.path);
      } catch (e) {
        if (i.action === 'replace') renameSync(old, i.path);
        throw e;
      }
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return backupRoot;
}

function backUp(item, backupRoot, log) {
  // Destination is flattened so no harness discovers the backup as a skill folder.
  const dir = join(backupRoot, item.dest.replace(/^\./, '').replaceAll('/', '__'));
  mkdirSync(dir, { recursive: true });
  renameSync(item.path, join(dir, item.name));
  log(`backed up ${item.dest}/${item.name} -> ${posix.join(BACKUP_DIR, backupRoot.slice(backupRoot.lastIndexOf(sep) + 1))}`);
}

function newBackupRoot(target) {
  const base = safeJoin(target, BACKUP_DIR);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  mkdirSync(base, { recursive: true });
  // The folder ignores itself, so the project's own .gitignore stays untouched.
  if (!lstat(join(base, '.gitignore'))) writeFileSync(join(base, '.gitignore'), '*\n', { flag: 'wx' });
  return mkdtempSync(join(base, `${stamp}-`));
}

/** Characters of every name and description a harness would list from one folder. */
export function listingSize(destPath, planned = new Map()) {
  let chars = 0;
  const seen = new Set();
  const add = (name, description) => { if (!seen.has(name)) { seen.add(name); chars += name.length + (description?.length ?? 0); } };
  for (const [name, d] of planned) add(name, d);
  if (existsSync(destPath)) {
    for (const e of readdirSync(destPath, { withFileTypes: true })) {
      const f = join(destPath, e.name, 'SKILL.md');
      if (e.isDirectory() && existsSync(f)) add(e.name, parseFrontmatter(readFileSync(f, 'utf8')).data.description ?? '');
    }
  }
  return { chars, count: seen.size };
}

function run({ root, target, skills, lock, work, agents, dryRun, force, partial, log, warn }) {
  const hashes = new Map();
  const hashOf = (n) => { if (!hashes.has(n)) hashes.set(n, hashDir(skills.get(n).dir)); return hashes.get(n); };
  const items = [];
  const realDests = new Map();
  for (const { dest, names, requested } of work) {
    const destPath = safeJoin(target, dest);
    if (realDests.has(destPath)) { warn(`${dest} is the same folder as ${realDests.get(destPath)}; installing once`); continue; }
    realDests.set(destPath, dest);
    const st = lstat(destPath);
    if (st && !st.isDirectory()) throw new Error(`${dest} exists and is not a folder`);
    for (const name of names) items.push({ ...planSkill(target, destPath, dest, skills.get(name), lock.installs[dest]?.[name], hashOf(name)), requested: requested.has(name) });
  }

  const blocked = items.filter((i) => i.action === 'blocked');
  for (const i of blocked) warn(`${i.dest}/${i.name} ${i.why}; move it away first`);
  const conflicts = items.filter((i) => i.action === 'conflict');
  for (const i of conflicts) {
    if (force) i.action = 'overwrite';
    else warn(`${i.dest}/${i.name} ${i.why}; not overwritten (use --force to replace it and keep a backup)`);
  }
  const refused = blocked.length + (force ? 0 : conflicts.length);
  if (refused && !partial) { warn('nothing was changed.'); return 1; }

  const next = { ...lock, source: sourceInfo(root), agents: [...new Set([...lock.agents, ...agents])], installs: cloneInstalls(lock.installs) };
  if (next.source.commit?.endsWith('-dirty')) warn('the skills repository has uncommitted changes: what is installed cannot be reproduced from a commit. Commit or stash there first for a traceable install.');
  for (const i of items) {
    if (i.action === 'blocked' || i.action === 'conflict') continue;
    const before = lock.installs[i.dest]?.[i.name];
    next.installs[i.dest] ??= nullProto({});
    next.installs[i.dest][i.name] = { version: next.source.version, hash: i.sourceHash, reason: i.requested || before?.reason === 'requested' ? 'requested' : 'dependency' };
  }
  const { edits, index } = planIndex(target, next, skills);
  next.index = index;

  const verb = { add: 'install', replace: 'update', overwrite: 'overwrite (backup kept)', same: 'unchanged' };
  for (const i of items) if (verb[i.action]) log(`${dryRun ? '[dry-run] ' : ''}${verb[i.action]} ${i.dest}/${i.name}${i.requested ? '' : ' (dependency)'}`);
  for (const e of edits) log(`${dryRun ? '[dry-run] ' : ''}${e.remove ? 'remove' : e.existed ? 'update' : 'create'} ${e.file}`);

  if (!dryRun) {
    applyItems(target, items, log);
    applyIndex(edits);
    writeLock(target, next);
  }

  for (const [destPath, dest] of realDests) {
    const planned = new Map(items.filter((i) => i.dest === dest).map((i) => [i.name, i.skill.data.description]));
    const { chars, count } = listingSize(destPath, planned);
    if (chars > LISTING_BUDGET_CHARS) warn(`${dest} lists ${count} skills, about ${chars} characters of names and descriptions. Claude Code and Codex default to roughly ${LISTING_BUDGET_CHARS} (for a 200K-token or unknown window) and will drop or shorten descriptions. Install fewer skills or a bundle.`);
  }
  return refused ? 1 : 0;
}

// ---------- commands ----------

export function install(opts) {
  const { root, log, warn } = opts;
  const skills = sourceSkills(root);
  const target = checkTarget(opts.target, root);
  const names = selectNames(root, skills, opts);
  const { dests, agents } = selectDests(opts);
  const order = resolveSound(skills, names);
  const lock = readLock(target);
  const requested = new Set(names);
  const code = run({ ...opts, target, skills, lock, agents, work: dests.map((dest) => ({ dest, names: order, requested })) });
  if (code === 0 && !dests.includes('.claude/skills')) log('Note: Claude Code reads .claude/skills, not .agents/skills. Add --agent claude if you use it.');
  return code;
}

export function update(opts) {
  const { root, warn, log } = opts;
  const skills = sourceSkills(root);
  const target = checkTarget(opts.target, root);
  const lock = readLock(target);
  if (!Object.keys(lock.installs).length) throw new UsageError(`nothing to update: no ${LOCK_NAME} in ${target}`);
  const only = new Set(opts.skill ?? []);
  for (const n of only) {
    if (!isSkillName(n)) throw new UsageError(`invalid skill name "${n}"`);
    if (!Object.values(lock.installs).some((s) => Object.hasOwn(s, n))) throw new UsageError(`skill "${n}" is not installed`);
  }
  const work = [];
  for (const [dest, entries] of Object.entries(lock.installs)) {
    const present = [];
    for (const n of Object.keys(entries)) {
      if (only.size && !only.has(n)) continue;
      if (skills.has(n)) present.push(n);
      else warn(`${dest}/${n} no longer exists upstream; left in place (remove it with uninstall)`);
    }
    work.push({ dest, names: resolveSound(skills, present), requested: new Set(present.filter((n) => entries[n].reason === 'requested')) });
  }
  const code = run({ ...opts, target, skills, lock, agents: [], work, partial: true });
  log(code === 0 ? 'Up to date.' : 'Some skills were not updated.');
  return code;
}

export function uninstall(opts) {
  const { root, log, warn, dryRun } = opts;
  const skills = sourceSkills(root);
  const target = checkTarget(opts.target, root);
  const lock = readLock(target);
  const wanted = new Set(opts.skill ?? []);
  if (!wanted.size && !opts.all) throw new UsageError('uninstall needs --skill <name> or --all');
  const installedAnywhere = new Set(Object.values(lock.installs).flatMap((s) => Object.keys(s)));
  for (const n of wanted) {
    if (!isSkillName(n)) throw new UsageError(`invalid skill name "${n}"`);
    if (!installedAnywhere.has(n)) throw new UsageError(`skill "${n}" was not installed by this tool`);
  }
  const chosen = opts.dest !== undefined || opts.agent?.length ? new Set(selectDests(opts).dests) : null;
  const next = { ...lock, installs: cloneInstalls(lock.installs) };
  const removals = [];
  let kept = 0;

  for (const [dest, entries] of Object.entries(lock.installs)) {
    if (chosen && !chosen.has(dest)) continue;
    const destPath = safeJoin(target, dest);
    const names = Object.keys(entries);
    const removing = new Set(opts.all ? names : names.filter((n) => wanted.has(n)));
    const keep = (n, why) => { warn(`${dest}/${n} ${why}; not removed`); removing.delete(n); kept += 1; };
    if (!KNOWN_DESTS.has(dest) && !chosen) {
      for (const n of [...removing]) keep(n, `is not in a standard skills folder (name it with --dest ${dest})`);
      continue;
    }
    const edited = new Set();
    /** Anything that is not exactly what was installed stays, unless --force moves it to a backup. */
    const settle = (n) => {
      const path = join(destPath, n);
      const st = lstat(path);
      if (!st) return;
      if (!st.isDirectory()) keep(n, 'is not a regular folder');
      else if (!pristine(path, entries[n].hash)) { if (opts.force) edited.add(n); else keep(n, 'was edited locally or holds extra files (use --force to move it to a backup)'); }
      else if (!isSkillFolder(path, n)) keep(n, 'does not hold a SKILL.md with that name, so it is not a skill this tool installed');
    };
    for (const n of [...removing]) settle(n);
    const neededBy = (n, staying) => staying.filter((m) => m !== n && skills.get(m)?.requires.includes(n));
    const staying = () => names.filter((n) => !removing.has(n));
    for (let again = true; again;) { // a kept skill keeps what it requires, and what that requires
      again = false;
      for (const n of [...removing]) {
        const users = neededBy(n, staying());
        if (users.length) { keep(n, `is required by ${users.join(', ')}`); again = true; }
      }
    }
    // Dependencies that only the removed skills needed go too.
    for (let again = true; again;) {
      again = false;
      for (const n of staying()) {
        if (entries[n].reason !== 'dependency' || wanted.has(n) || opts.all || neededBy(n, staying()).length) continue;
        removing.add(n);
        settle(n);
        if (removing.has(n)) { again = true; break; }
        entries[n].reason = 'requested'; // edited: looked at once, stays
      }
    }
    for (const n of removing) {
      const path = join(destPath, n);
      if (lstat(path)) removals.push({ dest, name: n, path, destPath, edited: edited.has(n) });
      delete next.installs[dest][n];
    }
  }
  // Two destinations can be one folder (a symbolic link, or names that differ only in case): it stays while either is installed.
  for (const r of [...removals]) {
    const other = Object.entries(next.installs).find(([d, s]) => Object.hasOwn(s, r.name) && sameFolder(join(safeJoin(target, d), r.name), r.path));
    if (!other) continue;
    removals.splice(removals.indexOf(r), 1);
    log(`${r.dest}/${r.name} is the same folder as ${other[0]}/${r.name}, which stays installed; only the lock entry goes`);
  }

  if (!Object.values(next.installs).some((s) => Object.keys(s).length)) next.agents = [];
  const live = new Set(Object.entries(next.installs).filter(([, s]) => Object.keys(s).length).map(([d]) => safeJoin(target, d)));
  next.agents = next.agents.filter((a) => live.has(safeJoin(target, AGENT_DIRS[a])));
  const { edits, index } = planIndex(target, next, skills);
  next.index = index;
  for (const r of removals) log(`${dryRun ? '[dry-run] ' : ''}remove ${r.dest}/${r.name}${r.edited ? ' (edited; moved to a backup)' : ''}`);
  for (const e of edits) log(`${dryRun ? '[dry-run] ' : ''}${e.remove ? 'remove' : 'update'} ${e.file}`);
  if (!dryRun) {
    let backupRoot = null;
    for (const r of removals) {
      if (!lstat(r.path)) continue; // already gone through another name
      if (r.edited) backUp(r, backupRoot ??= newBackupRoot(target), log);
      else rmSync(r.path, { recursive: true, force: true });
    }
    for (const d of new Set(removals.map((r) => r.destPath))) removeEmptyDirs(d, target);
    applyIndex(edits);
    writeLock(target, next);
  }
  return kept ? 1 : 0;
}

function removeEmptyDirs(dir, stop) {
  for (let d = dir; d !== stop && isInside(stop, d); d = dirname(d)) {
    try { rmdirSync(d); } catch { return; }
  }
}
