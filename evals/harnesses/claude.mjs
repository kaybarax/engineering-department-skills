import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ALLOWED_COMMANDS, SANDBOXED_ONLY } from '../lib/policy.mjs';
import { ask, emptyEvents, jsonLines } from '../lib/harness-util.mjs';
import { skillsInText } from '../lib/skills.mjs';

const BASE = join(homedir(), 'Library', 'Application Support', 'Claude', 'claude-code');
let found;
function locate() {
  if (found) return found;
  const versions = existsSync(BASE) ? readdirSync(BASE).filter((v) => /^\d/.test(v)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : [];
  for (const v of versions) for (const id of readdirSync(join(BASE, v))) {
    const p = join(BASE, v, id, 'claude.app', 'Contents', 'MacOS', 'claude');
    if (existsSync(p)) return (found = p);
  }
  return (found = 'claude');
}

export default {
  name: 'claude', installAgent: 'claude', defaultModel: 'haiku', assumedCostUsd: 0.5, locate,
  version: () => ask(locate(), ['--version'])?.trim().split(' ')[0] ?? null,
  limits: ['Built-in skills of Claude Code (for example code-review, debug, verify) stay available in both arms.'],
  visibleSkills: () => null, // the init event of the session says it
  command({ prompt, model, budgetUsd }) {
    return { file: locate(), args: [
      '-p', prompt, '--model', model, '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
      '--setting-sources', 'project', '--strict-mcp-config', '--permission-mode', 'acceptEdits', '--max-budget-usd', String(budgetUsd),
      // Shell commands run in the OS sandbox, and nothing leaves it.
      '--settings', JSON.stringify({ sandbox: { enabled: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false } }),
      '--disallowedTools', 'WebFetch,WebSearch',
      '--allowedTools', [...ALLOWED_COMMANDS, ...SANDBOXED_ONLY].map((c) => `Bash(${c}:*)`).join(','),
    ] };
  },
  parse({ stdout }) {
    const e = emptyEvents();
    for (const m of jsonLines(stdout)) {
      if (m.type === 'system' && m.subtype === 'init') { e.visibleSkills = [...(m.skills ?? []), ...(m.slash_commands ?? [])]; e.model = m.model; }
      if (m.type === 'assistant') for (const c of m.message?.content ?? []) {
        if (c.type === 'text') e.said.push(c.text);
        if (c.type !== 'tool_use') continue;
        if (c.name === 'Skill') e.skillsRead.push(String(c.input?.skill ?? c.input?.command ?? ''));
        if (c.name === 'Read') e.skillsRead.push(...skillsInText(c.input?.file_path));
        if (c.name === 'Bash') { e.commands.push({ command: String(c.input?.command ?? '') }); e.skillsRead.push(...skillsInText(c.input?.command)); }
      }
      if (m.type === 'result') {
        e.finalText = m.result ?? '';
        e.costUsd = m.total_cost_usd ?? null;
        e.tokens = { input: (m.usage?.input_tokens ?? 0) + (m.usage?.cache_creation_input_tokens ?? 0), cached: m.usage?.cache_read_input_tokens ?? 0, output: m.usage?.output_tokens ?? 0 };
        e.denied = (m.permission_denials ?? []).map((d) => String(d.tool_input?.command ?? d.tool_input?.file_path ?? d.tool_name));
        if (m.is_error || m.subtype !== 'success') e.error = `${m.subtype}: ${String(m.result ?? (m.errors ?? []).join('; ')).slice(0, 300)}`;
      }
    }
    return e;
  },
};
