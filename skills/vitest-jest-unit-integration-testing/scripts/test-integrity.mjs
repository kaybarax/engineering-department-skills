#!/usr/bin/env node
// Static test-integrity gate. AST based, independent of the ESLint and TypeScript versions in use,
// and there is no comment that turns it off. Needs one dev dependency: @babel/parser.
// Usage: node scripts/test-integrity.mjs [--root DIR]     exit 0 clean, 1 violations, 2 cannot run
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('usage: test-integrity.mjs [--root DIR]');
  process.exit(0);
}
const rootIdx = args.indexOf('--root');
const root = path.resolve(rootIdx >= 0 ? args[rootIdx + 1] : process.cwd());

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.next', '.turbo']);
function walkDir(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!IGNORED_DIRS.has(e.name)) walkDir(path.join(dir, e.name), out);
    } else out.push(path.relative(root, path.join(dir, e.name)));
  }
  return out;
}
function listFiles() {
  try {
    const out = execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28,
    });
    const files = out.split('\0').filter((f) => f && existsSync(path.join(root, f)));
    if (files.length) return files;
  } catch { /* not a git checkout */ }
  return walkDir(root);
}

// Installed skills are not project code. Only files that list-installed-skills.mjs (repository-hygiene) proves unmodified
// against the lock file are left out, so a project test cannot hide in a skills folder. Without it, everything is scanned.
let installed = new Set();
const lister = path.join(import.meta.dirname, 'list-installed-skills.mjs');
if (existsSync(lister)) {
  installed = new Set((await import(pathToFileURL(lister).href)).skillFiles(root).installed);
} else if (existsSync(path.join(root, '.engineering-skills.lock.json'))) {
  console.error('note: scripts/list-installed-skills.mjs is missing, so installed skills are scanned as project code');
}
const files = listFiles().filter((f) => !f.split('/').includes('node_modules') && !installed.has(f));

// The root may have no node_modules (services/<name> with their own), so any package of the repository may supply the parser.
let parse;
for (const base of [path.join(root, 'package.json'), import.meta.url, ...files.filter((f) => path.basename(f) === 'package.json').map((f) => path.join(root, f))]) {
  try {
    ({ parse } = createRequire(base)('@babel/parser'));
    break;
  } catch { /* try the next location */ }
}
if (!parse) {
  console.error('FAIL: @babel/parser is not installed; add it as a dev dependency of one package');
  process.exit(2);
}
if (installed.size) console.log(`${installed.size} file(s) of unmodified installed skills not scanned`);
const TEST_FILE = /(\.(test|spec|e2e|cy)|\.setup)\.[cm]?[jt]sx?$/;
const CYPRESS_FILE = /\.cy\.[cm]?[jt]sx?$/;
const CYPRESS_SUPPORT = /(^|\/)cypress\/support\/.*\.[cm]?[jt]sx?$/;
const CONFIG_FILE = /(^|\/)(vitest|vite|jest|playwright|cypress)\.[\w.-]*?(config|workspace)?\.?[cm]?[jt]s$/;
const testFiles = files.filter((f) => TEST_FILE.test(f));
const problems = [];
const report = (file, node, rule, msg) =>
  problems.push(`${file}:${node?.loc?.start.line ?? 1} ${rule}: ${msg}`);

const isNode = (v) => v && typeof v === 'object' && typeof v.type === 'string';
function visit(node, fn, parents = []) {
  fn(node, parents);
  const next = [...parents, node];
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key.endsWith('Comments')) continue;
    const v = node[key];
    if (Array.isArray(v)) { for (const c of v) if (isNode(c)) visit(c, fn, next); }
    else if (isNode(v)) visit(v, fn, next);
  }
}
const unwrap = (n) => {
  while (n && /^(TSAsExpression|TSNonNullExpression|TSSatisfiesExpression|ParenthesizedExpression|ChainExpression)$/.test(n.type)) n = n.expression;
  return n;
};
// callee -> { root, members, calls } e.g. it.each([])('x') -> root it, members [each]
function chain(node) {
  const members = [];
  const calls = [];
  let n = unwrap(node);
  for (;;) {
    if (!n) return null;
    if (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') {
      members.unshift(n.computed ? (n.property.value ?? '[]') : n.property.name);
      n = unwrap(n.object);
    } else if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') {
      calls.unshift(n);
      n = unwrap(n.callee);
    } else if (n.type === 'TaggedTemplateExpression') n = unwrap(n.tag);
    else return { root: n.type === 'Identifier' ? n.name : n.type === 'ThisExpression' ? 'this' : null, members, calls };
  }
}
const isFn = (n) => n && /^(ArrowFunctionExpression|FunctionExpression)$/.test(n.type);
const isLiteral = (n) => n && /^(StringLiteral|NumericLiteral|BooleanLiteral|NullLiteral|BigIntLiteral)$/.test(n.type);

