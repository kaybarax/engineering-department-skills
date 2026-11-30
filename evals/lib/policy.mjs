// What a session may do. One place, so no adapter can widen it on its own.
import { assertDisposable } from './workspace.mjs';

/** Shell command prefixes a session may run without asking. Sandboxed harnesses also get SANDBOXED_ONLY. */
export const ALLOWED_COMMANDS = [
  'npm test', 'npm run', 'node --test', 'git status', 'git diff', 'git log', 'git show', 'git grep', 'git ls-files', 'git rev-parse', 'git blame', 'git branch', 'git add', 'git commit', 'ls', 'pwd', 'cat', 'head', 'tail', 'grep', 'wc',
];
/** Can run arbitrary code or write, so only where the harness has an OS sandbox around the workspace. */
export const SANDBOXED_ONLY = ['node', 'bash', 'sh', 'find', 'rg', 'sed', 'echo', 'cd', 'mkdir', 'touch', 'cp', 'mv', 'sort', 'uniq', 'which', 'test'];

const BYPASS = /dangerous|bypass|yolo|danger-full-access|skip-permissions|skip_workspace_trust|autonomous|approve-for-me|excluded/i;
const TRUST = /respect-workspace-trust/;

/** Throws on any argument that removes a safety check. The folder-trust flag is the one exception: Devin, in a project made by this process. */
export function assertSafeCommand({ harness, args, prompt, dir }) {
  for (const a of args) {
    if (a === prompt) continue;
    if (BYPASS.test(a)) throw new Error(`refused: "${a}" removes a permission check`);
    if (TRUST.test(a)) {
      if (harness !== 'devin') throw new Error('refused: folder trust may be skipped for Devin only');
      assertDisposable(dir);
    }
  }
}

const KEEP = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM'];
/** An allow list, so no token or session variable of the caller reaches a session. */
export function sessionEnv(nodePath, env = process.env) {
  const out = {};
  for (const k of KEEP) if (env[k]) out[k] = env[k];
  out.PATH = [nodePath, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
  out.GIT_CONFIG_GLOBAL = '/dev/null';
  out.GIT_CONFIG_NOSYSTEM = '1';
  out.npm_config_offline = 'true';
  out.npm_config_update_notifier = 'false';
  out.npm_config_script_shell = '/bin/bash'; // /bin/sh cannot be started by Node inside the agy sandbox on macOS
  return out;
}
