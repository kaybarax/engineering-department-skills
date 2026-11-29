#!/usr/bin/env node
// Fail on an invalid registry, expired flags, flags used in code but not registered, and registered flags nobody uses.
// Usage: check-flags.mjs <registry.json> <src-dir> [YYYY-MM-DD]    Finds getFlag('key') calls.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const [file, src, today = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
const { flags } = JSON.parse(readFileSync(file, 'utf8'));
const bad = [];
const keys = new Set();
for (const f of flags) {
  if (!/^[a-z][a-z0-9-]+$/.test(f.key ?? '') || keys.has(f.key)) bad.push(`bad or duplicate key ${f.key}`);
  keys.add(f.key);
  if (!['boolean', 'string', 'number', 'object'].includes(f.type) || f.default === null || typeof f.default !== f.type) bad.push(`${f.key}: type and default disagree`);
  if (!f.owner) bad.push(`${f.key}: no owner`);
  if (!['release', 'experiment', 'ops', 'permission'].includes(f.kind)) bad.push(`${f.key}: bad kind`);
  if (['release', 'experiment'].includes(f.kind) && !/^\d{4}-\d{2}-\d{2}$/.test(f.expires ?? '')) bad.push(`${f.key}: needs an expiry date`);
  if (f.expires && f.expires < today) bad.push(`${f.key}: expired ${f.expires}`);
}
const used = new Set();
let scanned = 0;
(function walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'build'].includes(e.name)) continue;
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.[cm]?[jt]sx?$/.test(e.name)) { scanned++; for (const m of readFileSync(p, 'utf8').matchAll(/\bgetFlag\(\s*(['"`])([^'"`]+)\1/g)) used.add(m[2]); }
  }
})(src);
if (scanned === 0) bad.push(`no source files under ${src}`);
for (const k of used) if (!keys.has(k)) bad.push(`${k}: used but not registered`);
for (const k of keys) if (!used.has(k)) bad.push(`${k}: registered but not used`);
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log(`${flags.length} flags ok, ${scanned} files scanned`);
