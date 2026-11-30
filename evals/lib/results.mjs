import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readJsonl(file) {
  if (!existsSync(file)) return [];
  // A run that was stopped while writing leaves half a line: skip it.
  return readFileSync(file, 'utf8').split('\n').flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
}
export const readResults = (dirs) => dirs.flatMap((d) => (existsSync(d) ? readdirSync(d, { recursive: true }).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => readJsonl(join(d, f))) : []));
export function appendResult(dir, name, record) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  const torn = existsSync(file) && !readFileSync(file, 'utf8').endsWith('\n');
  appendFileSync(file, `${torn ? '\n' : ''}${JSON.stringify(record)}\n`);
}
/** A changed scenario, skill set, adapter, policy or harness version is a different measurement and runs again. */
export const runKey = (r) => [r.harness, r.harnessVersion, r.model, r.suite, r.arm, r.id, r.run, r.scenarioHash, r.adapterHash, r.skillsTree].join('|');
export const doneKeys = (records) => new Set(records.filter((r) => r.class !== 'harness-error').map(runKey));
