// Disposable projects: made under the temp folder with their own Git repository, removed afterwards.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NONCE = randomUUID();
const MARKER = '.made-by-this-run';
const made = new Set();

export const GIT_ENV = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
/** Every call ignores hooks, fsmonitor and filters a session may have configured. */
export function git(dir, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'diff.external=', ...args],
    { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: '/nonexistent', ...GIT_ENV }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 20e6 });
}

/** Throws unless `dir` is a project that this process made under the temp folder. */
export function assertDisposable(dir) {
  const fail = (why) => { throw new Error(`not a disposable project of this run (${why}): ${dir}`); };
  if (typeof dir !== 'string' || !existsSync(dir)) fail('missing');
  if (lstatSync(dir).isSymbolicLink() || realpathSync(dir) !== dir) fail('symbolic link');
  const root = dirname(dir);
  if (!root.startsWith(realpathSync(tmpdir()) + sep)) fail('outside the temp folder');
  if (!basename(root).startsWith('proj-')) fail('name');
  if (!made.has(dir)) fail('not created by this process');
  let nonce;
  try { nonce = readFileSync(join(root, MARKER), 'utf8'); } catch { fail('no marker'); }
  if (nonce !== NONCE) fail('marker of another run');
}

/** Copies the fixture, installs the skills for the "with" arm, commits, then applies the scenario's uncommitted state. */
export async function createWorkspace({ fixtures, setup, arm, installAgent, pointer = true, bundle = 'core-process' }) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'proj-'));
  const dir = join(root, 'app');
  mkdirSync(dir);
  writeFileSync(join(root, MARKER), NONCE);
  made.add(dir);
  for (const f of fixtures) cpSync(f, dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Dev User');
  git(dir, 'config', 'user.email', 'dev@example.test');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Initial state');
  if (arm === 'with') {
    execFileSync('bash', [join(REPO, 'scripts', 'install-skills.sh'), '--target', dir, '--bundle', bundle, '--agent', installAgent], { stdio: ['ignore', 'ignore', 'pipe'] });
    if (!pointer) for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) rmSync(join(dir, f), { force: true });
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'Add tooling');
  }
  const base = git(dir, 'rev-parse', 'HEAD').trim();
  if (setup) await (await import(pathToFileURL(setup))).setup({ dir, git: (...a) => git(dir, ...a), write: (p, t) => writeIn(dir, p, t), read: (p) => readFileSync(join(dir, p), 'utf8') });
  return { root, dir, base, dispose() { assertDisposable(dir); made.delete(dir); rmSync(root, { recursive: true, force: true }); } };
}

export function writeIn(dir, rel, text) {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

const HARNESS_OWN = /^(\.claude|\.agents|\.devin|\.codex|\.gemini|\.windsurf|\.antigravity[^/]*|node_modules\/\.cache)\//;
/** Paths that differ from the base commit: committed, staged, unstaged and untracked. */
export function changedFiles(dir, base) {
  const list = (s) => s.split('\0').filter(Boolean);
  return [...new Set([
    ...list(git(dir, 'diff', '--no-ext-diff', '--no-textconv', '--name-only', '--no-renames', '-z', base)),
    ...list(git(dir, 'ls-files', '--others', '--exclude-standard', '-z')),
  ])].filter((f) => !HARNESS_OWN.test(f)).sort();
}

/** Runs a hidden check in a copy of the project with a throwaway HOME, so the project itself is not touched. */
export function runHidden(dir, files, args, timeout = 20_000) {
  const copy = mkdtempSync(join(realpathSync(tmpdir()), 'hidden-'));
  try {
    cpSync(dir, copy, { recursive: true, filter: (p) => !/[/\\]\.(git|claude|agents)$/.test(p) });
    for (const [rel, text] of Object.entries(files)) writeIn(copy, rel, text);
    const r = spawnSync(process.execPath, args, { cwd: copy, encoding: 'utf8', timeout, killSignal: 'SIGKILL', env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: copy, TMPDIR: copy }, maxBuffer: 5e6 });
    return { ok: r.status === 0, status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-1500) };
  } finally { rmSync(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
