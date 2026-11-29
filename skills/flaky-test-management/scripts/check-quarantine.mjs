#!/usr/bin/env node
// Every quarantined test file (*.quarantined.* in JavaScript and TypeScript, test_*_quarantined.py, *_quarantined_test.py,
// *_quarantined_test.go) and every Maestro flow in .maestro/ with the tag `quarantine` must have a complete, unexpired, approved entry in quarantine.json, and the reverse.
// Usage: node check-quarantine.mjs [--root DIR]     exit 0 clean, 1 violations
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const i = process.argv.indexOf('--root');
const root = path.resolve(i >= 0 ? process.argv[i + 1] : '.');
const MAX_DAYS = 14;
const MAX_FILES = 5;
const problems = [];
const out = execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' });
const QUARANTINED = /\.quarantined\.(\w+\.)*[cm]?[jt]sx?$|(^|\/)test_[^/]*_quarantined\.py$|_quarantined_test\.(py|go)$/;
const FLOW = /(^|\/)\.maestro\/.*\.ya?ml$/;
/** The tag in the flow's header (before `---`): `tags: [a, quarantine]` or one `- quarantine` line below `tags:`. */
const taggedFlow = (f) => {
  const header = readFileSync(path.join(root, f), 'utf8').split(/^---/m)[0];
  const tags = header.match(/^tags:[ \t]*(\[[^\]]*\]|(?:.*\r?\n(?:[ \t]*(?:-.*|#.*)?\r?\n)*))/m)?.[1] ?? '';
  return tags.replace(/#.*/g, '').split(/[[\],\s"']+/).includes('quarantine');
};
const files = out.split('\0').filter((f) => existsSync(path.join(root, f)) && (QUARANTINED.test(f) || (FLOW.test(f) && taggedFlow(f))));
// A Go file without the build tag still runs in the main suite, so it is not quarantined.
for (const f of files) if (f.endsWith('.go') && !/^\/\/go:build quarantine\s*$/m.test(readFileSync(path.join(root, f), 'utf8').split(/^package /m)[0])) problems.push(`${f}: needs the line "//go:build quarantine" before "package"`);

let entries = [];
const list = path.join(root, 'quarantine.json');
if (existsSync(list)) {
  try { entries = JSON.parse(readFileSync(list, 'utf8')).entries; } catch (e) { problems.push(`quarantine.json: ${e.message}`); }
  if (!Array.isArray(entries)) { problems.push('quarantine.json: "entries" must be an array'); entries = []; }
}
const day = 86_400_000;
const today = Date.parse(new Date().toISOString().slice(0, 10));
for (const e of entries) {
  const at = `quarantine.json ${e.file ?? '(no file)'}`;
  for (const k of ['file', 'issue', 'owner', 'approvedBy', 'since', 'expires', 'evidence']) {
    if (typeof e[k] !== 'string' || !e[k].trim() || /[<>]/.test(e[k])) problems.push(`${at}: "${k}" is missing`);
  }
  const since = Date.parse(e.since);
  const expires = Date.parse(e.expires);
  if (!/^\d{4}-\d\d-\d\d$/.test(e.since ?? '') || !/^\d{4}-\d\d-\d\d$/.test(e.expires ?? '') || Number.isNaN(since) || Number.isNaN(expires)) {
    problems.push(`${at}: dates must be YYYY-MM-DD`);
  } else {
    if (since > today + day) problems.push(`${at}: "since" is in the future`);
    if (expires < today) problems.push(`${at}: expired on ${e.expires}; fix the test or delete it with approval`);
    if (expires - since > MAX_DAYS * day) problems.push(`${at}: longer than ${MAX_DAYS} days`);
  }
  if (!files.includes(e.file)) problems.push(`${at}: no such quarantined file; remove the entry`);
}
const names = entries.map((e) => e.file);
for (const f of files) if (!names.includes(f)) problems.push(`${f}: quarantined without an entry`);
if (new Set(names).size !== names.length) problems.push('quarantine.json: duplicate entries');
if (files.length > MAX_FILES) problems.push(`${files.length} quarantined files; the limit is ${MAX_FILES}. Stop adding tests and fix these`);

if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`FAIL: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`OK: ${files.length} quarantined file(s)`);
