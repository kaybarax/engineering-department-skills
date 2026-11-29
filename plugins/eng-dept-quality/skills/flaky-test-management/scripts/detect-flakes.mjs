#!/usr/bin/env node
// Runs a test command many times on unchanged code and compares each test's outcome.
// Usage: node detect-flakes.mjs --junit reports/unit.xml --runs 20 -- <command> [args]
// Exit: 0 every test passed every time, 1 flaky or failing tests found, 2 cannot judge
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';

const argv = process.argv.slice(2);
const split = argv.indexOf('--');
const opts = split >= 0 ? argv.slice(0, split) : [];
const cmd = split >= 0 ? argv.slice(split + 1) : [];
const val = (k) => opts[opts.indexOf(k) + 1];
const runs = Number(val('--runs'));
const junit = opts.includes('--junit') ? val('--junit') : '';
if (!junit || !Number.isInteger(runs) || runs < 2 || cmd.length === 0) {
  console.error('usage: detect-flakes.mjs --junit FILE --runs N(>=2) -- <command>');
  process.exit(2);
}
const seen = new Map();
let aborted = 0;
for (let i = 1; i <= runs; i += 1) {
  rmSync(junit, { force: true });
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.error) { console.error(`FAIL: ${r.error.message}`); process.exit(2); }
  if (!existsSync(junit)) { aborted += 1; console.log(`run ${i}: exit ${r.status}, no report`); continue; }
  const xml = readFileSync(junit, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  let count = 0;
  let failed = 0;
  const outcome = new Map();
  for (const m of xml.matchAll(/<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    count += 1;
    const id = `${/\bclassname="([^"]*)"/.exec(m[1])?.[1] ?? ''} :: ${/\bname="([^"]*)"/.exec(m[1])?.[1] ?? ''}`;
    const o = /<(failure|error)\b/.test(m[3] ?? '') ? 'fail' : /<skipped\b/.test(m[3] ?? '') ? 'skip' : 'pass';
    if (o === 'fail') failed += 1;
    // Same name used twice in one run: keep the worst outcome.
    if (outcome.get(id) !== 'fail') outcome.set(id, o);
  }
  for (const [id, o] of outcome) {
    if (!seen.has(id)) seen.set(id, []);
    seen.get(id).push(o);
  }
  if (r.status !== 0 && failed === 0) { aborted += 1; console.log(`run ${i}: exit ${r.status} without a failing test`); }
  else console.log(`run ${i}: ${count} test(s), ${failed} failed`);
}
if (seen.size === 0) { console.error('FAIL: no tests were recorded'); process.exit(2); }
let bad = 0;
for (const [id, results] of seen) {
  const failures = results.filter((x) => x === 'fail').length;
  if (failures === 0 && results.length === runs && !results.includes('skip')) continue;
  bad += 1;
  const kind = failures === results.length ? 'ALWAYS FAILS' : failures > 0 ? 'FLAKY' : results.includes('skip') ? 'SKIPPED' : 'NOT ALWAYS RUN';
  console.log(`${kind} ${id}: ${failures} failure(s) in ${results.length} of ${runs} run(s)`);
}
if (aborted) console.log(`${aborted} run(s) ended abnormally`);
console.log(`${seen.size} test(s), ${runs} run(s), ${bad} unstable`);
process.exit(bad || aborted ? 1 : 0);
