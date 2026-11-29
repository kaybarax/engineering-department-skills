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

const parsedFiles = new Map();
/** Throws when the file cannot be parsed. */
function parsedFile(file) {
  if (parsedFiles.has(file)) return parsedFiles.get(file);
  const code = readFileSync(path.join(root, file), 'utf8');
  const plugins = ['decorators-legacy', 'explicitResourceManagement'];
  if (/\.[cm]?tsx?$/.test(file)) plugins.push('typescript');
  if (!/\.[cm]?ts$/.test(file)) plugins.push('jsx');
  const parsed = { code, ast: parse(code, { sourceType: 'unambiguous', plugins, errorRecovery: false }) };
  parsedFiles.set(file, parsed);
  return parsed;
}
function parseFile(file) {
  try {
    return parsedFile(file);
  } catch (e) {
    problems.push(`${file}:${e.loc?.line ?? 1} parse-error: ${e.message}`);
    return null;
  }
}

// ---- which files Cypress loads: specs under any specPattern, the support file wherever it is, and what these import
const literals = (v) => { // every string the value can be, or null when that cannot be read from the file
  const n = unwrap(v);
  if (n?.type === 'StringLiteral') return [n.value];
  if (n?.type === 'TemplateLiteral' && n.expressions.length === 0) return [n.quasis[0].value.cooked];
  const parts = n?.type === 'ArrayExpression' ? n.elements : n?.type === 'ConditionalExpression' ? [n.consequent, n.alternate]
    : n?.type === 'LogicalExpression' ? [n.left, n.right] : null;
  const all = parts?.map(literals);
  return all && all.every(Boolean) ? all.flat() : null;
};
// *, **, ?, {a,b} and [ab]; null for anything else (extglob, negation).
function globToRegExp(glob) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (glob.startsWith('**/', i)) { out += '(?:[^/]+/)*'; i += 2; }
    else if (glob.startsWith('**', i)) { out += '.*'; i += 1; }
    else if (ch === '*') out += '[^/]*';
    else if (ch === '?') out += '[^/]';
    else if (ch === '{') { out += '(?:'; depth += 1; }
    else if (ch === '}' && depth > 0) { out += ')'; depth -= 1; }
    else if (ch === ',' && depth > 0) out += '|';
    else if (ch === '[' && /^\[[\w-]+\]/.test(glob.slice(i))) { const end = glob.indexOf(']', i); out += glob.slice(i, end + 1); i = end; }
    else if (/[[\](){}!+@^$|\\]/.test(ch)) return null;
    else out += ch.replace(/[.]/g, '\\.');
  }
  return depth === 0 ? new RegExp(`^${out}$`) : null;
}
const known = new Set(files);
const posix = (f) => f.split(path.sep).join('/');
function resolveImport(from, spec) {
  if (!/^\.{1,2}(\/|$)/.test(spec)) return null;
  const base = posix(path.join(path.dirname(from), spec));
  const stem = base.replace(/\.[cm]?jsx?$/, '');
  const ext = ['ts', 'tsx', 'js', 'jsx', 'mts', 'cts', 'mjs', 'cjs'];
  return [base, ...ext.map((e) => `${base}.${e}`), ...ext.map((e) => `${stem}.${e}`), ...ext.map((e) => `${base}/index.${e}`)].find((f) => known.has(f) && /\.[cm]?[jt]sx?$/.test(f)) ?? null;
}
function importsOf(file) {
  let ast;
  try { ({ ast } = parsedFile(file)); } catch { return []; } // reported where the file is checked
  const found = [];
  visit(ast.program, (n) => {
    const source = /^(Import|ExportNamed|ExportAll)Declaration$/.test(n.type) || n.type === 'ImportExpression' ? n.source
      : n.type === 'CallExpression' && (n.callee.type === 'Import' || n.callee.name === 'require') ? n.arguments[0] : null;
    const to = source?.type === 'StringLiteral' ? resolveImport(file, source.value) : null;
    if (to) found.push(to);
  });
  return found;
}
function closure(start) {
  const seen = new Set(start);
  for (const f of seen) for (const i of importsOf(f)) seen.add(i);
  return seen;
}
function cypressFiles() {
  const specs = new Set(files.filter((f) => CYPRESS_FILE.test(f)));
  const support = new Set(files.filter((f) => CYPRESS_SUPPORT.test(f) && !TEST_FILE.test(f)));
  const configs = files.filter((f) => CONFIG_FILE.test(f) && path.basename(f).startsWith('cypress.'));
  for (const config of configs) {
    let ast;
    try { ({ ast } = parsedFile(config)); } catch { continue; }
    const dir = posix(path.dirname(config));
    const patterns = { specPattern: [], excludeSpecPattern: [] };
    visit(ast.program, (n) => {
      const [key, value] = settingOf(n);
      if (key === 'supportFile' && !(value.type === 'BooleanLiteral' && !value.value)) {
        const names = literals(value);
        const found = names?.flatMap((name) => { const re = globToRegExp(posix(path.join(dir, name))); return files.filter((f) => re?.test(f)); });
        if (found?.length) found.forEach((f) => support.add(f));
        else report(config, n, 'weak-config', 'supportFile must be written out and lead to a file of this repository, so that it can be checked');
      }
      if (key === 'specPattern' || key === 'excludeSpecPattern') {
        const globs = literals(value)?.map((g) => globToRegExp(posix(path.join(dir, g))));
        if (globs?.every(Boolean)) patterns[key].push(...globs);
        else if (key === 'specPattern') report(config, n, 'weak-config', 'specPattern must be written out with *, **, ?, {a,b} or [ab], so that the specs can be checked');
      }
    });
    for (const f of files) {
      if (!/\.[cm]?[jt]sx?$/.test(f) || !patterns.specPattern.some((re) => re.test(f))) continue;
      if (TEST_FILE.test(f) || !patterns.excludeSpecPattern.some((re) => re.test(f))) specs.add(f);
    }
  }
  for (const f of specs) support.delete(f);
  const configParts = [...closure(configs)].filter((f) => !configs.includes(f) && !specs.has(f) && (/(^|\/)cypress\//.test(f) || /config|plugin/i.test(path.basename(f))));
  const loaded = [...closure([...specs, ...support, ...configParts])].filter((f) => !specs.has(f) && !TEST_FILE.test(f));
  return { specs, support: loaded, configParts };
}
// `key: value` in an object, or `anything.key = value`
function settingOf(n) {
  if (n.type === 'ObjectProperty') return [n.key.name ?? n.key.value, unwrap(n.value)];
  if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression') return [n.left.computed ? n.left.property.value : n.left.property.name, unwrap(n.right)];
  return [];
}

// ---- overrides of Cypress, Mocha or Chai that turn a failure into a pass
const LISTEN = new Set(['on', 'once', 'addListener', 'prependListener', 'prependOnceListener']);
const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self', 'top', 'parent']);
// Commands that assert, or that run a callback with assertions.
const ASSERTING = new Set(['should', 'and', 'expect', 'assert', 'then', 'within', 'each', 'spread', 'wrap', 'origin', 'session']);
const ASSERTION_NAMES = new Set(['expect', 'assert', 'chai']);
const RUNNER_NAMES = new Set([...ASSERTION_NAMES, 'it', 'test', 'specify', 'describe', 'context', 'before', 'beforeEach', 'after', 'afterEach', 'cy', 'Cypress']);
// Local names for Cypress, cy or parts of them: const c = Cypress; const { on, Commands: k } = Cypress;
function aliasesOf(ast) {
  const aliases = new Map();
  const resolve = (c) => {
    if (!c) return c;
    let { root: r, members } = c;
    for (let i = 0; i < 10 && aliases.has(r); i += 1) { const a = aliases.get(r); r = a.root; members = [...a.members, ...members]; }
    while (GLOBAL_OBJECTS.has(r) && members.length) [r, ...members] = members;
    return { ...c, root: r, members };
  };
  visit(ast.program, (n) => {
    if (n.type !== 'VariableDeclarator' || !n.init) return;
    const init = unwrap(n.init);
    if (!['Identifier', 'MemberExpression'].includes(init.type)) return;
    const c = resolve(chain(init));
    if (!c?.root || c.calls.length || !['Cypress', 'cy'].includes(c.root)) return;
    if (n.id.type === 'Identifier' && n.id.name !== c.root) aliases.set(n.id.name, { root: c.root, members: c.members });
    if (n.id.type === 'ObjectPattern') {
      for (const p of n.id.properties) {
        const local = p.value?.type === 'AssignmentPattern' ? p.value.left : p.value;
        if (p.type === 'ObjectProperty' && local?.type === 'Identifier') aliases.set(local.name, { root: c.root, members: [...c.members, p.key.name ?? p.key.value] });
      }
    }
  });
  return resolve;
}
// A listener is harmless only when every way out of it throws: no return, and a throw as its last statement.
function alwaysThrows(fn) {
  if (!isFn(fn) || fn.async || fn.generator || fn.body.type !== 'BlockStatement' || fn.body.body.at(-1)?.type !== 'ThrowStatement') return false;
  let leaves = false;
  visit(fn.body, (n, parents) => {
    if (/^(ReturnStatement|TryStatement|LabeledStatement)$/.test(n.type) && !parents.some((p) => isFn(p) || p.type === 'FunctionDeclaration')) leaves = true;
  });
  return !leaves;
}
function checkOverrides(file, { code, ast }) {
  const src = (n) => code.slice(n.start, n.end).slice(0, 80);
  const resolve = aliasesOf(ast);
  visit(ast.program, (n) => {
    if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
      const left = unwrap(n.left ?? n.argument);
      const direct = left.type === 'Identifier' && ASSERTION_NAMES.has(left.name);
      const raw = left.type === 'MemberExpression' ? chain(left) : null;
      const c = resolve(raw);
      if (direct || (c && !c.calls.length && (c.root === 'cy' || ASSERTION_NAMES.has(c.root) || (GLOBAL_OBJECTS.has(raw.root) && RUNNER_NAMES.has(c.root))))) {
        report(file, n, 'assertion-override', `${src(n)} replaces what the tests rely on`);
      }
      return;
    }
    if (n.type !== 'CallExpression' && n.type !== 'OptionalCallExpression') return;
    const c = resolve(chain(n.callee));
    if (!c) return;
    const last = c.members.at(-1);
    const first = unwrap(n.arguments[0]);
    const name = literals(first);
    if (['Cypress', 'cy'].includes(c.root) && LISTEN.has(last) && (!name || name.includes('fail')) && !alwaysThrows(unwrap(n.arguments[1]))) {
      report(file, n, 'swallowed-failure', `${src(n)}: a listener for "fail" that does not throw turns a failing test green`);
    }
    if (c.root === 'Cypress' && c.members.includes('Commands') && /^overwrite(Query)?$/.test(last ?? '') && (!name || name.some((x) => ASSERTING.has(x)))) {
      report(file, n, 'assertion-override', `${src(n)} replaces a command that asserts`);
    }
    if (/^overwrite(Method|Property|ChainableMethod)$/.test(last ?? '')) report(file, n, 'assertion-override', `${src(n)} replaces an assertion`);
    if (cypressRetries(c, n)) report(file, n, 'retry', `${src(n)} hides flakiness`);
    if (['Object', 'Reflect'].includes(c.root) && /^(defineProperty|defineProperties|assign|set)$/.test(last ?? '')) {
      const target = first?.type === 'Identifier' || first?.type === 'MemberExpression' ? resolve(chain(first)) : null;
      if (target && (target.root === 'cy' || target.root === 'Cypress' || ASSERTION_NAMES.has(target.root))) report(file, n, 'assertion-override', `${src(n)} replaces what the tests rely on`);
    }
  });
}

function checkTestFile(file) {
  const parsed = parseFile(file);
  if (!parsed) return;
  const { code, ast } = parsed;
  const src = (n) => code.slice(n.start, n.end);
  const tests = new Set(['test', 'it']);
  const suites = new Set(['describe', 'suite']);
  const isCy = cypress.specs.has(file);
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

  if (isCy) checkOverrides(file, parsed);

  let testCount = 0;
  visit(ast.program, (n, parents) => {
    // (slow ? it : it.skip)('x', ...), const { skip } = it, [it.skip]: the disabled form as a value
    if (n.type === 'MemberExpression') {
      const c = chain(n);
      const up = parents.at(-1);
      const inChain = (up.type === 'MemberExpression' && up.object === n) || (/^(Optional)?CallExpression$/.test(up.type) && up.callee === n)
        || up.type === 'TaggedTemplateExpression' || /^TS/.test(up.type) || (up.type === 'VariableDeclarator' && up.id.type === 'Identifier');
      if (c && !c.calls.length && !inChain && (tests.has(c.root) || suites.has(c.root)) && c.members.length === 1) {
        if (DISABLERS.has(c.members[0])) report(file, n, 'disabled-test', src(n));
        if (c.members[0] === 'only') report(file, n, 'focused-test', src(n));
      }
    }
    if (n.type === 'ConditionalExpression' || n.type === 'LogicalExpression') {
      for (const part of [n.consequent, n.alternate, n.left, n.right]) {
        const name = unwrap(part)?.type === 'Identifier' ? unwrap(part).name : '';
        if (DISABLED_NAMES.has(name) || (isCy && CYPRESS_DISABLED_NAMES.has(name))) report(file, n, 'disabled-test', src(n).slice(0, 80));
        if (name === 'fdescribe' || (name === 'fit' && n.type === 'ConditionalExpression')) report(file, n, 'focused-test', src(n).slice(0, 80));
      }
    }
    if (n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && unwrap(n.init)?.type === 'Identifier' && (tests.has(unwrap(n.init).name) || suites.has(unwrap(n.init).name))) {
      for (const p of n.id.properties) {
        const key = p.key?.name ?? p.key?.value;
        if (DISABLERS.has(key)) report(file, n, 'disabled-test', src(n));
        if (key === 'only') report(file, n, 'focused-test', src(n));
      }
    }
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
  checkOverrides(file, parsed);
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
    if ((contexts.has(c.root) && c.members.at(-1) === 'retries' && !noRetries(n.arguments[0], true))) {
      report(file, n, 'retry', `${src(n)} hides flakiness`);
    }
  });
}

function checkConfig(file) {
  const parsed = parseFile(file);
  if (!parsed) return;
  const isCy = path.basename(file).startsWith('cypress.') || cypress.configParts.includes(file);
  let retries = null;
  let failOnFlaky = false;
  visit(parsed.ast.program, (n) => {
    const [k, value] = settingOf(n); // also config.retries = 2 in setupNodeEvents
    if (!k) return;
    const isBool = (v) => value.type === 'BooleanLiteral' && value.value === v;
    if (['passWithNoTests', 'allowOnly', 'dangerouslyIgnoreUnhandledErrors'].includes(k) && !isBool(false)) {
      report(file, n, 'weak-config', `${k} must be false`);
    }
    if (k === 'forbidOnly' && isBool(false)) report(file, n, 'weak-config', 'forbidOnly must not be false');
    if (k === 'failOnFlakyTests' && !isBool(false)) failOnFlaky = true;
    if ((k === 'retry' || k === 'retries') && !noRetries(value, isCy)) retries = n;
  });
  if (retries && (isCy || !failOnFlaky)) report(file, retries, 'retry', 'retries without failOnFlakyTests hide flakiness');
}

const SCRIPT_BYPASS = /--passWithNoTests|--pass-with-no-tests|--allowOnly(?!=false)|--retr(y|ies)[= ]?[1-9]|CYPRESS_RETRIES=["']?(\{[^}]*)?[1-9]|(--config[= ]|\bcy(press)?\b[^|;&]*\s-c[= ]?)[^|;&]*?\bretries\\?["']?\s*[=:]\s*(\{[^}]*)?[1-9]|--dangerouslyIgnoreUnhandledErrors/;
const SWALLOWS = /\|\|\s*(true|exit 0|:)(\s|$)|;\s*(true|exit 0)\s*$/;
const CYPRESS_VARIABLE_RETRIES = /\bcypress_retries=["']?(\{[^}]*)?[1-9]/i;
const CYPRESS_CONFIG_FILE = /\b(cy(press)?(-run(\.mjs)?)?)\s[^|;&]*?(--config-file\b|\s-C\b)/; // another config file than the one that is checked
// A part of a command that runs tests or a gate, not one that prepares them.
const RUNS = /\b(vitest|jest|mocha|ava|playwright\s+test|(cypress|cy)[\s:]+run\b|cypress-run|node\s+(--?\S+\s+)*--test\b|bun\s+test|test-integrity|check-tests|verify\.sh|stryker|start-(server-and-)?test\b)|^t:/;
const RUNS_SCRIPT = /\b(?:npm|pnpm|yarn|bun|npx|node\s+--run)\s+(?:-\S+\s+|run\s+|exec\s+)*([\w:./-]+)|^(test:\S+)/g;
const PREPARES = /\b(cypress|playwright|vitest|jest)\s+(install|install-deps|verify|cache|info|version|init|--version|--help)\b|\b(npm|pnpm|yarn|bun)\s+(install|i|ci|add)\b|^\s*(echo|printf|mkdir|rm|rimraf|cp|mv|touch|docker|sleep|cat|head|tail|less|lsof|fuser|(xargs\s+(-\S+\s+)*)?(kill|pkill|killall|kill-port)|open|xdg-open|git\s+(log|show|status|fetch|pull|clean|stash)|(npm|pnpm|yarn|bun)\s+(view|info|show|ls|list|outdated))(?![\w-])/;

// Names are compared word by word: "unit-test", "test:ci" and "unitTest" run tests, "latest" and "contest" do not.
const nameWords = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
const OTHER_WORD = /^((la|grea|fas|shor|smar|ligh|brigh|stric)test|(con|pro|at|de)test\w*|test(imon|ament|net|flight)\w*|e2ee)$/;
const TEST_WORD = /test|e2e|^(pre|post|re)?verif/;
/** The script starts, fills, opens or stops something that tests use: start:e2e, test:seed. What it really runs is still judged. */
const servesTests = (words) => /^(start|serve|server|dev|build|install|prepare|kill|stop|seed|clean|open|reset|setup|teardown)$/.test(words[0] ?? '')
  || /^(kill|stop|seed|up|down|clean|cleanup|open|reset|setup|teardown)$/.test(words.at(-1) ?? '');
const hasWord = (words, word) => words.some((w) => word.test(w) && !OTHER_WORD.test(w));
const isTestName = (name, word = TEST_WORD) => !servesTests(nameWords(name)) && hasWord(nameWords(name), word);
let scriptBodies = new Map(); // script name -> its commands, in the package that is read or (for a gate) in all packages
/** Does this part of a command run tests or a gate, itself or through a script? */
function runsTests(text, seen = new Set()) {
  if (PREPARES.test(text)) return false;
  if (RUNS.test(text)) return true;
  return [...text.matchAll(RUNS_SCRIPT)].some((m) => {
    const name = m[1] ?? m[2];
    if (isTestName(name) || /(^|[/.])cy:(?!open)/.test(name)) return true;
    if (seen.has(name) || !hasWord(nameWords(name), TEST_WORD)) return false; // start:e2e
    seen.add(name);
    return (scriptBodies.get(name) ?? []).some((cmd) => shellParts(cmd).some((p) => runsTests(p.text, seen)));
  });
}
/** A part that only prepares or cleans up, so its result says nothing about the tests. */
const prepares = (text) => PREPARES.test(text) || (!runsTests(text) && [...text.matchAll(RUNS_SCRIPT)].some((m) => servesTests(nameWords(m[1] ?? m[2]))));
/** Any word of a part names tests: run-tests.sh, "go test". */
const mentionsTests = (text) => text.split(/[\s"'`]+/).some((w) => !w.includes('=') && isTestName(w.replace(/\.[cm]?[jt]sx?$|\.(sh|py)$/, '')));

/** Splits a shell command at its operators, outside quotes and $( ). Each part knows its depth in ( ) or { } and the operator after it. */
function shellParts(cmd) {
  const parts = [];
  let text = '';
  let depth = 0;
  const push = (op) => {
    if (text.trim()) parts.push({ text: text.trim(), depth, op });
    else if (parts.length) parts.at(-1).op = op;
    text = '';
  };
  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i];
    if (ch === '\\') { text += cmd.slice(i, i + 2); i += 1; }
    else if (ch === "'" || ch === '"' || ch === '`') {
      let end = i + 1;
      while (end < cmd.length && cmd[end] !== ch) end += cmd[end] === '\\' && ch !== "'" ? 2 : 1;
      text += cmd.slice(i, end + 1);
      i = end;
    } else if (ch === '$' && (cmd[i + 1] === '(' || cmd[i + 1] === '{')) {
      let level = 0;
      let end = i + 1;
      for (; end < cmd.length; end += 1) {
        if ('({'.includes(cmd[end])) level += 1;
        if (')}'.includes(cmd[end]) && (level -= 1) === 0) break;
      }
      text += cmd.slice(i, end + 1);
      i = end;
    } else if ((ch === '(' || ch === '{') && !text.trim()) depth += 1;
    else if ((ch === ')' || ch === '}') && depth > 0 && (ch === ')' || !text.trim())) { push(''); depth -= 1; }
    else if (cmd.startsWith('&&', i) || cmd.startsWith('||', i)) { push(cmd.slice(i, i + 2)); i += 1; }
    else if (ch === '|' || ch === ';' || ch === '\n') push(ch === '\n' ? ';' : ch);
    else if (ch === '&' && !/[<>]$/.test(text) && cmd[i + 1] !== '>') push('&');
    else text += ch;
  }
  if (text.trim()) push('');
  return parts;
}
const FAILS = /^(exit\s+("?\$[\w{]|[1-9])|return\s+("?\$[\w{]|[1-9])|false\b)/;
/** Why the exit code of a test run in this command is lost, or null. named: the script's own name says that it runs tests. */
function losesExitCode(cmd, { named = false, pipefail = false, errexit = false, whole = cmd, after = [] } = {}) {
  const parts = shellParts(cmd);
  const piped = pipefail || /set\s+-\S*o\s+pipefail|set\s+-o\s+pipefail|bash\s+(-\S+\s+)*-\S*o\s+pipefail/.test(cmd);
  const explicit = parts.some((p) => runsTests(p.text));
  for (const [i, part] of parts.entries()) {
    const quoted = part.text.match(/"(?:[^"\\]|\\.)*"|'[^']*'/g) ?? [];
    for (const q of quoted) {
      if (/(^|\s)-\w*c\s*$|concurrently|cross-env-shell|npm-run-all/.test(part.text.slice(0, part.text.indexOf(q)))) {
        const inner = losesExitCode(q.slice(1, -1).replace(/\\(["\\$`])/g, '$1'), { named, pipefail: piped });
        if (inner) return inner;
      }
    }
    const runs = explicit ? runsTests(part.text) : named && !prepares(part.text);
    if (!runs) continue;
    if (/^!\s/.test(part.text)) return '"!" turns a failure into a pass';
    let k = i;
    while (parts[k].op === '&&' && parts[k + 1]) k += 1;
    const { op } = parts[k];
    if (op === '|' && !piped) return 'without "set -o pipefail" the pipe hides a failing run';
    if (op === '||') {
      const group = [parts[k + 1]];
      for (let j = k + 2; group[0] && parts[j] && group[0].depth > part.depth && parts[j].depth >= group[0].depth; j += 1) group.push(parts[j]);
      const last = group.at(-1)?.text ?? '';
      const kept = /^(\w+)=\$\?$/.exec(last)?.[1]; // code=$?, judged later
      const judged = kept && new RegExp(`(\\bexit\\s+"?|\\[\\[?\\s+"?)\\$\\{?${kept}\\b|\\(\\(\\s*${kept}\\b`).test(whole);
      if (!FAILS.test(last) && !judged) return '"||" turns a failure into a pass';
    }
    if (op === '&' && !parts.slice(k + 1).some((p) => /^wait\b/.test(p.text) || RUNS.test(p.text))
      && !waitedFor(parts.slice(k + 1), after, { pipefail, errexit, whole })) return 'a run in the background is never judged';
    if (op === ';' && !errexit && parts[k + 1]) {
      const last = parts.at(-1).text;
      const kept = /^exit\s+"?\$(?!\?)[\w{]/.test(last) || (k + 1 === parts.length - 1 && /^exit\s+"?\$\?/.test(last));
      if (!kept) return '";" drops the exit code of the run';
    }
  }
  return null;
}

/**
 * A later line of a gate takes the result of the run in the background: pid=$! directly after it, then wait "$pid" (or wait $!
 * before another background job), and the result of that wait is kept. A wait without a process is always successful.
 */
function waitedFor(rest, lines, { errexit, ...options }) {
  const all = [rest, ...lines.map(shellParts)].flatMap((parts, n) => parts.map((part, i) => ({ ...part, n, before: parts[i - 1], lastInLine: i === parts.length - 1 })));
  const pid = /^(?:(?:local|declare|readonly)\s+)?(\w+)=["']?\$!["']?$/.exec(all[0]?.text ?? '')?.[1];
  if (pid) all.shift();
  const takes = new RegExp(`^(if\\s+)?(!\\s+)?wait\\s+([^;]*\\s)?"?\\$(${pid ? `\\{?${pid}\\}?` : '!'})"?$`);
  for (const { text, op, n, before, lastInLine } of all) {
    if (pid && new RegExp(`^((local|declare|readonly)\\s+)?${pid}=`).test(text)) return false;
    const always = !/^(&&|\|\|)$/.test(before?.op ?? '') || /^wait\b/.test(before.text);
    if (takes.test(text) && always) {
      if (n === 0) return !/^!\s/.test(text);
      const following = lines.slice(n).find((l) => l.trim());
      if (!errexit && following && lastInLine && !/^if\b/.test(text) && !/=\$\?|^exit\s+"?\$\?/.test(following)) return false;
      return !losesExitCode(lines[n - 1].replace(/\bwait\s+[^;|&)]*/, 'vitest run '), { errexit, ...options });
    }
    if (!pid && op === '&') return false;
  }
  return false;
}

const packages = [];
for (const f of files.filter((x) => path.basename(x) === 'package.json')) {
  let pkg;
  try { pkg = JSON.parse(readFileSync(path.join(root, f), 'utf8')); } catch (e) {
    problems.push(`${f}:1 parse-error: ${e.message}`);
    continue;
  }
  const scripts = Object.entries(pkg?.scripts ?? {}).filter(([, cmd]) => typeof cmd === 'string');
  packages.push([f, scripts]);
}
function bodiesOf(list) {
  const bodies = new Map();
  for (const [name, cmd] of list) bodies.set(name, [...(bodies.get(name) ?? []), cmd]);
  return bodies;
}
for (const [f, scripts] of packages) {
  scriptBodies = bodiesOf(scripts);
  for (const [name, cmd] of scripts) {
    const words = nameWords(name);
    const named = isTestName(name, /test|e2e|^(pre|post|re)?verif|coverage|^ci$/) || (/^cy(press)?$/.test(words[0] ?? '') && !servesTests(words));
    const aboutTests = /test|e2e|verify|coverage|cypress[- ]run|\bci\b/.test(`${name} ${cmd}`);
    const swallowed = SWALLOWS.test(cmd) && aboutTests && (/\bcypress[- ]run\b/.test(cmd)
      || shellParts(cmd).some((p) => !/^(true|exit 0|:)$/.test(p.text) && !prepares(p.text) && (named || runsTests(p.text) || mentionsTests(p.text))));
    const weak = (aboutTests && SCRIPT_BYPASS.test(cmd)) || swallowed
      || CYPRESS_VARIABLE_RETRIES.test(cmd) || CYPRESS_CONFIG_FILE.test(cmd) || (/\bcy(press)?\s+run\b/.test(cmd) && SCRIPT_BYPASS.test(cmd.replace(/\|\|.*$/, '')));
    const lost = losesExitCode(cmd, { named });
    if (weak || lost) problems.push(`${f}:1 weak-script: "${name}": ${cmd}${lost ? ` (${lost})` : ''}`);
  }
}
scriptBodies = bodiesOf(packages.flatMap(([, scripts]) => scripts));
for (const f of files.filter((x) => /(^|\/)scripts\/verify\.d\/[^/]+\.sh$/.test(x))) {
  if (!statSync(path.join(root, f)).isFile()) continue;
  const text = readFileSync(path.join(root, f), 'utf8');
  const strict = { pipefail: /^\s*set\s[^\n]*pipefail/m.test(text) && !/set \+o pipefail/.test(text), errexit: /^\s*set\s+(-\w*e|-o errexit)/m.test(text) && !/set \+\w*e/.test(text), whole: text };
  let begun = '';
  const lines = []; // without comments, continued lines joined
  text.split('\n').forEach((line, i) => {
    if (/^\s*#/.test(line)) return;
    const l = begun + line;
    begun = line.endsWith('\\') ? `${l.slice(0, -1)} ` : '';
    if (!begun) lines.push({ l, i, code: l.replace(/\s#\s.*$/, '') });
  });
  lines.forEach(({ l, i, code }, n) => {
    const lost = losesExitCode(code, { ...strict, after: lines.slice(n + 1).map((x) => x.code) });
    if (SCRIPT_BYPASS.test(l) || SWALLOWS.test(l) || CYPRESS_VARIABLE_RETRIES.test(l) || CYPRESS_CONFIG_FILE.test(l) || lost) problems.push(`${f}:${i + 1} weak-script: ${l.trim()}${lost ? ` (${lost})` : ''}`);
  });
}
const cypress = cypressFiles();
const testFiles = [...new Set([...files.filter((f) => TEST_FILE.test(f)), ...cypress.specs])];
testFiles.forEach(checkTestFile);
cypress.support.forEach(checkCypressSupport);
[...files.filter((f) => CONFIG_FILE.test(f) && !TEST_FILE.test(f)), ...cypress.configParts].forEach(checkConfig);

if (testFiles.length === 0) problems.push('no-test-files: nothing matched *.test.*, *.spec.*, *.e2e.* or *.cy.*');
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`FAIL: ${problems.length} problem(s) in ${testFiles.length} test file(s)`);
  process.exit(1);
}
console.log(`OK: ${testFiles.length} test file(s), no integrity problems`);
