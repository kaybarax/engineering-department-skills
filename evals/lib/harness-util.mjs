import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { sessionEnv } from './policy.mjs';

export const jsonLines = (text) => text.split('\n').flatMap((l) => { try { return l.startsWith('{') ? [JSON.parse(l)] : []; } catch { return []; } });
export const emptyEvents = () => ({ finalText: '', said: [], skillsRead: [], commands: [], denied: [], visibleSkills: null, tokens: {}, costUsd: null, model: null, error: null });
export const env = () => sessionEnv(dirname(process.execPath));
/** The full path, because the PATH of a session is short. */
export const which = (name) => [...(process.env.PATH ?? '').split(':'), join(homedir(), '.local', 'bin')].filter(Boolean).map((d) => join(d, name)).find((p) => existsSync(p)) ?? name;
export function ask(file, args, cwd) {
  const r = spawnSync(file, args, { cwd, env: env(), encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 20e6 });
  return r.status === 0 ? r.stdout : null;
}
