#!/usr/bin/env node
// Generates catalog.json from skill frontmatter and bundles. --check reports drift and writes nothing.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderCatalog } from './lib/catalog.mjs';
import { parseCommon } from './lib/cli.mjs';
import { loadSkills } from './lib/skills.mjs';

const { root, check } = parseCommon('build-catalog.mjs [--check] [--root <repo>]');
const skills = loadSkills(root);
const broken = [...skills.values()].filter((s) => s.text && s.errors.length);
for (const s of broken) console.error(`ERROR: skills/${s.name}/SKILL.md: ${s.errors.join('; ')}`);
if (broken.length) process.exit(1);

const file = join(root, 'catalog.json');
const next = renderCatalog(root, skills);
const same = existsSync(file) && readFileSync(file, 'utf8') === next;
if (check) {
  console.log(same ? 'catalog.json is up to date.' : 'catalog.json is out of date; run: node scripts/build-catalog.mjs');
  process.exit(same ? 0 : 1);
}
if (!same) writeFileSync(file, next);
console.log(`catalog.json ${same ? 'unchanged' : 'written'} (${JSON.parse(next).skills.length} skills).`);
