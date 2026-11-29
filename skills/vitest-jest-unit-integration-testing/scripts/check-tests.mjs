#!/usr/bin/env node
// Judges one test run from its JUnit report, then compares it with the committed baseline.
// Works for any runner that writes JUnit XML (Vitest, Jest, Playwright, Cypress, Bun, pytest, gotestsum).
//
//   check-tests.mjs --suite unit --junit reports/unit.xml [--coverage coverage/coverage-summary.json | coverage/lcov.info]
//                   [--baseline quality-baseline.json] [--base-ref REF] [--write]
//
// Fails on: missing/empty report, zero tests, any failure, any skipped test, a value below the
// baseline, or a baseline lowered compared with --base-ref (default $VERIFY_BASE_REF).
// lcov (Bun writes no summary) has lines and functions, branches only when recorded. It leaves out source files that no test
// loads, so those under src/ are added as uncovered lines.
// --write raises the baseline to this run's values; it never lowers one.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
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
for (const m of xml.matchAll(/<testsuites?\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
  for (const k of ['failures', 'errors']) {
    const v = Number(new RegExp(`\\b${k}="(\\d+)"`).exec(m[1])?.[1] ?? 0);
    if (v > 0 && !problems.some((p) => p.startsWith('failed'))) problems.push(`suite reports ${k}=${v}`);
  }
}
const now = { tests };

/** lcov as totals per metric, or a message. */
function lcovTotals(text) {
  const records = text.split(/^end_of_record\s*$/m);
  if (records.pop().trim() !== '') return 'coverage report is truncated';
  const total = { lines: [0, 0], functions: [0, 0], branches: [0, 0] };
  const files = new Set();
  // One spelling per file: the runner may write an absolute path through a symlink (/var is /private/var on macOS).
  const realName = (f) => { try { return realpathSync.native(f); } catch { return path.resolve(f); } };
  const top = realName('.');
  for (const record of records) {
    const value = (k) => /^(\d+)$/.exec(new RegExp(`^${k}:(.*)$`, 'm').exec(record)?.[1].trim() ?? '')?.[1];
    const file = /^SF:(.+)$/m.exec(record)?.[1].trim();
    if (!file) return 'coverage report has a record without a file';
    const name = path.relative(top, realName(file)).split(path.sep).join('/');
    if (files.has(name)) return `coverage report has ${name} twice`;
    files.add(name);
    for (const [metric, found, hit] of [['lines', 'LF', 'LH'], ['functions', 'FNF', 'FNH'], ['branches', 'BRF', 'BRH']]) {
      const f = Number(value(found) ?? (metric === 'lines' ? NaN : 0));
      const h = Number(value(hit) ?? (metric === 'lines' ? NaN : 0));
      if (!(h <= f)) return `coverage report has unusable ${metric} for ${name}`;
      total[metric][0] += f;
      total[metric][1] += h;
    }
  }
  let sources;
  try { sources = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', 'src'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0'); }
  catch { return 'lcov coverage needs a Git checkout, to find the files that no test loads'; }
  const { stripTypeScriptTypes } = createRequire(import.meta.url)('node:module');
  for (const f of sources) {
    if (!/\.[cm]?[jt]sx?$/.test(f) || /\.d\.[cm]?ts$|\.(test|spec|quarantined)\./.test(f) || !existsSync(f)) continue;
    const name = path.relative(top, realName(f)).split(path.sep).join('/');
    if (files.has(name)) continue;
    files.add(name);
    let code = readFileSync(f, 'utf8');
    try { code = stripTypeScriptTypes(code); } catch { /* JSX, enums or an older Node: every line counts */ }
    const lines = code.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !/^(import\b[^(]*|export\s*\{\s*\})[;'"]*$/.test(l));
    if (lines.length > 0) console.error(`note: no test loads ${f}; ${lines.length} uncovered line(s)`);
    total.lines[0] += lines.length;
  }
  return total;
}
if (opt.coverage && /\.info$/.test(opt.coverage)) {
  let totals;
  try { totals = lcovTotals(readFileSync(opt.coverage, 'utf8')); } catch (e) { totals = `coverage unreadable: ${e.message}`; }
  if (typeof totals === 'string') { problems.push(totals); die(); }
  for (const [k, [found, hit]] of Object.entries(totals)) if (found > 0) now[k] = Math.floor((hit / found) * 10_000) / 100;
  if (!(totals.lines[0] > 0)) problems.push('coverage measured zero lines');
  else if (now.functions === undefined) problems.push('coverage has no functions');
} else if (opt.coverage) {
  let total;
  try { total = JSON.parse(readFileSync(opt.coverage, 'utf8')).total; } catch (e) { problems.push(`coverage unreadable: ${e.message}`); die(); }
  for (const k of ['lines', 'statements', 'functions', 'branches']) {
    const pct = total?.[k]?.pct;
    if (typeof pct !== 'number') problems.push(`coverage has no numeric ${k} (no files measured?)`);
    else now[k] = Math.floor(pct * 100) / 100;
  }
  if (!(total?.lines?.total > 0)) problems.push('coverage measured zero lines');
}
if (problems.length) {
  if (problems.some((p) => /^(failed|skipped):/.test(p))) problems.push('a baseline never holds a failing or skipped test: fix it, or quarantine or remove it with approval (flaky-test-management)');
  die();
}

const load = (text, where) => {
  try { return JSON.parse(text); } catch (e) { problems.push(`${where} is not valid JSON: ${e.message}`); return die(); }
};
const file = existsSync(opt.baseline) ? load(readFileSync(opt.baseline, 'utf8'), opt.baseline) : { version: 1, suites: {}, approvedDecreases: [] };
const recorded = file?.suites?.[opt.suite];

if (opt.write) {
  const next = { ...(recorded ?? {}) };
  for (const [k, v] of Object.entries(now)) next[k] = Math.max(v, recorded?.[k] ?? 0);
  file.suites = { ...file.suites, [opt.suite]: next };
  writeFileSync(opt.baseline, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`baseline ${opt.suite}: ${JSON.stringify(next)}`);
  process.exit(0);
}
if (!recorded) { problems.push(`no baseline for this suite in ${opt.baseline}; run once with --write and commit the file`); die(); }

// An empty or partial entry would compare nothing.
if (!(Number.isInteger(recorded.tests) && recorded.tests > 0)) problems.push(`baseline has no number of tests for this suite; run once with --write and review it`);
for (const k of Object.keys(now)) if (recorded[k] === undefined && k !== 'tests') problems.push(`this run measured ${k} but the baseline has no value; run once with --write and review it`);
for (const [k, v] of Object.entries(recorded)) {
  if (typeof v !== 'number' || !(v >= 0)) problems.push(`baseline ${k} is not a number`);
  else if (now[k] === undefined) problems.push(`baseline has ${k} but this run did not measure it`);
  else if (now[k] < v) problems.push(`${k} ${now[k]} is below the baseline ${v}`);
}

// The baseline itself may not be lowered, except by an entry a person approved (put this file under CODEOWNERS).
const ref = opt['base-ref'];
if (ref && !/^0+$/.test(ref)) {
  if (!/^[\w][\w./~^-]*$/.test(ref)) { problems.push(`bad base ref: ${ref}`); die(); }
  try { execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { stdio: 'ignore' }); }
  catch { problems.push(`base ref ${ref} not found; fetch full history (fetch-depth: 0)`); die(); }
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  // Where the baseline is in the repository, however it was written on the command line.
  const top = realpathSync(git('rev-parse', '--show-toplevel').trim());
  const inRepo = (f) => path.relative(top, path.join(realpathSync(path.dirname(path.resolve(f))), path.basename(f))).split(path.sep).join('/');
  const at = inRepo(opt.baseline);
  if (at.startsWith('../') || path.isAbsolute(at)) { problems.push(`the baseline must be inside the repository, got ${opt.baseline}`); die(); }
  const before = new Set(git('-C', top, 'ls-tree', '-r', '--name-only', '-z', ref).split('\0'));
  const show = (f) => git('show', `${ref}:${f}`);
  let oldFile = before.has(at) ? at : null;
  if (!oldFile) {
    // First adoption, unless the baseline was moved or renamed: then it is compared with the one it replaces.
    const gone = [...before].filter((f) => path.posix.basename(f) === 'quality-baseline.json' && !existsSync(path.join(top, f)));
    const here = path.posix.join(path.posix.dirname(inRepo('package.json')), 'quality-baseline.json');
    const packageName = (text) => { try { return JSON.parse(text).name; } catch { return undefined; } };
    const own = existsSync('package.json') ? packageName(readFileSync('package.json', 'utf8')) : undefined;
    const sameName = gone.filter((f) => {
      const manifest = path.posix.join(path.posix.dirname(f), 'package.json');
      return own !== undefined && before.has(manifest) && packageName(show(manifest)) === own;
    });
    if (before.has(here)) oldFile = here;
    else if (sameName.length === 1) [oldFile] = sameName;
    else if (gone.length === 1) [oldFile] = gone;
    else if (gone.length > 1) problems.push(`${at} is new while these baselines are gone, so it cannot be told which one it replaces: ${gone.join(', ')}. Move one package per change`);
    if (oldFile) console.error(`note: ${at} is new; compared with ${ref}:${oldFile}`);
  }
  const oldText = oldFile && show(oldFile);
  if (oldText) {
    const old = load(oldText, `${ref}:${oldFile}`);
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
