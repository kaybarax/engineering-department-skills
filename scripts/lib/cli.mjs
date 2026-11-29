import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export class UsageError extends Error {}

/** Arguments shared by the maintenance scripts. */
export function parseCommon(usage, argv = process.argv.slice(2)) {
  let root = REPO_ROOT;
  let check = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--check' && usage.includes('--check')) check = true;
    else if (argv[i] === '--root' && argv[i + 1] && !argv[i + 1].startsWith('--')) root = resolve(argv[(i += 1)]);
    else if (argv[i] === '--help' || argv[i] === '-h') { console.log(`Usage: ${usage}`); process.exit(0); }
    else { console.error(`Unknown or incomplete argument: ${argv[i]}\nUsage: ${usage}`); process.exit(2); }
  }
  return { root, check };
}
