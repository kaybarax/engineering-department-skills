#!/usr/bin/env node
// Tells scanners which files are unmodified installed skills, so they do not judge them as project code.
// A file counts only when .engineering-skills.lock.json lists its skill and the folder still has the recorded hash
// (rule and hashing: installed-skills.mjs of completion-verification, copied next to this file).
// Any other file in a skills folder is project code: code cannot hide there, and an edited skill is scanned.
// Usage: node list-installed-skills.mjs [--format lines|glob|pathspec]   installed files, relative to the current folder
//        node list-installed-skills.mjs --others                         the remaining files in the skills folders
//        node list-installed-skills.mjs --copies                         project files that are exact copies of installed
//                                                                        skill files, as ignore-file lines (run in the root)
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LOCK, installedSkills } from './installed-skills.mjs';

const DIRS = ['.agents/skills', '.claude/skills', '.github/skills'];

/** Paths relative to `cwd`. Outside a Git repository both lists are empty: nothing is excluded. */
export function skillFiles(cwd = process.cwd()) {
  const run = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] });
  let top;
  try { top = run(cwd, 'rev-parse', '--show-toplevel').toString('utf8').trim(); } catch { return { installed: [], others: [], copies: () => [] }; }
  const git = (...a) => run(top, ...a);
  let ref = 'HEAD';
  try { git('rev-parse', '--verify', '--quiet', 'HEAD'); } catch { ref = git('hash-object', '-t', 'tree', '--stdin').toString('utf8').trim(); }
  const back = process.cwd();
  const here = realpathSync(cwd);
  process.chdir(top); // installedSkills reads the lock and the folders relative to the repository root
  try {
    const skills = existsSync(LOCK) ? installedSkills(git, ref) : { excluded: () => false, unproved: [], copied: () => null };
    if (skills.unproved.length) console.error(`note: ${skills.unproved.length} installed skill folder(s) differ from the last commit; their hashes match the lock file`);
    const files = git('ls-files', '-co', '--exclude-standard', '-z', '--', ...DIRS).toString('utf8').split('\0').filter((f) => f && existsSync(f));
    const root = realpathSync('.');
    const rel = (f) => path.relative(here, path.join(root, f)).split(path.sep).join('/');
    const unique = [...new Set(files)];
    const copies = () => {
      process.chdir(top);
      try {
        return [...new Set(git('ls-files', '-co', '--exclude-standard', '-z').toString('utf8').split('\0'))]
          .filter((f) => f && !skills.excluded(f) && lstatSync(f, { throwIfNoEntry: false })?.isFile() && skills.copied(readFileSync(f))).map(rel);
      } finally { process.chdir(back); }
    };
    return { copies, installed: unique.filter((f) => skills.excluded(f)).map(rel), others: unique.filter((f) => !skills.excluded(f)).map(rel) };
  } finally {
    process.chdir(back);
  }
}

/** Escapes a path for tools that read it as a glob: route files such as [...path] are literal. */
export const asGlob = (f) => f.replace(/[\\*?[\]{}()!+@|]/g, '\\$&');

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const format = args[0] === '--format' ? args[1] : 'lines';
  const shape = { lines: (f) => f, glob: asGlob, pathspec: (f) => `:(exclude,literal)${f}` }[format];
  if (!shape || ![0, 1, 2].includes(args.length) || (args.length === 1 && !['--others', '--copies'].includes(args[0])) || (args.length === 2 && args[0] !== '--format')) {
    console.error('usage: list-installed-skills.mjs [--format lines|glob|pathspec | --others | --copies]');
    process.exit(2);
  }
  const { installed, others, copies } = skillFiles();
  if (args[0] === '--copies') { for (const f of copies()) console.log(`/${asGlob(f)}`); process.exit(0); }
  for (const f of args[0] === '--others' ? others : installed) console.log(shape(f));
}