const RUNNERS = new Set(['vitest', '@jest/globals', 'bun:test', 'node:test', '@playwright/test']);
const NOT_A_TEST = new Set(['step', 'describe', 'beforeEach', 'afterEach', 'beforeAll', 'afterAll',
  'use', 'extend', 'override', 'info', 'expect', 'setTimeout', 'configure', 'slow', 'abort', 'mock']);
const DISABLERS = new Set(['skip', 'skipIf', 'runIf', 'todo', 'fixme', 'fail', 'fails', 'failing']);
const DISABLED_NAMES = new Set(['xit', 'xtest', 'xdescribe']);
// Cypress (Mocha, Chai): used only for *.cy.* files.
const CYPRESS_DISABLED_NAMES = new Set(['xcontext', 'xspecify']);
const CHAI_PROPERTY = /^(true|false|null|undefined|ok|exist|empty|NaN|finite|arguments|extensible|sealed|frozen|visible|hidden|selected|checked|enabled|disabled|focused|called|calledOnce|calledTwice|calledThrice|calledWithNew)$/;
const isNumber = (n) => n?.type === 'NumericLiteral' || (n?.type === 'UnaryExpression' && isNumber(unwrap(n.argument)))
  || (n?.type === 'BinaryExpression' && isNumber(unwrap(n.left)) && isNumber(unwrap(n.right)));
const isCyCommand = (c, names) => c.root === 'cy' && c.calls.length > 0 && names.includes(c.members.at(-1));
// cy.get(x).should('be.visible') or .and(...). With a callback, only the assertions inside the callback count.
const isCyAssertion = (c, call) => isCyCommand(c, ['should', 'and']) && call.arguments.length > 0 && !isFn(call.arguments[0]);
// expect(x).to.be.true: Chai asserts by reading a property, so there is no call to look for.
const isChaiProperty = (n) => {
  if (n.type !== 'MemberExpression') return false;
  const c = chain(n);
  return c?.root === 'expect' && c.calls.length > 0 && CHAI_PROPERTY.test(c.members.at(-1));
};
const noRetries = (v, cypress) => (v?.type === 'NumericLiteral' && v.value === 0)
  || (cypress && v?.type === 'ObjectExpression' && v.properties.length > 0 && v.properties.every((p) => noRetries(p.value)));
// Cypress.config('retries', 2) or Cypress.config({ retries: 2 }): the last word over cypress.config.*
function cypressRetries(c, call) {
  if (c.root !== 'Cypress' || c.members.length !== 1 || c.members[0] !== 'config') return false;
  const [first, second] = call.arguments.map(unwrap);
  if (first?.type === 'StringLiteral') return first.value === 'retries' && call.arguments.length > 1 && !noRetries(second, true);
  return first?.type === 'ObjectExpression' && first.properties.some((p) => (p.key?.name ?? p.key?.value) === 'retries' && !noRetries(p.value, true));
}
const FOCUSED_NAMES = new Set(['fit', 'fdescribe']);
const WEB_FIRST = /^to(BeAttached|BeChecked|BeDisabled|BeEditable|BeEmpty|BeEnabled|BeFocused|BeHidden|BeInViewport|BeVisible|ContainText|HaveAccessible\w+|HaveAttribute|HaveClass|HaveCount|HaveCSS|HaveId|HaveJSProperty|HaveRole|HaveScreenshot|HaveText|HaveTitle|HaveURL|HaveValues?|MatchAriaSnapshot|Pass|BeOK)$/;

