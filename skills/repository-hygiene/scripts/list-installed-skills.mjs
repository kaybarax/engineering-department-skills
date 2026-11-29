#!/usr/bin/env node
// Tells scanners which files are unmodified installed skills, so they do not judge them as project code.
// A file counts only when .engineering-skills.lock.json lists its skill and the folder still has the recorded hash
// (rule and hashing: installed-skills.mjs of completion-verification, copied next to this file).
// Any other file in a skills folder is project code: code cannot hide there, and an edited skill is scanned.
// Usage: node list-installed-skills.mjs [--format lines|glob|pathspec]   installed files, relative to the current folder
//        node list-installed-skills.mjs --others                         the remaining files in the skills folders
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LOCK, installedSkills } from './installed-skills.mjs';

const DIRS = ['.agents/skills', '.claude/skills', '.github/skills'];

/** Paths relative to `cwd`. Outside a Git repository both lists are empty: nothing is excluded. */
export function skillFiles(cwd = process.cwd()) {
  const run = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] });
  let top;
  try { top = run(cwd, 'rev-parse', '--show-toplevel').toString('utf8').trim(); } catch { return { installed: [], others: [] }; }
  const git = (...a) => run(top, ...a);
  let ref = 'HEAD';
  try { git('rev-parse', '--verify', '--quiet', 'HEAD'); } catch { ref = git('hash-object', '-t', 'tree', '--stdin').toString('utf8').trim(); }
  const back = process.cwd();
  const here = realpathSync(cwd);
  process.chdir(top); // installedSkills reads the lock and the folders relative to the repository root
  try {
    const skills = existsSync(LOCK) ? installedSkills(git, ref) : { excluded: () => false, unproved: [] };
    if (skills.unproved.length) console.error(`note: ${skills.unproved.length} installed skill folder(s) differ from the last commit; their hashes match the lock file`);
    const files = git('ls-files', '-co', '--exclude-standard', '-z', '--', ...DIRS).toString('utf8').split('\0').filter((f) => f && existsSync(f));
    const rel = (f) => path.relative(here, path.join(realpathSync('.'), f)).split(path.sep).join('/');
    const unique = [...new Set(files)];
    return { installed: unique.filter((f) => skills.excluded(f)).map(rel), others: unique.filter((f) => !skills.excluded(f)).map(rel) };
  } finally {
    process.chdir(back);
  }
}

/** Escapes a path for tools that read it as a glob: route files such as [...path] are literal. */
export const asGlob = (f) => f.replace(/[\\*?[\]{}()!+@|]/g, '\\$&');

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const format = args[0] === '--format' ? args[1] : 'lines';
  const shape = { lines: (f) => f, glob: asGlob, pathspec: (f) => `:(exclude,literal)${f}` }[format];
  if (!shape || ![0, 1, 2].includes(args.length) || (args.length === 1 && args[0] !== '--others') || (args.length === 2 && args[0] !== '--format')) {
    console.error('usage: list-installed-skills.mjs [--format lines|glob|pathspec | --others]');
    process.exit(2);
  }
  const { installed, others } = skillFiles();
  for (const f of args[0] === '--others' ? others : installed) console.log(shape(f));
}
