#!/usr/bin/env node
// Usage: node check-integrity.mjs --base <git ref>
// Lists changes since <ref> (committed, staged, unstaged, untracked) that weaken tests or checks.
//   FAIL    a known way to weaken a check. Remove it, or get the user's approval for that line.
//   REVIEW  may be legitimate. A person reads it and says so; the author cannot clear it alone.
// Exit: 0 nothing found, 1 at least one FAIL, 2 cannot judge (usage, git, hidden index entries, no changes), 3 only REVIEW lines.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { changesSince, gitEnv, hiddenEntries, lineDiff } from './git-changes.mjs';
import { installedSkills } from './installed-skills.mjs';
import { assertions, isTrivial, minus, stripComments, subject, testNames } from './statements.mjs';

const die = (m) => { console.error(m); process.exit(2); };
process.on('uncaughtException', (e) => die(`internal error, cannot judge: ${e.stack}`));
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--base' || args[1].startsWith('-')) die('Usage: node check-integrity.mjs --base <git ref>');
const gitBytes = (...a) => {
  const r = spawnSync('git', ['-c', 'core.fsmonitor=false', ...a], { maxBuffer: 1 << 29, env: gitEnv() });
  if (r.status !== 0) die(`git ${a[0]} failed: ${r.stderr}`);
  return r.stdout;
};
const git = (...a) => gitBytes(...a).toString('utf8');
process.chdir(git('rev-parse', '--show-toplevel').trim());
const from = git('merge-base', args[1], 'HEAD').trim();

const fails = new Set();
const reviews = new Set();
const short = (s) => s.trim().slice(0, 140);
const fail = (where, what) => fails.add(`${where}: ${what}`);
const review = (where, what) => reviews.add(`${where}: ${what}`);

