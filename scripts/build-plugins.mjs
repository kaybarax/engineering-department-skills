#!/usr/bin/env node
// Generates plugins/ and the marketplace files from skills/ and shared/plugin-packs.json. --check reports drift and writes nothing.
import { parseCommon } from './lib/cli.mjs';
import { checkPlugins, planPlugins, writePlugins } from './lib/plugins.mjs';

const { root, check } = parseCommon('build-plugins.mjs [--check] [--root <repo>]');

function main() {
  const plan = planPlugins(root);
  if (plan.errors.length) {
    for (const e of plan.errors) console.error(`ERROR: ${e}`);
    return 1;
  }
  if (check) {
    const lines = checkPlugins(root, plan);
    for (const l of lines) console.log(l);
    console.log(lines.length ? 'plugins are out of date; run: node scripts/build-plugins.mjs' : 'plugins are up to date.');
    return lines.length ? 1 : 0;
  }
  writePlugins(root, plan);
  for (const p of plan.packs) {
    const files = plan.files.filter((f) => f.path.startsWith(`plugins/${p.name}/`)).length;
    console.log(`${p.name}: ${p.skills.length} skills, ${files} files, ${p.listingChars} listing characters`);
  }
  console.log(`plugins written (${plan.packs.length} packs).`);
  return 0;
}

try {
  process.exitCode = main();
} catch (e) {
  console.error(`ERROR: ${e.message}`);
  process.exitCode = 1;
}
