#!/usr/bin/env node
// Compares two JSON reports of one suite (jest --json, vitest --reporter=json) by test name, status and how often each appears.
//   compare-test-names.mjs <before.json> <after.json>
// Exit 0: both lists are the same, not empty, and no test, hook or file failed. 1: a difference, a failure or nothing to compare. 2: usage or unreadable.
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (files.length !== 2) {
  console.error('usage: compare-test-names.mjs <before.json> <after.json>');
  process.exit(2);
}
const SAME = { pending: 'skipped', disabled: 'skipped' }; // Jest's words for what Vitest calls skipped

function read(file) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(report.testResults)) throw new Error('no testResults: not a Jest or Vitest JSON report');
  const tests = report.testResults.flatMap((r) => r.assertionResults.map((a) => ({ status: SAME[a.status] ?? a.status, name: [...a.ancestorTitles, a.title].join(' | ') })));
  // A failed file without a failed test: it could not be loaded, or a hook threw (afterAll leaves every test passed).
  const broken = report.testResults.filter((r) => r.status === 'failed' && !r.assertionResults.some((a) => a.status === 'failed')).map((r) => r.name);
  if (report.success === false && broken.length === 0 && !tests.some((t) => t.status === 'failed')) broken.push('the report says success: false');
  return { names: tests.map((t) => `${t.status} | ${t.name}`).sort(), tests, broken };
}
/** Items of a that b does not have, counting repeats. */
function extra(a, b) {
  const left = new Map();
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1);
  return a.filter((x) => {
    const n = left.get(x) ?? 0;
    left.set(x, n - 1);
    return n <= 0;
  });
}

const [before, after] = files.map((file) => {
  try { return read(file); } catch (error) {
    console.error(`FAIL: ${file}: ${error.message}`);
    return process.exit(2);
  }
});
const problems = [];
for (const [label, report] of [['before', before], ['after', after]]) {
  if (!report.tests.some((t) => t.status === 'passed')) problems.push(`${label}: no test passed`);
  for (const f of report.broken) problems.push(`${label}: failed outside its tests (load or hook): ${f}`);
  for (const t of report.tests) if (!['passed', 'skipped', 'todo'].includes(t.status)) problems.push(`${label}: ${t.status}: ${t.name}`);
  for (const t of report.tests) if (t.status === 'skipped') console.log(`${label}: skipped: ${t.name}`);
}
for (const x of extra(before.names, after.names)) problems.push(`missing after: ${x}`);
for (const x of extra(after.names, before.names)) problems.push(`only after: ${x}`);
for (const p of problems) console.error(`FAIL: ${p}`);
console.log(`before ${before.tests.length}, after ${after.tests.length}, ${problems.length} problem(s)`);
process.exit(problems.length > 0 ? 1 : 0);
