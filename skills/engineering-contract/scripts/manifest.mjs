#!/usr/bin/env node
// Create, check and update engineering-manifest.json. Node 18+, no dependencies.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseJUnit, parseTap, multisetExtra } from './test-results.mjs';

const HELP = `Usage: node manifest.mjs <command> [options]

  init --project <name> --lifecycle greenfield|brownfield [--topology standalone|monorepo|polyrepo]
       [--cloud-target <text>] [--package-manager <name>]
  validate [file] [--json]
  next [--json]                         show the next stage that can start
  record stage <id> [options]           --status pending|in-progress|blocked|passed|skipped
       evidence: --run "<command>" [--timeout-seconds 1800] --summary "<text>"
              or --document <path> --summary "<text>"
              or --command "<command>" --exit-code <n> --summary "<text>"   (reported, not captured)
       any command form: --needs-env A,B   names of variables it needs to run again, never values
       rationale: --rationale "<your choice and why>" --assumptions "a;b" (or none)   the agent's own, never an approval
       approval: --approved-by <name> --approval "<the user's own words>" --decision approved|rejected
       new stage: --title "<text>" --kind design|build|release|other [--depends-on a,b] [--required-by x,y]
                  [--evidence-required command|document]
       gates:    --approval-required true   the user asked to approve it; cannot be taken back
                 --approval-required false  only on a design stage of an older manifest
                 --rationale-required true
       other:    --owner <who> --files a,b --skills a,b --reason "<text>"
  record service <name> [--status planned|active|retired] [--port n] [--extra-port name=n ...]
       [--path p] [--runtime r] [--owner skill] [--live /p] [--ready /p] [--metrics /p] [--env A,B] [--note t]
  record skill <skill-name> [--files a,b] [--note t] [evidence options as above]
  record decision <id> --title "<text>" [--status proposed|accepted|rejected|superseded]
       [--adr path] [--alternatives "a;b"] [--superseded-by id] [--rationale "<why>" --assumptions "a;b"]
  record command <name> "<command>"
  record test-runner <package-path> <runner>
  record known-failures --run "<test command>" (--junit <report file>|--tap) --summary "<text>"
       --approved-by <name> --approval "<the user's own words>" --decision approved [--replace]
       accepts the tests that fail today for this exact command. Later runs of it count as evidence only if no other
       test fails, no fewer tests run and no more are skipped. Fixed tests leave the set and may not fail again.
  record edge <none|nginx|caddy|traefik|ingress|platform|other> [--owner skill] [--note t]
  record field <packageManager|cloudTarget|imageRegistry> <value>

Options: --file <path> (default ./engineering-manifest.json), --help
A stage passes only when its dependencies passed, its approval is recorded if required, its rationale (or an
approval) is recorded if that is required, and the latest run of every recorded command exited 0 (or matched its known failures). Approval words must name what
was approved: the stage id, its title or the document, and --decision says yes or no: words alone never approve.
Kinds: design passes on a rationale (or an approval), build on evidence; release (anything that leaves this
machine or changes a shared system) and other also need the user's approval. A release-like id (deploy, ship, prod,
launch, rollout, publish, cutover, migration, dns, ...) needs approval whatever its kind. A rationale never replaces
a required approval, and --title cannot be given together with an approval.
schemaVersion 2 is written when kinds or rationales are used; older copies of this tool refuse such a file.
--run executes the command in the manifest's folder with bash -o pipefail. Commands that hide a failure (";", "&",
"|| <other command>") are refused: join checks with "&&" or put them in a script.
Exit codes: 0 ok, 1 invalid or gate not met, 2 wrong usage, 3 file, lock or I/O problem.`;

class Fail extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const usage = (m) => new Fail(2, `${m}\nRun with --help for usage.`);
const gate = (m) => new Fail(1, m);
const io = (m) => new Fail(3, m);
const now = () => new Date().toISOString();
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const csv = (s) => (s === undefined ? undefined : s.split(',').map((x) => x.trim()).filter(Boolean));
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// --- JSON Schema subset. An unsupported keyword is an error, so the schema cannot silently stop checking.
const ANNOTATIONS = new Set(['$schema', '$id', '$comment', '$defs', 'title', 'description']);
const CHECKS = new Set(['$ref', 'type', 'const', 'enum', 'pattern', 'minLength', 'minimum', 'maximum', 'required',
  'properties', 'additionalProperties', 'propertyNames', 'items', 'uniqueItems', 'oneOf']);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

function check(root, schema, v, at, errs) {
  if (schema === true) return;
  if (schema === false) { errs.push(`${at}: not allowed`); return; }
  for (const k of Object.keys(schema)) {
    if (!ANNOTATIONS.has(k) && !CHECKS.has(k)) throw io(`schema keyword "${k}" is not supported by manifest.mjs`);
  }
  if (schema.$ref) {
    const m = /^#\/\$defs\/([A-Za-z0-9]+)$/.exec(schema.$ref);
    if (!m || !root.$defs?.[m[1]]) throw io(`cannot resolve ${schema.$ref}`);
    check(root, root.$defs[m[1]], v, at, errs);
  }
  const t = typeOf(v);
  if (schema.type) {
    const ok = schema.type === 'integer' ? Number.isInteger(v) : t === schema.type;
    if (!ok) { errs.push(`${at}: expected ${schema.type}, found ${t}`); return; }
  }
  if (has(schema, 'const') && v !== schema.const) errs.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(v)) errs.push(`${at}: must be one of ${schema.enum.join(', ')}`);
  if (t === 'string') {
    if (schema.minLength && v.length < schema.minLength) errs.push(`${at}: must not be empty`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(v)) errs.push(`${at}: does not match ${schema.pattern}`);
  }
  if (t === 'number') {
    if (has(schema, 'minimum') && v < schema.minimum) errs.push(`${at}: below ${schema.minimum}`);
    if (has(schema, 'maximum') && v > schema.maximum) errs.push(`${at}: above ${schema.maximum}`);
  }
  if (t === 'array') {
    if (schema.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) errs.push(`${at}: has duplicates`);
    if (schema.items !== undefined) v.forEach((x, i) => check(root, schema.items, x, `${at}/${i}`, errs));
  }
  if (t === 'object') {
    for (const k of schema.required ?? []) if (!has(v, k)) errs.push(`${at}: missing "${k}"`);
    for (const k of Object.keys(v)) {
      if (schema.propertyNames !== undefined) check(root, schema.propertyNames, k, `${at}/${k} (name)`, errs);
      if (schema.properties && has(schema.properties, k)) check(root, schema.properties[k], v[k], `${at}/${k}`, errs);
      else if (schema.additionalProperties === false) errs.push(`${at}: unknown key "${k}"`);
      else if (schema.additionalProperties !== undefined) check(root, schema.additionalProperties, v[k], `${at}/${k}`, errs);
    }
  }
  if (schema.oneOf) {
    const results = schema.oneOf.map((s) => { const e = []; check(root, s, v, at, e); return e; });
    const good = results.filter((e) => e.length === 0).length;
    if (good === 0) errs.push(...results.reduce((a, b) => (b.length < a.length ? b : a)));
    else if (good > 1) errs.push(`${at}: matches more than one allowed form`);
  }
}