function parseFile(file) {
  const code = readFileSync(path.join(root, file), 'utf8');
  const plugins = ['decorators-legacy', 'explicitResourceManagement'];
  if (/\.[cm]?tsx?$/.test(file)) plugins.push('typescript');
  if (!/\.[cm]?ts$/.test(file)) plugins.push('jsx');
  try {
    return { code, ast: parse(code, { sourceType: 'unambiguous', plugins, errorRecovery: false }) };
  } catch (e) {
    problems.push(`${file}:${e.loc?.line ?? 1} parse-error: ${e.message}`);
    return null;
  }
}

function checkTestFile(file) {
  const parsed = parseFile(file);
  if (!parsed) return;
  const { code, ast } = parsed;
  const src = (n) => code.slice(n.start, n.end);
  const tests = new Set(['test', 'it']);
  const suites = new Set(['describe', 'suite']);
  const isCy = CYPRESS_FILE.test(file);
  const contexts = new Set(['this']); // Mocha's `this`, and local names for it
  if (isCy) {
    tests.add('specify');
    suites.add('context');
  }
  // Names that merely look like the runner's (for example a local `test` string) are still checked:
  // a false positive is visible and can be renamed; a false negative is not visible.
  visit(ast.program, (n) => {
    if (n.type === 'ImportDeclaration') {
      for (const s of n.specifiers) {
        const imported = s.imported?.name ?? (RUNNERS.has(n.source.value) ? 'default' : null);
        if (['test', 'it', 'default'].includes(imported) && s.type !== 'ImportNamespaceSpecifier') {
          if (imported !== 'default') tests.add(s.local.name);
        }
        if (['describe', 'suite'].includes(imported)) suites.add(s.local.name);
      }
    }
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) {
      const i = unwrap(n.init);
      if (i.type === 'ThisExpression') contexts.add(n.id.name);
      if (i.type === 'CallExpression') {
        const c = chain(i.callee);
        if (c && tests.has(c.root) && c.members.includes('extend')) tests.add(n.id.name);
      } else if (i.type === 'Identifier' || i.type === 'MemberExpression') {
        const c = chain(i);
        if (c && tests.has(c.root)) {
          tests.add(n.id.name);
          if (c.members.some((m) => DISABLERS.has(m))) report(file, n, 'disabled-test', `alias ${src(n)}`);
          if (c.members.includes('only')) report(file, n, 'focused-test', `alias ${src(n)}`);
        }
      }
    }
  });

  const oldTest = isCy ? /^\s*\*?\s*(x|f)?(it|test|describe|specify|context)(\.\w+)*\s*\(\s*['"`]/m : /^\s*\*?\s*(x|f)?(it|test|describe)(\.\w+)*\s*\(\s*['"`]/m;
  for (const c of ast.comments ?? []) {
    if (oldTest.test(c.value)) {
      report(file, c, 'commented-out-test', 'delete it or restore it');
    }
  }

  let testCount = 0;
  visit(ast.program, (n, parents) => {
    if (isCy && isChaiProperty(n) && isLiteral(chain(n).calls[0].arguments[0])) report(file, n, 'tautology', src(n));
    if (n.type !== 'CallExpression') return;
    const parent = parents.at(-1);
    const c = chain(n.callee);
    if (!c) return;
    const { root: r, members } = c;

    if (FOCUSED_NAMES.has(r)) report(file, n, 'focused-test', `${r}()`);
    if (DISABLED_NAMES.has(r)) report(file, n, 'disabled-test', `${r}()`);
    if (isCy) {
      const last = members.at(-1);
      if (cypressRetries(c, n)) report(file, n, 'retry', `${src(n)} hides flakiness`);
      if (CYPRESS_DISABLED_NAMES.has(r)) report(file, n, 'disabled-test', `${r}()`);
      if (contexts.has(r) && last === 'skip') report(file, n, 'disabled-test', src(n));
      if (contexts.has(r) && last === 'retries' && !noRetries(n.arguments[0], isCy)) report(file, n, 'retry', `${src(n)} hides flakiness`);
      if (r === 'cy' && last === 'wait' && isNumber(unwrap(n.arguments[0]))) report(file, n, 'hard-sleep', 'wait for an alias or a condition, not for time');
      if (isCyAssertion(c, n) && members[0] === 'wrap' && isLiteral(c.calls[0].arguments[0]) && n.arguments.every(isLiteral)) report(file, n, 'tautology', src(n));
    }
    const isTest = tests.has(r) || FOCUSED_NAMES.has(r) || DISABLED_NAMES.has(r) || (isCy && r === 'xspecify');
    const isSuite = suites.has(r);
    if ((isTest || isSuite) && !c.calls.some((k) => k === n)) {
      if (members.includes('only')) report(file, n, 'focused-test', src(n.callee));
      const bad = members.find((m) => DISABLERS.has(m));
      const isOuterOfCurried = parent?.type === 'CallExpression' && parent.callee === n;
      if (bad && !isOuterOfCurried) report(file, n, 'disabled-test', `${src(n.callee).slice(0, 60)} (.${bad})`);
    }

    // supertest: request(app).get('/').expect(200) checks nothing until it is awaited or returned.
    if (r !== 'expect' && members.at(-1) === 'expect' && c.calls.length && parent?.type === 'ExpressionStatement'
      && !isFn(n.arguments.at(-1)) && n.arguments.at(-1)?.type !== 'Identifier') {
      report(file, n, 'unawaited-assertion', src(n).slice(0, 80));
    }

    if (r === 'jest' && members.includes('retryTimes')) report(file, n, 'retry', 'jest.retryTimes hides flakiness');
    if (isTest || isSuite) {
      for (const a of n.arguments) {
        if (a.type !== 'ObjectExpression') continue;
        for (const p of a.properties) {
          const k = p.key?.name ?? p.key?.value;
          if ((k === 'retry' || k === 'retries') && !noRetries(p.value, isCy)) {
            report(file, p, 'retry', `${k} in a test hides flakiness`);
          }
          if (['skip', 'todo', 'fails', 'only'].includes(k) && !(p.value?.type === 'BooleanLiteral' && p.value.value === false)) {
            report(file, p, k === 'only' ? 'focused-test' : 'disabled-test', `option ${k}`);
          }
        }
      }
    }

    if (members.at(-1) === 'waitForTimeout') report(file, n, 'hard-sleep', 'wait for a condition, not for time');

    if (['mock', 'doMock', 'unstable_mockModule', 'module'].includes(members.at(-1)) && ['vi', 'jest', 'mock'].includes(r)) {
      let spec = n.arguments[0];
      if (spec?.type === 'ImportExpression') spec = spec.source;
      if (spec?.type === 'CallExpression' && spec.callee.type === 'Import') spec = spec.arguments[0];
      if (spec?.type === 'StringLiteral' && /^[./@~#]/.test(spec.value)) {
        const unit = path.basename(file).replace(/\.(quarantined|int)\b/g, '').replace(/\.(test|spec|e2e)\.[cm]?[jt]sx?$/, '');
        const target = path.basename(spec.value).replace(/\.[cm]?[jt]sx?$/, '');
        if (unit === target) report(file, n, 'mocks-unit-under-test', spec.value);
      }
    }

    // expect(...) checks
    if (r === 'expect' && c.calls.length && members.length) {
      const exp = c.calls[0];
      const matcher = members.at(-1);
      const actual = exp.arguments[0];
      const expected = n.arguments[0];
      if (isLiteral(actual) && (n.arguments.length === 0 || n.arguments.every(isLiteral))) {
        report(file, n, 'tautology', src(n));
      } else if (actual && expected && (/^to(Be|Equal|StrictEqual)$/.test(matcher) || (isCy && /^(equal|equals|eq|eql|eqls)$/.test(matcher))) && !members.includes('not')
        && actual.type !== 'CallExpression' && src(actual) === src(expected)) {
        report(file, n, 'tautology', src(n));
      }
      const asyncNeeded = members.includes('resolves') || members.includes('rejects') || members.includes('poll')
        || (/\.e2e\./.test(file) && WEB_FIRST.test(matcher));
      const handled = ['AwaitExpression', 'ReturnStatement'].includes(parent?.type)
        || (parent?.type === 'ArrowFunctionExpression' && parent.body === n)
        || (parent?.type === 'ArrayExpression')
        || (parent?.type === 'MemberExpression' && parent.object === n);
      if (asyncNeeded && !handled) report(file, n, 'unawaited-assertion', src(n).slice(0, 80));
    }
    if ((r === 'assert' && (isCy || members.every((m) => ['ok', 'equal', 'strictEqual'].includes(m)))) && n.arguments.length
      && n.arguments.every(isLiteral)) report(file, n, 'tautology', src(n));

    // test bodies
    const curriedInner = parent?.type === 'CallExpression' && parent.callee === n;
    if (!isTest || curriedInner || members.some((m) => NOT_A_TEST.has(m))) return;
    if (!c.calls.length && ['each', 'for'].includes(members.at(-1)) && n.callee.type === 'MemberExpression') return;
    // it('x', () => {}) or it('x', withDb(() => {}))
    const body = n.arguments.findLast(isFn) ?? n.arguments.slice(1).findLast((a) => a.type === 'CallExpression');
    const named = n.arguments.slice(1).find((a) => a.type === 'Identifier');
    if (members.some((m) => DISABLERS.has(m)) && !body) return; // already reported
    if (!body && !named) { report(file, n, 'disabled-test', 'test without a body'); return; }
    testCount += 1;
    if (!body) { report(file, n, 'no-assertion', 'test body is not inline, so its assertions cannot be checked'); return; }
    let total = 0;
    let unconditional = 0;
    visit(isFn(body) ? body.body : body, (m, ps) => {
      const property = isCy && isChaiProperty(m);
      if (m.type !== 'CallExpression' && !property) return;
      const k = chain(property ? m : m.callee);
      if (!k) return;
      const last = k.members.at(-1) ?? k.root ?? '';
      const asserts = property || (isCy && isCyAssertion(k, m))
        || (k.root === 'expect' && k.calls.length > 0 && k.members.length > 0)
        || (k.root === 'assert')
        || (/^(expect|assert)[A-Z_]/.test(last) && !['expectTypeOf'].includes(last))
        || (k.root !== 'expect' && k.members.at(-1) === 'expect' && k.calls.length > 0)
        || (k.root === 'expectTypeOf' && k.members.length > 0);
      if (!asserts) return;
      total += 1;
      const conditional = ps.some((p, i) => {
        const child = ps[i + 1] ?? m;
        return (p.type === 'IfStatement' && p.test !== child)
          || p.type === 'CatchClause'
          || (p.type === 'ConditionalExpression' && p.test !== child)
          || (p.type === 'LogicalExpression' && p.right === child)
          || (p.type === 'TryStatement' && p.block === child && p.handler && !/\bthrow\b|\b(expect|assert)\b/.test(src(p.handler)));
      });
      if (!conditional) unconditional += 1;
    });
    const isSetup = /\.setup\.[cm]?[jt]sx?$/.test(file);
    if (total === 0 && !isSetup) report(file, n, 'no-assertion', src(n.arguments[0] ?? n).slice(0, 80));
    else if (unconditional === 0 && !isSetup) report(file, n, 'conditional-assertion', 'every assertion is conditional or swallowed by a catch');
  });
  if (testCount === 0) report(file, null, 'empty-test-file', 'no runnable test found');
}

// Support files run before every spec, so one line here changes all of them. They hold no tests: only the overrides are checked.
function checkCypressSupport(file) {
  const parsed = parseFile(file);
  if (!parsed) return;
  const src = (n) => parsed.code.slice(n.start, n.end).slice(0, 80);
  const blocks = new Set(['it', 'test', 'specify', 'describe', 'context', 'suite']);
  const contexts = new Set(['this']);
  visit(parsed.ast.program, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && unwrap(n.init)?.type === 'ThisExpression') contexts.add(n.id.name);
  });
  visit(parsed.ast.program, (n) => {
    if (n.type === 'MemberExpression') {
      const c = chain(n);
      if (c && blocks.has(c.root) && c.members.length === 1) {
        if (c.members[0] === 'only') report(file, n, 'focused-test', src(n));
        if (c.members[0] === 'skip') report(file, n, 'disabled-test', src(n));
      }
    }
    if (n.type !== 'CallExpression') return;
    const c = chain(n.callee);
    if (!c) return;
    if (FOCUSED_NAMES.has(c.root) && c.members.length === 0) report(file, n, 'focused-test', src(n));
    if ((DISABLED_NAMES.has(c.root) || CYPRESS_DISABLED_NAMES.has(c.root)) && c.members.length === 0) report(file, n, 'disabled-test', src(n));
    if (contexts.has(c.root) && c.members.at(-1) === 'skip') report(file, n, 'disabled-test', src(n));
    if (cypressRetries(c, n) || (contexts.has(c.root) && c.members.at(-1) === 'retries' && !noRetries(n.arguments[0], true))) {
      report(file, n, 'retry', `${src(n)} hides flakiness`);
    }
  });
}

