#!/usr/bin/env node
// Joins the JUnit files of one Cypress run (one per spec) into one report for check-tests.mjs.
//   merge-junit.mjs <folder with *.xml> <output file>
// Exit 1: no report, one that is not well-formed XML, or totals that name more failures or tests than the cases show; then no output file is left behind. Exit 2: usage.
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const count = (text, pattern) => (text.match(pattern) ?? []).length;
const attribute = (attributes, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];

const NAME = '[A-Za-z_][\\w.:-]*';
const PIECE = new RegExp(`<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|<!--[\\s\\S]*?-->|<\\?[\\s\\S]*?\\?>|</(${NAME})\\s*>|<(${NAME})((?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(/?)>|[^<]+`, 'y');
const PARENTS = { testsuites: [''], testsuite: ['testsuites', 'testsuite'], testcase: ['testsuite'], failure: ['testcase'], error: ['testcase'], skipped: ['testcase'] };

/** Reads the report strictly: what a pattern cannot find (an unclosed or misplaced element) must not pass as "no failure". */
function elements(xml) {
  const stack = [];
  const found = [];
  let roots = 0;
  for (let at = 0; at < xml.length;) {
    PIECE.lastIndex = at;
    const m = PIECE.exec(xml);
    if (!m) throw new Error(`is not well-formed XML near "${xml.slice(at, at + 40)}"`);
    at = PIECE.lastIndex;
    const [text, close, open, attributes, selfClosing] = m;
    if (close) {
      if (stack.pop() !== close) throw new Error(`is not well-formed XML: unexpected </${close}>`);
    } else if (open) {
      const parent = stack.at(-1) ?? '';
      if (PARENTS[open] && !PARENTS[open].includes(parent)) throw new Error(`is not a JUnit report: <${open}> in <${parent}>`);
      if (!parent && ((roots += 1) > 1 || open !== 'testsuites')) throw new Error('is not one <testsuites> document');
      found.push({ name: open, attributes });
      if (!selfClosing) stack.push(open);
    } else if (!text.startsWith('<') && stack.length === 0 && text.trim()) throw new Error('is not well-formed XML: text outside the document');
  }
  if (stack.length > 0 || roots !== 1) throw new Error('is empty or truncated');
  return found;
}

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
    let found;
    try { found = elements(xml); } catch (error) { throw new Error(`${name} ${error.message}`, { cause: error }); }
    const missing = Math.max(0, Number(attribute(attributes, 'skipped') ?? 0) - count(plain, /<skipped\b/g));
    const cases = { tests: count(plain, /<testcase\b/g) + missing, failures: count(plain, /<(failure|error)\b/g) };
    cases.errors = cases.failures;
    const suites = found.filter((e) => e.name === 'testsuites' || e.name === 'testsuite');
    for (const [key, shown] of Object.entries(cases)) {
      if (key === 'tests' && cases.failures > 0) continue; // a failed hook leaves tests out, and the report fails anyway
      const said = Math.max(...suites.map((e) => Number(attribute(e.attributes, key) ?? 0)));
      if (!(said <= shown)) throw new Error(`${name} reports ${key}="${said}" but shows ${shown}`);
    }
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
