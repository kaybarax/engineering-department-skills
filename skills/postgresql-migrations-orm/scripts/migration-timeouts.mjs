#!/usr/bin/env node
// Puts lock and statement timeouts at the top of migrations that are not committed yet. drizzle-kit does not write them,
// and Squawk refuses a migration that can wait for a lock without end.
// Usage: node scripts/migration-timeouts.mjs [DIR] [--lock 2s] [--statement 30s]   (default DIR: drizzle)
// Committed files are never changed: they may have been applied, and an edited migration no longer describes the database.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { lock: { type: 'string', default: '2s' }, statement: { type: 'string', default: '30s' } } });
for (const v of Object.values(values)) if (!/^[1-9]\d{0,5}(ms|s|min)$/.test(v)) throw new Error(`not a duration: ${v}`);
const dir = positionals[0] ?? 'drizzle';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
git('rev-parse', '--is-inside-work-tree'); // outside git nothing tells applied migrations from new ones: stop here
let hasHead = true;
try { git('rev-parse', '--verify', 'HEAD'); } catch { hasHead = false; }
const committed = new Set(hasHead ? git('ls-tree', '-r', '--name-only', 'HEAD', '--', `${dir}/`).split('\n').filter(Boolean).map((f) => f.split('/').at(-1)) : []);

const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
if (files.length === 0) throw new Error(`no .sql files in ${dir}`);
let changed = 0;
for (const file of files) {
  if (committed.has(file)) continue;
  const path = join(dir, file);
  const sql = readFileSync(path, 'utf8');
  const bare = sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const missing = ['lock_timeout', 'statement_timeout'].filter((name) => !new RegExp(`\\bset\\s+(local\\s+|session\\s+)?${name}\\b`, 'i').test(bare));
  if (missing.length === 0) continue;
  // LOCAL: drizzle runs the migrations in one transaction, and the setting must not stay on the connection.
  const head = missing.map((name) => `SET LOCAL ${name} = '${name === 'lock_timeout' ? values.lock : values.statement}';\n--> statement-breakpoint\n`).join('');
  writeFileSync(path, head + sql);
  console.log(`${path}: added ${missing.join(', ')}`);
  changed++;
}
console.log(`${changed} file(s) changed, ${committed.size} committed file(s) left alone`);
