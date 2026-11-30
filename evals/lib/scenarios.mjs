// Scenarios are data: one JSON file per trigger scenario, one folder per outcome scenario. Both are found by listing.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './workspace.mjs';

const BASE = join(REPO, 'evals', 'scenarios');
const walk = (d) => readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
function hash(paths) {
  const h = createHash('sha256');
  for (const p of paths) h.update(relative(BASE, p)).update('\0').update(readFileSync(p)).update('\0');
  return h.digest('hex').slice(0, 12);
}

/** Changes when an adapter or the permissions change: such runs are not comparable. */
export const adapterHash = (name) => hash([join(REPO, 'evals', 'harnesses', `${name}.mjs`), join(REPO, 'evals', 'lib', 'policy.mjs')]);

/** `trigger` is for tuning descriptions, `trigger-heldout` for measuring the result once. Same format. */
export function loadTrigger(suite = 'trigger') {
  const dir = join(BASE, suite);
  const fixture = join(dir, '_fixture');
  const shared = walk(fixture);
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const s = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    return { timeoutSec: 300, ...s, suite, id: f.slice(0, -5), fixtures: [fixture], pointer: false, hash: hash([join(dir, f), ...shared]) };
  });
}

/** A suite of outcome scenarios may share a `_base` project, over which each `fixture` is copied. */
export function loadOutcome(suite = 'outcome') {
  const dir = join(BASE, suite);
  const base = join(dir, '_base');
  const shared = existsSync(base) ? [base] : [];
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('_')).map((e) => e.name).sort().map((id) => {
    const d = join(dir, id);
    const setup = join(d, 'setup.mjs');
    return {
      ...JSON.parse(readFileSync(join(d, 'scenario.json'), 'utf8')), suite, id, prompt: readFileSync(join(d, 'prompt.md'), 'utf8').trim(),
      fixtures: [...shared, join(d, 'fixture')], setup: existsSync(setup) ? setup : undefined, pointer: true, hash: hash([...shared.flatMap(walk), ...walk(d)]),
      grader: () => import(pathToFileURL(join(d, 'grader.mjs'))), solutions: () => import(pathToFileURL(join(d, 'solutions.mjs'))),
    };
  });
}

export const SUITES = ['trigger', 'trigger-heldout', 'outcome', 'outcome-hard'];
export const loadSuite = (suite) => (suite.startsWith('trigger') ? loadTrigger(suite) : loadOutcome(suite));
