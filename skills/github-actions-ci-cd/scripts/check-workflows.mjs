#!/usr/bin/env node
// Security rules for .github/workflows and local composite actions. Needs yq v4 (mikefarah) on PATH.
// Usage: node scripts/check-workflows.mjs [--root DIR]     exit 0 clean, 1 violations, 2 cannot run
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const i = process.argv.indexOf('--root');
const root = path.resolve(i >= 0 ? process.argv[i + 1] : '.');
const problems = [];
const yaml = /\.ya?ml$/;

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : yaml.test(e.name) ? [path.join(dir, e.name)] : []);
}
const workflows = existsSync(path.join(root, '.github/workflows'))
  ? readdirSync(path.join(root, '.github/workflows')).filter((f) => yaml.test(f)).map((f) => path.join(root, '.github/workflows', f))
  : [];
const actions = walk(path.join(root, '.github/actions')).filter((f) => /action\.ya?ml$/.test(f));
if (workflows.length === 0) { console.error('FAIL: no workflow files found'); process.exit(1); }

function load(file) {
  try {
    return JSON.parse(execFileSync('yq', ['-o=json', 'explode(.)', file], { encoding: 'utf8' }));
  } catch (e) {
    if (e.code === 'ENOENT') { console.error('FAIL: yq is not installed'); process.exit(2); }
    problems.push(`${path.relative(root, file)}: cannot parse`);
    return null;
  }
}

// Values an outsider can choose. Anything else from github.event is treated the same way unless it is listed as safe.
const SAFE = /^(github\.(sha|ref_type|run_id|run_number|run_attempt|repository|repository_owner|event_name|workspace|server_url|api_url|actor_id|job|action_path)|github\.event\.(number|pull_request\.(number|base\.sha|head\.sha)|merge_group\.base_sha|before|after|repository\.(id|default_branch))|runner\.\w+|matrix\.[\w.-]+|job\.status|strategy\.[\w-]+|hashFiles\([^)]*\)|needs\.[\w-]+\.result|steps\.[\w-]+\.(outcome|conclusion))$/;

