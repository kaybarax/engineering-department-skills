import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ALLOWED_COMMANDS, SANDBOXED_ONLY } from '../lib/policy.mjs';
import { ask, emptyEvents, jsonLines, which } from '../lib/harness-util.mjs';
import { skillsInText } from '../lib/skills.mjs';

const bin = () => which('agy');
const dirs = (d) => (existsSync(d) ? readdirSync(d) : []);

export default {
  name: 'agy', installAgent: 'antigravity', defaultModel: 'gemini-3.8-flash-medium', assumedCostUsd: 0.3, locate: bin,
  version: () => ask(bin(), ['--version'])?.trim() ?? null,
  limits: [
    'No per-run switch for the user\'s plugins, skills, MCP servers or hooks was found: they are present in both arms. None of them is ours, checked by folder listing before each run.',
    'A conversation record is kept in the user\'s Antigravity folder; no switch was found.',
    'A command outside the allow list ends the turn without an answer (recorded as a harness error).',
    'The sandbox makes .git read-only, so a session cannot commit.',
  ],
  /** The CLI has no listing, so this is what the documented folders hold, not what the session reports. */
  visibleSkills({ dir }) {
    const g = join(homedir(), '.gemini');
    const plugins = join(g, 'config', 'plugins');
    return [join(dir, '.agents', 'skills'), join(g, 'config', 'skills'), join(g, 'skills'), join(g, 'antigravity', 'skills'), join(g, 'antigravity-cli', 'skills'), join(g, 'antigravity-cli', 'builtin', 'skills'),
      ...dirs(plugins).map((p) => join(plugins, p, 'skills'))].flatMap(dirs);
  },
  command({ prompt, model }) {
    // Any Git command: the sandbox keeps .git read-only, and one refused command would end the whole turn.
    const allow = [...ALLOWED_COMMANDS, ...SANDBOXED_ONLY, 'git'].map((c) => `command(${c})`);
    return { file: bin(), args: ['-p', prompt, '--model', model, '--mode', 'accept-edits', '--sandbox', '--output-format', 'stream-json', '--settings', JSON.stringify({ permissions: { allow } })] };
  },
  parse({ stdout, stderr }) {
    const e = emptyEvents();
    for (const m of jsonLines(stdout)) {
      if (m.event === 'init') e.model = m.init?.model;
      const s = m.step_update;
      if (s?.step_type === 'tool' && s.state !== 'ACTIVE') {
        const p = s.tool_info?.parameters ?? {};
        if (s.tool_name === 'run_command') { e.commands.push({ command: String(p.CommandLine ?? '') }); e.skillsRead.push(...skillsInText(p.CommandLine)); }
        else if (/read|view/.test(s.tool_name ?? '')) e.skillsRead.push(...skillsInText(JSON.stringify(p)));
        else if (s.tool_name === 'use_skill' || s.tool_name === 'activate_skill') e.skillsRead.push(String(p.name ?? p.Name ?? p.skill ?? ''));
      }
      if (m.event === 'result') {
        const r = m.result ?? {};
        e.finalText = r.response ?? r.text ?? '';
        e.tokens = { input: r.usage?.input_tokens ?? 0, cached: r.usage?.cache_read_tokens ?? 0, output: (r.usage?.output_tokens ?? 0) + (r.usage?.thinking_tokens ?? 0) };
        if (r.status !== 'SUCCESS') e.error = `${r.status}: ${String(r.error ?? '').slice(0, 300)}`;
      }
    }
    if (!e.finalText && !e.error && /auto-denied/.test(stderr ?? '')) e.error = `the turn ended because a command outside the allow list was refused: ${e.commands.at(-1)?.command ?? 'unknown'}`;
    return e;
  },
};
