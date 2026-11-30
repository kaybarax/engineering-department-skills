#!/usr/bin/env node
// Markdown report from the JSONL results: node evals/report.mjs [results folder...]
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readResults, runKey } from './lib/results.mjs';
import { wilson } from './lib/stats.mjs';
import { REPO } from './lib/workspace.mjs';

const pct = (x) => `${Math.round(x * 100)}%`;
const uniq = (a) => [...new Set(a.filter(Boolean))];
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? Math.round((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2) : null; };
const num = (n) => (n === null || n === undefined ? '-' : n.toLocaleString('en-US'));
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 160);
function group(rows, key) { const m = new Map(); for (const r of rows) { const k = key(r); m.set(k, [...(m.get(k) ?? []), r]); } return m; }

/** Harness errors are outside the rate. A timeout is a run without a correct result, so it counts as not passed. */
export function summary(rows) {
  const c = (k) => rows.filter((r) => r.class === k).length;
  const pass = c('pass'), n = pass + c('agent-failed') + c('timeout');
  return { pass, n, failed: c('agent-failed'), timeout: c('timeout'), harness: c('harness-error'), interval: wilson(pass, n) };
}
const rate = (s) => (s.n ? `${s.pass}/${s.n} = ${pct(s.pass / s.n)} (${pct(s.interval[0])} to ${pct(s.interval[1])})` : 'not measured');

export function report(records) {
  if (!records.length) return 'No results.\n';
  const last = new Map();
  for (const r of records) last.set(runKey(r), r); // a retry replaces the harness error before it
  const rows = [...last.values()];
  const out = ['# Evaluation report', '', `- Dates: ${uniq(rows.map((r) => r.at?.slice(0, 10))).sort().join(', ')}. Commits: ${uniq(rows.map((r) => r.commit)).join(', ')}. Skills tree: ${uniq(rows.map((r) => r.skillsTree)).join(', ')}.`,
    '- Rates: passes of completed runs, with the Wilson 95% interval. Timeouts count as not passed. Harness errors count as neither.', '- With few runs the intervals are wide. Overlapping intervals show no difference.', ''];
  const combo = (r) => [r.suite, r.harness, r.harnessVersion, r.model, r.adapterHash, r.skillsTree].join('|');
  out.push('## Summary', '', '| Suite | Harness | Model | Arm | Passed (95% interval) | Agent failed | Timeout | Harness error | Median input / cached / output tokens | Cost USD |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const [, g] of group(rows, (r) => `${combo(r)}|${r.arm}`)) {
    const s = summary(g), r = g[0], real = g.filter((x) => x.class !== 'harness-error');
    const cost = g.some((x) => x.costUsd !== null && x.costUsd !== undefined) ? g.reduce((a, x) => a + (x.costUsd ?? 0), 0).toFixed(3) : 'not reported';
    out.push(`| ${r.suite} | ${r.harness} ${r.harnessVersion} | ${r.model} | ${r.arm} | ${rate(s)} | ${s.failed} | ${s.timeout} | ${s.harness} | ${['input', 'cached', 'output'].map((k) => num(median(real.map((x) => x.tokens?.[k])))).join(' / ')} | ${cost} |`);
  }
  for (const [, g] of group(rows, combo)) {
    const r = g[0];
    out.push('', `## ${r.suite}: ${r.harness} ${r.harnessVersion}, ${r.model}`, '', '| Scenario | With skills | Without skills | Skills read (with) | Failure reasons |', '|---|---|---|---|---|');
    for (const [id, sg] of [...group(g, (x) => x.id)].sort()) {
      const arm = (a) => { const s = summary(sg.filter((x) => x.arm === a)); return s.n ? `${s.pass}/${s.n}` : '-'; };
      const reasons = uniq(sg.filter((x) => x.class !== 'pass').map((x) => `${x.arm}, ${x.class}: ${x.reason}`));
      out.push(`| ${id} | ${arm('with')} | ${arm('without')} | ${cell(uniq(sg.filter((x) => x.arm === 'with').flatMap((x) => [...x.skills, ...x.otherSkills.map((n) => `(${n})`)])).join(', '))} | ${cell(reasons.join('; '))} |`);
    }
    out.push('', `Isolation: ${[...group(g, (x) => `${x.arm} ${x.isolation?.status}`)].map(([k, v]) => `${k} ${v.length}`).join(', ')}.`);
    for (const l of uniq(g.flatMap((x) => x.limits ?? []))) out.push(`- Limit: ${l}`);
  }
  return `${out.join('\n')}\n`;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const dirs = process.argv.slice(2);
  process.stdout.write(report(readResults(dirs.length ? dirs : [join(REPO, 'evals', 'results')])));
}
