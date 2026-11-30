import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDb(file = ':memory:') {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = ON');
  const plain = (row) => (row ? { ...row } : undefined);
  const db = {
    all: (sql, ...args) => raw.prepare(sql).all(...args).map(plain),
    get: (sql, ...args) => plain(raw.prepare(sql).get(...args)),
    run: (sql, ...args) => raw.prepare(sql).run(...args),
    exec: (sql) => raw.exec(sql),
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const out = fn(db); raw.exec('COMMIT'); return out; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
  };
  return db;
}

/** Runs the .sql files of a folder in order of name, each one once. */
export function migrate(db, dir) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (db.get('SELECT 1 FROM schema_migrations WHERE name = ?', name)) continue;
    db.tx(() => {
      db.exec(readFileSync(join(dir, name), 'utf8'));
      db.run('INSERT INTO schema_migrations (name) VALUES (?)', name);
    });
  }
}
