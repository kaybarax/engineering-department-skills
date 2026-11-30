import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrate, openDb } from '../../../packages/db/index.mjs';

export const dataDir = (env = process.env) => env.CRM_DIR ?? 'data';

export function openCrm(dir = dataDir()) {
  mkdirSync(dir, { recursive: true });
  const db = openDb(join(dir, 'crm.db'));
  migrate(db, new URL('../migrations', import.meta.url).pathname);
  return { db, dir };
}
export function readJson(dir, name, fallback) {
  const file = join(dir, name);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback;
}
export const writeJson = (dir, name, value) => writeFileSync(join(dir, name), JSON.stringify(value, null, 1));
