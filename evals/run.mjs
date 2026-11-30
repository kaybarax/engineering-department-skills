#!/usr/bin/env node
import { mkdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harnessNames, loadHarness } from './harnesses/index.mjs';
import { env } from './lib/harness-util.mjs';
import { classify, gradeOutcome, gradeTrigger } from './lib/grading.mjs';
import { assertSafeCommand } from './lib/policy.mjs';
import { runProcess, stopActive } from './lib/process.mjs';
import { redact } from './lib/redact.mjs';
import { appendResult, doneKeys, readResults, runKey } from './lib/results.mjs';
import { SUITES, adapterHash, loadSuite } from './lib/scenarios.mjs';
import { checkIsolation, splitSkills } from './lib/skills.mjs';
import { REPO, changedFiles, createWorkspace, git } from './lib/workspace.mjs';

const USAGE = `Usage: node evals/run.mjs --harness <${harnessNames().join('|')}> --suite <${SUITES.join('|')}> --arm <with|without> --max-cost <usd>
  [--model <m>] [--runs 1] [--only <id,...>] [--concurrency 1] [--per-run-cost 1] [--timeout <s>] [--max-sessions <n>] [--results <dir>] [--dry-run]
--dry-run lists what would run, and starts no session. --harness fake plays the known solutions (--model good|bad), without a model.`;
const OPTIONS = ['harness', 'model', 'suite', 'arm', 'runs', 'only', 'max-cost', 'concurrency', 'per-run-cost', 'timeout', 'max-sessions', 'results'];

