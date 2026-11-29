#!/usr/bin/env node
// Usage: node check-plan.mjs <plan.md> [spec.md]   exit 0 ok, 1 problems, 2 usage or unreadable
// Checks fields, dependencies, requirement coverage, and that unordered tasks never share a file.
import fs from 'node:fs';

const FIELDS = ['Covers', 'Depends on', 'Files', 'Test first', 'Verify', 'Undo', 'Status'];
const [planFile, specFile, extra] = process.argv.slice(2);
if (!planFile || planFile === '--help' || extra) { console.error('Usage: node check-plan.mjs <plan.md> [spec.md]'); process.exit(2); }
const read = (f) => {
  try { return fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, ''); }
  catch (e) { console.error(`cannot read ${f}: ${e.message}`); process.exit(2); }
};
const list = (s) => (!s || /^none$/i.test(s.trim()) ? [] : s.split(',').map((x) => x.trim().replace(/^`|`$/g, '')).filter(Boolean));
const problems = [];
const tasks = new Map();
let cur = null;
for (const line of read(planFile).split('\n')) {
  if (/\b(TBD|TODO|FIXME)\b|\?\?\?/.test(line) || /<[A-Za-z][^>\n]*\s[^>\n]*>|<(name|title|file)>/.test(line)) problems.push(`placeholder left: ${line.trim()}`);
  const h = /^### (T-\d{2,}) (\S.*)$/.exec(line);
  if (h) {
    if (tasks.has(h[1])) problems.push(`${h[1]} appears twice`);
    cur = { id: h[1], f: {} };
    tasks.set(h[1], cur);
    continue;
  }
  if (/^### /.test(line)) { problems.push(`heading must be "### T-01 Title": ${line}`); cur = null; continue; }
  if (/^## /.test(line)) cur = null;
  const m = cur && /^- ([A-Z][a-z ]+): *(.*)$/.exec(line);
  if (m) cur.f[m[1]] = m[2].trim();
}
if (!tasks.size) problems.push('no tasks');
for (const t of tasks.values()) {
  for (const k of FIELDS) if (!t.f[k]) problems.push(`${t.id}: "${k}" is missing`);
  t.deps = list(t.f['Depends on']);
  t.files = list(t.f.Files);
  t.covers = list(t.f.Covers);
  for (const d of t.deps) if (!tasks.has(d)) problems.push(`${t.id}: depends on unknown ${d}`);
  if (!t.files.length) problems.push(`${t.id}: names no files`);
  for (const f of t.files) if (f.startsWith('/') || f.split('/').includes('..') || /[*?]/.test(f)) problems.push(`${t.id}: "${f}" must be a relative file, or a folder ending in /`);
  if (t.f['Test first'] && /^(none|n\/a)\b/i.test(t.f['Test first']) && !/^none: .{10,}/i.test(t.f['Test first'])) problems.push(`${t.id}: no test needs "none: <reason>"`);
  const v = (t.f.Verify ?? '').replace(/^`|`$/g, '');
  if (/^\s*(true|:|echo\b.*)$|\|\|\s*(true|:|echo)|--version\s*$/.test(v)) problems.push(`${t.id}: verify command cannot fail`);
  if (t.f.Status && !/^(todo|doing|done|blocked: .+)$/.test(t.f.Status)) problems.push(`${t.id}: Status must be todo, doing, done or "blocked: reason"`);
}
const before = new Map(); // task -> everything that must be done first
const visit = (id, trail) => {
  if (trail.includes(id)) { problems.push(`dependency cycle: ${[...trail.slice(trail.indexOf(id)), id].join(' -> ')}`); return new Set(); }
  if (before.has(id)) return before.get(id);
  const all = new Set();
  for (const d of tasks.get(id)?.deps ?? []) if (tasks.has(d)) { all.add(d); for (const x of visit(d, [...trail, id])) all.add(x); }
  before.set(id, all);
  return all;
};
for (const id of tasks.keys()) visit(id, []);
for (const t of tasks.values()) {
  if (t.f.Status === 'done') for (const d of t.deps) if (tasks.get(d)?.f.Status !== 'done') problems.push(`${t.id} is done but ${d} is not`);
}
const clash = (a, b) => a === b || (a.endsWith('/') && b.startsWith(a)) || (b.endsWith('/') && a.startsWith(b));
const all = [...tasks.values()];
all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
  if (before.get(a.id)?.has(b.id) || before.get(b.id)?.has(a.id)) return;
  for (const x of a.files) for (const y of b.files) if (clash(x, y)) problems.push(`${a.id} and ${b.id} both change ${x.length > y.length ? x : y} but neither depends on the other`);
}));
if (specFile) {
  const spec = read(specFile);
  const reqs = new Map();
  for (const part of spec.split(/^### /m).slice(1)) {
    const m = /^(R-\d{3,})/.exec(part);
    if (m) reqs.set(m[1], /^Priority:\s*(\S+)/m.exec(part)?.[1]);
  }
  if (!reqs.size) problems.push(`${specFile} has no "### R-001" requirements`);
  const covered = new Set(all.flatMap((t) => t.covers));
  for (const [id, p] of reqs) if (p !== 'later' && !covered.has(id)) problems.push(`${id} (${p}) is covered by no task`);
  for (const id of covered) if (/^R-/.test(id) && !reqs.has(id)) problems.push(`${id} is not in the spec`);
}
if (problems.length) { [...new Set(problems)].forEach((p) => console.error(`FAIL ${p}`)); process.exit(1); }
const ready = all.filter((t) => t.f.Status === 'todo' && t.deps.every((d) => tasks.get(d).f.Status === 'done'));
console.log(`OK ${tasks.size} task(s); can start now: ${ready.map((t) => t.id).join(', ') || 'none'}`);
