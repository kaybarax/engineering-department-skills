#!/usr/bin/env node
// Offline check, touches no database. Usage: node check-migrations.mjs [--write] [DIR] (default db/migrations)
// Fails on bad names, duplicate timestamps, missing up/down, or an edit to a file already in checksums.json.
// --write adds new files to checksums.json. It never changes an existing entry.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const write = args.includes('--write');
const dir = resolve(args.find((a) => a !== '--write') ?? 'db/migrations');
const lockFile = join(dir, 'checksums.json');
const known = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : {};
const files = readdirSync(dir).filter((f) => /\.m?js$/.test(f)).sort();
const problems = [];
const seen = new Map();

if (!files.length) problems.push(`no migrations in ${dir}`);
for (const file of files) {
  const stamp = /^(\d{14})-[a-z0-9_-]+\.mjs$/.exec(file)?.[1];
  if (!stamp) problems.push(`${file}: name must be YYYYMMDDHHMMSS-slug.mjs`);
  else if (seen.has(stamp)) problems.push(`${file}: same timestamp as ${seen.get(stamp)}`);
  else seen.set(stamp, file);
  try {
    const migration = await import(pathToFileURL(join(dir, file)).href);
    for (const name of ['up', 'down']) {
      if (typeof (migration[name] ?? migration.default?.[name]) !== 'function') problems.push(`${file}: ${name}() is missing`);
    }
  } catch (error) {
    problems.push(`${file}: ${error.message}`);
  }
  const checksum = createHash('sha256').update(readFileSync(join(dir, file))).digest('hex');
  if (known[file] && known[file] !== checksum) problems.push(`${file}: edited after it was recorded; write a new migration`);
  else if (!known[file] && write) known[file] = checksum;
  else if (!known[file]) problems.push(`${file}: not in checksums.json; run with --write and commit it`);
}
for (const file of Object.keys(known)) if (!files.includes(file)) problems.push(`${file}: recorded but missing`);

if (problems.length) {
  for (const problem of problems) console.error(`FAIL ${problem}`);
  process.exit(1);
}
if (write) writeFileSync(lockFile, `${JSON.stringify(known, null, 2)}\n`);
console.log(`OK ${files.length} migration(s)`);
