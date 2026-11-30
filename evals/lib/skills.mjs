import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './workspace.mjs';

export const REPO_SKILLS = new Set(readdirSync(join(REPO, 'skills')).filter((n) => existsSync(join(REPO, 'skills', n, 'SKILL.md'))));
const OWN_PLUGIN = /^eng-dept-[a-z-]+:/;

/** Names of skills whose SKILL.md is opened by a command or path. A listing of the folder does not count. */
export function skillsInText(text) {
  return [...String(text ?? '').matchAll(/(?:^|[\s'"/=:])skills\/([a-z0-9-]+)\/SKILL\.md/g)].map((m) => m[1]);
}

/** Splits used skills into ours, in order of first use, and others (built in or of the user). */
export function splitSkills(names) {
  const own = [], other = [];
  for (const raw of names) {
    const name = raw.replace(OWN_PLUGIN, '');
    const list = REPO_SKILLS.has(name) ? own : other;
    if (!list.includes(name)) list.push(name);
  }
  return { own, other };
}

/** `visible`: raw names the harness offers, or null when it cannot tell. */
export function checkIsolation(arm, visible) {
  if (!visible) return { status: 'unverified' };
  const plugin = visible.filter((n) => OWN_PLUGIN.test(n));
  if (plugin.length) return { status: 'leak', names: plugin };
  const own = [...new Set(visible)].filter((n) => REPO_SKILLS.has(n));
  if (arm === 'without') return own.length ? { status: 'leak', names: own } : { status: 'ok', visible: 0 };
  return own.length ? { status: 'ok', visible: own.length } : { status: 'missing' };
}
