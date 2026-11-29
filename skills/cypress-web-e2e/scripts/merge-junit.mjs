#!/usr/bin/env node
// Joins the JUnit files of one Cypress run (one per spec) into one report for check-tests.mjs.
//   merge-junit.mjs <folder with *.xml> <output file>
// Exit 1: no report, or one that is truncated; then no output file is left behind. Exit 2: usage.
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const count = (text, pattern) => (text.match(pattern) ?? []).length;
const attribute = (attributes, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];

/** Returns the totals. Throws when the result could not be trusted. */
export function mergeJunit(dir, out) {
  rmSync(out, { force: true });
  let names = [];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith('.xml'));
  } catch { /* reported as no report */ }
  if (names.length === 0) throw new Error(`no report in ${dir}: Cypress did not finish a spec, or the reporter is not "junit"`);

  const total = { tests: 0, failures: 0, errors: 0, skipped: 0, time: 0 };
  const reports = names.map((name) => {
    const xml = readFileSync(path.join(dir, name), 'utf8');
    const [, attributes, body] = /^\s*(?:<\?xml[^>]*\?>)?\s*<testsuites\b((?:[^>"]|"[^"]*")*)>([\s\S]*)<\/testsuites>\s*$/.exec(xml) ?? [];
    if (body === undefined) throw new Error(`${name} is empty, truncated or not a JUnit report`);
    const plain = body.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
    const file = attribute(plain, 'file') ?? name;
    // Without includePending the reporter gives only a number for skipped tests; a gate that reads test cases would miss them.
    const missing = Math.max(0, Number(attribute(attributes, 'skipped') ?? 0) - count(plain, /<skipped\b/g));
    const pending = Array.from({ length: missing }, (_, i) => `    <testcase name="pending test ${i + 1}" classname="${file}" time="0"><skipped/></testcase>\n`).join('');
    total.tests += count(plain, /<testcase\b/g) + missing;
    total.failures += count(plain, /<failure\b/g);
    total.errors += count(plain, /<error\b/g);
    total.skipped += count(plain, /<skipped\b/g) + missing;
    total.time += Number(attribute(attributes, 'time') ?? 0);
    return { file, text: `${body.trim()}\n${pending && `  <testsuite name="${file}">\n${pending}  </testsuite>\n`}` };
  });
  reports.sort((a, b) => (a.file < b.file ? -1 : 1));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="Cypress" tests="${total.tests}" failures="${total.failures}" errors="${total.errors}" skipped="${total.skipped}" time="${total.time.toFixed(3)}">
${reports.map((r) => r.text).join('')}</testsuites>
`);
  return { ...total, reports: reports.length };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [dir, out, ...rest] = process.argv.slice(2);
  if (!dir || !out || rest.length > 0) {
    console.error('usage: merge-junit.mjs <folder with *.xml> <output file>');
    process.exit(2);
  }
  try {
    const { reports, tests, failures, skipped } = mergeJunit(dir, out);
    console.log(`${out}: ${reports} report(s), ${tests} test(s), ${failures} failed, ${skipped} skipped`);
  } catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exit(1);
  }
}
