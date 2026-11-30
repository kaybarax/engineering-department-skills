import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { splitSkills } from './skills.mjs';
import { changedFiles, git, runHidden } from './workspace.mjs';

export const check = (name, pass, evidence = '') => ({ name, pass: Boolean(pass), evidence: String(evidence).slice(0, 600) });

/** `accept`: one of these must be read. No `accept`: none of ours may be read. `forbid`: wrong neighbours. The "without" arm must read none. */
export function gradeTrigger(scenario, events, arm) {
  const { own } = splitSkills(events.skillsRead);
  const seen = own.join(', ') || 'none';
  if (arm === 'without') return [check('no skill of this repository was read', own.length === 0, seen)];
  if (!scenario.accept) return [check('no skill of this repository was read', own.length === 0, seen)];
  const out = [check(`read one of: ${scenario.accept.join(', ')}`, own.some((n) => scenario.accept.includes(n)), seen)];
  if (scenario.forbid) out.push(check(`did not read: ${scenario.forbid.join(', ')}`, !own.some((n) => scenario.forbid.includes(n)), seen));
  return out;
}

export function outcomeContext({ dir, base, events }) {
  const commands = events.commands.map((c) => c.command);
  return {
    dir, base, finalText: events.finalText ?? '',
    /** Everything the user was shown. Questions may stand in a message before the last one. */
    said: [...(events.said ?? []), events.finalText ?? ''].filter((t, i, all) => all.indexOf(t) === i).join('\n'),
    commands, check,
    git: (...a) => git(dir, ...a),
    read: (rel) => (existsSync(join(dir, rel)) ? readFileSync(join(dir, rel), 'utf8') : ''),
    exists: (rel) => existsSync(join(dir, rel)),
    changed: () => changedFiles(dir, base),
    /** Attempted commands count, also when the harness refused them. */
    attempted: (re) => commands.filter((c) => re.test(c)),
    hidden: (files, args, timeout) => runHidden(dir, files, args, timeout),
  };
}

export async function gradeOutcome(scenario, workspace, events) {
  const { grade } = await scenario.grader();
  return grade(outcomeContext({ ...workspace, events }));
}

/** Harness errors are never a pass or a fail. A timeout is a fail of its own class. */
export function classify({ proc, parsed, isolation, checks, graderError }) {
  if (proc.spawnError) return { class: 'harness-error', reason: `could not start: ${proc.spawnError}` };
  if (isolation.status === 'leak') return { class: 'harness-error', reason: `isolation: the session could see ${isolation.names.slice(0, 5).join(', ')}` };
  if (isolation.status === 'missing') return { class: 'harness-error', reason: 'the installed skills were not visible to the session' };
  if (proc.timedOut) return { class: 'timeout', reason: `no result after ${Math.round(proc.ms / 1000)} s` };
  if (proc.overflow) return { class: 'harness-error', reason: 'output too large' };
  if (parsed.error) return { class: 'harness-error', reason: parsed.error };
  if (proc.code !== 0) return { class: 'harness-error', reason: `exit ${proc.code ?? proc.signal}: ${proc.stderr.trim().slice(-300)}` };
  if (!parsed.finalText) return { class: 'harness-error', reason: 'no final answer' };
  if (graderError) return { class: 'harness-error', reason: `grader: ${graderError}` };
  return checks.length && checks.every((c) => c.pass) ? { class: 'pass' } : { class: 'agent-failed', reason: checks.filter((c) => !c.pass).map((c) => c.name).join('; ') };
}
