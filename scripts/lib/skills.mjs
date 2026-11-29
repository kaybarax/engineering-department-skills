import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseFrontmatter } from './frontmatter.mjs';

export const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const isSkillName = (s) => typeof s === 'string' && s.length > 0 && s.length <= 64 && NAME_RE.test(s) && !['constructor', 'prototype'].includes(s);

const IGNORED = new Set(['.DS_Store', 'node_modules', '__pycache__', '.git']);

/** All regular files below dir, sorted, as POSIX relative paths. Symlinks are an error: they could escape the skill. */
export function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (IGNORED.has(e.name)) continue;
      const p = join(d, e.name);
      if (e.isSymbolicLink()) throw new Error(`symbolic link not allowed in a skill: ${p}`);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

/** Content hash: path, executable bit and bytes of every file. */
export function hashDir(dir) {
  const h = createHash('sha256');
  for (const f of listFiles(dir)) {
    const p = join(dir, f);
    const exec = lstatSync(p).mode & 0o111 ? 'x' : '-';
    const bytes = readFileSync(p);
    h.update(`${f}\0${exec}\0${bytes.length}\0`);
    h.update(bytes);
  }
  return `sha256:${h.digest('hex')}`;
}

/**
 * True when an installed folder holds something hashDir leaves out, so a matching hash does not prove that nothing would be lost:
 * .git, node_modules, empty folders. Finder files and compiled Python are rebuilt by tools and do not count.
 */
export function holdsExtras(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  if (!entries.length) return true;
  return entries.some((e) => {
    const p = join(dir, e.name);
    if (e.name === '.DS_Store' && e.isFile()) return false;
    if (e.name === '__pycache__' && e.isDirectory()) return readdirSync(p, { withFileTypes: true }).some((x) => !x.isFile() || !x.name.endsWith('.pyc'));
    if (IGNORED.has(e.name)) return true;
    return e.isDirectory() ? holdsExtras(p) : !e.isFile();
  });
}

export function splitRequires(value) {
  return typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : [];
}

/** @returns {Map<string, {name, dir, file, text, data, body, bodyLine, errors, requires}>} sorted by folder name */
export function loadSkills(root) {
  const base = join(root, 'skills');
  if (!existsSync(base)) throw new Error(`no skills/ directory in ${root}`);
  const skills = new Map();
  for (const e of readdirSync(base, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!e.isDirectory()) continue;
    const dir = join(base, e.name);
    const file = join(dir, 'SKILL.md');
    if (!existsSync(file)) {
      skills.set(e.name, { name: e.name, dir, file, text: '', data: {}, body: '', bodyLine: 1, errors: ['missing SKILL.md'], requires: [] });
      continue;
    }
    const text = readFileSync(file, 'utf8');
    const parsed = parseFrontmatter(text);
    skills.set(e.name, { name: e.name, dir, file, text, ...parsed, requires: splitRequires(parsed.data.metadata?.requires) });
  }
  return skills;
}

/** Requested skills plus everything they require, dependencies first. Throws on unknown names and cycles. */
export function resolveRequires(skills, names) {
  const order = [];
  const done = new Set();
  const visit = (name, path) => {
    if (done.has(name)) return;
    if (path.includes(name)) throw new Error(`dependency cycle: ${[...path.slice(path.indexOf(name)), name].join(' -> ')}`);
    const skill = skills.get(name);
    if (!skill) {
      const by = path.at(-1);
      throw new Error(by ? `skill "${by}" requires unknown skill "${name}"` : `unknown skill "${name}"`);
    }
    for (const r of skill.requires) visit(r, [...path, name]);
    done.add(name);
    order.push(name);
  };
  for (const n of names) visit(n, []);
  return order;
}
