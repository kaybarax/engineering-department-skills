#!/usr/bin/env node
// Judges one test run from its JUnit report, then compares it with the committed baseline.
// Works for any runner that writes JUnit XML (Vitest, Jest, Playwright, pytest, gotestsum).
//
//   check-tests.mjs --suite unit --junit reports/unit.xml [--coverage coverage/coverage-summary.json]
//                   [--baseline quality-baseline.json] [--base-ref REF] [--write]
//
// Fails on: missing/empty report, zero tests, any failure, any skipped test, a value below the
// baseline, or a baseline lowered compared with --base-ref (default $VERIFY_BASE_REF).
// --write raises the baseline to this run's values; it never lowers one.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const opt = { baseline: 'quality-baseline.json', 'base-ref': process.env.VERIFY_BASE_REF ?? '' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const key = argv[i].replace(/^--/, '');
  if (key === 'help') { console.log('usage: check-tests.mjs --suite NAME --junit FILE [--coverage FILE] [--baseline FILE] [--base-ref REF] [--write]'); process.exit(0); }
  if (key === 'write') opt.write = true;
  else if (['suite', 'junit', 'coverage', 'baseline', 'base-ref'].includes(key) && argv[i + 1] !== undefined) opt[key] = argv[(i += 1)];
  else { console.error(`unknown or incomplete argument: ${argv[i]}`); process.exit(2); }
}
if (!opt.suite || !opt.junit) { console.error('--suite and --junit are required'); process.exit(2); }

const problems = [];
const die = () => {
  for (const p of problems) console.error(`FAIL ${opt.suite}: ${p}`);
  process.exit(1);
};
if (!existsSync(opt.junit)) { problems.push(`no report at ${opt.junit}; the runner did not finish`); die(); }
const xml = readFileSync(opt.junit, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
if (!/<\/testsuites?>\s*$|<testsuites?\b[^>]*\/>\s*$/.test(xml)) { problems.push('report is empty or truncated'); die(); }

let tests = 0;
for (const m of xml.matchAll(/<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
  tests += 1;
  const name = `${/\bclassname="([^"]*)"/.exec(m[1])?.[1] ?? ''} ${/\bname="([^"]*)"/.exec(m[1])?.[1] ?? ''}`.trim();
  const inner = m[3] ?? '';
  if (/<(failure|error)\b/.test(inner)) problems.push(`failed: ${name}`);
  if (/<skipped\b/.test(inner)) problems.push(`skipped: ${name}`);
}
if (tests === 0) problems.push('zero tests ran');
for (const m of xml.matchAll(/<testsuite\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
  for (const k of ['failures', 'errors']) {
    const v = Number(new RegExp(`\\b${k}="(\\d+)"`).exec(m[1])?.[1] ?? 0);
    if (v > 0 && !problems.some((p) => p.startsWith('failed'))) problems.push(`suite reports ${k}=${v}`);
  }
}
const now = { tests };
if (opt.coverage) {
  let total;
  try { total = JSON.parse(readFileSync(opt.coverage, 'utf8')).total; } catch (e) { problems.push(`coverage unreadable: ${e.message}`); die(); }
  for (const k of ['lines', 'statements', 'functions', 'branches']) {
    const pct = total?.[k]?.pct;
    if (typeof pct !== 'number') problems.push(`coverage has no numeric ${k} (no files measured?)`);
    else now[k] = Math.floor(pct * 100) / 100;
  }
  if (!(total?.lines?.total > 0)) problems.push('coverage measured zero lines');
}
if (problems.length) die();

const load = (text, where) => {
  try { return JSON.parse(text); } catch (e) { problems.push(`${where} is not valid JSON: ${e.message}`); return die(); }
};
const file = existsSync(opt.baseline) ? load(readFileSync(opt.baseline, 'utf8'), opt.baseline) : { version: 1, suites: {}, approvedDecreases: [] };
const recorded = file.suites?.[opt.suite];

if (opt.write) {
  const next = { ...(recorded ?? {}) };
  for (const [k, v] of Object.entries(now)) next[k] = Math.max(v, recorded?.[k] ?? 0);
  file.suites = { ...file.suites, [opt.suite]: next };
  writeFileSync(opt.baseline, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`baseline ${opt.suite}: ${JSON.stringify(next)}`);
  process.exit(0);
}
if (!recorded) { problems.push(`no baseline for this suite in ${opt.baseline}; run once with --write and commit the file`); die(); }

for (const [k, v] of Object.entries(recorded)) {
  if (typeof v !== 'number') problems.push(`baseline ${k} is not a number`);
  else if (now[k] === undefined) problems.push(`baseline has ${k} but this run did not measure it`);
  else if (now[k] < v) problems.push(`${k} ${now[k]} is below the baseline ${v}`);
}

// The baseline itself may not be lowered, except by an entry a person approved (put this file under CODEOWNERS).
const ref = opt['base-ref'];
if (ref && !/^0+$/.test(ref)) {
  if (!/^[\w][\w./~^-]*$/.test(ref)) { problems.push(`bad base ref: ${ref}`); die(); }
  try { execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { stdio: 'ignore' }); }
  catch { problems.push(`base ref ${ref} not found; fetch full history (fetch-depth: 0)`); die(); }
  const prefix = execFileSync('git', ['rev-parse', '--show-prefix'], { encoding: 'utf8' }).trim();
  let oldText = null;
  try { oldText = execFileSync('git', ['show', `${ref}:${prefix}${path.normalize(opt.baseline)}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* first adoption */ }
  if (oldText !== null) {
    const old = load(oldText, `${ref}:${opt.baseline}`);
    const seen = new Set((old.approvedDecreases ?? []).map((d) => JSON.stringify(d)));
    for (const [suite, metrics] of Object.entries(old.suites ?? {})) {
      for (const [k, from] of Object.entries(metrics)) {
        const to = file.suites?.[suite]?.[k];
        if (typeof to === 'number' && to >= from) continue;
        const ok = (file.approvedDecreases ?? []).some((d) => !seen.has(JSON.stringify(d)) && d.suite === suite && d.metric === k
          && d.from === from && d.to === (to ?? null) && d.approvedBy?.trim() && d.reason?.trim());
        if (!ok) problems.push(`baseline lowered: ${suite}.${k} ${from} -> ${to ?? 'removed'} without an approvedDecreases entry`);
      }
    }
  }
}
if (problems.length) die();
console.log(`OK ${opt.suite}: ${JSON.stringify(now)} (baseline ${JSON.stringify(recorded)})`);
