#!/usr/bin/env node
// Builds the capacity report from result files. No figure is typed by hand.
//   perf-report.mjs --results perf/results --env perf/environment.json --notes perf/notes.md --out docs/performance/report.md
//   add --check to verify an existing report is exactly what the result files produce
// Notes may contain figures only as {{scenario.metric.stat}}, for example {{load.http_req_duration.p(95)}},
// or {{env.key}}. Any other digit or spelled-out English number in the notes is rejected.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const opt = { results: 'perf/results', env: 'perf/environment.json', notes: 'perf/notes.md', out: 'docs/performance/report.md' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const k = argv[i].replace(/^--/, '');
  if (k === 'check') opt.check = true;
  else if (k in opt && argv[i + 1]) opt[k] = argv[(i += 1)];
  else { console.error(`usage: perf-report.mjs [--results DIR] [--env FILE] [--notes FILE] [--out FILE] [--check]\nbad argument: ${argv[i]}`); process.exit(2); }
}
const fail = (m) => { console.error(`FAIL: ${m}`); process.exit(1); };
const json = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { return fail(`${f}: ${e.message}`); } };

if (!existsSync(opt.results)) fail(`no results directory ${opt.results}`);
const files = readdirSync(opt.results).filter((f) => f.endsWith('.summary.json')).sort();
if (files.length === 0) fail(`no *.summary.json in ${opt.results}; run a scenario first`);

const runs = files.map((f) => {
  const full = path.join(opt.results, f);
  const data = json(full);
  const v = (m, s) => {
    const x = data.metrics?.[m]?.values?.[s];
    return typeof x === 'number' && Number.isFinite(x) ? x : fail(`${f}: ${m}.${s} is missing`);
  };
  if (f !== `${data.scenario}.summary.json`) fail(`${f}: scenario is "${data.scenario}"`);
  if (!(v('http_reqs', 'count') > 0)) fail(`${f}: zero requests were sent`);
  if (!(data.state?.testRunDurationMs > 0)) fail(`${f}: no run duration`);
  const thresholds = Object.entries(data.metrics).flatMap(([m, d]) => Object.entries(d.thresholds ?? {}).map(([e, t]) => {
    if (typeof t.ok !== 'boolean') fail(`${f}: threshold ${m} ${e} has no result`);
    return { label: `${m} ${e}`, ok: t.ok };
  }));
  if (thresholds.length === 0) fail(`${f}: no thresholds, so nothing was judged`);
  return { f, data, v, thresholds, sha: createHash('sha256').update(readFileSync(full)).digest('hex') };
});

const env = json(opt.env);
for (const k of ['target', 'commit', 'cpu', 'memory', 'databasePool', 'generator', 'dataVolume']) {
  if (!env[k] || /<|replace|todo/i.test(String(env[k]))) fail(`${opt.env}: "${k}" is not filled in`);
}
const notes = existsSync(opt.notes) ? readFileSync(opt.notes, 'utf8') : fail(`no notes file ${opt.notes}`);
const bare = notes.replace(/\{\{[^{}]*\}\}/g, '').replace(/\b[A-Za-z]\w*\b/g, '');
const stray = bare.split('\n').findIndex((l) => /\p{N}/u.test(l));
if (stray >= 0) fail(`${opt.notes}:${stray + 1}: figure typed by hand; use {{scenario.metric.stat}}`);

// Spelled out is still typed by hand. Ordinals are allowed, because "second" is also a unit of time.
const NUMBER_WORD = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|dozens?|half|halves|quarters?|twice|thrice|doubled?|tripled?|(?:two|three|four|five|ten)fold)\b/i;
notes.replace(/\{\{[^{}]*\}\}/g, '').split('\n').forEach((l, i) => {
  const word = NUMBER_WORD.exec(l.replaceAll('_', ' '))?.[0];
  if (word) fail(`${opt.notes}:${i + 1}: number written as a word ("${word}"); use {{scenario.metric.stat}} or reword`);
});

const num = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(x !== 0 && Math.abs(x) < 1 ? 4 : 2));
const rendered = notes.replace(/\{\{([^{}]*)\}\}/g, (_, raw) => {
  const [head, metric, ...rest] = raw.trim().split('.');
  if (head === 'env') return env[metric] !== undefined ? String(env[metric]) : fail(`${opt.notes}: unknown ${raw}`);
  const run = runs.find((r) => r.data.scenario === head);
  if (!run) fail(`${opt.notes}: no result for scenario "${head}"`);
  return num(run.v(metric, rest.join('.')));
});

const row = (r) => {
  const dropped = r.data.metrics.dropped_iterations?.values?.count ?? 0;
  const failed = r.thresholds.filter((t) => !t.ok);
  return `| ${r.data.scenario} | ${num(r.data.state.testRunDurationMs / 1000)} | ${num(r.v('http_reqs', 'count'))} | ${num(r.v('http_reqs', 'rate'))} | ${num(r.v('http_req_duration', 'med'))} | ${num(r.v('http_req_duration', 'p(95)'))} | ${num(r.v('http_req_duration', 'p(99)'))} | ${num(r.v('http_req_failed', 'rate') * 100)} | ${num(dropped)} | ${failed.length ? 'FAILED' : 'passed'} |`;
};
const report = `<!-- Generated by scripts/perf-report.mjs. Do not edit: run it again. -->
# Load test report

## Environment (declared by the person who ran the test, not measured)
${Object.entries(env).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

## Results
| Scenario | Duration (s) | Requests | Average req/s | Median (ms) | p95 (ms) | p99 (ms) | Failed (%) | Dropped iterations | Thresholds |
|---|---|---|---|---|---|---|---|---|---|
${runs.map(row).join('\n')}

Average req/s covers the whole run, ramps included. It is not a capacity figure.

## Thresholds
${runs.flatMap((r) => r.thresholds.map((t) => `- ${r.data.scenario}: \`${t.label}\` ${t.ok ? 'passed' : '**FAILED**'}`)).join('\n')}

## Notes
${rendered.trim()}

## Source files
${runs.map((r) => `- \`${path.posix.join(opt.results, r.f)}\` sha256 \`${r.sha}\`, finished ${r.data.finishedAt}`).join('\n')}
`;
if (opt.check) {
  if (!existsSync(opt.out)) fail(`no report at ${opt.out}`);
  if (readFileSync(opt.out, 'utf8') !== report) fail(`${opt.out} differs from what the result files produce`);
  console.log(`OK: ${opt.out} matches ${runs.length} result file(s)`);
} else {
  mkdirSync(path.dirname(opt.out), { recursive: true });
  writeFileSync(opt.out, report);
  console.log(`wrote ${opt.out} from ${runs.length} result file(s)`);
}