function checkPermissions(where, p) {
  if (typeof p === 'string') { problems.push(`${where}: permissions: ${p} is too broad; list scopes`); return; }
  for (const [scope, level] of Object.entries(p ?? {})) {
    if (!['read', 'write', 'none'].includes(level)) problems.push(`${where}: permission ${scope}: ${level} is not valid`);
  }
}
function checkRun(where, text) {
  for (const m of String(text ?? '').matchAll(/\$\{\{\s*([\s\S]*?)\s*\}\}/g)) {
    if (!SAFE.test(m[1])) problems.push(`${where}: script injection: \${{ ${m[1]} }} inside a script; pass it through env and quote it`);
  }
}
function checkUses(where, uses, raw) {
  if (uses.startsWith('./')) return;
  if (uses.startsWith('docker://')) {
    if (!/@sha256:[0-9a-f]{64}$/.test(uses)) problems.push(`${where}: ${uses} is not pinned by digest`);
    return;
  }
  if (!/@[0-9a-f]{40}$/.test(uses)) { problems.push(`${where}: ${uses} is not pinned to a full commit SHA`); return; }
  const line = raw.split('\n').find((l) => l.includes(uses));
  if (!/#\s*v?\d/.test(line ?? '')) problems.push(`${where}: ${uses} has no version comment`);
}
function checkSteps(where, steps, raw) {
  (steps ?? []).forEach((s, n) => {
    const at = `${where} step ${n + 1}${s.name ? ` (${s.name})` : ''}`;
    if (s.uses) checkUses(at, s.uses, raw);
    checkRun(at, s.run);
    if (/^actions\/github-script@/.test(s.uses ?? '')) checkRun(at, s.with?.script);
    if (/^actions\/checkout@/.test(s.uses ?? '')) {
      if (String(s.with?.['persist-credentials']) !== 'false') problems.push(`${at}: checkout must set persist-credentials: false`);
      if (String(s.with?.['allow-unsafe-pr-checkout'] ?? 'false') !== 'false') problems.push(`${at}: allow-unsafe-pr-checkout is forbidden`);
    }
    if (String(s['continue-on-error'] ?? 'false') !== 'false') problems.push(`${at}: continue-on-error hides a failure`);
    if (/\bverify\.sh\b.*\|\|/.test(s.run ?? '')) problems.push(`${at}: the gate's exit code is discarded`);
    if (/secrets\.[A-Z_]+/.test(s.run ?? '')) problems.push(`${at}: secret interpolated into a script`);
  });
}

const checkNames = []; // [check name, file, job id]
for (const file of workflows) {
  const doc = load(file);
  if (!doc) continue;
  const raw = readFileSync(file, 'utf8');
  const name = path.relative(root, file);
  const on = typeof doc.on === 'string' ? [doc.on] : Array.isArray(doc.on) ? doc.on : Object.keys(doc.on ?? {});
  if (on.includes('pull_request_target')) problems.push(`${name}: pull_request_target runs with secrets on outside code; use pull_request`);
  if (on.length === 0) problems.push(`${name}: no triggers found`);
  if (on.includes('workflow_run')) problems.push(`${name}: workflow_run runs with secrets after outside code; trigger on push and wait in release-gate.yml`);
  if (doc.permissions === undefined) problems.push(`${name}: no top-level permissions`);
  else if (doc.permissions === null) problems.push(`${name}: permissions is empty, which is not "none"; write permissions: {}`);
  else {
    checkPermissions(name, doc.permissions);
    for (const [scope, level] of Object.entries(typeof doc.permissions === 'object' ? doc.permissions ?? {} : {})) {
      if (level === 'write') problems.push(`${name}: top-level ${scope}: write; grant it on the job that needs it`);
    }
  }
  for (const [id, job] of Object.entries(doc.jobs ?? {})) {
    const at = `${name} job ${id}`;
    if (job.permissions === null) problems.push(`${at}: permissions is empty; write permissions: {}`);
    else if (job.permissions !== undefined) checkPermissions(at, job.permissions);
    checkNames.push([job.name ?? id, name, id]);
    if (job.uses) {
      checkUses(at, job.uses, raw);
      if (job.secrets === 'inherit') problems.push(`${at}: secrets: inherit; pass only the secrets needed`);
      continue;
    }
    if (job['timeout-minutes'] === undefined) problems.push(`${at}: no timeout-minutes`);
    if (String(job['continue-on-error'] ?? 'false') !== 'false') problems.push(`${at}: continue-on-error hides a failure`);
    if (on.includes('pull_request') && [job['runs-on']].flat().some((r) => /self-hosted/.test(JSON.stringify(r)))) {
      problems.push(`${at}: self-hosted runner on pull_request`);
    }
    const image = typeof job.container === 'string' ? job.container : job.container?.image;
    for (const img of [image, ...Object.values(job.services ?? {}).map((s) => s.image)].filter(Boolean)) {
      if (!/@sha256:[0-9a-f]{64}$/.test(img)) problems.push(`${at}: image ${img} is not pinned by digest`);
    }
    checkSteps(at, job.steps, raw);
  }
}
for (const file of actions) {
  const doc = load(file);
  if (doc) checkSteps(path.relative(root, file), doc.runs?.steps, readFileSync(file, 'utf8'));
}

// The one gate must really run, on every change, under the name that is required. Both names may be changed in
// .github/release-gate.json (deployable-service-contract), which the release gate reads as well.
const settings = path.join(root, '.github/release-gate.json');
const { workflow: ciFile = 'ci.yml', check: ciCheck = 'verify' } = existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')).ci ?? {} : {};
const ci = workflows.find((f) => path.basename(f) === ciFile);
if (!ci) problems.push(`.github/workflows/${ciFile} is missing`);
else checkGate(load(ci) ?? {});

function checkGate(doc) {
  const bad = (m) => problems.push(`${ciFile} does not run scripts/verify.sh unconditionally: ${m}`);
  const on = doc.on && typeof doc.on === 'object' && !Array.isArray(doc.on) ? doc.on : Object.fromEntries([doc.on ?? []].flat().map((t) => [t, null]));
  for (const t of Object.keys(on)) if (!['pull_request', 'push', 'merge_group', 'workflow_dispatch'].includes(t)) bad(`trigger ${t} is not allowed`);
  for (const t of ['pull_request', 'push', 'merge_group']) if (!(t in on)) bad(`trigger ${t} is missing`);
  if (Object.keys(on.pull_request ?? {}).length) bad('pull_request is filtered');
  if (Object.keys(on.merge_group ?? {}).length) bad('merge_group is filtered');
  for (const key of Object.keys(on.push ?? {})) if (key !== 'branches') bad(`push is filtered by ${key}`);
  const same = checkNames.filter(([check]) => check === ciCheck);
  if (same.length > 1) bad(`${same.length} jobs are called ${ciCheck} (${same.map(([, f, id]) => `${f} ${id}`).join(', ')})`);
  const job = Object.entries(doc.jobs ?? {}).find(([id, j]) => (j.name ?? id) === ciCheck)?.[1];
  if (!job) { bad(`no job called ${ciCheck}`); return; }
  // A skipped job counts as passed, so nothing may skip it: no condition, no dependency.
  for (const key of ['if', 'needs', 'strategy', 'uses', 'continue-on-error', 'defaults', 'container']) {
    if (job[key] !== undefined) bad(`job ${ciCheck} has ${key}`);
  }
  if (doc.defaults !== undefined) bad('the workflow has defaults');
  for (const env of [doc.env, job.env]) if (env && 'BASH_ENV' in env) bad('BASH_ENV is set');
  const gate = (job.steps ?? []).filter((s) => /^(bash )?(\.\/)?scripts\/verify\.sh$/.test(String(s.run ?? '').trim()));
  if (gate.length !== 1) { bad(`job ${ciCheck} needs exactly one step whose whole command is: bash scripts/verify.sh`); return; }
  for (const key of Object.keys(gate[0])) if (!['name', 'run', 'id', 'timeout-minutes'].includes(key)) bad(`the step has ${key}`);
}

if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`FAIL: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`OK: ${workflows.length} workflow(s), ${actions.length} local action(s)`);