const SECRETS = [
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s/@${<]+@/i, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{30,}/, /\b[sr]k_live_[A-Za-z0-9]{10,}/, /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./, /\b(?:\w*_)?(?:PASSWORD|SECRET|TOKEN|API_KEY)=(?!["']?[$<])[^\s"']{4,}/i,
];
function findSecrets(v, at, out) {
  if (typeof v === 'string') { if (SECRETS.some((r) => r.test(v))) out.push(`${at}: looks like a secret; the manifest must hold none`); }
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { findSecrets(k, `${at} (key)`, out); findSecrets(x, `${at}/${k}`, out); }
}

const CANNOT_FAIL = [/^\s*(true|:|exit 0|echo\b[^;&|]*)\s*$/, /\|\|\s*(true|:|exit\s+0|echo)\b/, /\|\|\s*:\s*$/,
  /;\s*(true|:|exit\s+0|echo\b[^;&|]*)\s*$/, /^\s*\S+\s+(--version|-v|-V)\s*$/];
/** The command with quoted text and escapes replaced by "q" and comments removed, so that only shell syntax is left. */
const bare = (c) => c.replace(/\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|(^|[\s;&|()])#[^\n]*/g, (t, before) => (before !== undefined ? before : 'q'));
const NO_WORK = /^\s*(true|:|exit(\s+0)?|(echo|printf)\b.*)?\s*$/;
const cannotFail = (c) => {
  const b = bare(c);
  return CANNOT_FAIL.filter((r) => r.source.startsWith('^')).some((r) => r.test(c)) || CANNOT_FAIL.some((r) => r.test(b)) || b.split(/&&|\|&?/).every((x) => NO_WORK.test(x));
};
const MASK = 'can hide a failure';
/** Why a failing part of this command would not fail the whole of it; null when it would. */
function hidesFailure(c) {
  const b = bare(c);
  const syntax = b.replace(/&&|\|&|[<>]&|&>>?/g, ' && ');
  if (/[;\n\r]/.test(b.trim())) return `${MASK}: ";" and line breaks ignore the result before them. Join checks with "&&" or put them in a script`;
  if (/&/.test(syntax.replaceAll(' && ', ' '))) return `${MASK}: "&" runs a command in the background. Run it in the foreground`;
  if (/\|\|(?!\s*(false|exit\s+0*[1-9]\d*)\s*($|[|)]|&&))/.test(b)) return `${MASK}: after "||" only "exit <non-zero>" or "false" is accepted`;
  if (/(^|[&|(!])\s*(\w+=\S*\s+|(command|builtin)\s+)*(set|shopt|trap|eval|exec|source|\.)(\s|$)/.test(b)) return `${MASK}: set, shopt, trap, eval, exec and source change how the result is decided. Put them in a script`;
  if (/[<>]\(/.test(b)) return `${MASK}: the result of a process substitution is ignored`;
  if (b.split(/&&|\|\|?&?/).slice(0, -1).some((x) => /^\s*\(?\s*exit(\s+0+)?\s*\)?\s*$/.test(x))) return `${MASK}: "exit" ends it before the rest runs`;
  // An inner shell does not inherit pipefail.
  if (/(^|[\s&|(/])(ba|z|da|k|a)?sh\s+(-\S+\s+)*-\w*c\b/.test(b) && /[;|&\n]/.test(c.replace(/&&|[<>]&|&>>?/g, ' '))) return `${MASK}: the inner shell ignores pipefail. Use "&&" only, or put it in a script`;
  return null;
}
const done = (s) => s.status === 'passed' || s.status === 'skipped';

// --- known failures: the tests a person agreed may fail, per command
const entriesFor = (m, command) => (m.knownFailures ?? []).filter((k) => k.command === command);
/** Problems of a result compared with what was approved, or with the tightened floor. */
function compareTests(result, limit) {
  const p = [];
  if (!result) return ['no test results were found in the report or output'];
  const extra = multisetExtra(result.failed, limit.failed);
  if (extra.length) p.push(`new failing test(s): ${extra.join('; ')}`);
  if (result.run < limit.run) p.push(`${result.run} test(s) ran, ${limit.run} expected`);
  if (result.skipped > limit.skipped) p.push(`${result.skipped} test(s) skipped, ${limit.skipped} allowed`);
  return p;
}
/** Why one command evidence entry does not count; empty when it does. */
function evidenceProblems(e, m) {
  if (cannotFail(e.command)) return [`"${e.command}" cannot fail, so it is not evidence`];
  const entry = entriesFor(m, e.command).filter((k) => k.at <= e.at).at(-1);
  if (entry && e.source === 'captured') {
    if (e.knownFailures === undefined) return [`latest run of "${e.command}" did not match its known failures`];
    const used = (m.knownFailures ?? []).find((k) => k.id === e.knownFailures);
    if (!used || used.command !== e.command) return [`"${e.command}" refers to unknown known-failures record "${e.knownFailures}"`];
    if (e.exitCode !== 0 && (e.exitCode !== used.exitCode || !e.tests?.failed.length)) return [`latest run of "${e.command}" exited ${e.exitCode} for another reason than its known failures`];
    return compareTests(e.tests, used.approved).map((x) => `latest run of "${e.command}": ${x}`);
  }
  if (entry) return [`"${e.command}" has known failures, so it must be run with --run`];
  return e.exitCode === 0 ? [] : [`latest run of "${e.command}" exited ${e.exitCode}`];
}
const words = (s) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** An approval must say what it approves, so that one "yes" cannot be reused for another stage. */
const names = (text, things) => things.filter(Boolean).some((t) => words(text).includes(words(t)));
const approvable = (stage) => [stage.id, stage.title, ...stage.evidence.filter((e) => e.kind === 'document').flatMap((e) => [e.path, path.posix.basename(e.path), path.posix.basename(e.path).replace(/\.\w+$/, '')])];

/** Why this stage may not be 'passed'; empty when it may. */
function passProblems(stage, m, dir) {
  const stages = m.stages;
  const p = [];
  for (const d of stage.dependsOn) {
    const dep = stages.find((s) => s.id === d);
    if (!dep || !done(dep)) p.push(`depends on "${d}", which is ${dep ? dep.status : 'missing'}`);
  }
  if (undecided(stage)) p.push('the approval has no recorded decision; ask the user again and record it with --decision');
  return [...p, ...ownProblems(stage, m), ...collectProblems(stage, m, dir)];
}
/** Approval written before --decision existed. */
const undecided = (stage) => Boolean(stage.approval) && stage.approval.decision === undefined;
/** The stages that collect others: passing one needs at least one of those, and every planned task done. */
const COLLECTS = { breadth: { base: 'walking-slice', plan: 'plan', what: 'capability' }, increments: { base: 'adoption-plan', plan: 'adoption-plan', what: 'increment' } };
function collectProblems(stage, m, dir) {
  const c = has(COLLECTS, stage.id) ? COLLECTS[stage.id] : null;
  if (!c || !m.stages.some((s) => s.id === c.base)) return [];
  const p = [];
  if (!stage.dependsOn.some((d) => d !== c.base && m.stages.find((s) => s.id === d)?.status === 'passed')) {
    p.push(`no ${c.what} stage has passed; add one with: record stage <${c.what}> --title "<text>" --depends-on ${c.base} --required-by ${stage.id}`);
  }
  for (const t of planTasks(m, c.plan, dir)) if (t.status !== 'done') p.push(`${t.file} ${t.id} is "${t.status}": ${t.title}`);
  return p;
}
/** Tasks of the plan documents recorded on a stage, in the form implementation-planning writes them. */
function planTasks(m, stageId, dir) {
  const files = new Set((m.stages.find((s) => s.id === stageId)?.evidence ?? []).filter((e) => e.kind === 'document').map((e) => e.path));
  const out = [];
  for (const file of files) {
    let text = '';
    try { text = fs.readFileSync(path.join(dir, file), 'utf8'); } catch { continue; }
    for (const part of text.split(/^(?=### T-\d+)/m).slice(1)) {
      const [, id, title] = /^### (T-\d+)\s*(.*)/.exec(part);
      out.push({ file, id, title: title.trim(), status: /^\s*-\s*Status:\s*(.+?)\s*$/m.exec(part)?.[1] ?? 'no status' });
    }
  }
  return out;
}
const RELEASE_WORD = /^(releas(e|es|ed|ing)|(re)?deploy(s|ed|ing|ment|ments)?|ship(s|ped)?|prod|production|launch(es|ed|ing)?|rollouts?|golive|publish(es|ed|ing)?|cutover|migrat(e|es|ed|ing|ion|ions)|dns)\d*$/;
/** Ids that name work on a shared system. Writing release notes, a deploy plan and the like is not such work. */
const releaseLike = (id) => id.replace(/(go)-(live)|(cut)-(over)|(roll)-(out)/g, '$1$2$3$4$5$6')
  .replace(/(^|-)(release|deploy|deployment|rollout|launch|cutover|migration|dns)-(notes|guide|checklist|plan|runbook)(?=-|$)/g, '$1').split('-').some((w) => RELEASE_WORD.test(w));
/** The one answer to "may this stage pass without the user". Kinds other than design and build are denied by default. */
const needsApproval = (s) => s.approvalRequired || s.approvalRequestedBy !== undefined || s.kind === 'release' || s.kind === 'other' || releaseLike(s.id);
function ownProblems(stage, m) {
  const p = [];
  if (stage.approval?.decision === 'rejected') p.push(`it was rejected by ${stage.approval.by}; change it, ask again and record the new answer`);
  else if (needsApproval(stage) && !stage.approval) p.push('approval is required and not recorded');
  else if (!needsApproval(stage) && stage.rationaleRequired && !stage.rationale && !stage.approval) p.push('a rationale is required and not recorded: state the choice, why, and what you assume with --rationale and --assumptions');
  const kinds = new Set(stage.evidence.map((e) => e.kind));
  if (!kinds.has(stage.evidenceRequired)) p.push(`needs at least one ${stage.evidenceRequired} evidence entry`);
  const latest = new Map();
  for (const e of stage.evidence) if (e.kind === 'command') latest.set(e.command, e);
  for (const e of latest.values()) p.push(...evidenceProblems(e, m));
  return p;
}

function dependencyCycle(stages) {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const state = new Map();
  const visit = (id, trail) => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return [...trail.slice(trail.indexOf(id)), id];
    state.set(id, 1);
    for (const d of byId.get(id)?.dependsOn ?? []) { const c = visit(d, [...trail, id]); if (c) return c; }
    state.set(id, 2);
    return null;
  };
  for (const s of stages) { const c = visit(s.id, []); if (c) return c; }
  return null;
}

function loadSchema() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'engineering-manifest.schema.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { throw io(`cannot read schema ${file}: ${e.message}`); }
}

function inspect(m, dir) {
  const errors = [];
  const warnings = [];
  if (typeOf(m) === 'object' && Number.isInteger(m.schemaVersion) && m.schemaVersion > 2) {
    return { errors: [`schemaVersion ${m.schemaVersion} is newer than this tool understands (1 and 2); update engineering-contract in every place it is installed, plugins included`], warnings };
  }
  const schema = loadSchema();
  check(schema, schema, m, '', errors);
  findSecrets(m, '', errors);
  if (errors.length) return { errors, warnings };

  const dup = (list, what) => {
    const seen = new Set();
    for (const x of list) { if (seen.has(x)) errors.push(`duplicate ${what} "${x}"`); seen.add(x); }
  };
  if (m.schemaVersion === 1) {
    for (const f of newFields(m)) errors.push(`${f} needs schemaVersion 2; set it with "record", which upgrades the file`);
  } else {
    for (const s of m.stages) if (!s.kind) errors.push(`stage "${s.id}" has no kind: design, build, release or other`);
  }
  for (const s of m.stages) if (s.approvalRequestedBy && !s.approvalRequired) errors.push(`stage "${s.id}": the user asked to approve it, so approvalRequired must be true`);
  dup(m.services.map((s) => s.name), 'service');
  dup(m.stages.map((s) => s.id), 'stage');
  dup(m.decisions.map((d) => d.id), 'decision');
  const ports = new Map();
  for (const s of m.services) {
    if (s.status === 'retired') continue;
    for (const p of [s.port, ...Object.values(s.extraPorts ?? {})]) {
      if (p === undefined) continue;
      if (ports.has(p)) errors.push(`port ${p} is used by "${ports.get(p)}" and "${s.name}"`);
      ports.set(p, s.name);
    }
  }
  const ids = new Set(m.stages.map((s) => s.id));
  for (const s of m.stages) for (const d of s.dependsOn) if (!ids.has(d)) errors.push(`stage "${s.id}" depends on unknown stage "${d}"`);
  const cycle = dependencyCycle(m.stages);
  if (cycle) errors.push(`stage dependency cycle: ${cycle.join(' -> ')}`);
  for (const s of m.stages) {
    if (s.status === 'passed') {
      for (const p of ownProblems(s, m)) errors.push(`stage "${s.id}" is passed but ${p}`);
      for (const d of s.dependsOn) {
        const dep = m.stages.find((x) => x.id === d);
        if (dep && !done(dep)) warnings.push(`stage "${s.id}" is passed but "${d}" was reopened (${dep.status}); verify it again`);
      }
      if (s.evidenceRequired === 'command' && !s.evidence.some((e) => e.kind === 'command' && e.source === 'captured')) {
        warnings.push(`stage "${s.id}" rests only on reported evidence`);
      }
    }
    if (s.status === 'skipped' && !(s.reason && s.approval && s.approval.decision !== 'rejected')) errors.push(`stage "${s.id}" is skipped without a reason and the user's approval`);
    if (s.status === 'passed') for (const p of collectProblems(s, m, dir)) warnings.push(`stage "${s.id}" is passed but ${p}`);
    if (s.approval && !names(s.approval.words, approvable(s))) warnings.push(`stage "${s.id}": the recorded approval does not name the stage or its document; ask again`);
    if (undecided(s)) warnings.push(`stage "${s.id}": the approval has no recorded decision (approved or rejected); ask again`);
    for (const e of s.evidence) {
      const why = e.kind !== 'command' ? null : hidesFailure(e.command) ?? (e.source === 'captured' && e.shell === undefined && /\|(?!\|)/.test(bare(e.command).replaceAll('||', '')) ? `${MASK}: it was run without pipefail` : null);
      if (why) warnings.push(`stage "${s.id}": "${e.command}" ${why}; run it again`);
    }
    if (s.rationale?.assumptions.length && !s.approval) warnings.push(`stage "${s.id}" rests on assumptions the user has not confirmed: ${s.rationale.assumptions.join('; ')}`);
    if (s.status === 'blocked' && !s.reason) errors.push(`stage "${s.id}" is blocked without a reason`);
    warnings.push(...changedDocuments(s, dir));
  }
  dup((m.knownFailures ?? []).map((k) => k.id), 'known-failures id');
  for (const [i, k] of (m.knownFailures ?? []).entries()) {
    for (const x of compareTests({ ...k.floor, skipped: k.approved.skipped }, k.approved)) errors.push(`known failures "${k.id}": the floor is looser than what was approved: ${x}`);
    if (entriesFor(m, k.command).at(-1) !== m.knownFailures[i]) continue;
    if (k.floor.failed.length) warnings.push(`"${k.command}" has ${k.floor.failed.length} known failing test(s), accepted by ${k.approval.by}: ${k.floor.failed.join('; ')}`);
  }
  return { errors, warnings };
}

/** Hash without task progress, so that setting a plan task to done is not a change of the plan. */
const contentSha = (buf) => sha(buf.toString('utf8').replace(/^(\s*-\s*Status:)\s*(?:todo|doing|done|blocked: .+)\s*$/gm, '$1'));
function changedDocuments(stage, dir) {
  const latest = new Map();
  for (const e of stage.evidence) if (e.kind === 'document') latest.set(e.path, e);
  const out = [];
  for (const e of latest.values()) {
    let buf = null;
    try { buf = fs.readFileSync(path.join(dir, e.path)); } catch { /* reported below */ }
    if (buf === null) out.push(`stage "${stage.id}": ${e.path} is missing`);
    else if (sha(buf) !== e.sha256 && contentSha(buf) !== e.contentSha256) out.push(`stage "${stage.id}": ${e.path} changed since it was recorded${needsApproval(stage) ? '; get approval again and record it' : stage.rationaleRequired ? '; record it again with its rationale' : ''}`);
  }
  return out;
}

// --- files
function parseFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (e) { throw io(e.code === 'ENOENT' ? `${file} does not exist; run init first` : `cannot read ${file}: ${e.message}`); }
  try { return JSON.parse(text); }
  catch (e) { throw gate(`${file} is not valid JSON: ${e.message}`); }
}
const V2_STAGE = ['kind', 'rationaleRequired', 'rationale', 'approvalRequestedBy'];
/** What an older tool would refuse. */
const newFields = (m) => [...m.stages.flatMap((s) => V2_STAGE.filter((k) => has(s, k)).map((k) => `stage "${s.id}": "${k}"`)),
  ...m.decisions.filter((d) => has(d, 'rationale')).map((d) => `decision "${d.id}": "rationale"`)];
/** Upgrades the file once it uses something an older tool would refuse. */
function upgrade(m) {
  if (m.schemaVersion !== 1 || !newFields(m).length) return;
  m.schemaVersion = 2;
  for (const s of m.stages) s.kind ??= KNOWN[s.id]?.kind ?? (releaseLike(s.id) ? 'release' : s.approvalRequired ? 'other' : 'build');
  console.error('WARN the manifest is now schemaVersion 2; update engineering-contract wherever it is installed (plugins included), older copies refuse this file');
}
/** Older tools let release-like stages pass without approval. Such a stage is open again, so that the file can be repaired with record. */
function reopenUnapproved(m) {
  if (typeOf(m) !== 'object' || !Array.isArray(m.stages)) return m;
  for (const s of m.stages) {
    if (typeof s?.id !== 'string' || s.status !== 'passed' || s.approvalRequired || s.approval || !needsApproval(s)) continue;
    s.status = 'in-progress';
    console.error(`WARN stage "${s.id}" reopened: it needs the user's approval and has none`);
  }
  return m;
}
const load = (file) => reopenUnapproved(parseFile(file));
function requireValid(m, file) {
  const { errors, warnings } = inspect(m, path.dirname(file));
  if (errors.length) throw gate(`${file} would be invalid, nothing written:\n  ${errors.join('\n  ')}`);
  return warnings;
}
function writeTemp(file, m) {
  const tmp = `${file}.tmp-${process.pid}`;
  let mode = 0o644;
  try { mode = fs.statSync(file).mode & 0o777; } catch { /* new file */ }
  const fd = fs.openSync(tmp, 'wx', mode);
  try { fs.writeSync(fd, `${JSON.stringify(m, null, 2)}\n`); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return tmp;
}
function atomicWrite(file, m, create) {
  let tmp;
  try {
    tmp = writeTemp(file, m);
    if (create) fs.linkSync(tmp, file); // fails if the file already exists
    else fs.renameSync(tmp, file);
  } catch (e) {
    if (create && e.code === 'EEXIST') throw io(`${file} already exists; not overwritten`);
    throw io(`cannot write ${file}: ${e.message}`);
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
}
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function withLock(file, fn) {
  const lock = `${file}.lock`;
  const end = Date.now() + 10_000;
  for (;;) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw io(`cannot lock ${file}: ${e.message}`);
      if (Date.now() > end) throw io(`${lock} is held by another writer; if none is running, delete that file and retry`);
      sleep(50);
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { force: true }); }
}
function update(file, change) {
  if (!fs.existsSync(file)) throw io(`${file} does not exist; run init first`);
  const real = fs.realpathSync(file);
  const { result, warnings } = withLock(real, () => {
    const m = load(real);
    requireValid(m, real);
    const r = change(m);
    upgrade(m);
    const w = requireValid(m, real);
    atomicWrite(real, m, false);
    return { result: r, warnings: w };
  });
  for (const w of warnings) console.error(`WARN ${w}`);
  return result;
}

// --- evidence
function git(dir, args) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}
function runCommand(command, dir, seconds, keep) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const env = { ...process.env };
    delete env.BASH_ENV; // read before the command, so it could redefine it
    const child = spawn('bash', ['--noprofile', '--norc', '-o', 'pipefail', '-c', command], { cwd: dir, env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let timedOut = false;
    const stop = () => { try { process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { timedOut = true; stop(); }, seconds * 1000);
    for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { stop(); process.exit(130); });
    child.stdout.on('data', (d) => { hash.update(d); keep?.push(d); process.stdout.write(d); });
    child.stderr.on('data', (d) => { hash.update(d); process.stderr.write(d); });
    child.on('error', (e) => { clearTimeout(timer); reject(io(e.code === 'ENOENT' ? 'bash is required to run evidence commands and was not found; nothing recorded' : `cannot run command: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) console.error(`TIMEOUT after ${seconds}s`);
      resolve({ exitCode: timedOut ? 124 : code ?? 137, outputSha256: hash.digest('hex') });
    });
  });
}
async function evidenceFrom(o, dir, m) {
  const forms = [o.run, o.command, o.document].filter((x) => x !== undefined);
  if (forms.length === 0) {
    if (o.summary !== undefined || o['exit-code'] !== undefined || o['timeout-seconds'] !== undefined) throw usage('--summary, --exit-code and --timeout-seconds need --run, --command or --document');
    return null;
  }
  if (forms.length > 1) throw usage('use only one of --run, --command, --document');
  if (!forms[0].trim()) throw usage('empty command or path');
  if (!o.summary?.trim()) throw usage('--summary is required with evidence');
  const base = { summary: o.summary.trim() };
  const env = csv(o['needs-env']);
  if (env && o.document !== undefined) throw usage('--needs-env belongs to a command');
  if (env) base.env = env;
  if (o.document !== undefined) {
    const abs = path.resolve(dir, o.document);
    const rel = path.relative(dir, abs).split(path.sep).join('/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw usage('--document must be inside the project');
    let buf;
    try { buf = fs.readFileSync(abs); } catch (e) { throw io(`cannot read ${o.document}: ${e.message}`); }
    if (buf.toString('utf8').trim() === '') throw gate(`${o.document} is empty`);
    return { kind: 'document', path: rel, sha256: sha(buf), contentSha256: contentSha(buf), ...base, at: now() };
  }
  const command = o.run ?? o.command;
  if (cannotFail(command)) throw gate(`"${command}" cannot fail, so it is not evidence`);
  const why = hidesFailure(command);
  if (why) throw gate(`"${command}" ${why}`);
  const found = [];
  findSecrets(command, 'command', found);
  if (found.length) throw gate(found.join('\n'));
  if (o.command !== undefined) {
    if (!/^\d{1,3}$/.test(o['exit-code'] ?? '')) throw usage('--command needs --exit-code <0-255>');
    return { kind: 'command', command, exitCode: Number(o['exit-code']), source: 'reported', ...base, at: now() };
  }
  const seconds = Number(o['timeout-seconds'] ?? 1800);
  if (!Number.isFinite(seconds) || seconds <= 0) throw usage('--timeout-seconds must be a positive number');
  const how = o.format ?? entriesFor(m, command).at(-1);
  const r = await runWithResults(command, dir, seconds, how);
  const commit = git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  const e = { kind: 'command', command, exitCode: r.exitCode, source: 'captured', shell: 'bash -o pipefail', ...base, at: now(), outputSha256: r.outputSha256 };
  if (commit) { e.commit = commit; e.dirty = git(dir, ['status', '--porcelain']) !== ''; }
  if (r.tests) e.tests = r.tests;
  return e;
}
/** Runs a command and, if its results can be read, returns them too. A report left over from an earlier run is not read. */
async function runWithResults(command, dir, seconds, how) {
  if (!how) return runCommand(command, dir, seconds);
  const report = how.format === 'junit' ? path.join(dir, how.report) : null;
  const stamp = () => { const s = report && fs.statSync(report, { throwIfNoEntry: false }); return s ? `${s.ino} ${s.mtimeMs} ${s.size}` : ''; };
  const before = stamp();
  const chunks = [];
  const r = await runCommand(command, dir, seconds, how.format === 'tap' ? chunks : null);
  if (!report) r.tests = parseTap(Buffer.concat(chunks).toString('utf8'), dir);
  else if (stamp() && stamp() !== before) r.tests = parseJUnit(fs.readFileSync(report, 'utf8'));
  return r;
}
/** Marks evidence that stays within the known failures of its command, and tightens them when tests were fixed or added. */
function judge(ev, m) {
  if (ev.kind !== 'command' || ev.source !== 'captured') return;
  const entry = entriesFor(m, ev.command).at(-1);
  if (!entry) return;
  const p = compareTests(ev.tests, { ...entry.floor, skipped: entry.approved.skipped });
  if (ev.exitCode !== 0 && (ev.exitCode !== entry.exitCode || !ev.tests?.failed.length)) p.push(`exit ${ev.exitCode} is not explained by failing tests`);
  if (p.length) { console.error(`NOT within known failures "${entry.id}":\n  ${p.join('\n  ')}`); return; }
  ev.knownFailures = entry.id;
  const fixed = multisetExtra(entry.floor.failed, ev.tests.failed);
  if (fixed.length) console.error(`known failures "${entry.id}" tightened; fixed: ${fixed.join('; ')}`);
  entry.floor = { failed: ev.tests.failed, run: ev.tests.run };
}

// --- commands
const stageOf = (id, title, dependsOn, kind, evidenceRequired, skills) => ({ id, title, kind, status: 'pending', dependsOn, ...gatesOf(id, kind), evidenceRequired, evidence: [], skills });
const gatesOf = (id, kind) => {
  const approvalRequired = needsApproval({ id, kind });
  return { approvalRequired, ...(kind === 'design' && !approvalRequired ? { rationaleRequired: true } : {}) };
};
/** Design stages: older manifests required approval here, which may be exchanged for a rationale. */
const DESIGN = new Set(['requirements', 'architecture', 'adoption-plan']);
const STAGES = {
  greenfield: () => [
    stageOf('requirements', 'Specification complete', [], 'design', 'document', ['requirements-intake-and-spec']),
    stageOf('architecture', 'Architecture decided', ['requirements'], 'design', 'document', ['software-engineering-architecture-patterns']),
    stageOf('plan', 'Plan covers every requirement', ['architecture'], 'build', 'document', ['implementation-planning']),
    stageOf('walking-slice', 'One user action works end to end with tests and CI', ['plan'], 'build', 'command', []),
    stageOf('breadth', 'All planned capabilities pass', ['walking-slice'], 'build', 'command', []),
    stageOf('hardening', 'Security, recovery and load checks pass', ['breadth'], 'build', 'command', []),
    stageOf('release', 'Released and verified', ['hardening'], 'release', 'command', ['completion-verification']),
  ],
  brownfield: () => [
    stageOf('discovery', 'Read-only discovery report', [], 'build', 'document', []),
    stageOf('baseline', 'Current build, lint and test results captured', ['discovery'], 'build', 'document', []),
    stageOf('adoption-plan', 'Increments chosen', ['baseline'], 'design', 'document', ['implementation-planning']),
    stageOf('increments', 'All chosen increments pass', ['adoption-plan'], 'build', 'command', []),
    stageOf('final-check', 'Compared with baseline', ['increments'], 'build', 'command', ['completion-verification']),
  ],
};
const KNOWN = Object.fromEntries(Object.values(STAGES).flatMap((f) => f()).map((s) => [s.id, s]));

function cmdInit(file, o, pos) {
  if (pos.length) throw usage(`unexpected argument "${pos[0]}"`);
  if (!o.project || !o.lifecycle) throw usage('init needs --project and --lifecycle');
  if (!has(STAGES, o.lifecycle)) throw usage('--lifecycle must be greenfield or brownfield');
  if (fs.existsSync(file)) throw io(`${file} already exists; not overwritten`);
  if (!fs.existsSync(path.dirname(file))) throw io(`folder ${path.dirname(file)} does not exist`);
  const m = {
    schemaVersion: 2, project: o.project, lifecycle: o.lifecycle, topology: o.topology ?? 'standalone',
    ...(o['package-manager'] ? { packageManager: o['package-manager'] } : {}),
    ...(o['cloud-target'] ? { cloudTarget: o['cloud-target'] } : {}),
    commands: {}, services: [], edge: { kind: 'none' }, testRunner: {}, stages: STAGES[o.lifecycle](), skillsApplied: [], decisions: [],
  };
  requireValid(m, file);
  atomicWrite(file, m, true);
  console.log(`created ${file}`);
}

function cmdValidate(file, o) {
  const m = parseFile(file);
  const { errors, warnings } = inspect(m, path.dirname(path.resolve(file)));
  if (o.json) console.log(JSON.stringify({ valid: errors.length === 0, errors, warnings }, null, 2));
  else {
    for (const w of warnings) console.error(`WARN ${w}`);
    for (const e of errors) console.error(`ERROR ${e}`);
    if (!errors.length) console.log(`valid: ${file}`);
  }
  return errors.length ? 1 : 0;
}

function cmdNext(file, o) {
  const m = load(file);
  const dir = path.dirname(path.resolve(file));
  const { errors, warnings } = inspect(m, dir);
  if (errors.length) throw gate(`${file} is invalid:\n  ${errors.join('\n  ')}`);
  const ready = m.stages.filter((s) => !done(s) && s.status !== 'blocked' && s.dependsOn.every((d) => done(m.stages.find((x) => x.id === d))));
  ready.sort((a, b) => (b.status === 'in-progress') - (a.status === 'in-progress'));
  const blocked = m.stages.filter((s) => s.status === 'blocked');
  const complete = m.stages.length > 0 && m.stages.every(done);
  const view = (s) => ({ id: s.id, title: s.title, status: s.status, owner: s.owner, skills: s.skills ?? [], missing: [...ownProblems(s, m), ...collectProblems(s, m, dir)], tasks: (has(COLLECTS, s.id) ? planTasks(m, COLLECTS[s.id].plan, dir) : []).filter((t) => t.status !== 'done'), rerun: lastRun(m, s) });
  const out = { complete, ready: ready.map(view), blocked: blocked.map((s) => ({ id: s.id, reason: s.reason })), warnings };
  if (o.json) console.log(JSON.stringify(out, null, 2));
  else {
    for (const s of out.ready) {
      console.log(`${s.status === 'in-progress' ? 'RESUME' : 'START'} ${s.id}: ${s.title}${s.owner ? ` (owner: ${s.owner})` : ''}`);
      if (s.skills.length) console.log(`  skills: ${s.skills.join(', ')}`);
      for (const t of s.tasks) console.log(`  task: ${t.file} ${t.id} [${t.status}] ${t.title}`);
      if (s.rerun) console.log(`  re-run first: ${s.rerun.command}${s.rerun.env.length ? ` (set ${s.rerun.env.join(', ')})` : ''}`);
      for (const p of s.missing.filter((x) => !s.tasks.some((t) => x.startsWith(`${t.file} ${t.id} `)))) console.log(`  to pass: ${p}`);
    }
    for (const s of out.blocked) console.log(`BLOCKED ${s.id}: ${s.reason}`);
    if (complete) console.log('COMPLETE: every stage is passed or skipped');
    else if (!m.stages.length) console.log('NO STAGES: record the first one with record stage');
    for (const w of warnings) console.error(`WARN ${w}`);
  }
  return 0;
}

/** The command to repeat before trusting the recorded state, and the variables it needs (names only). */
function lastRun(m, stage) {
  const e = [...stage.evidence, ...stage.dependsOn.flatMap((d) => m.stages.find((x) => x.id === d)?.evidence ?? [])].filter((x) => x.kind === 'command').sort((a, b) => (a.at < b.at ? -1 : 1)).at(-1);
  return e ? { command: e.command, env: e.env ?? [] } : null;
}
const bool = (v, name) => {
  if (v !== 'true' && v !== 'false') throw usage(`${name} must be true or false`);
  return v === 'true';
};
const need = (pos, n, what) => {
  if (pos.length < n) throw usage(`missing ${what}`);
  if (pos.length > n) throw usage(`unexpected argument "${pos[n]}"; quote values that contain spaces`);
};
const int = (s, name) => { if (!/^\d+$/.test(s)) throw usage(`${name} must be a whole number`); return Number(s); };
const put = (obj, key, v) => { if (v !== undefined) obj[key] = v; };

const REFUSAL = /^\s*no\s*($|[,.;:!-])|\bI (reject|refuse|decline)\b|\b(do not|don't|cannot|can't|not|never) (yet )?approved?\b/i;
/** The user's answer: who, their words and, separately, yes or no. Words are never interpreted as a yes. */
function approvalFrom(o) {
  const parts = [o['approved-by'], o.approval, o.decision];
  if (parts.every((x) => x === undefined)) return null;
  if (parts.some((x) => !x?.trim())) throw usage('--approved-by, --approval and --decision approved|rejected go together');
  if (!['approved', 'rejected'].includes(o.decision)) throw usage('--decision must be approved or rejected');
  if (o.decision === 'approved' && REFUSAL.test(o.approval)) throw gate(`"${o.approval}" reads like a refusal. Record it with --decision rejected, or ask the user again`);
  return { by: o['approved-by'], words: o.approval, decision: o.decision, at: now() };
}

/** The agent's own choice, why, and what it assumed. Kept apart from an approval, which only the user gives. */
function rationaleFrom(o) {
  if (o.rationale === undefined && o.assumptions === undefined) return null;
  if (!o.rationale?.trim() || !o.assumptions?.trim()) throw usage('--rationale and --assumptions go together (--assumptions none if there are none)');
  const list = o.assumptions.split(';').map((x) => x.trim()).filter(Boolean);
  if (!list.length) throw usage('--assumptions names none of them: give at least one, or "none"');
  return { why: o.rationale.trim(), assumptions: list.length === 1 && /^none\.?$/i.test(list[0]) ? [] : list, at: now() };
}
/** Gates can be added, not removed. Only an approval that init of an older version put on a design stage may become a rationale. */
function setGates(s, o) {
  if (o['approval-required'] !== undefined) {
    const v = bool(o['approval-required'], '--approval-required');
    if (v) { s.approvalRequired = true; s.approvalRequestedBy = 'user'; }
    else if (s.approvalRequestedBy) throw gate(`the user asked to approve "${s.id}", so this cannot be switched off. If they now agree to go on without reading it, record exactly those words as their approval`);
    else if (needsApproval(s)) {
      if (!s.approvalRequired || !DESIGN.has(s.id) || (s.kind ?? 'design') !== 'design') throw gate(`the approval of "${s.id}" cannot be switched off; only design stages (${[...DESIGN].join(', ')}) of an older manifest may use a rationale instead`);
      s.approvalRequired = false;
      s.rationaleRequired = true;
    }
  }
  if (o['rationale-required'] !== undefined) {
    const v = bool(o['rationale-required'], '--rationale-required');
    if (!v && s.rationaleRequired) throw gate(`the rationale of "${s.id}" cannot be switched off`);
    if (v) s.rationaleRequired = true;
  }
}

async function recordStage(file, o, id) {
  const before = load(file); // fail before running a long command
  requireValid(before, file);
  const exists = before.stages.some((s) => s.id === id);
  if (!exists && !o.title) throw usage(`stage "${id}" does not exist; give --title to create it`);
  if (!exists && !['design', 'build', 'release', 'other'].includes(o.kind)) throw usage('a new stage needs --kind design (a choice, passes on a rationale), build (local work, passes on evidence), release (leaves this machine or changes a shared system, passes on approval) or other (passes on approval)');
  if (o.title !== undefined && (o.approval !== undefined || o.decision !== undefined)) throw gate('--title cannot be given together with an approval: the words must name what the user was asked about');
  const old = before.stages.find((s) => s.id === id);
  if (old && o.title !== undefined && o.title !== old.title && needsApproval(old)) throw gate(`the title of "${id}" is fixed, because an approval may name it`);
  if (exists && o.status === 'passed') {
    const s = before.stages.find((x) => x.id === id);
    const open = s.dependsOn.filter((d) => !done(before.stages.find((x) => x.id === d)));
    if (open.length) throw gate(`stage "${id}" cannot pass: depends on ${open.join(', ')}`);
  }
  const given = approvalFrom(o);
  if (given?.decision === 'rejected' && ['passed', 'skipped'].includes(o.status)) throw gate(`a rejected stage cannot be ${o.status}`);
  const rationale = rationaleFrom(o);
  const ev = await evidenceFrom(o, path.dirname(fs.realpathSync(file)), parseFile(file));
  return update(file, (m) => {
    let s = m.stages.find((x) => x.id === id);
    if (!s) {
      s = { id, title: o.title, kind: o.kind, status: 'pending', dependsOn: csv(o['depends-on']) ?? [], ...gatesOf(id, o.kind), evidenceRequired: 'command', evidence: [] };
      m.stages.push(s);
    } else {
      if (o['depends-on'] !== undefined) s.dependsOn = csv(o['depends-on']);
      if (o.kind !== undefined && o.kind !== s.kind) {
        if (o.kind !== 'release') throw gate(`the kind of "${id}" can only be changed to release`);
        s.kind = 'release';
        s.approvalRequired = true;
      }
    }
    put(s, 'title', o.title);
    put(s, 'owner', o.owner);
    put(s, 'files', csv(o.files));
    put(s, 'skills', csv(o.skills));
    put(s, 'reason', o.reason);
    put(s, 'evidenceRequired', o['evidence-required']);
    setGates(s, o);
    for (const other of csv(o['required-by']) ?? []) {
      const t = m.stages.find((x) => x.id === other);
      if (!t) throw usage(`--required-by: no stage "${other}"`);
      if (!t.dependsOn.includes(id)) t.dependsOn.push(id);
      if (t.status === 'passed') { t.status = 'in-progress'; console.error(`WARN "${other}" reopened: it now depends on "${id}"`); }
    }
    if (given) s.approval = given;
    if (rationale) s.rationale = rationale;
    const wasDoc = ev?.kind === 'document' && s.evidence.findLast?.((e) => e.kind === 'document' && e.path === ev.path);
    if (ev) {
      judge(ev, m);
      s.evidence.push(ev);
    }
    if (o.approval !== undefined && !names(o.approval, approvable(s))) throw gate(`the approval must name what was approved: "${s.id}", "${s.title}" or the document. Ask the user again, naming it, and record those words`);
    if (wasDoc && wasDoc.sha256 !== ev.sha256 && wasDoc.contentSha256 !== ev.contentSha256) {
      // A rejection stays until the user answers again.
      if ((needsApproval(s) || s.rationaleRequired) && o.approval === undefined && s.approval && s.approval.decision !== 'rejected') {
        delete s.approval;
        console.error(`WARN approval for "${id}" removed: ${ev.path} changed${needsApproval(s) ? ', ask again' : ''}`);
      }
      if (s.rationale && !rationale) {
        delete s.rationale;
        console.error(`WARN rationale for "${id}" removed: ${ev.path} changed, state it again`);
      }
    }
    if (given?.decision === 'rejected') {
      if (done(s)) { s.status = 'in-progress'; delete s.reason; }
      put(s, 'status', o.status);
      return { code: 0, text: `stage "${id}": ${s.status}, rejected by ${given.by}` };
    }
    if (o.status === 'passed') {
      const p = passProblems(s, m, path.dirname(fs.realpathSync(file)));
      if (p.length) {
        // Keep the evidence; refuse only the status.
        s.status = 'in-progress';
        return { code: 1, text: `stage "${id}" NOT passed:\n  ${p.join('\n  ')}` };
      }
      s.status = 'passed';
      delete s.reason;
    } else if (o.status !== undefined) {
      if (o.status === 'skipped' && (o.reason === undefined || o.approval === undefined)) throw usage('skipped needs --reason, --approved-by, --approval and --decision approved');
      if (o.status === 'blocked' && o.reason === undefined) throw usage('blocked needs --reason');
      s.status = o.status;
    } else if (s.status === 'passed' && ownProblems(s, m).length) {
      s.status = 'in-progress';
      return { code: 1, text: `stage "${id}" reopened:\n  ${ownProblems(s, m).join('\n  ')}` };
    }
    const failed = ev?.kind === 'command' && evidenceProblems(ev, m).length > 0;
    return { code: failed ? 1 : 0, text: `stage "${id}": ${s.status}${ev?.kind === 'command' ? `, exit ${ev.exitCode}${ev.exitCode && !failed ? ' (known failures only)' : ''}` : ''}` };
  });
}

function recordService(file, o, name) {
  return update(file, (m) => {
    let s = m.services.find((x) => x.name === name);
    if (!s) { s = { name, status: 'planned' }; m.services.push(s); }
    for (const k of ['status', 'path', 'runtime', 'owner', 'note']) put(s, k, o[k]);
    if (o.port !== undefined) s.port = int(o.port, '--port');
    for (const pair of o['extra-port'] ?? []) {
      const i = pair.indexOf('=');
      if (i < 1) throw usage('--extra-port must be name=port');
      s.extraPorts = { ...s.extraPorts, [pair.slice(0, i)]: int(pair.slice(i + 1), '--extra-port') };
    }
    for (const k of ['live', 'ready', 'metrics']) if (o[k] !== undefined) s.health = { ...s.health, [k]: o[k] };
    put(s, 'env', csv(o.env));
    return { code: 0, text: `service "${name}": ${s.status}` };
  });
}

async function recordSkill(file, o, name) {
  requireValid(load(file), file);
  const ev = await evidenceFrom(o, path.dirname(fs.realpathSync(file)), parseFile(file));
  return update(file, (m) => {
    m.skillsApplied.push({ skill: name, at: now(), files: csv(o.files) ?? [], evidence: ev ? [ev] : [], ...(o.note ? { note: o.note } : {}) });
    if (!ev) console.error('WARN no evidence recorded for this skill');
    const p = ev?.kind === 'command' ? (judge(ev, m), evidenceProblems(ev, m)) : [];
    return { code: p.length ? 1 : 0, text: [`skill "${name}" recorded`, ...p].join('\n  ') };
  });
}

async function recordKnownFailures(file, o) {
  const before = load(file);
  requireValid(before, file);
  if (o.run === undefined || (o.junit === undefined) === !o.tap) throw usage('known-failures needs --run and either --junit <report file> or --tap');
  const given = approvalFrom(o);
  if (!given) throw usage('known-failures needs --approved-by, --approval and --decision');
  if (given.decision === 'rejected') throw gate('the user rejected the known failures, so nothing is recorded: fix the tests');
  if (/[;&|\n`]|\$\(/.test(o.run) || /\bverify\.sh\b/.test(o.run)) throw usage('known failures belong to one test command. In a chain, a failing test would hide the checks after it: record those as separate evidence');
  if (!names(o.approval, ['known failures', 'known failure', 'known-failures', 'baseline', 'failing tests', 'failing test'])) throw gate('the approval must name what was approved: say "known failures" or "baseline". Show the user the failing tests, ask, and record those words');
  const dir = path.dirname(fs.realpathSync(file));
  let how = { format: 'tap' };
  if (o.junit !== undefined) {
    const rel = path.relative(dir, path.resolve(dir, o.junit)).split(path.sep).join('/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw usage('--junit must be a file inside the project');
    if (git(dir, ['ls-files', '--', rel])) throw gate(`${rel} is tracked by Git; write the report to an ignored path`);
    how = { format: 'junit', report: rel };
  }
  const ev = await evidenceFrom({ run: o.run, summary: o.summary, 'timeout-seconds': o['timeout-seconds'], format: how }, dir, before);
  if (!ev.tests) throw gate('no test results were found; nothing recorded');
  if (ev.exitCode === 0 || !ev.tests.failed.length) throw gate(`exit ${ev.exitCode} with ${ev.tests.failed.length} failing test(s): there is nothing to accept, use ordinary evidence`);
  if (ev.dirty) console.error('WARN recorded with uncommitted changes; a reviewer cannot repeat this run from a commit');
  return update(file, (m) => {
    m.knownFailures ??= [];
    const last = entriesFor(m, o.run).at(-1);
    const worse = last ? compareTests(ev.tests, { ...last.floor, skipped: last.approved.skipped }) : [];
    if (worse.length && !o.replace) throw gate(`this is worse than "${last.id}":\n  ${worse.join('\n  ')}\nFix it, or show exactly this to the user and repeat with --replace and their new approval`);
    const id = `known-${m.knownFailures.length + 1}`;
    m.knownFailures.push({ id, command: o.run, ...how, exitCode: ev.exitCode, summary: ev.summary, at: ev.at,
      ...(ev.commit ? { commit: ev.commit, dirty: ev.dirty } : {}), approved: ev.tests, floor: { failed: ev.tests.failed, run: ev.tests.run },
      approval: given });
    return { code: 0, text: [`known failures "${id}" for "${o.run}": ${ev.tests.run} test(s) ran, accepted as failing:`, ...ev.tests.failed].join('\n  ') };
  });
}

function recordDecision(file, o, id) {
  return update(file, (m) => {
    let d = m.decisions.find((x) => x.id === id);
    if (!d) {
      if (!o.title) throw usage('a new decision needs --title');
      d = { id, title: o.title, status: 'proposed', at: now() };
      m.decisions.push(d);
    }
    put(d, 'title', o.title);
    put(d, 'status', o.status);
    put(d, 'adr', o.adr);
    put(d, 'supersededBy', o['superseded-by']);
    const rationale = rationaleFrom(o);
    if (rationale) d.rationale = rationale;
    if (o.alternatives !== undefined) d.alternatives = o.alternatives.split(';').map((x) => x.trim()).filter(Boolean);
    return { code: 0, text: `decision "${id}": ${d.status}` };
  });
}

const simple = (file, change, text) => update(file, (m) => { change(m); return { code: 0, text }; });
// Own-property assignment, so a key such as __proto__ reaches the schema check instead of changing the prototype.
const setKey = (obj, k, value) => Object.defineProperty(obj, k, { value, enumerable: true, configurable: true, writable: true });

const EVIDENCE = ['run', 'command', 'exit-code', 'document', 'summary', 'timeout-seconds', 'needs-env'];
const RECORD = {
  stage: { opts: ['status', 'title', 'kind', 'depends-on', 'required-by', 'evidence-required', 'rationale-required', 'approval-required', 'rationale', 'assumptions', 'approved-by', 'approval', 'decision', 'owner', 'files', 'skills', 'reason', ...EVIDENCE],
    run: (f, o, p) => { need(p, 1, 'stage id'); return recordStage(f, o, p[0]); } },
  service: { opts: ['status', 'port', 'extra-port', 'path', 'runtime', 'owner', 'live', 'ready', 'metrics', 'env', 'note'],
    run: (f, o, p) => { need(p, 1, 'service name'); return recordService(f, o, p[0]); } },
  skill: { opts: ['files', 'note', ...EVIDENCE], run: (f, o, p) => { need(p, 1, 'skill name'); return recordSkill(f, o, p[0]); } },
  decision: { opts: ['title', 'status', 'adr', 'alternatives', 'superseded-by', 'rationale', 'assumptions'], run: (f, o, p) => { need(p, 1, 'decision id'); return recordDecision(f, o, p[0]); } },
  command: { opts: [], run: (f, o, p) => { need(p, 2, 'name and command'); return simple(f, (m) => setKey(m.commands, p[0], p[1]), `command "${p[0]}" recorded`); } },
  'test-runner': { opts: [], run: (f, o, p) => { need(p, 2, 'package path and runner'); return simple(f, (m) => setKey(m.testRunner, p[0], p[1]), `test runner for "${p[0]}" recorded`); } },
  'known-failures': { opts: ['run', 'junit', 'tap', 'summary', 'timeout-seconds', 'approved-by', 'approval', 'decision', 'replace'],
    run: (f, o, p) => { need(p, 0, ''); return recordKnownFailures(f, o); } },
  edge: { opts: ['owner', 'note'], run: (f, o, p) => {
    need(p, 1, 'edge kind');
    return simple(f, (m) => {
      if (m.edge.kind !== 'none' && p[0] !== 'none' && m.edge.kind !== p[0]) throw gate(`edge is already "${m.edge.kind}"; there is exactly one. With the user's approval run "record edge none" first`);
      m.edge = { kind: p[0], ...(o.owner ? { owner: o.owner } : {}), ...(o.note ? { note: o.note } : {}) };
    }, `edge: ${p[0]}`);
  } },
  field: { opts: [], run: (f, o, p) => {
    need(p, 2, 'field and value');
    if (!['packageManager', 'cloudTarget', 'imageRegistry'].includes(p[0])) throw usage(`field "${p[0]}" cannot be set this way`);
    return simple(f, (m) => { m[p[0]] = p[1]; }, `${p[0]}: ${p[1]}`);
  } },
};
const TOP = { init: ['project', 'lifecycle', 'topology', 'cloud-target', 'package-manager'], validate: ['json'], next: ['json'] };

async function main(argv) {
  if (argv.length === 0) throw usage('missing command');
  if (argv.includes('--help') || argv[0] === 'help') { console.log(HELP); return 0; }
  const [cmd, ...rest] = argv;
  let allowed;
  let kind;
  if (has(TOP, cmd)) allowed = TOP[cmd];
  else if (cmd === 'record') {
    kind = rest.shift();
    if (!kind || !has(RECORD, kind)) throw usage(`record what? one of ${Object.keys(RECORD).join(', ')}`);
    allowed = RECORD[kind].opts;
  } else throw usage(`unknown command "${cmd}"`);
  const options = { file: { type: 'string' } };
  for (const n of allowed) options[n] = ['json', 'tap', 'replace'].includes(n) ? { type: 'boolean' } : n === 'extra-port' ? { type: 'string', multiple: true } : { type: 'string' };
  let parsed;
  try { parsed = parseArgs({ args: rest, options, allowPositionals: true, strict: true }); }
  catch (e) { throw usage(e.message); }
  const o = parsed.values;
  let pos = parsed.positionals;
  let file = o.file ?? 'engineering-manifest.json';
  if (cmd === 'validate' && pos.length === 1 && o.file === undefined) { file = pos[0]; pos = []; }
  file = path.resolve(file);
  if (cmd === 'init') { cmdInit(file, o, pos); return 0; }
  if (cmd === 'record') {
    const r = await RECORD[kind].run(file, o, pos);
    (r.code ? console.error : console.log)(r.text);
    return r.code;
  }
  if (pos.length) throw usage(`unexpected argument "${pos[0]}"`);
  return cmd === 'validate' ? cmdValidate(file, o) : cmdNext(file, o);
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (e) => {
    console.error(e instanceof Fail ? e.message : `internal error: ${e.stack}`);
    process.exitCode = e instanceof Fail ? e.code : 3;
  },
);