// ---------- kinds of file
const isTest = (f) => /(^|\/)(tests?|__tests__|e2e|specs?|cypress)\/|\.(test|spec|e2e|cy)\.|_(test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|Tests?\.(java|kt|cs|swift)$/.test(f);
const isDoc = (f) => /\.(md|mdx|txt|rst|adoc)$/.test(f);
const isCode = (f) => /\.([cm]?[jt]sx?|py|go|rs|java|kt|cs|rb|dart|swift|php|sol|vue|svelte)$/.test(f);
const isCI = (f) => /^\.github\/workflows\/|^\.gitlab-ci\.ya?ml$|^\.circleci\/|^azure-pipelines|^bitbucket-pipelines|(^|\/)(Jenkinsfile|\.travis\.yml|\.drone\.yml)$|^\.github\/actions\//.test(f);
const isGate = (f) => /(^|\/)scripts\/(verify[^/]*|check-[^/]*|test-integrity[^/]*)$|(^|\/)scripts\/verify[^/]*\/|^\.husky\/[^_]|(^|\/)(lefthook\.ya?ml|\.pre-commit-config\.yaml|\.lintstagedrc[^/]*|dangerfile\.[jt]s|quality-baseline\.json|quarantine\.json|CODEOWNERS)$/.test(f);
const isRunnerConfig = (f) => /(^|\/)(jest|vitest|vite|playwright|cypress|karma|ava|wdio)\.[\w.-]*config\.[^/]+$|(^|\/)(vitest\.workspace\.\w+|pytest\.ini|conftest\.py|tox\.ini|noxfile\.py|setup\.cfg|\.mocharc[^/]*|\.c8rc[^/]*|\.nycrc[^/]*|\.coveragerc|codecov\.ya?ml|sonar-project\.properties|\.?dart_test\.yaml)$/.test(f);
const isIgnoreList = (f) => /(^|\/)(\.eslintignore|\.gitleaksignore|\.gitleaks\.toml|\.semgrepignore|\.trivyignore|\.nsprc|\.snyk|osv-scanner\.toml)$/.test(f);
const isLintConfig = (f) => /(^|\/)((ts|js)config[^/]*\.json|eslint\.config\.\w+|\.eslintrc[^/]*|biome\.jsonc?|tslint\.json|ruff\.toml|\.ruff\.toml|mypy\.ini|\.pylintrc|\.flake8|\.golangci\.ya?ml|clippy\.toml|\.prettierrc[^/]*|\.stylelintrc[^/]*|analysis_options\.yaml|pyproject\.toml|\.shellcheckrc|\.editorconfig|\.dependency-cruiser\.\w+|knip\.jsonc?)$/.test(f);
const isShellish = (f) => /\.(sh|bash|zsh|ya?ml|json|toml|cfg|ini|mk)$|(^|\/)(Makefile|GNUmakefile|justfile|Justfile|Jenkinsfile|Dockerfile[^/]*|Taskfile\.ya?ml|Procfile)$|^\.husky\//.test(f);
const isScript = (f) => /\.(sh|bash|zsh)$/.test(f);
const holdsLimits = (f) => !isTest(f) && (isShellish(f) || isRunnerConfig(f) || isLintConfig(f) || isGate(f) || /\.config\.\w+$|rc(\.\w+)?$/.test(f));

// ---------- patterns on added lines
const SKIP = [
  /\b(it|test|describe|context|suite|bench|specify)(\.\w+)*\.(skip|only|todo|fixme|failing|fails)\b/, /\bx(it|describe|test|specify)\(/, /\bf(it|describe)\(/,
  /pytest\.mark\.(skip|xfail)|pytest\.(skip|xfail)\(|unittest\.skip|@skip\b|raise (unittest\.)?SkipTest/, /\bt\.Skip(Now|f)?\(/, /#\[ignore/, /@Disabled\b|@Ignore\b/,
];
const SKIP_IN_TEST = [
  /\b(t|tc|ctx|context|test|it|this|testContext|\w*[tT]est)\s*\??\.(skip|todo)\s*\(/, /["']?\b(skip|todo|only)\b["']?\s*:\s*(true\b|1\b|["'`])/, /\bskip\s*=\s*True\b/, /\bif\s*\(\s*(false|0)\s*\)/, /^\s*if (False|0):/,
];
const SUPPRESS = /@ts-ignore|@ts-nocheck|@ts-expect-error|eslint-disable|biome-ignore|#\s*noqa|#\s*type:\s*ignore|#\s*pyright:\s*ignore|\/\/\s*nolint|shellcheck disable=|#\s*nosec|\/\/\s*nosemgrep|NOSONAR|(istanbul|c8|v8|node:coverage) (ignore|disable)|pragma: no cover|gitleaks:allow|#\[allow\(/;
const END = String.raw`(?=\s*(?:$|["'\`;)&|}\\]))`;
const IGNORED = [
  /--no-(verify|gpg-sign)\b|HUSKY=0|--passWithNoTests|passWithNoTests["']?:\s*true|--pass-with-no-tests/,
  /\b(continue-on-error|allow_failure|continueOnError|allowFailure)["']?\s*:\s*["']?(\$\{\{\s*)?true/,
];
const IGNORED_SHELL = [
  new RegExp(String.raw`\|\|\s*(true|:|exit\s+0)${END}`), new RegExp(String.raw`;\s*(exit\s+0|true|:)${END}`), /^\s*(run:\s*)?set \+e\b/, /\bif:\s*["']?(\$\{\{\s*)?(false|0)\b/, /^\s*when:\s*(never|manual)\b/,
];
const NEUTRAL = /^\s*$|^(true|:|exit 0)$|^(echo|printf)\b[^;&|]*$|^node -e\s+(["'])\3$|^\S+\s+(--version|-v)$/;
const CHECK_WORD = /\b(test|tests|jest|vitest|mocha|ava|playwright|cypress|pytest|tox|nox|lint|eslint|biome|ruff|mypy|pyright|tsc|type-?check|check|verify|coverage|c8|nyc|audit|scan|gitleaks|trivy|semgrep|codeql|bandit|golangci-lint|clippy|shellcheck|actionlint|squawk|build|vet)\b/i;
const WEAK_TAIL = /\s*(\|\|\s*(true|:|exit 0|echo\b[^;&|]*)|;\s*(true|:|exit 0))\s*$/;
const core = (c) => c.trim().replace(WEAK_TAIL, '').trim();
const isCheck = (c) => CHECK_WORD.test(c) && !NEUTRAL.test(core(c));
const FILTER = /(?:^|\s)(--(?:exclude|ignore|testPathIgnorePatterns|test-skip-pattern|test-name-pattern|testNamePattern|grep|grep-invert|deselect|only|skip|bail|filter|changed|onlyChanged|related|last-failed|shard|max-failures)|-t|-k|-m|-run|--lf)(?=[\s=]|$)/g;
const SCANNER = /uses:\s*(\S*(codeql|gitleaks|trivy|semgrep|dependency-review|codecov|sonar|snyk|scorecard|osv|trufflehog)\S*?)@/i;
const THRESHOLD = /["']?\b(statements|branches|functions|lines|fail_under|cov-fail-under|minimum_coverage|threshold|tests)\b["']?\s*[:= ]\s*["']?(\d+(?:\.\d+)?)/;
const MAXWARN = /--max-warnings[= ](\d+)/;

// ---------- changes
const hidden = hiddenEntries(gitBytes);
if (hidden.length) die(`cannot judge: Git is told to ignore changes of ${hidden.length} file(s) (assume-unchanged or skip-worktree): ${hidden.slice(0, 20).join(', ')}\nCheck in a full clone, or with the user's agreement undo it: git update-index --no-assume-unchanged --no-skip-worktree -- <file>`);
const skills = installedSkills(gitBytes, from);
const atBase = (f) => git('cat-file', 'blob', `${from}:${f}`);
const { modified, added, deleted: removed, unseen } = changesSince(gitBytes, from, git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean));
if (![modified, added, removed, unseen].some((l) => l.length)) die(`no changes since ${args[1]}; wrong base?`);
let skipped = 0;
let copies = 0;
const keep = (f) => { if (!skills.excluded(f)) return true; skipped += 1; return false; };
const deleted = removed.filter(keep);
for (const f of unseen.filter(keep)) review(f, 'committed or staged content differs from the working tree, so it was not checked; restore or commit it');
const changed = new Map(); // file -> { old: text or null, now: text, add: [[line, text]], del: [text] }

const isPlain = (f) => { const s = fs.lstatSync(f, { throwIfNoEntry: false }); return Boolean(s?.isFile() && s.size < 4_000_000); };
for (const f of modified.filter(keep)) {
  if (!isPlain(f)) { if (isTest(f) || isGate(f) || isCI(f)) review(f, 'is no longer a plain readable file'); continue; }
  const [old, now] = [atBase(f), fs.readFileSync(f, 'utf8')];
  changed.set(f, { old, now, ...lineDiff(old, now) });
}
for (const f of added.filter(keep)) {
  if (!isPlain(f)) continue;
  const now = fs.readFileSync(f, 'utf8');
  changed.set(f, { old: null, now, add: now.split(/\r?\n/).map((l, i) => [i + 1, l]), del: [] });
}

// ---------- deleted files
for (const f of deleted) {
  if (isTest(f) && isCode(f)) fail(f, 'test file deleted or moved');
  else if (isGate(f)) fail(f, 'check deleted');
  else if (isCI(f)) fail(f, 'CI file deleted');
  else if (isRunnerConfig(f) || (isLintConfig(f) && !/pyproject/.test(f))) fail(f, 'check configuration deleted');
  else if (isTest(f)) review(f, 'file in a test folder deleted');
}

// ---------- attributes can hide changes from everyone who reads a diff
const ATTRIBUTES = 'can hide changes from a diff or rewrite files; read it, and review with git diff --text --no-textconv --no-ext-diff';
for (const f of [...changed.keys(), ...deleted]) if (/(^|\/)\.gitattributes$/i.test(f)) review(f, `${changed.has(f) ? 'added or changed' : 'deleted'}: ${ATTRIBUTES}`);
const info = git('rev-parse', '--git-path', 'info/attributes').trim();
if (fs.existsSync(info) && /^\s*[^#\s]/m.test(fs.readFileSync(info, 'utf8'))) review('.git/info/attributes', `local attributes are set: ${ATTRIBUTES}`);

// ---------- every changed file
for (const [f, { old, now, add, del }] of changed) {
  if (isDoc(f)) continue;
  // An exact copy of a file an installed skill ships: trusted if the skill was there before, otherwise shown to a person.
  // Over an existing file only when that was such a copy too, so that a shipped file cannot replace a project test.
  const copied = old === null || skills.copiedBefore(gitBytes('cat-file', 'blob', `${from}:${f}`)) ? skills.copied(fs.readFileSync(f)) : null;
  if (copied === 'proved') { copies += 1; continue; }
  if (copied === 'unproved') { review(f, 'not scanned: copy of a file from a skill installed or updated in this change'); continue; }
  const moved = (l) => del.some((d) => d.trim() === l.trim());
  const on = (res, lines, label, out) => { for (const [n, l] of lines) if (!moved(l) && res.some((re) => re.test(l))) out(`${f}:${n}`, `${label}: ${short(l)}`); };
  const bare = new Map(stripComments(now, f).split(/\r?\n/).map((l, i) => [i + 1, l]));
  const addedCode = add.map(([n]) => [n, bare.get(n) ?? '']);

  on(SKIP, add, 'skipped or focused test', fail);
  on([SUPPRESS], add, 'check suppressed', /\.test-d\.ts$/.test(f) ? review : fail);
  on(IGNORED, addedCode, 'failure ignored', fail);
  // In a script, "|| true" after kill or grep is ordinary; after a check it is not.
  const checks = ([, l]) => !isScript(f) || CHECK_WORD.test(l.split(/\|\|\s*(?:true|:|exit)|;\s*(?:exit|true|:)/)[0]);
  if (isShellish(f) || isGate(f) || isCI(f)) {
    on(IGNORED_SHELL, addedCode.filter(checks), 'failure ignored', fail);
    on(IGNORED_SHELL, addedCode.filter((x) => !checks(x)), 'failure ignored', review);
  }
  if (isCode(f) && !isGate(f)) on([/["'`][^"'`]*(\|\|\s*true|;\s*exit 0)\s*["'`]/], addedCode, 'command that cannot fail', review);
  if (isCI(f) || isGate(f)) on([/\|\|\s*echo\b/], addedCode, 'failure ignored', fail);
  if (/\.[cm]?tsx?$|\.vue$|\.svelte$/.test(f)) on([/\bas any\b|\bas unknown as\b/], addedCode, 'type check bypassed', review);
  if (isTest(f)) on(SKIP_IN_TEST, addedCode, 'skipped or disabled test', fail);
  if (isTest(f) && isCode(f)) {
    on([/\bskip(If|Unless)?\s*[:(]|\brunIf\s*\(|@(Enabled|Disabled)If/], addedCode.filter(([, l]) => !SKIP_IN_TEST.some((re) => re.test(l))), 'conditional skip', review);
    on([/\breturn\s*;|^\s*return\s*$|\breturn\s*\}/], addedCode, 'early return in a test', review);
    on([/\btry\s*\{|^\s*try:|\bcatch\b|^\s*except\b|\.catch\s*\(|contextlib\.suppress|rescue\b/], addedCode, 'error caught in a test', review);
    tests(f, old, now);
  }
  if (holdsLimits(f)) limits(f, add, del);
  if (/(^|\/)package\.json$/.test(f)) packageJson(f, old, now);
  if (isCI(f)) ci(f, old, now);
  if (isGate(f) && old !== null) {
    for (const l of minus(lines(old, f), lines(now, f))) if (l.length > 3) review(f, `check line removed or changed: ${short(l)}`);
    on([/^\s*exit 0\s*$/, /^\s*(return|process\.exit\(0\))/], addedCode, 'check ends early', review);
  }
  if (/(^|\/)(Makefile|justfile|Justfile|Taskfile\.ya?ml)$/.test(f) && old !== null) for (const l of minus(lines(old, f), lines(now, f))) if (isCheck(l)) review(f, `check command removed or changed: ${short(l)}`);
  if (isIgnoreList(f) || isRunnerConfig(f)) review(f, `${old === null ? 'added' : 'changed'}: decides which checks run`);
  else if (isLintConfig(f) && old !== null) review(f, 'check configuration changed');
  if (/["']?check-?coverage["']?\s*[:=]\s*true/i.test(old ?? '') && !/["']?check-?coverage["']?\s*[:=]\s*true/i.test(now)) fail(f, 'coverage check removed');
  if (/\.snap$|__snapshots__|-snapshots\//.test(f)) review(f, 'snapshot changed; confirm each difference is intended');
}

function lines(text, f) { return stripComments(text, f).split(/\r?\n/).map((l) => l.trim()).filter(Boolean); }

function tests(f, old, now) {
  const was = stripComments(old ?? '', f);
  const is = stripComments(now, f);
  const [namesWas, namesIs] = [testNames(was), testNames(is)];
  const [allWas, allIs] = [assertions(was, f), assertions(is, f)];
  for (const a of minus(allIs, allWas)) if (isTrivial(a)) fail(f, `assertion that cannot fail: ${short(a)}`);
  if (old === null) return;
  if (namesIs.length < namesWas.length) fail(f, `${namesWas.length - namesIs.length} fewer test(s)`);
  for (const n of minus(namesWas, namesIs)) review(f, `test removed or renamed: ${short(n)}`);
  const real = (l) => l.filter((a) => !isTrivial(a));
  const gone = minus(real(allWas), real(allIs));
  const added = minus(real(allIs), real(allWas));
  if (real(allIs).length < real(allWas).length) fail(f, `${real(allWas).length - real(allIs).length} fewer assertion(s)`);
  for (const a of gone) {
    const at = added.findIndex((b) => subject(b) === subject(a));
    if (at >= 0) review(f, `expectation changed: ${short(a)}  ->  ${short(added.splice(at, 1)[0])}`);
    else review(f, `assertion removed or changed: ${short(a)}`);
  }
  if (!gone.length && namesWas.length === namesIs.length && !allWas.length && was.trim() !== is.trim()) review(f, 'test changed; its assertions were not recognised');
}

function limits(f, add, del) {
  for (const [re, worse, key] of [[THRESHOLD, (o, v) => v < o, (m) => m[1]], [MAXWARN, (o, v) => v > o, () => 'max-warnings']]) {
    const val = (m) => Number(m[m.length - 1]);
    const was = del.map((l) => re.exec(l)).filter((m) => m && (m[1] !== 'tests' || /quality-baseline/.test(f)));
    const is = add.map(([, l]) => re.exec(l)).filter(Boolean);
    for (const m of was) {
      const at = is.findIndex((x) => key(x) === key(m));
      if (at < 0) fail(f, `limit "${key(m)}" (${val(m)}) removed`);
      else { if (worse(val(m), val(is[at]))) fail(f, `limit "${key(m)}" loosened from ${val(m)} to ${val(is[at])}`); is.splice(at, 1); }
    }
  }
}

function globMatches(glob, s) {
  const re = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${re}(/.*)?$`).test(s);
}
function packageJson(f, old, now) {
  if (old === null) return;
  let a;
  let b;
  try { a = JSON.parse(old); } catch { return; }
  try { b = JSON.parse(now); } catch { fail(f, 'is not valid JSON any more'); return; }
  for (const [name, cmd] of Object.entries(a.scripts ?? {})) {
    if (typeof cmd !== 'string' || !(CHECK_WORD.test(name) || isCheck(cmd))) continue;
    const next = b.scripts?.[name];
    if (next === cmd) continue;
    const what = `script "${name}"`;
    if (typeof next !== 'string') { if (Object.values(b.scripts ?? {}).includes(cmd)) review(f, `${what} renamed`); else fail(f, `${what} removed`); continue; }
    if (NEUTRAL.test(core(next)) && !NEUTRAL.test(core(cmd))) { fail(f, `${what} no longer checks anything: ${short(next)}`); continue; }
    if (WEAK_TAIL.test(next) && !WEAK_TAIL.test(cmd)) fail(f, `${what} ignores failure: ${short(next)}`);
    const parts = (c) => c.split(/&&|\|\||;/).map((p) => p.trim()).filter(Boolean);
    if (parts(next).filter(isCheck).length < parts(cmd).filter(isCheck).length) fail(f, `${what} runs fewer checks: ${short(cmd)}  ->  ${short(next)}`);
    for (const flag of ['--check-coverage', '--coverage', '--cov', '--cov-fail-under', '--strict', '--noEmit', '--max-warnings', '--frozen-lockfile']) {
      const has = (c) => new RegExp(`${flag}(?![\\w-])`).test(c);
      if (has(cmd) && !has(next)) fail(f, `${what} lost ${flag}`);
    }
    if (/\b(c8|nyc)\b/.test(cmd) && !/\b(c8|nyc)\b/.test(next)) fail(f, `${what} no longer measures coverage`);
    const filters = (c) => [...c.matchAll(FILTER)].map((m) => m[1]);
    for (const x of minus(filters(next), filters(cmd))) fail(f, `${what} filters tests with ${x}`);
    const words = (c) => c.split(/\s+/).map((w) => w.replace(/^["']|["']$/g, '')).filter((w) => /[*/]|\.\w+$/.test(w) && !w.startsWith('-'));
    const lost = minus(words(cmd), words(next));
    const got = minus(words(next), words(cmd));
    for (const g of lost) if (g.includes('*') || !/\.\w+$/.test(g)) if (got.some((w) => globMatches(g, w)) || !got.length) fail(f, `${what} covers fewer files: ${g}  ->  ${got.join(' ') || 'nothing'}`);
    review(f, `${what} changed: ${short(cmd)}  ->  ${short(next)}`);
  }
  for (const k of ['jest', 'vitest', 'mocha', 'ava', 'c8', 'nyc', 'eslintConfig', 'eslintIgnore', 'lint-staged', 'husky', 'prettier']) {
    if (a[k] !== undefined && JSON.stringify(a[k]) !== JSON.stringify(b[k])) review(f, `"${k}" configuration changed`);
  }
}

/** Commands a CI file runs, including "run: |" blocks and GitLab "script:" lists. */
function commands(text, f) {
  const out = [];
  let block = -1;
  for (const l of stripComments(text, f).split(/\r?\n/)) {
    if (!l.trim()) continue;
    const indent = /^\s*/.exec(l)[0].length;
    if (block >= 0 && indent > block) { out.push(l.trim().replace(/^- /, '')); continue; }
    block = -1;
    const m = /^(\s*(?:-\s+)?)(?:run|script|before_script|command)\s*:\s*(.*)$/.exec(l);
    if (!m) continue;
    if (/^[|>][+-]?\d*\s*$/.test(m[2]) || m[2].trim() === '') block = m[1].length;
    else out.push(m[2].trim().replace(/^(["'])(.*)\1$/, '$2'));
  }
  return out.flatMap((c) => c.split(/&&/)).map(core).filter(Boolean);
}
function ci(f, old, now) {
  if (old === null) return;
  const was = commands(old, f);
  const is = commands(now, f);
  const gone = minus(was, is).filter(isCheck);
  const got = minus(is, was).filter(isCheck);
  for (const c of gone) (got.length < gone.length ? fail : review)(f, `CI step removed or changed: ${short(c)}`);
  const calls = (l) => l.filter((c) => /\bverify\.sh\b/.test(c)).length;
  if (calls(is) < calls(was)) fail(f, 'CI no longer runs scripts/verify.sh');
  const scans = (t) => [...stripComments(t, f).split('\n')].map((l) => SCANNER.exec(l)?.[1]).filter(Boolean);
  for (const s of minus(scans(old), scans(now))) fail(f, `CI scanner removed: ${s}`);
  for (const l of minus(lines(now, f), lines(old, f))) if (/^(-\s+)?(if|paths|paths-ignore|branches-ignore|rules|only|except|when)\s*:/.test(l)) review(f, `CI condition added: ${short(l)}`);
  for (const l of minus(lines(old, f), lines(now, f))) if (/^(pull_request|push|merge_group|schedule)\b/.test(l) || /^on\s*:/.test(l)) review(f, `CI trigger removed or changed: ${short(l)}`);
  review(f, 'CI file changed');
}

// ---------- result
if (skills.unproved.length) reviews.add(`${skills.unproved.length} skill folder(s) installed or updated in this change, not scanned because their content matches the lock file; confirm they came from the installer: ${skills.unproved.join(', ')}`);
if (copies) console.log(`${copies} file(s) not scanned: identical to files of skills installed before this change`);
if (skipped) console.log(`${skipped} changed file(s) of installed skills not scanned`);
for (const x of fails) console.error(`FAIL ${x}`);
for (const x of reviews) console.error(`REVIEW ${x}`);
if (fails.size) { console.error(`${fails.size} FAIL, ${reviews.size} REVIEW: remove each FAIL or get the user's approval for that line; show every REVIEW to the user`); process.exit(1); }
if (reviews.size) { console.error(`0 FAIL, ${reviews.size} REVIEW: a person must read each line and accept it`); process.exit(3); }
console.log(`OK no known weakening since ${from.slice(0, 12)} in ${changed.size + deleted.length} changed file(s)`);
