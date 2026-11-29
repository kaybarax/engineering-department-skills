#!/usr/bin/env node
// Runs statements that cannot be inside a transaction (CREATE/DROP/REINDEX INDEX CONCURRENTLY).
// Usage: node run-concurrent.mjs [DIR]   (default db/concurrent; one statement per NNNN-name.sql)
// Reads DATABASE_DIRECT_URL. Records applied files with a checksum in public.concurrent_migrations.
// A failed CREATE INDEX CONCURRENTLY leaves an INVALID index: this reports it and stops.
// Dropping it is left to a person, because it may belong to another session that is still building.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import pg from 'pg';

const dir = process.argv[2] ?? 'db/concurrent';
const LOCK = 7236540219;
const ALLOWED = /^(create\s+(unique\s+)?index\s+concurrently|drop\s+index\s+concurrently|reindex\s+(\([^)]*\)\s+)?(index|table)\s+concurrently)\s/i;

if (!process.env.DATABASE_DIRECT_URL) throw new Error('DATABASE_DIRECT_URL is required');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
if (!files.length) throw new Error(`no .sql files in ${dir}`);

const plan = files.map((file) => {
  const text = readFileSync(join(dir, file), 'utf8');
  const sql = text.replace(/--.*$/gm, '').trim().replace(/;\s*$/, '');
  if (!ALLOWED.test(`${sql} `) || sql.includes(';')) throw new Error(`${file}: exactly one CONCURRENTLY index statement per file`);
  return { file, sql, checksum: createHash('sha256').update(text).digest('hex') };
});

const client = new pg.Client({ connectionString: process.env.DATABASE_DIRECT_URL });
await client.connect();
try {
  await client.query("SET lock_timeout = '5s'");
  // try-lock and poll: a session blocked in pg_advisory_lock() holds a snapshot, and CREATE INDEX
  // CONCURRENTLY in the lock holder would wait for that snapshot for ever.
  for (let attempt = 1; ; attempt++) {
    const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK]);
    if (rows[0].ok) break;
    if (attempt === 60) throw new Error('another runner has held the lock for 60s');
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  await client.query(`CREATE TABLE IF NOT EXISTS public.concurrent_migrations (
    file text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const invalid = async () => (await client.query(
    'SELECT indexrelid::regclass::text AS name FROM pg_index WHERE NOT indisvalid ORDER BY 1')).rows.map((r) => r.name);

  const before = await invalid();
  if (before.length) throw new Error(`invalid indexes exist: ${before.join(', ')}. Confirm no build is running (pg_stat_progress_create_index), then DROP INDEX CONCURRENTLY each one`);
  const { rows } = await client.query('SELECT file, checksum FROM public.concurrent_migrations');
  const applied = new Map(rows.map((r) => [r.file, r.checksum]));
  for (const { file, sql, checksum } of plan) {
    if (applied.has(file)) {
      if (applied.get(file) !== checksum) throw new Error(`${file} was edited after it was applied; add a new file instead`);
      continue;
    }
    console.log(`applying ${file}`);
    await client.query(sql);
    const after = await invalid();
    if (after.length) throw new Error(`${file} left invalid indexes: ${after.join(', ')}`);
    await client.query('INSERT INTO public.concurrent_migrations (file, checksum) VALUES ($1, $2)', [file, checksum]);
  }
  console.log(`${plan.length} file(s) up to date`);
} finally {
  await client.end();
}
