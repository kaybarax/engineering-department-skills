#!/usr/bin/env node
// Puts NOTICE and `license:` in every skill, so attribution travels with a single copied skill. --check writes nothing.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCommon } from './lib/cli.mjs';
import { loadSkills } from './lib/skills.mjs';

const LICENSE_ID = 'Apache-2.0';
const { root, check } = parseCommon('sync-license.mjs [--check] [--root <repo>]');
const notice = readFileSync(join(root, 'NOTICE'), 'utf8');
if (!existsSync(join(root, 'LICENSE'))) throw new Error('LICENSE is missing');
let changed = 0;
const put = (file, current, next) => {
  if (current === next) return;
  changed += 1;
  console.log(`${check ? 'OUT OF DATE' : 'updated'}: ${file}`);
  if (!check) writeFileSync(file, next);
};
for (const s of loadSkills(root).values()) {
  if (!s.text) continue;
  const file = join(s.dir, 'NOTICE');
  put(file, existsSync(file) ? readFileSync(file, 'utf8') : null, notice);
  const end = s.text.indexOf('\n---', 4);
  const head = s.text.slice(0, end);
  const next = /^license:.*$/m.test(head)
    ? head.replace(/^license:.*$/m, `license: ${LICENSE_ID}`)
    : head.replace(/^(description:.*)$/m, (m) => `${m}\nlicense: ${LICENSE_ID}`);
  put(s.file, s.text, next + s.text.slice(end));
}
console.log(`${changed} file(s) ${check ? 'out of date' : 'updated'}.`);
process.exit(check && changed ? 1 : 0);
