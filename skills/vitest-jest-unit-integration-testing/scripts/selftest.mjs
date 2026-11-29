#!/usr/bin/env node
// Proves the gates fail on bad input. Run from the project root after copying the scripts:
//   node scripts/selftest.mjs
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const work = mkdtempSync(path.join(tmpdir(), 'integrity-'));
let bad = 0;
let ran = 0;
function expectRun(label, script, args, cwd, code, needle) {
  ran += 1;
  const env = { ...process.env };
  delete env.VERIFY_BASE_REF;
  const r = spawnSync(process.execPath, [path.join(here, script), ...args], { cwd, encoding: 'utf8', env });
  const out = r.stdout + r.stderr;
  if (r.status === code && out.includes(needle)) console.log(`ok   ${label}`);
  else { bad += 1; console.error(`BAD  ${label}: exit ${r.status}, wanted ${code} and "${needle}"\n${out}`); }
}
function project(name, files) {
  const dir = path.join(work, name);
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), body);
  }
  const nm = path.resolve('node_modules');
  if (existsSync(nm)) symlinkSync(nm, path.join(dir, 'node_modules'));
  return dir;
}
const imp = "import { it, test, expect, vi } from 'vitest';\n";
const good = `${imp}import { add } from './a';\nit('adds', () => { expect(add(1, 2)).toBe(3); });\nit.each([[1, 1]])('same %i', (a, b) => { expect(a).toBe(b); });\ntest('async', async () => { await expect(load()).resolves.toBe(1); });\nconst items = [1];\nit('wrapped', withDb(async (db) => { expect(await db.one()).toBe(1); }));\nit('reads a skip field', () => { const page = { skip: (n: number) => n }; expect(page.skip(2)).toBe(2); items.forEach((i) => expect(i).toBe(1)); });\n`;
const cases = {
  'focused-test': ["it.only('x', () => { expect(a).toBe(1); });", "fit('x', () => { expect(a).toBe(1); });", "describe.only('x', () => { it('y', () => { expect(a).toBe(1); }); });", "it.only.each([[1]])('x', () => { expect(a).toBe(1); });", "const t = it.only; t('x', () => { expect(a).toBe(1); });"],
  'disabled-test': ["it.skip('x', () => { expect(a).toBe(1); });", "xit('x', () => { expect(a).toBe(1); });", "it.todo('x');", "it.skipIf(true)('x', () => { expect(a).toBe(1); });", "it.fails('x', () => { expect(a).toBe(1); });", "describe.skip('x', () => { it('y', () => { expect(a).toBe(1); }); });", "it('x');", "it('x', { skip: true }, () => { expect(a).toBe(1); });", "it['skip']('x', () => { expect(a).toBe(1); });"],
  'no-assertion': ["it('x', () => { add(1, 2); });", "it('x', () => { expect(a); });", "it('x', () => { expect.assertions(0); });", "it.each([[1]])('x', () => { add(1); });", "it('x', () => {});", "const noop = () => {};\nit('x', noop);"],
  'conditional-assertion': ["it('x', () => { if (a) { expect(a).toBe(1); } });", "it('x', () => { try { run(); } catch (e) { expect(e).toBeDefined(); } });", "it('x', () => { a && expect(a).toBe(1); });", "it('x', () => { try { expect(a).toBe(1); } catch { log(); } });"],
  tautology: ["it('x', () => { expect(true).toBe(true); });", "it('x', () => { expect(a.b).toEqual(a.b); });", "it('x', () => { expect(1).toBeTruthy(); });"],
  'unawaited-assertion': ["it('x', async () => { expect(load()).resolves.toBe(1); });", "it('x', async () => { request(app).get('/').expect(404); });"],
  'mocks-unit-under-test': ["vi.mock('./a');\nit('x', () => { expect(add(1)).toBe(1); });", "vi.mock(import('../src/a.js'));\nit('x', () => { expect(add(1)).toBe(1); });"],
  retry: ["it('x', { retry: 3 }, () => { expect(a).toBe(1); });", "jest.retryTimes(3);\nit('x', () => { expect(a).toBe(1); });"],
  'commented-out-test': ["// it('old', () => {});\nit('x', () => { expect(a).toBe(1); });"],
  'empty-test-file': ["export const x = 1;"],
  'parse-error': ["it('x', () => {"],
};
try {
  expectRun('good project passes', 'test-integrity.mjs', [], project('good', { 'package.json': '{}', 'src/a.test.ts': good }), 0, 'OK: 1 test file');
  for (const [rule, bodies] of Object.entries(cases)) {
    bodies.forEach((b, i) => expectRun(`${rule} ${i + 1}`, 'test-integrity.mjs', [], project(`${rule}-${i}`, { 'package.json': '{}', 'src/a.test.ts': imp + b }), 1, ` ${rule}:`));
  }
  expectRun('supertest only passes', 'test-integrity.mjs', [], project('supertest', { 'package.json': '{}', 'src/a.test.ts': `${imp}it('x', async () => { await request(app).get('/').expect(404); });\nit('y', () => request(app).get('/').expect(200).expect('ok'));\n` }), 0, 'OK: 1 test file');
  expectRun('skill folder without a matching lock entry is scanned', 'test-integrity.mjs', [], project('skilldir', { 'package.json': '{}', 'src/a.test.ts': good, '.claude/skills/x/a.test.ts': `${imp}it.skip('x', () => { expect(a).toBe(1); });` }), 1, 'disabled-test');
  const e2e = (b) => ({ 'package.json': '{}', 'e2e/a.e2e.ts': `import { test, expect } from '@playwright/test';\n${b}` });
  expectRun('e2e hard sleep', 'test-integrity.mjs', [], project('sleep', e2e("test('x', async ({ page }) => { await page.waitForTimeout(1); await expect(page).toHaveURL('/'); });")), 1, 'hard-sleep');
  expectRun('e2e unawaited', 'test-integrity.mjs', [], project('unawaited', e2e("test('x', async ({ page }) => { expect(page).toHaveURL('/'); });")), 1, 'unawaited-assertion');
  expectRun('e2e fixme', 'test-integrity.mjs', [], project('fixme', e2e("test('x', async ({ page }) => { test.fixme(); await expect(page).toHaveURL('/'); });")), 1, 'disabled-test');
  // Cypress: *.cy.* files. The good file must pass whole; every other body must fail with its rule, once per body.
  const cyFiles = (b, ext = 'ts') => ({ 'package.json': '{}', [`cypress/e2e/a.cy.${ext}`]: b });
  const cyGood = [
    "it('should', () => { cy.visit('/'); cy.get('#a').should('be.visible').and('contain', 'A'); });",
    "specify('and', () => { cy.contains('A').and('have.length', 1); });",
    "it('call', () => { cy.request('/api').then((r) => { expect(r.status).to.equal(200); }); });",
    "it('property', () => { cy.get('#a').then(($a) => { expect($a).to.be.visible; }); });",
    "it('callback', () => { cy.get('li').should(($l) => { expect($l).to.have.length(3); }); });",
    "it('assert', () => { cy.request('/api').then((r) => { assert.equal(r.status, 200); }); });",
    "it('alias', () => { cy.wait('@save').its('response.statusCode').should('eq', 200); });",
    "it('within', () => { cy.get('form').within(() => { cy.get('button').should('be.enabled'); }); });",
    "it('wrap', () => { cy.wrap(add(1, 2)).should('equal', 3); });",
    "it('no retries', { retries: { runMode: 0, openMode: 0 } }, () => { cy.get('#a').should('exist'); });",
    "it('retries 0', function () { this.retries(0); cy.get('#a').should('not.have.class', 'x'); });",
  ].join('\n');
  for (const ext of ['ts', 'tsx', 'js', 'jsx']) {
    const body = `context('page', () => {\n${cyGood}\n});\n`;
    expectRun(`cypress good ${ext} passes`, 'test-integrity.mjs', [], project(`cy-good-${ext}`, cyFiles(body, ext)), 0, 'OK: 1 test file');
  }
  const ok = "cy.get('#a').should('exist');";
  const cyCases = {
    'focused-test': [`it.only('x', () => { ${ok} });`, `describe.only('x', () => { it('y', () => { ${ok} }); });`, `context.only('x', () => { it('y', () => { ${ok} }); });`, `specify.only('x', () => { ${ok} });`],
    'disabled-test': [`it.skip('x', () => { ${ok} });`, `xit('x', () => { ${ok} });`, `xdescribe('x', () => { it('y', () => { ${ok} }); });`, `context.skip('x', () => { it('y', () => { ${ok} }); });`, `specify.skip('x', () => { ${ok} });`, `xcontext('x', () => { it('y', () => { ${ok} }); });`, `xspecify('x', () => { ${ok} });`, `it('x', function () { this.skip(); ${ok} });`, `it('x', function () { const self = this; self.skip(); ${ok} });`, `before(function () { if (Cypress.env('CI')) this['skip'](); });\nit('x', () => { ${ok} });`, "specify('x');"],
    'no-assertion': ["it('x', () => { cy.visit('/'); cy.get('#a').click(); });", "specify('x', () => { cy.contains('A'); });", "it('x', () => { // cy.get('#a').should('exist');\n cy.visit('/'); });", "it('x', () => { /* expect(a).to.equal(1); */ cy.visit('/'); });", "it('x', () => { cy.log(\"cy.get('#a').should('exist')\"); });", "it('x', () => { cy.log(`expect(a).to.equal(1) ${\"cy.get('#a').and('exist')\"}`); });", "it('x', () => { cy.get('#a').should; });", "it('x', () => { cy.get('#a').should(); });", "it('x', () => { cy.get('#a').should(() => {}); });", "it('x', () => { menu.items().should('exist'); });", "it('x', () => { cy.get('#a').then(($a) => { expect($a).to.be; }); });", "it('x', () => { cy.get('#a').then(($a) => { expect($a).to.equal; }); });"],
    'conditional-assertion': [`it('x', () => { if (Cypress.env('A')) { ${ok} } });`, "it('x', () => { cy.get('body').then((b) => { if (b.length) { expect(b).to.be.visible; } }); });"],
    tautology: ["it('x', () => { expect(true).to.equal(true); });", "it('x', () => { expect(true).to.be.true; });", "it('x', () => { expect(a.b).to.eq(a.b); });", "it('x', () => { assert.isTrue(true); });", "it('x', () => { cy.wrap(true).should('be.true'); });"],
    'hard-sleep': [`it('x', () => { cy.wait(500); ${ok} });`, `it('x', () => { cy.get('#a').wait(500).should('exist'); });`, `it('x', () => { cy.wait(2 * 1_000); ${ok} });`, `const pause = () => cy.wait(0);\nit('x', () => { pause(); ${ok} });`],
    retry: [`it('x', { retries: { runMode: 2, openMode: 0 } }, () => { ${ok} });`, `it('x', function () { this.retries(2); ${ok} });`],
    'commented-out-test': [`// specify('old', () => {});\nit('x', () => { ${ok} });`, `/* context.only('old', () => {}); */\nit('x', () => { ${ok} });`],
    'empty-test-file': ["before(() => { cy.visit('/'); });"],
  };
  for (const [rule, bodies] of Object.entries(cyCases)) {
    bodies.forEach((b, i) => expectRun(`cypress ${rule} ${i + 1}`, 'test-integrity.mjs', [], project(`cy-${rule}-${i}`, cyFiles(b)), 1, ` ${rule}:`));
  }
  // The Cypress rules stay in *.cy.* files: the same words mean something else elsewhere.
  expectRun('cypress rules do not reach other files', 'test-integrity.mjs', [], project('cy-scope', { 'package.json': '{}', 'src/a.test.ts': `${imp}it('x', () => { cy.wait(500); specify.only('y'); xcontext('z'); expect(a).toBe(1); });` }), 0, 'OK: 1 test file');
  expectRun('cypress should is no assertion elsewhere', 'test-integrity.mjs', [], project('cy-scope2', { 'package.json': '{}', 'src/a.test.ts': `${imp}it('x', () => { ${ok} });` }), 1, ' no-assertion:');
  const cyCfg = (body) => ({ ...cyFiles(`it('x', () => { ${ok} });`), 'cypress.config.ts': body });
  expectRun('cypress config retries', 'test-integrity.mjs', [], project('cyretry1', cyCfg('export default defineConfig({ retries: 2, e2e: {} });')), 1, ' retry:');
  expectRun('cypress config retries per mode', 'test-integrity.mjs', [], project('cyretry2', cyCfg('export default defineConfig({ e2e: { retries: { runMode: 2, openMode: 0 } } });')), 1, ' retry:');
  expectRun('cypress config has no failOnFlakyTests', 'test-integrity.mjs', [], project('cyretry3', cyCfg('export default { retries: 1, failOnFlakyTests: true };')), 1, ' retry:');
  expectRun('cypress config without retries passes', 'test-integrity.mjs', [], project('cyretry4', cyCfg('export default defineConfig({ retries: { runMode: 0, openMode: 0 }, e2e: {} });')), 0, 'OK');
  // Retries set where no test or config file shows them: on the command line, and in Cypress support files.
  const cyScript = (cmd) => ({ ...cyFiles(`it('x', () => { ${ok} });`), 'package.json': JSON.stringify({ scripts: { 'cy:run': cmd } }) });
  const cyVerify = (line) => ({ ...cyFiles(`it('x', () => { ${ok} });`), 'scripts/verify.d/75-e2e.sh': `#!/usr/bin/env bash\n${line}\n` });
  const weak = ['cypress run --config retries=2', 'cypress run -c retries=2', 'cypress run --config=video=false,retries=1', `cypress run --config '{"video": false, "retries": 2}'`, 'cypress run --config "{\\"retries\\":{\\"runMode\\":2}}"', 'cypress run -c=retries=3 --browser chrome', 'node scripts/cypress-run.mjs --config retries=2', 'CYPRESS_RETRIES=2 cypress run', 'cypress run --pass-with-no-tests'];
  weak.forEach((cmd, i) => {
    expectRun(`cypress script retries ${i + 1}`, 'test-integrity.mjs', [], project(`cyscript${i}`, cyScript(cmd)), 1, 'weak-script');
    expectRun(`cypress verify.d retries ${i + 1}`, 'test-integrity.mjs', [], project(`cyverify${i}`, cyVerify(cmd)), 1, 'weak-script');
  });
  ['cypress run --config retries=0', 'cypress run -c video=false,retries=0 --browser chrome', `cypress run --config '{"retries":{"runMode":0,"openMode":0},"viewportWidth":1000}'`, 'cypress run --config retries=0,viewportWidth=1000', 'cypress run --spec cypress/e2e/retries=2.cy.ts', 'cypress install || true', 'CYPRESS_RETRIES=0 cypress run'].forEach((cmd, i) =>
    expectRun(`cypress script without retries ${i + 1}`, 'test-integrity.mjs', [], project(`cyscriptok${i}`, cyScript(cmd)), 0, 'OK'));
  const support = (body, file = 'cypress/support/e2e.ts') => ({ ...cyFiles(`it('x', () => { ${ok} });`), [file]: body });
  const hidden = { retry: ["Cypress.config('retries', 2);", 'Cypress.config({ retries: { runMode: 1 } });', "Cypress['config']('retries', Cypress.env('RETRIES'));", 'beforeEach(function () { this.retries(2); });'], 'disabled-test': ['beforeEach(function () { this.skip(); });', "before(function () { const self = this; if (Cypress.isBrowser('chrome')) self.skip(); });", "it.skip('x', () => {});", 'globalThis.it = it.skip;', 'Cypress.Commands.add("later", () => describe.skip("x", () => {}));'], 'focused-test': ["it.only('x', () => {});", "context.only('x', () => {});", 'globalThis.it = it.only;'] };
  for (const [rule, bodies] of Object.entries(hidden)) bodies.forEach((b, i) => expectRun(`cypress support ${rule} ${i + 1}`, 'test-integrity.mjs', [], project(`cysup-${rule}-${i}`, support(b, i % 2 ? 'cypress/support/lib/hooks.js' : 'cypress/support/e2e.ts')), 1, ` ${rule}:`));
  expectRun('cypress retries in a spec', 'test-integrity.mjs', [], project('cysup-spec', cyFiles(`Cypress.config('retries', 2);\nit('x', () => { ${ok} });`)), 1, ' retry:');
  expectRun('cypress support without overrides passes', 'test-integrity.mjs', [], project('cysup-ok', support("import './commands';\nCypress.config('retries', 0);\nCypress.config('viewportWidth', 2);\nconst retries = Cypress.config('retries');\nconst page = { skip: (n) => n, only: 1 };\npage.skip(2);\nCypress.Commands.add('signIn', () => { cy.get('main').should('be.visible'); });\n")), 0, 'OK: 1 test file');
  expectRun('other support folders are not Cypress', 'test-integrity.mjs', [], project('cysup-other', support("Cypress.config('retries', 2);", 'src/support/e2e.ts')), 0, 'OK: 1 test file');
  const cfg = (name, body) => ({ 'package.json': '{}', 'src/a.test.ts': good, [name]: body });
  expectRun('config passWithNoTests', 'test-integrity.mjs', [], project('pwnt', cfg('vitest.config.ts', 'export default { test: { passWithNoTests: true } };')), 1, 'weak-config');
  expectRun('config retries', 'test-integrity.mjs', [], project('retries', cfg('playwright.config.ts', 'export default { retries: process.env.CI ? 2 : 0 };')), 1, 'retry');
  expectRun('config retries with failOnFlakyTests', 'test-integrity.mjs', [], project('retries2', cfg('playwright.config.ts', 'export default { retries: 1, failOnFlakyTests: true };')), 0, 'OK');
  expectRun('script || true', 'test-integrity.mjs', [], project('ortrue', { 'package.json': '{"scripts":{"test":"vitest run || true"}}', 'src/a.test.ts': good }), 1, 'weak-script');
  expectRun('no test files', 'test-integrity.mjs', [], project('none', { 'package.json': '{}' }), 1, 'no-test-files');

  const cov = (n) => JSON.stringify({ total: Object.fromEntries(['lines', 'statements', 'functions', 'branches'].map((k) => [k, { total: 10, pct: n }])) });
  const ju = (body) => `<?xml version="1.0"?><testsuites><testsuite name="s">${body}</testsuite></testsuites>`;
  const one = '<testcase classname="s" name="a &gt; b" time="0.1"></testcase>';
  const base = (o) => JSON.stringify({ version: 1, suites: { unit: o }, approvedDecreases: [] });
  const t = ['--suite', 'unit', '--junit', 'r.xml', '--coverage', 'c.json'];
  const full = { tests: 2, lines: 80, statements: 80, functions: 80, branches: 80 };
  const p = (n, f) => project(n, { 'r.xml': ju(one + one), 'c.json': cov(80), 'quality-baseline.json': base(full), ...f });
  expectRun('report passes', 'check-tests.mjs', t, p('r-ok', {}), 0, 'OK unit');
  expectRun('zero tests', 'check-tests.mjs', t, p('r-zero', { 'r.xml': ju('') }), 1, 'zero tests');
  expectRun('empty testsuites', 'check-tests.mjs', t, p('r-self', { 'r.xml': '<testsuites/>' }), 1, 'zero tests');
  expectRun('skipped test', 'check-tests.mjs', t, p('r-skip', { 'r.xml': ju(`${one + one}<testcase name="s"><skipped/></testcase>`) }), 1, 'skipped:');
  expectRun('failed test', 'check-tests.mjs', t, p('r-fail', { 'r.xml': ju(`${one + one}<testcase name="f"><failure message="x">y</failure></testcase>`) }), 1, 'failed:');
  expectRun('truncated report', 'check-tests.mjs', t, p('r-trunc', { 'r.xml': '<testsuites><testsuite><testcase name="a"/>' }), 1, 'truncated');
  expectRun('missing report', 'check-tests.mjs', ['--suite', 'unit', '--junit', 'nope.xml'], p('r-miss', {}), 1, 'no report');
  expectRun('coverage below baseline', 'check-tests.mjs', t, p('r-cov', { 'c.json': cov(79.9) }), 1, 'below the baseline');
  expectRun('coverage Unknown', 'check-tests.mjs', t, p('r-unk', { 'c.json': cov('Unknown') }), 1, 'no numeric');
  expectRun('fewer tests', 'check-tests.mjs', t, p('r-few', { 'r.xml': ju(one) }), 1, 'below the baseline');
  expectRun('no baseline', 'check-tests.mjs', t, p('r-nobase', { 'quality-baseline.json': '{"version":1,"suites":{}}' }), 1, 'no baseline');
  const w = p('r-write', { 'r.xml': ju(one) });
  expectRun('--write never lowers', 'check-tests.mjs', [...t, '--write'], w, 0, '"tests":2');
  const g = p('r-git', {});
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: g, stdio: 'ignore' });
  git('init', '-q'); git('add', 'quality-baseline.json'); git('commit', '-qm', 'base');
  const lowered = { ...full, lines: 70 };
  writeFileSync(path.join(g, 'quality-baseline.json'), base(lowered));
  expectRun('baseline lowered', 'check-tests.mjs', [...t, '--base-ref', 'HEAD'], g, 1, 'baseline lowered');
  writeFileSync(path.join(g, 'quality-baseline.json'), '{"version":1,"suites":{"unit":{"tests":2}},"approvedDecreases":[]}');
  expectRun('baseline metric removed', 'check-tests.mjs', [...t, '--base-ref', 'HEAD'], g, 1, 'baseline lowered');
  writeFileSync(path.join(g, 'quality-baseline.json'), JSON.stringify({ version: 1, suites: { unit: lowered }, approvedDecreases: [{ suite: 'unit', metric: 'lines', from: 80, to: 70, approvedBy: 'owner', reason: 'feature removed' }] }));
  expectRun('approved decrease passes', 'check-tests.mjs', [...t, '--base-ref', 'HEAD'], g, 0, 'OK unit');
  expectRun('unknown base ref', 'check-tests.mjs', [...t, '--base-ref', 'nope'], g, 1, 'not found');
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${ran} check(s), ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
