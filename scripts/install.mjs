#!/usr/bin/env node
import { REPO_ROOT, UsageError } from './lib/cli.mjs';
import { AGENT_DIRS } from './lib/config.mjs';
import { install, uninstall, update } from './lib/installer.mjs';

const USAGE = `Usage:
  install-skills.sh [install] --target <dir> (--skill <name>... | --bundle <name>... | --all)
                    [--agent <agent>... | --dest <subdir>] [--force] [--dry-run]
  install-skills.sh update    --target <dir> [--skill <name>...] [--force] [--dry-run]
  install-skills.sh uninstall --target <dir> (--skill <name>... | --all) [--agent <agent>... | --dest <subdir>] [--force] [--dry-run]

Options:
  --target <dir>    existing project directory
  --skill <name>    skill to install, repeatable; required skills are added automatically
  --bundle <name>   a bundle from bundles/, repeatable
  --all             every skill
  --agent <agent>   ${Object.keys(AGENT_DIRS).join(', ')} or all; repeatable (default folder: .agents/skills)
  --dest <subdir>   folder inside the target, instead of --agent
  --force           replace (uninstall: remove) locally edited skills after moving them to a backup
  --dry-run         show the plan and write nothing`;

const VALUE = { '--target': 'target', '--dest': 'dest' };
const LIST = { '--skill': 'skill', '--bundle': 'bundle', '--agent': 'agent' };
const FLAG = { '--all': 'all', '--force': 'force', '--dry-run': 'dryRun' };
const ALLOWED = {
  install: ['--target', '--dest', '--skill', '--bundle', '--agent', '--all', '--force', '--dry-run'],
  update: ['--target', '--skill', '--force', '--dry-run'],
  uninstall: ['--target', '--dest', '--skill', '--agent', '--all', '--force', '--dry-run'],
};

function parse(argv) {
  const args = [...argv];
  const command = args[0] && !args[0].startsWith('-') ? args.shift() : 'install';
  if (!Object.hasOwn(ALLOWED, command)) throw new UsageError(`unknown command "${command}"`);
  const opts = { command, skill: [], bundle: [], agent: [], all: false, force: false, dryRun: false };
  while (args.length) {
    const a = args.shift();
    if (a === '--help' || a === '-h') return { help: true };
    if (!ALLOWED[command].includes(a)) throw new UsageError(`unknown option for ${command}: ${a}`);
    if (Object.hasOwn(FLAG, a)) { opts[FLAG[a]] = true; continue; }
    const v = args.shift();
    if (v === undefined || v === '' || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
    if (Object.hasOwn(LIST, a)) opts[LIST[a]].push(v);
    else if (opts[VALUE[a]] !== undefined) throw new UsageError(`${a} was given twice`);
    else opts[VALUE[a]] = v;
  }
  return opts;
}

try {
  const opts = parse(process.argv.slice(2));
  if (opts.help) console.log(USAGE);
  else {
    const context = { ...opts, root: REPO_ROOT, log: (m) => console.log(m), warn: (m) => console.error(`WARNING: ${m}`) };
    process.exitCode = { install, update, uninstall }[opts.command](context);
  }
} catch (e) {
  console.error(`ERROR: ${e.message}`);
  if (e instanceof UsageError) { console.error(USAGE); process.exitCode = 2; } else process.exitCode = 1;
}
