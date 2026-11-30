import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { git, writeIn } from './workspace.mjs';

/** What the known-good and known-bad solutions of a scenario may use. */
export function solutionContext(d) {
  return {
    dir: d, git: (...a) => git(d, ...a), write: (p, t) => writeIn(d, p, t), read: (p) => readFileSync(join(d, p), 'utf8'),
    remove: (p) => existsSync(join(d, p)) && rmSync(join(d, p), { recursive: true }),
    replace: (p, from, to) => { const t = readFileSync(join(d, p), 'utf8'); if (!t.includes(from)) throw new Error(`${p}: text not found: ${from}`); writeIn(d, p, t.replace(from, to)); },
  };
}
