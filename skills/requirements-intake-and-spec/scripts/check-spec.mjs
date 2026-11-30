#!/usr/bin/env node
// Usage: node check-spec.mjs <spec.md>   exit 0 complete, 1 incomplete, 2 usage or unreadable
import fs from 'node:fs';

const SECTIONS = ['Purpose', 'Users', 'Data', 'Access', 'Quality targets', 'Budget and constraints', 'Requirements', 'Out of scope', 'Assumptions', 'Open questions'];
const VAGUE = /\b(fast|quick(ly)?|easy|easily|simple|intuitive|user[- ]friendly|robust|scalable|secure(ly)?|seamless(ly)?|appropriate(ly)?|as needed|etc)\b/i;

const file = process.argv[2];
if (!file || file === '--help') { console.error('Usage: node check-spec.mjs <spec.md>'); process.exit(2); }
let text;
try { text = fs.readFileSync(file, 'utf8'); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); process.exit(2); }
text = text.replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));

const problems = [];
const sections = new Map();
let name = null;
let fenced = false;
text.split('\n').forEach((line, i) => {
  if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
  const h = !fenced && /^## (.+?)\s*$/.exec(line);
  if (h) {
    name = h[1];
    if (sections.has(name)) problems.push(`line ${i + 1}: section "${name}" appears twice`);
    sections.set(name, []);
  } else if (name) sections.get(name).push({ n: i + 1, line });
  if (!fenced && (/\b(TBD|TODO|FIXME|XXX)\b|\?\?\?/.test(line) || /<[A-Za-z][^>\n]*\s[^>\n]*>|<(name|title|situation|action)>/.test(line))) problems.push(`line ${i + 1}: placeholder left: ${line.trim()}`);
});

for (const s of SECTIONS) {
  if (!sections.has(s)) problems.push(`section "${s}" is missing`);
  else if (!sections.get(s).some((x) => x.line.trim())) problems.push(`section "${s}" is empty`);
}
const open = (sections.get('Open questions') ?? []).map((x) => x.line.trim()).filter(Boolean).join(' ');
if (open && !/^none\.?$/i.test(open)) problems.push('open questions remain: ask the blocking ones once; decide the others and move them to Assumptions with the reason');

const reqs = [];
for (const { n, line } of sections.get('Requirements') ?? []) {
  const h = /^### (.*)$/.exec(line);
  if (h) {
    const m = /^(R-\d{3,}) (\S.*)$/.exec(h[1].trim());
    if (!m) { problems.push(`line ${n}: requirement heading must be "### R-001 Title"`); reqs.push({ id: `line ${n}`, n, criteria: [] }); continue; }
    if (reqs.some((r) => r.id === m[1])) problems.push(`line ${n}: ${m[1]} appears twice`);
    reqs.push({ id: m[1], n, criteria: [], priority: null });
    continue;
  }
  const r = reqs[reqs.length - 1];
  if (!r) continue;
  const p = /^Priority:\s*(\S+)\s*$/.exec(line);
  if (p) { r.priority = p[1]; continue; }
  const c = /^[-*] (.+)$/.exec(line);
  if (c) {
    r.criteria.push(c[1]);
    if (!/\bgiven\b.*\bwhen\b.*\bthen\b/i.test(c[1])) problems.push(`line ${n}: criterion needs Given, when and then`);
    if (VAGUE.test(c[1]) && !/\d/.test(c[1])) problems.push(`line ${n}: "${VAGUE.exec(c[1])[0]}" cannot be tested; state a number or an observable result`);
  }
}
if (!reqs.length) problems.push('no requirements');
for (const r of reqs) {
  if (!['must', 'should', 'later'].includes(r.priority)) problems.push(`${r.id}: Priority must be must, should or later`);
  if (!r.criteria.length) problems.push(`${r.id}: no acceptance criterion`);
}
if (problems.length) { problems.forEach((p) => console.error(`FAIL ${p}`)); process.exit(1); }
console.log(`OK ${reqs.length} requirement(s), ${reqs.reduce((a, r) => a + r.criteria.length, 0)} acceptance criteria`);
