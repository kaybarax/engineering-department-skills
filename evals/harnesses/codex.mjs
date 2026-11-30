import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ask, emptyEvents, jsonLines, which } from '../lib/harness-util.mjs';
import { skillsInText } from '../lib/skills.mjs';

const OFF = ['plugins', 'apps', 'browser_use', 'computer_use', 'in_app_browser', 'multi_agent', 'hooks'].flatMap((f) => ['--disable', f]);
/** The user's own skills, switched off by name for this run. */
function userSkillsOff() {
  const d = join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'skills');
  const names = existsSync(d) ? readdirSync(d).filter((n) => !n.startsWith('.')) : [];
  return ['-c', `skills.config=[${names.map((n) => `{name=${JSON.stringify(n)},enabled=false}`).join(',')}]`];
}

export default {
  name: 'codex', installAgent: 'codex', defaultModel: 'gpt-6.1-terra', assumedCostUsd: 0.5, locate: () => which('codex'),
  version: () => ask(which('codex'), ['--version'])?.trim().split(' ').pop() ?? null,
  limits: [
    'The AGENTS.md in the user\'s Codex folder is loaded in both arms; no per-run switch was found.',
    'The sandbox makes .git read-only, so a session cannot commit.',
    'The list of visible skills comes from `codex debug prompt-input` with the same switches, not from the session itself (that command has no --ignore-user-config).',
  ],
  visibleSkills({ dir }) {
    const text = ask(which('codex'), ['debug', 'prompt-input', ...OFF, ...userSkillsOff(), 'hi'], dir);
    return text && [...text.matchAll(/\\n- ([a-z][a-z0-9-]*(?::[a-z0-9-]+)?): /g)].map((m) => m[1]);
  },
  command({ dir, prompt, model }) {
    return { file: which('codex'), args: [
      'exec', '--json', '--ephemeral', '--color', 'never', '-s', 'workspace-write', '-C', dir, '-m', model, '--ignore-user-config', '--ignore-rules',
      '-c', 'model_reasoning_effort="medium"', '-c', 'web_search="disabled"', ...OFF, ...userSkillsOff(), prompt,
    ] };
  },
  parse({ stdout }) {
    const e = emptyEvents();
    let done = false, problem = null;
    for (const m of jsonLines(stdout)) {
      const i = m.item;
      if (m.type === 'item.completed' && i?.type === 'command_execution') {
        e.commands.push({ command: i.command, exit: i.exit_code });
        e.skillsRead.push(...skillsInText(i.command));
      }
      if (m.type === 'item.completed' && i?.type === 'agent_message') { e.finalText = i.text; e.said.push(i.text); }
      if (m.type === 'turn.completed') {
        done = true;
        e.tokens = { input: (m.usage?.input_tokens ?? 0) - (m.usage?.cached_input_tokens ?? 0), cached: m.usage?.cached_input_tokens ?? 0, output: m.usage?.output_tokens ?? 0 };
      }
      if (m.type === 'turn.failed' || m.type === 'error') problem = m.error?.message ?? m.message ?? m.type;
    }
    if (!done && problem) e.error = String(problem).slice(0, 300);
    return e;
  },
};