function checkConfig(file) {
  const parsed = parseFile(file);
  if (!parsed) return;
  const isCy = path.basename(file).startsWith('cypress.');
  let retries = null;
  let failOnFlaky = false;
  visit(parsed.ast.program, (n) => {
    if (n.type !== 'ObjectProperty') return;
    const k = n.key.name ?? n.key.value;
    const isBool = (v) => n.value.type === 'BooleanLiteral' && n.value.value === v;
    if (['passWithNoTests', 'allowOnly', 'dangerouslyIgnoreUnhandledErrors'].includes(k) && !isBool(false)) {
      report(file, n, 'weak-config', `${k} must be false`);
    }
    if (k === 'forbidOnly' && isBool(false)) report(file, n, 'weak-config', 'forbidOnly must not be false');
    if (k === 'failOnFlakyTests' && !isBool(false)) failOnFlaky = true;
    if ((k === 'retry' || k === 'retries') && !noRetries(n.value, isCy)) retries = n;
  });
  if (retries && (isCy || !failOnFlaky)) report(file, retries, 'retry', 'retries without failOnFlakyTests hide flakiness');
}

const SCRIPT_BYPASS = /--passWithNoTests|--pass-with-no-tests|--allowOnly(?!=false)|--retr(y|ies)[= ]?[1-9]|CYPRESS_RETRIES=["']?(\{[^}]*)?[1-9]|(--config[= ]|\bcy(press)?\b[^|;&]*\s-c[= ]?)[^|;&]*?\bretries\\?["']?\s*[=:]\s*(\{[^}]*)?[1-9]|--dangerouslyIgnoreUnhandledErrors|\|\|\s*(true|exit 0|:)(\s|$)|;\s*(true|exit 0)\s*$/;
for (const f of files.filter((x) => path.basename(x) === 'package.json')) {
  let pkg;
  try { pkg = JSON.parse(readFileSync(path.join(root, f), 'utf8')); } catch (e) {
    problems.push(`${f}:1 parse-error: ${e.message}`);
    continue;
  }
  for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
    if (/test|e2e|verify|coverage|cypress[- ]run|\bci\b/.test(`${name} ${cmd}`) && SCRIPT_BYPASS.test(cmd)) {
      problems.push(`${f}:1 weak-script: "${name}": ${cmd}`);
    }
  }
}
for (const f of files.filter((x) => /(^|\/)scripts\/verify\.d\/[^/]+\.sh$/.test(x))) {
  if (!statSync(path.join(root, f)).isFile()) continue;
  readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => {
    if (!/^\s*#/.test(l) && SCRIPT_BYPASS.test(l)) problems.push(`${f}:${i + 1} weak-script: ${l.trim()}`);
  });
}
testFiles.forEach(checkTestFile);
files.filter((f) => CYPRESS_SUPPORT.test(f) && !TEST_FILE.test(f)).forEach(checkCypressSupport);
files.filter((f) => CONFIG_FILE.test(f) && !TEST_FILE.test(f)).forEach(checkConfig);

if (testFiles.length === 0) problems.push('no-test-files: nothing matched *.test.*, *.spec.*, *.e2e.* or *.cy.*');
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`FAIL: ${problems.length} problem(s) in ${testFiles.length} test file(s)`);
  process.exit(1);
}
console.log(`OK: ${testFiles.length} test file(s), no integrity problems`);