export function parseArgs(argv) {
  const o = { runs: '1', concurrency: '1', 'per-run-cost': '1' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (argv[i] === '--dry-run') { o.dryRun = true; continue; }
    if (!argv[i].startsWith('--') || !OPTIONS.includes(k)) throw new Error(`unknown option: ${argv[i]}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`--${k} needs a value`);
    o[k] = argv[++i];
  }
  for (const k of ['harness', 'suite', 'arm', 'max-cost']) if (!o[k]) throw new Error(`--${k} is required`);
  if (!SUITES.includes(o.suite)) throw new Error(`--suite is one of ${SUITES.join(', ')}`);
  if (!['with', 'without'].includes(o.arm)) throw new Error('--arm is with or without');
  for (const k of ['runs', 'max-cost', 'concurrency', 'per-run-cost', 'timeout', 'max-sessions']) {
    if (o[k] === undefined) continue;
    o[k] = Number(o[k]);
    if (!Number.isFinite(o[k]) || o[k] <= 0) throw new Error(`--${k} must be a number above 0`);
  }
  for (const k of ['runs', 'max-sessions']) if (o[k] !== undefined && !Number.isInteger(o[k])) throw new Error(`--${k} must be a whole number`);
  if (o.concurrency !== 1) throw new Error('only --concurrency 1 is supported');
  return o;
}

async function runOne({ harness, scenario, arm, model, budgetUsd, timeoutMs, meta, run }) {
  const ws = await createWorkspace({ ...scenario, arm, installAgent: harness.installAgent });
  try {
    const preflight = harness.visibleSkills(ws);
    const cmd = harness.command({ ...ws, prompt: scenario.prompt, model, budgetUsd, scenario, arm });
    assertSafeCommand({ harness: harness.name, args: cmd.args, prompt: scenario.prompt, dir: ws.dir });
    const skip = preflight && checkIsolation(arm, preflight).status === 'leak'; // no session when the arm would be wrong
    const proc = skip ? { code: 0, ms: 0, stdout: '', stderr: '', notStarted: true } : await runProcess({ file: cmd.file, args: cmd.args, cwd: ws.dir, env: env(), timeoutMs });
    let parsed;
    try { parsed = harness.parse({ ...proc, ...ws }); } catch (e) { parsed = { finalText: '', skillsRead: [], commands: [], denied: [], tokens: {}, costUsd: null, error: `could not read the output: ${e.message}` }; }
    const isolation = checkIsolation(arm, parsed.visibleSkills ?? preflight);
    let checks = [], graderError = null, files = [];
    try {
      files = changedFiles(ws.dir, ws.base);
      checks = scenario.grader ? await gradeOutcome(scenario, ws, parsed) : gradeTrigger(scenario, parsed, arm);
    } catch (e) { graderError = e.message; }
    const { own, other } = splitSkills(parsed.skillsRead);
    return redact({
      ...meta, id: scenario.id, run, scenarioHash: scenario.hash, at: new Date().toISOString(), ...classify({ proc, parsed, isolation, checks, graderError }),
      started: !proc.notStarted && !proc.spawnError, ms: proc.ms, isolation, skills: own, otherSkills: other, commands: parsed.commands.map((c) => c.command.slice(0, 300)).slice(0, 80), denied: parsed.denied,
      files, checks, finalText: parsed.finalText.slice(0, 4000), tokens: parsed.tokens, costUsd: parsed.costUsd, reportedModel: parsed.model,
    }, { root: ws.root });
  } finally { ws.dispose(); }
}

export async function main(argv, log = console.log) {
  const o = parseArgs(argv);
  const harness = await loadHarness(o.harness);
  const model = o.model ?? harness.defaultModel;
  const only = o.only?.split(',');
  const all = loadSuite(o.suite);
  for (const id of only ?? []) if (!all.some((s) => s.id === id)) throw new Error(`no ${o.suite} scenario "${id}"`);
  const scenarios = all.filter((s) => !only || only.includes(s.id));
  const date = new Date().toISOString().slice(0, 10);
  const dir = resolve(o.results ?? join(REPO, 'evals', 'results', date));
  const dirty = git(REPO, 'status', '--porcelain', '--', 'skills').trim() !== '';
  const meta = {
    harness: harness.name, harnessVersion: harness.version(), model, suite: o.suite, arm: o.arm, commit: git(REPO, 'rev-parse', '--short', 'HEAD').trim(),
    skillsTree: git(REPO, 'rev-parse', '--short', 'HEAD:skills').trim() + (dirty ? '-dirty' : ''), adapterHash: adapterHash(harness.name), limits: harness.limits,
  };
  const done = doneKeys(readResults([dir]));
  const todo = [];
  for (let run = 1; run <= o.runs; run++) for (const scenario of scenarios) if (!done.has(runKey({ ...meta, id: scenario.id, run, scenarioHash: scenario.hash }))) todo.push({ scenario, run });
  if (!meta.harnessVersion) throw new Error(`${harness.name} is not installed here (${harness.locate()})`);
  log(`${harness.name} ${meta.harnessVersion} ${model} ${o.suite}/${o.arm}: ${todo.length} to run, ${scenarios.length * o.runs - todo.length} done before`);
  if (o.dryRun) { for (const t of todo) log(`  ${t.scenario.id} #${t.run}`); return 0; }
  mkdirSync(dir, { recursive: true });
  const perRun = o['per-run-cost'];
  let spent = 0, sessions = 0, errors = 0, failed = 0;
  for (const { scenario, run } of todo) {
    const reserve = Math.min(perRun, harness.assumedCostUsd && harness.name !== 'claude' ? harness.assumedCostUsd : perRun);
    if (harness.assumedCostUsd > 0 && spent + reserve > o['max-cost']) { log(`stopped: ${spent.toFixed(2)} USD spent, the next session could pass ${o['max-cost']} USD`); return 2; }
    if (o['max-sessions'] && sessions >= o['max-sessions']) { log(`stopped: ${sessions} sessions`); return 2; }
    const record = await runOne({ harness, scenario, arm: o.arm, model, budgetUsd: perRun, timeoutMs: (o.timeout ?? scenario.timeoutSec ?? 600) * 1000, meta, run });
    if (record.started) { sessions++; spent += record.costUsd ?? harness.assumedCostUsd; }
    appendResult(dir, `${harness.name}-${model}-${o.suite}-${o.arm}.jsonl`.replace(/[^a-zA-Z0-9._-]/g, '_'), record);
    log(`  ${record.class.padEnd(13)} ${scenario.id} #${run} ${(record.ms / 1000).toFixed(0)}s${record.reason ? ` (${record.reason})` : ''}`);
    if (record.class !== 'pass') failed++;
    errors = record.class === 'harness-error' ? errors + 1 : 0;
    if (errors >= 3) { log('stopped: three harness errors in a row'); return 3; }
  }
  log(`finished: ${sessions} sessions, ${spent.toFixed(2)} USD (reported, or assumed where the harness reports none), ${failed} not passed`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopActive(); process.exit(130); });
  process.exitCode = await main(process.argv.slice(2)).catch((e) => { console.error(`ERROR: ${e.message}\n${USAGE}`); return 1; });
}
