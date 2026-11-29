#!/usr/bin/env node
import { parseCommon } from './lib/cli.mjs';
import { validate } from './lib/validate.mjs';

const { root } = parseCommon('validate-skills.sh [--root <repo>]');
try {
  const { count, errors } = validate(root);
  for (const e of errors) console.error(`ERROR: ${e}`);
  console.log(`Validated ${count} skill(s) with ${errors.length} error(s).`);
  process.exitCode = errors.length || count === 0 ? 1 : 0;
} catch (e) {
  console.error(`ERROR: ${e.message}`);
  process.exitCode = 1;
}
