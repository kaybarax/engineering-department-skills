// Dry run: no model. The child plays the known-good (or, with model "bad", the known-bad) solution of the scenario.
import { fileURLToPath } from 'node:url';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { emptyEvents, jsonLines } from '../lib/harness-util.mjs';

const player = fileURLToPath(new URL('../lib/fake-session.mjs', import.meta.url));
export default {
  name: 'fake', installAgent: 'claude', defaultModel: 'good', assumedCostUsd: 0.01, locate: () => process.execPath, version: () => '1.0.0', limits: ['No model: for testing the runner only.'],
  visibleSkills({ dir }) { const d = join(dir, '.claude', 'skills'); return existsSync(d) ? readdirSync(d) : []; },
  command: ({ dir, prompt, model, scenario, arm }) => ({ file: process.execPath, args: [player, scenario.suite, scenario.id, model, dir, arm, prompt] }),
  parse({ stdout }) { return { ...emptyEvents(), ...jsonLines(stdout).at(-1) }; },
};
