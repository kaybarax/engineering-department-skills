#!/usr/bin/env node
// Prints the folders of installed agent skills that are exactly as installed, one per line, so that scanners of project
// files can leave them out. Run in the project root. The lock file alone is not trusted: only known agent folders count,
// and only when the folder on disk still has the recorded hash. An edited skill is scanned like any other file.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DIRS = ['.agents/skills', '.claude/skills', '.github/skills'];
const IGNORED = new Set(['.DS_Store', 'node_modules', '__pycache__', '.git']);
function files(dir, rel = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    // Content the hash leaves out, and links, could hide something: then the folder is not "as installed".
    if (e.name === 'node_modules' || e.name === '.git' || e.isSymbolicLink()) throw new Error('not pristine');
    if (IGNORED.has(e.name)) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, `${rel}${e.name}/`) : [[rel + e.name, fs.lstatSync(p).mode & 0o111, fs.readFileSync(p)]];
  });
}
function hash(dir) {
  const h = createHash('sha256');
  for (const [f, exec, bytes] of files(dir).sort(([a], [b]) => (a < b ? -1 : 1))) {
    h.update(`${f}\0${exec ? 'x' : '-'}\0${bytes.length}\0`);
    h.update(bytes);
  }
  return `sha256:${h.digest('hex')}`;
}
let installs = {};
try { installs = JSON.parse(fs.readFileSync('.engineering-skills.lock.json', 'utf8')).installs ?? {}; } catch { /* no usable lock: nothing is left out */ }
for (const base of DIRS) {
  for (const [name, entry] of Object.entries(installs[base] ?? {})) {
    const dir = `${base}/${name}`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) continue;
    try { if (hash(dir) === entry.hash) console.log(dir); } catch { /* missing or not pristine: scanned */ }
  }
}
