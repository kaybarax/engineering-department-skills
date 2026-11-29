#!/usr/bin/env node
// Runs one check in every package of the repository that it applies to, so a verify.d script works for a single
// project, services/<name>, apps/<name>, packages/<name> and a separate e2e/ without edits.
//
//   each-package.mjs script:<name>|file:<name> [--owns <git pathspec>]... [--parent-covers] -- command [args...]
//
// script:<name>    packages whose package.json has that script       file:<name>   packages that contain that file
// --owns           a package that has matching files but is not selected fails the check: nothing is left out silently
// --parent-covers  ... unless a selected package contains it (one ESLint config at the root, for example)
// The command runs in the package folder with the .bin folders of the package and its parents on PATH.
// Exit 1: no package selected, a package left out, or the command failed somewhere (all are run). Exit 2: usage.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const split = argv.indexOf('--');
const command = split < 0 ? [] : argv.slice(split + 1);
const [selector = '', ...options] = split < 0 ? argv : argv.slice(0, split);
const [, kind, wanted] = /^(script|file):(.+)$/.exec(selector) ?? [];
const owns = [];
let parentCovers = false;
let usage = !kind || command.length === 0;
while (options.length > 0) {
  const option = options.shift();
  if (option === '--parent-covers') parentCovers = true;
  else if (option === '--owns' && options.length > 0) owns.push(options.shift());
  else usage = true;
}
if (usage) {
  console.error('usage: each-package.mjs script:<name>|file:<name> [--owns <git pathspec>]... [--parent-covers] -- command [args...]');
  process.exit(2);
}

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const list = (...specs) =>
  execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z', '--', ...specs], { encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\0')
    // Folders such as .agents/skills hold no packages of this project.
    .filter((f) => f && !path.dirname(f).split('/').some((part) => part === 'node_modules' || (part.startsWith('.') && part !== '.')) && existsSync(path.join(root, f)));

const packages = [...new Set(list('package.json', ':(glob)**/package.json'))].map((f) => path.dirname(f)).sort();
const selected = packages.filter((dir) => {
  if (kind === 'file') return existsSync(path.join(root, dir, wanted));
  return Boolean(JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8')).scripts?.[wanted]);
});
const problems = [];
if (selected.length === 0) problems.push(`no package has ${kind} "${wanted}" (${packages.length} package.json found)`);

const inside = (dir, parent) => parent === '.' || dir === parent || dir.startsWith(`${parent}/`);
if (owns.length > 0) {
  const left = new Map();
  for (const file of list(...owns)) {
    const owner = packages.filter((dir) => inside(file, dir)).sort((a, b) => b.length - a.length || (a === '.') - (b === '.'))[0];
    if (owner === undefined || selected.includes(owner) || (parentCovers && selected.some((dir) => inside(owner, dir)))) continue;
    left.set(owner, file);
  }
  for (const [dir, file] of left) problems.push(`${dir} has ${file} but no ${kind} "${wanted}"; add it there`);
}

const failed = [];
for (const dir of selected) {
  const cwd = path.join(root, dir);
  const bins = [];
  for (let at = cwd; ; at = path.dirname(at)) {
    bins.push(path.join(at, 'node_modules/.bin'));
    if (at === root || at === path.dirname(at)) break;
  }
  console.log(`--> ${dir}`);
  const result = spawnSync(command[0], command.slice(1), {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, PATH: [...bins, process.env.PATH].join(path.delimiter) },
  });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) failed.push(dir);
}
for (const dir of failed) problems.push(`failed in ${dir}`);
for (const problem of problems) console.error(`FAIL: ${problem}`);
console.log(`${selected.length} package(s), ${failed.length} failed`);
process.exitCode = problems.length > 0 ? 1 : 0;
