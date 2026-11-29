#!/usr/bin/env node
// Checks relative links, images and #anchors in Markdown files. No dependencies.
// Usage: node scripts/check-doc-links.mjs [path ...]   (default: docs README.md)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

const inputs = process.argv.slice(2);
const targets = inputs.length > 0 ? inputs : ['docs', 'README.md'].filter((p) => existsSync(p));
const walk = (p) =>
  statSync(p).isDirectory()
    ? readdirSync(p)
        .filter((n) => n !== 'node_modules' && n !== '.git')
        .flatMap((n) => walk(join(p, n)))
    : extname(p) === '.md'
      ? [p]
      : [];

for (const t of targets) {
  if (!existsSync(t)) {
    console.error(`FAIL: ${t} does not exist`);
    process.exit(1);
  }
}
const files = targets.flatMap(walk);
if (files.length === 0) {
  console.error('FAIL: no Markdown files found');
  process.exit(1);
}

const prose = (text) => text.replace(/^(\s*)(`{3,}|~{3,})[\s\S]*?^\s*\2\s*$/gm, '').replace(/`[^`\n]*`/g, '');
const slug = (h) =>
  h
    .replace(/<[^>]+>/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
const anchors = (file) => {
  const seen = new Map();
  const ids = new Set();
  const text = readFileSync(file, 'utf8');
  const noFences = text.replace(/^(\s*)(`{3,}|~{3,})[\s\S]*?^\s*\2\s*$/gm, '');
  for (const [, h] of noFences.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
    const s = slug(h);
    const n = seen.get(s) ?? 0;
    seen.set(s, n + 1);
    ids.add(n === 0 ? s : `${s}-${n}`);
  }
  for (const [, id] of noFences.matchAll(/<[^>]+\b(?:id|name)="([^"]+)"/g)) ids.add(id);
  return ids;
};

let checked = 0;
const broken = [];
for (const file of files) {
  const text = prose(readFileSync(file, 'utf8'));
  const links = [
    ...text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*)?\)/g),
    ...text.matchAll(/^\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm),
  ].map((m) => m[1]);
  for (const link of links) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('//')) continue;
    checked += 1;
    let path, hash;
    try {
      [path, hash] = link.split('#').map(decodeURIComponent);
    } catch {
      broken.push(`${file}: ${link} (malformed percent-encoding; write a literal % as %25)`);
      continue;
    }
    const target = path === '' ? file : path.startsWith('/') ? resolve(`.${path}`) : resolve(dirname(file), path);
    if (!existsSync(target)) broken.push(`${file}: ${link} (missing file)`);
    else if (hash && extname(target) === '.md' && !anchors(target).has(hash.toLowerCase()))
      broken.push(`${file}: ${link} (missing heading)`);
  }
}
for (const b of broken) console.error(`BROKEN ${b}`);
console.log(`${files.length} file(s), ${checked} relative link(s), ${broken.length} broken`);
process.exit(broken.length === 0 ? 0 : 1);
