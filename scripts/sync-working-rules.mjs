#!/usr/bin/env node
// Inserts or refreshes the working-rules block in every skill. --check reports drift and writes nothing.
import { writeFileSync } from 'node:fs';
import { NO_WORKING_RULES } from './lib/config.mjs';
import { parseCommon } from './lib/cli.mjs';
import { loadSkills } from './lib/skills.mjs';
import { applyBlock, rulesBlock } from './lib/working-rules.mjs';

const { root, check } = parseCommon('sync-working-rules.mjs [--check] [--root <repo>]');
const block = rulesBlock(root);
let changed = 0;
let failed = 0;
for (const s of loadSkills(root).values()) {
  if (NO_WORKING_RULES.includes(s.name) || !s.text) continue;
  try {
    const next = applyBlock(s.text, block);
    if (next === s.text) continue;
    changed += 1;
    console.log(`${check ? 'OUT OF DATE' : 'updated'}: skills/${s.name}/SKILL.md`);
    if (!check) writeFileSync(s.file, next);
  } catch (e) {
    failed += 1;
    console.error(`ERROR: skills/${s.name}/SKILL.md: ${e.message}`);
  }
}
console.log(`${changed} skill(s) ${check ? 'out of date' : 'updated'}, ${failed} error(s).`);
process.exit(failed || (check && changed) ? 1 : 0);
