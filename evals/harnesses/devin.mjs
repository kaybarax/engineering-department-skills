import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED_COMMANDS } from '../lib/policy.mjs';
import { assertDisposable } from '../lib/workspace.mjs';
import { ask, emptyEvents } from '../lib/harness-util.mjs';
import { skillsInText } from '../lib/skills.mjs';

const BIN = '/Applications/Devin.app/Contents/Resources/app/extensions/windsurf/devin/bin/devin';
const CONFIG = {
  version: 1,
  read_config_from: Object.fromEntries(['agents_standard', 'cursor', 'windsurf', 'claude', 'copilot', 'codex', 'kiro', 'opencode', 'zed', 'cloud'].map((k) => [k, false])),
  permissions: { allow: ALLOWED_COMMANDS.map((c) => `Exec(${c})`) },
};
/** A per-run file beside the project; the user's config is neither read nor changed. Sign-in is stored elsewhere and is not copied. */
function config(root) {
  const p = join(root, 'devin-config.json');
  writeFileSync(p, JSON.stringify(CONFIG));
  return p;
}

export default {
  name: 'devin', installAgent: 'devin', defaultModel: 'swe-2-1-medium', assumedCostUsd: 0, locate: () => BIN,
  version: () => ask(BIN, ['version'])?.trim().split(' ')[1] ?? null,
  limits: [
    'AGENTS.md is switched off (agents_standard), because the owner\'s global AGENTS.md cannot be switched off alone. So the "with" arm measures skill descriptions without the AGENTS.md pointer.',
    'Shell commands run without an OS sandbox; only the allow list of policy.mjs runs, and plain `node` is not on it.',
    'Devin is told by its own prompt to edit through shell commands; those outside the allow list are refused, so it has to use its edit tool. Compound commands may be refused too.',
    'Skills in ~/.config/devin/skills (none of ours) and built-in skills stay available in both arms.',
    'A session record is kept in the user\'s Devin data folder; no switch was found.',
  ],
  visibleSkills({ dir, root }) {
    const text = ask(BIN, ['--process-model', 'in-process', '--config', config(root), 'skills', 'list'], dir);
    return text && [...text.matchAll(/^ {2}\/?([a-z0-9:-]+) +\[/gm)].map((m) => m[1]);
  },
  command({ dir, root, prompt, model }) {
    assertDisposable(dir); // the trust flag below is allowed for projects of this run only
    return { file: BIN, args: [
      '--model', model, '--permission-mode', 'accept-edits', '--process-model', 'in-process', '--config', config(root),
      '--respect-workspace-trust', 'false', '--export', join(root, 'session.json'), '-p', prompt,
    ] };
  },
  parse({ stdout, root }) {
    const e = emptyEvents();
    e.finalText = stdout.trim();
    const file = join(root, 'session.json');
    if (!existsSync(file)) { e.error = 'no session export'; return e; }
    const log = JSON.parse(readFileSync(file, 'utf8'));
    e.model = log.agent?.model_name ?? null;
    for (const step of log.steps ?? []) for (const call of step.tool_calls ?? []) {
      const a = call.arguments ?? {};
      const name = call.function_name ?? '';
      const result = (step.observation?.results ?? []).find((r) => r.source_call_id === call.tool_call_id)?.content;
      if (/rejected/i.test(String(result).slice(0, 80))) e.denied.push(String(a.command ?? name));
      if (name === 'exec') { e.commands.push({ command: String(a.command ?? '') }); e.skillsRead.push(...skillsInText(a.command)); }
      else if (name === 'skill') e.skillsRead.push(String(a.skill ?? a.name ?? ''));
      else if (name === 'read') e.skillsRead.push(...skillsInText(JSON.stringify(a)));
    }
    const m = log.final_metrics ?? {};
    e.tokens = { input: (m.total_prompt_tokens ?? 0) - (m.total_cached_tokens ?? 0), cached: m.total_cached_tokens ?? 0, output: m.total_completion_tokens ?? 0 };
    return e;
  },
};
