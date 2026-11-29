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
  // A listener or an override that turns a failing test green (checked in a real run: the listener that does not throw passes).
  const swallow = {
    'swallowed-failure': ["Cypress.on('fail', () => {});", "Cypress.on('fail', () => false);", "cy.on('fail', (e) => { if (e.name === 'x') throw e; });", "cy.once('fail', function () { return false; });", "Cypress['on']('fail', swallow);", "const C = Cypress;\nC.on('fail', () => false);", "const { on } = Cypress;\non('fail', () => false);", "const { on: listen } = Cypress;\nlisten('fail', () => false);", "window.Cypress.on('fail', () => false);", "Cypress.prependListener('fail', () => false);", 'Cypress.on(event, () => false);', "Cypress.on(`fail`, () => false);", "cy.on('fail', (e) => { try { check(e); } finally { return false; } throw e; });", "Cypress.on('fail', async (e) => { throw e; });", "Cypress.mocha.getRunner().on('fail', () => {});", "Cypress.on(a ? 'fail' : 'x', () => {});", "beforeEach(() => { cy.on('fail', () => done()); });"],
    'assertion-override': ["Cypress.Commands.overwrite('should', (o, s) => s);", "Cypress.Commands.overwriteQuery('and', noop);", "Cypress.Commands.overwrite('expect', noop);", "const { Commands } = Cypress;\nCommands.overwrite('should', noop);", 'Cypress.Commands.overwrite(name, noop);', "Cypress.Commands.overwrite('then', noop);", "chai.use((c) => { c.Assertion.overwriteMethod('equal', () => () => {}); });", "chai.Assertion.overwriteProperty('visible', noop);", 'globalThis.expect = () => chainable;', 'expect = noop;', 'assert.equal = () => {};', 'cy.should = noop;', "Object.defineProperty(assert, 'equal', { value() {} });", 'window.it = noop;', 'Object.assign(chai, {});'],
    retry: ["const { config } = Cypress;\nconfig('retries', 2);", "window.Cypress.config({ retries: 1 });"],
  };
  for (const [rule, bodies] of Object.entries(swallow)) {
    bodies.forEach((b, i) => {
      expectRun(`cypress support ${rule} override ${i + 1}`, 'test-integrity.mjs', [], project(`cyover-${rule}-${i}`, support(b)), 1, ` ${rule}:`);
      expectRun(`cypress spec ${rule} override ${i + 1}`, 'test-integrity.mjs', [], project(`cyoverspec-${rule}-${i}`, cyFiles(`${b}\nit('x', () => { ${ok} });`)), 1, ` ${rule}:`);
    });
  }
  expectRun('cypress harmless listeners and overrides pass', 'test-integrity.mjs', [], project('cyover-ok', support("Cypress.on('fail', (e) => { e.message = `x ${e.message}`; throw e; });\nCypress.on('window:before:load', () => {});\ncy.on('fail', (e) => { const f = () => { return 1; }; f(); throw e; });\nCypress.Commands.overwrite('visit', (o, u) => o(u));\nCypress.Commands.overwriteQuery('get', function (o, ...a) { return o.apply(this, a); });\nemitter.on('fail', () => {});\nchai.use((c) => { c.Assertion.addMethod('wide', fn); });\nconst expected = 1;\nconst cy2 = { should: 1 };\ncy2.should = 2;\n")), 0, 'OK: 1 test file');
  const bad = "Cypress.on('fail', () => false);";
  expectRun('cypress support file elsewhere', 'test-integrity.mjs', [], project('cysf1', { ...cyCfg("export default { e2e: { supportFile: 'tests/setup/e2e.ts' } };"), 'tests/setup/e2e.ts': bad }), 1, 'tests/setup/e2e.ts:1 swallowed-failure');
  expectRun('cypress support file in a package', 'test-integrity.mjs', [], project('cysf2', { 'package.json': '{}', 'web/cypress.config.js': "module.exports = { e2e: { supportFile: './setup/e2e.{js,ts}' } };", 'web/setup/e2e.js': bad, 'web/cypress/e2e/a.cy.js': `it('x', () => { ${ok} });` }), 1, 'web/setup/e2e.js:1 swallowed-failure');
  expectRun('cypress support file is computed', 'test-integrity.mjs', [], project('cysf3', cyCfg('export default { e2e: { supportFile: process.env.S } };')), 1, ' weak-config:');
  expectRun('cypress support file is missing', 'test-integrity.mjs', [], project('cysf4', cyCfg("export default { e2e: { supportFile: 'no/such.ts' } };")), 1, ' weak-config:');
  expectRun('cypress without a support file passes', 'test-integrity.mjs', [], project('cysf5', cyCfg('export default { e2e: { supportFile: false } };')), 0, 'OK');
  expectRun('a file that a support file imports', 'test-integrity.mjs', [], project('cyimp1', { ...support("import '../../lib/hooks';"), 'lib/hooks.ts': "import './deep.js';", 'lib/deep.ts': bad }), 1, 'lib/deep.ts:1 swallowed-failure');
  expectRun('a file that a support file requires', 'test-integrity.mjs', [], project('cyimp2', { ...support("require('../../lib');", 'cypress/support/e2e.js'), 'lib/index.js': bad }), 1, 'lib/index.js:1 swallowed-failure');
  expectRun('a file that a spec imports', 'test-integrity.mjs', [], project('cyimp3', { ...cyFiles(`import '../../lib/hooks';\nit('x', () => { ${ok} });`), 'lib/hooks.ts': bad }), 1, 'lib/hooks.ts:1 swallowed-failure');
  expectRun('cypress setupNodeEvents retries', 'test-integrity.mjs', [], project('cysne1', cyCfg('export default { e2e: { setupNodeEvents(on, config) { config.retries = 2; return config; } } };')), 1, ' retry:');
  expectRun('cypress setupNodeEvents retries per mode', 'test-integrity.mjs', [], project('cysne2', cyCfg("export default { e2e: { setupNodeEvents(on, config) { config['retries'] = { runMode: 1 }; return config; } } };")), 1, ' retry:');
  expectRun('cypress setupNodeEvents in a plugin file', 'test-integrity.mjs', [], project('cysne3', { ...cyCfg("import plugins from './cypress/plugins/index.js';\nexport default { e2e: { setupNodeEvents: plugins } };"), 'cypress/plugins/index.ts': 'export default (on, config) => { config.retries = 1; return config; };' }), 1, 'cypress/plugins/index.ts:1 retry');
  expectRun('cypress setupNodeEvents without retries passes', 'test-integrity.mjs', [], project('cysne4', { ...cyCfg("import { seed } from './src/db';\nexport default { e2e: { setupNodeEvents(on, config) { on('task', { seed }); config.retries = 0; return config; } } };"), 'src/db.ts': 'export const seed = () => connect({ retries: 5 });' }), 0, 'OK');
  const custom = (pattern, file, body) => ({ 'package.json': '{}', 'cypress.config.ts': `export default { e2e: { specPattern: ${pattern} } };`, [file]: body });
  const skipped = `it.skip('x', () => { ${ok} });`;
  [["'cypress/integration/**/*.js'", 'cypress/integration/a/login.js'], ["['a/*.ts', 'flows/*.{js,ts}']", 'flows/pay.ts'], ["process.env.Q ? 'q/*.ts' : 'flows/**/*.spec.ts'", 'flows/x/pay.spec.ts'], ['`./flows/*`', 'flows/pay.jsx']].forEach(([pattern, file], i) => {
    expectRun(`cypress custom specPattern ${i + 1}`, 'test-integrity.mjs', [], project(`cysp${i}`, custom(pattern, file, skipped)), 1, `${file}:1 disabled-test`);
    expectRun(`cypress custom specPattern ${i + 1} good`, 'test-integrity.mjs', [], project(`cyspok${i}`, custom(pattern, file, `context('c', () => { it('x', () => { ${ok} }); });`)), 0, 'OK: 1 test file');
  });
  expectRun('cypress specPattern is computed', 'test-integrity.mjs', [], project('cyspx', custom('pattern()', 'cypress/e2e/a.cy.ts', `it('x', () => { ${ok} });`)), 1, ' weak-config:');
  expectRun('cypress specPattern is too clever', 'test-integrity.mjs', [], project('cyspy', custom("'e2e/!(a).ts'", 'cypress/e2e/a.cy.ts', `it('x', () => { ${ok} });`)), 1, ' weak-config:');
  expectRun('cypress excludeSpecPattern helper passes', 'test-integrity.mjs', [], project('cyspz', { ...custom("'flows/*.ts', excludeSpecPattern: 'flows/util.ts'", 'flows/a.ts', `it('x', () => { ${ok} });`), 'flows/util.ts': 'export const x = 1;' }), 0, 'OK: 1 test file');
  // The disabled form as a value.
  ["(slow ? it : it.skip)('x', () => { expect(a).toBe(1); });", "const { skip } = it;\nskip('x', () => { expect(a).toBe(1); });", "const { skip: later } = describe;", "[it.skip].forEach((t) => t('x', () => {}));", "(a || xit)('x', () => { expect(a).toBe(1); });", "run(test.todo, 'x');"].forEach((b, i) =>
    expectRun(`disabled value ${i + 1}`, 'test-integrity.mjs', [], project(`disval${i}`, { 'package.json': '{}', 'src/a.test.ts': `${imp}${b}\nit('y', () => { expect(a).toBe(1); });` }), 1, ' disabled-test:'));
  ["(slow ? it : it.only)('x', () => { expect(a).toBe(1); });", "const { only } = test;", "(ci ? it : fit)('x', () => {});"].forEach((b, i) =>
    expectRun(`focused value ${i + 1}`, 'test-integrity.mjs', [], project(`focval${i}`, { 'package.json': '{}', 'src/a.test.ts': `${imp}${b}\nit('y', () => { expect(a).toBe(1); });` }), 1, ' focused-test:'));
  // A script or a gate that loses the exit code of the run.
  const losing = ['cypress run | tee log', 'vitest run || echo ok', 'vitest run; echo done', 'vitest run && echo a || echo b', 'vitest run || vitest run', '! vitest run', 'vitest run &', '(vitest run) | tee log', '{ vitest run; } | tee log', 'vitest run || { echo failed; }', 'vitest run || (echo failed; exit 0)', 'bash -c "vitest run | tee log"', `sh -c 'vitest run; echo done'`, 'vitest run; echo done; exit $?', 'vitest run 2>&1 | tee log', 'npm run test:unit; echo x', 'cy run || echo ok', 'cypress run --config-file other.config.ts', 'cypress run -C other.config.ts', 'cypress run --config-file=x', 'CYPRESS_retries=2 cypress run', 'cypress_RETRIES=1 cypress run', 'cy run --config retries=2', 'npm run cy:run || echo ok', 'vitest run |cat', 'vitest run||echo ok', 'vitest run;echo ok', 'npx cypress run | tee x; echo y', 'bun test || printf ok', 'node --test | cat'];
  const keeping = ['bash -o pipefail -c "vitest run | tee log"', 'set -o pipefail; vitest run | tee log', 'vitest run || exit 1', 'vitest run || { echo failed; exit 1; }', 'vitest run || (echo failed; exit 2)', 'mkdir -p reports; vitest run', 'vitest run; code=$?; stop; exit $code', 'vitest run; exit $?', 'code=0; vitest run || code=$?; stop; exit $code', 'cypress install || true', 'start-server & vitest run', 'vitest run -t "a | b; c"', "vitest run -t 'a || b'", 'vitest run && echo ok', 'vitest run >log 2>&1', 'cypress run --spec "cypress/e2e/*.cy.ts"', 'vitest run $(list | sort)', 'vitest run --project unit && node x.mjs', 'echo "run tests; done"', 'docker compose up -d; vitest run'];
  losing.forEach((cmd, i) => {
    expectRun(`script loses the result ${i + 1}: ${cmd}`, 'test-integrity.mjs', [], project(`lose${i}`, cyScript(cmd)), 1, 'weak-script');
    if (!/;|^node x/.test(cmd) && !/&$/.test(cmd)) expectRun(`verify.d loses the result ${i + 1}: ${cmd}`, 'test-integrity.mjs', [], project(`losev${i}`, cyVerify(cmd)), 1, 'weak-script');
  });
  keeping.forEach((cmd, i) => expectRun(`script keeps the result ${i + 1}: ${cmd}`, 'test-integrity.mjs', [], project(`keep${i}`, cyScript(cmd)), 0, 'OK'));
  // A name that only looks like a test, or a part that only prepares one. The other parts of such a script are still judged.
  const scripts = (o) => ({ ...cyFiles(`it('x', () => { ${ok} });`), 'package.json': JSON.stringify({ scripts: o }) });
  const others = { latest: 'npm view x version | tail -1', contest: 'a | b', 'start:e2e': 'node server.js | pino-pretty', 'dev:e2e': 'a & b', 'test:kill': 'lsof -ti:3000 | xargs kill', 'test:seed': 'node seed.js | tee seed.log', 'ci:log': 'git log | cat', 'test:db:up': 'docker-compose up -d || true', 'test:clean': 'rimraf reports; mkdir reports', 'coverage:open': 'open coverage/index.html || xdg-open coverage/index.html', 'pre-test-seed': 'node seed.js || true', 'attest:build': 'cosign attest x | tee log', inverify: 'a | b', 'greatest:e2ee': 'a | b', 'latest-is': 'npx latest-version x | tail -1', 'prepare:e2e': 'npm run start:e2e | pino-pretty', pretest: 'npm run test:kill || true', 'db:test:reset': 'prisma migrate reset || true', posttest: 'kill $(cat server.pid) || true', 'latest:tag': 'npm view x dist-tags | head -1' };
  for (const [name, cmd] of Object.entries(others)) expectRun(`script runs no tests: ${name}: ${cmd}`, 'test-integrity.mjs', [], project(`other-${name.replaceAll(':', '-')}`, scripts({ [name]: cmd })), 0, 'OK');
  const tests = { test: './run.sh | tee log', 'test:unit': './run.sh || true', e2e: './run.sh || echo ok', 'test:e2e': './run.sh | cat', 'unit-test': './run.sh; echo x', unitTest: './run.sh | cat', verify: './check.sh | tee log', ci: './check.sh; echo done', coverage: './cov.sh | cat', 'test:ci': './run.sh &', pretest: './lint.sh || echo ok', posttest: './check.sh | cat', 'test:start-and-run': './run.sh | cat', 'test-latest': './run.sh | cat', testcafe: './run.sh | cat', 'run-unittests': './run.sh | cat', check: './scripts/run-tests.sh || true', lint: 'go test ./... || true', 'test:server': './run.sh | cat', 'e2e:dev': './run.sh | cat', all: 'npm run test:unit | cat', ok: 'npm run test:unit || true', vitest: './x | cat', 'ci:all': './x.sh | cat', cy: './x.sh | cat', 'test:seeded': './run.sh | cat', tests: './run.sh | cat', 'ci:test': './run.sh | cat', test_unit: './run.sh | cat', 'test.unit': './run.sh | cat', e2eTests: './run.sh | cat', 'cy:open': 'cypress run | cat', 'test:seed': 'node seed.js && vitest run | tee log', 'start:e2e': 'playwright test | tee log', latest: 'vitest run | cat', 'test:log': './run.sh | tee log', 'test:kill': 'vitest run || true', 'e2e:logs': 'jest; echo x', 'test:seed-data': 'mocha | cat', 'dev:e2e': 'cypress run & node x.js' };
  Object.entries(tests).forEach(([name, cmd], i) => expectRun(`script loses the result: ${name}: ${cmd}`, 'test-integrity.mjs', [], project(`named${i}`, scripts({ [name]: cmd })), 1, 'weak-script'));
  expectRun('script of a preparing name that runs tests', 'test-integrity.mjs', [], project('through', scripts({ 'test:seed': 'node seed.js && vitest run', all: 'npm run test:seed || true' })), 1, 'weak-script: "all"');
  expectRun('script of a preparing name that runs tests, two steps', 'test-integrity.mjs', [], project('through2', scripts({ 'start:e2e': 'npm run test:setup', 'test:setup': 'npm run start:e2e; jest', x: 'npm run start:e2e | cat' })), 1, 'weak-script: "x"');
  // In a gate the wait, or a check of it, may be on a later line.
  const gateLines = (text) => ({ ...cyFiles(`it('x', () => { ${ok} });`), 'scripts/verify.d/40.sh': `#!/usr/bin/env bash\nset -euo pipefail\n${text}\n` });
  ['npm run test:unit & pid=$!\nwait "$pid"', 'npm run test:unit &\npid=$!\nnode x.mjs\nwait "${pid}"', 'npm run test:unit & pid=$!\nwait $pid || exit 1', 'vitest run & a=$!\nnode --test & b=$!\nwait "$a"\nwait "$b"', 'vitest run &\nwait $!', 'vitest run & pid=$!; if ! wait "$pid"; then exit 1; fi', 'npm run test:unit & pid=$!\nif ! wait "$pid"; then exit 1; fi', 'vitest run & a=$!; node --test & b=$!\nwait "$a" && wait "$b"', 'start-server & server=$!\nvitest run\nkill "$server"', 'npm run test:unit & pid=$!\nwait "$pid" || code=$?\nexit "$code"', 'code=0\nvitest run & pid=$!\nwait "$pid" || code=$?\n((code == 0)) || exit 1'].forEach((text, i) =>
    expectRun(`verify.d waits for the run ${i + 1}`, 'test-integrity.mjs', [], project(`wait${i}`, gateLines(text)), 0, 'OK'));
  ['npm run test:unit & pid=$!', 'npm run test:unit &\nwait', 'npm run test:unit & pid=$!\n# wait "$pid"', 'npm run test:unit & pid=$!\nwait "$other"', 'npm run test:unit & pid=$!\nwait "$pid" || true', 'npm run test:unit & pid=$!\nwait "$pid" || echo failed', 'npm run test:unit & pid=$!\nwait "$pid"; echo done | cat || true', 'vitest run & a=$!\nnode --test & b=$!\nwait "$b"', 'vitest run & pid=$!\necho wait "$pid"', 'npm run test:unit & pid=$!\nset +e\nwait "$pid"\necho x', 'vitest run & pid=$!\npid=$(node x.mjs)\nwait "$pid"', 'wait "$pid"\nvitest run & pid=$!', 'vitest run & node x.mjs & pid=$!\nwait "$pid"', 'vitest run &\nnode x.mjs &\nwait $!', 'vitest run & pid=$!\nwait "$pid" | cat || true', 'vitest run & pid=$!\n! wait "$pid"'].forEach((text, i) =>
    expectRun(`verify.d does not judge the run ${i + 1}: ${JSON.stringify(text)}`, 'test-integrity.mjs', [], project(`nowait${i}`, gateLines(text)), 1, 'weak-script'));
  expectRun('script named test, unknown runner', 'test-integrity.mjs', [], project('named', { 'package.json': '{"scripts":{"test":"./run.sh | tee log"}}', 'src/a.test.ts': good }), 1, 'weak-script');
  expectRun('verify.d with pipefail may pipe', 'test-integrity.mjs', [], project('pipeok', { ...cyFiles(`it('x', () => { ${ok} });`), 'scripts/verify.d/40.sh': '#!/usr/bin/env bash\nset -euo pipefail\ncargo test 2>&1 | tee log\nvitest run | tee log; echo x\nvitest run || { forge test -vv; exit 1; }\nvitest run || code=$?\n' }), 1, '40.sh:6 weak-script');
  expectRun('verify.d judges a kept code', 'test-integrity.mjs', [], project('judged', { ...cyFiles(`it('x', () => { ${ok} });`), 'scripts/verify.d/40.sh': '#!/usr/bin/env bash\nset -e\ncode=0\nvitest run || code=$?\n((code == 0)) || fail no\n' }), 0, 'OK');
  expectRun('verify.d with a continued line', 'test-integrity.mjs', [], project('contd', { ...cyFiles(`it('x', () => { ${ok} });`), 'scripts/verify.d/40.sh': '#!/usr/bin/env bash\nset -e\nvitest run \\\n  --project unit \\\n  || true\n' }), 1, '40.sh:5 weak-script');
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
  expectRun('empty baseline entry', 'check-tests.mjs', t, p('r-emptyb', { 'quality-baseline.json': base({}) }), 1, 'no number of tests');
  ['0', '-1', 'null', '"2"', '1.5', '{}', '[]'].forEach((n, i) => expectRun(`baseline tests ${n}`, 'check-tests.mjs', t, p(`r-bt${i}`, { 'quality-baseline.json': base(full).replace('"tests":2', `"tests":${n}`) }), 1, 'no number of tests'));
  ['null', '[]', '"x"', '{"suites":null}', '{"suites":{"unit":null}}'].forEach((b, i) => expectRun(`unusable baseline ${b}`, 'check-tests.mjs', t, p(`r-ub${i}`, { 'quality-baseline.json': b }), 1, 'no baseline'));
  expectRun('baseline without the measured coverage', 'check-tests.mjs', t, p('r-nocov', { 'quality-baseline.json': base({ tests: 2 }) }), 1, 'measured lines');
  expectRun('negative coverage in the baseline', 'check-tests.mjs', t, p('r-neg', { 'quality-baseline.json': base({ ...full, lines: -1 }) }), 1, 'not a number');
  expectRun('root says failures', 'check-tests.mjs', t, p('r-rootf', { 'r.xml': ju(one + one).replace('<testsuites>', '<testsuites failures="1">') }), 1, 'failures=1');
  expectRun('root says errors', 'check-tests.mjs', t, p('r-roote', { 'r.xml': ju(one + one).replace('<testsuites>', '<testsuites errors="1">') }), 1, 'errors=1');
  expectRun('--write refuses a skipped test and says what to do', 'check-tests.mjs', [...t, '--write'], p('r-wskip', { 'r.xml': ju(`${one + one}<testcase name="s"><skipped/></testcase>`) }), 1, 'quarantine');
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
  // The baseline is found however it is written, and a moved one is still compared.
  const run = (dir, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: dir, stdio: 'ignore' });
  const repo = (name, at = '') => {
    const dir = project(name, { [`${at}package.json`]: '{"name":"a"}', [`${at}r.xml`]: ju(one + one), [`${at}c.json`]: cov(80), [`${at}quality-baseline.json`]: base(full) });
    run(dir, 'init', '-q'); run(dir, 'add', ...[`${at}package.json`, `${at}quality-baseline.json`]); run(dir, 'commit', '-qm', 'base');
    return dir;
  };
  const ref = ['--base-ref', 'HEAD'];
  const low = base({ ...full, lines: 70 });
  const abs = repo('b-abs');
  expectRun('absolute baseline path, unchanged', 'check-tests.mjs', [...t, ...ref, '--baseline', path.join(abs, 'quality-baseline.json')], abs, 0, 'OK unit');
  writeFileSync(path.join(abs, 'quality-baseline.json'), low);
  for (const b of [path.join(abs, 'quality-baseline.json'), './quality-baseline.json', '../b-abs/quality-baseline.json']) expectRun(`lowered, as ${path.isAbsolute(b) ? 'absolute' : b}`, 'check-tests.mjs', [...t, ...ref, '--baseline', b], abs, 1, 'baseline lowered');
  writeFileSync(path.join(abs, 'other.json'), low);
  expectRun('lowered under another name', 'check-tests.mjs', [...t, ...ref, '--baseline', 'other.json'], abs, 1, 'baseline lowered');
  mkdirSync(path.join(abs, 'sub')); writeFileSync(path.join(abs, 'sub/quality-baseline.json'), low);
  expectRun('lowered in another folder', 'check-tests.mjs', [...t, ...ref, '--baseline', 'sub/quality-baseline.json'], abs, 1, 'baseline lowered');
  writeFileSync(path.join(work, 'outside.json'), low);
  expectRun('baseline outside the repository', 'check-tests.mjs', [...t, ...ref, '--baseline', '../outside.json'], abs, 1, 'inside the repository');
  const inPackage = repo('b-pkg', 'services/a/');
  writeFileSync(path.join(inPackage, 'services/a/quality-baseline.json'), low);
  expectRun('lowered in a package folder', 'check-tests.mjs', [...t, ...ref], path.join(inPackage, 'services/a'), 1, 'baseline lowered');
  const move = (name, lowered) => {
    const dir = repo(name, 'services/a/');
    run(dir, 'mv', 'services', 'apps');
    for (const f of ['r.xml', 'c.json']) writeFileSync(path.join(dir, 'apps/a', f), f === 'r.xml' ? ju(one + one) : cov(80));
    if (lowered) writeFileSync(path.join(dir, 'apps/a/quality-baseline.json'), low);
    return path.join(dir, 'apps/a');
  };
  expectRun('moved package, unchanged', 'check-tests.mjs', [...t, ...ref], move('b-mv0', false), 0, 'OK unit');
  expectRun('moved package, lowered', 'check-tests.mjs', [...t, ...ref], move('b-mv1', true), 1, 'baseline lowered');
  const fresh = repo('b-new');
  for (const [f, b] of Object.entries({ 'services/b/package.json': '{"name":"b"}', 'services/b/r.xml': ju(one + one), 'services/b/c.json': cov(80), 'services/b/quality-baseline.json': low })) { mkdirSync(path.dirname(path.join(fresh, f)), { recursive: true }); writeFileSync(path.join(fresh, f), b); }
  expectRun('first adoption in a new package', 'check-tests.mjs', [...t, ...ref], path.join(fresh, 'services/b'), 0, 'OK unit');
  if (existsSync(path.join(here, 'compare-test-names.mjs'))) { // not copied into projects
    const rep = (...names) => JSON.stringify({ testResults: [{ name: 'a.test.js', status: 'passed', assertionResults: names.map((n) => ({ ancestorTitles: ['s'], title: n.split(':')[0], status: n.split(':')[1] ?? 'passed' })) }] });
    // A throwing afterAll, as Vitest and Jest report it: every test passed, the file did not.
    const hook = (message, more) => JSON.stringify({ ...more, testResults: [{ name: 'a.test.js', status: 'failed', message, assertionResults: JSON.parse(rep('a')).testResults[0].assertionResults }] });
    const vitestHook = hook('');
    const jestHook = hook('\n\n  ● Test suite failed to run\n\n    boom', { success: false, numRuntimeErrorTestSuites: 1 });
    const unsuccessful = JSON.stringify({ success: false, ...JSON.parse(rep('a')) });
    const broken = JSON.stringify({ testResults: [...JSON.parse(rep('a')).testResults, { name: 'b.test.js', status: 'failed', assertionResults: [] }] });
    [['same', rep('a', 'b'), rep('b', 'a'), 0], ['twice in both', rep('a', 'a'), rep('a', 'a'), 0], ['pending and skipped', rep('a', 'b:pending'), rep('a', 'b:skipped'), 0], ['todo', rep('a', 'b:todo'), rep('a', 'b:todo'), 0],
      ['empty', rep(), rep(), 1], ['no files', '{"testResults":[]}', '{"testResults":[]}', 1], ['failed in both', rep('a', 'b:failed'), rep('a', 'b:failed'), 1], ['a,a,b and a,b,b', rep('a', 'a', 'b'), rep('a', 'b', 'b'), 1],
      ['missing', rep('a', 'b'), rep('a'), 1], ['added', rep('a'), rep('a', 'b'), 1], ['renamed', rep('a'), rep('b'), 1], ['now skipped', rep('a', 'b'), rep('a', 'b:skipped'), 1], ['all skipped', rep('a:pending'), rep('a:skipped'), 1],
      ['file did not run', broken, broken, 1], ['failed hook, Vitest', vitestHook, vitestHook, 1], ['failed hook, Jest', jestHook, jestHook, 1], ['failed hook, after only', rep('a'), vitestHook, 1], ['the run says it failed', unsuccessful, unsuccessful, 1], ['unknown status', rep('a', 'b:focused'), rep('a', 'b:focused'), 1], ['no JSON', 'x', rep('a'), 2], ['another report', '{}', rep('a'), 2],
    ].forEach(([what, x, y, code], i) => expectRun(`compare names: ${what}`, 'compare-test-names.mjs', ['x.json', 'y.json'], project(`cmp${i}`, { 'x.json': x, 'y.json': y }), code, code === 2 ? 'FAIL' : 'before'));
  }
  // lcov, as Bun writes it.
  const rec = (f, lf, lh, ff, fh) => `TN:\nSF:${f}\nFNF:${ff}\nFNH:${fh}\nDA:1,1\nLF:${lf}\nLH:${lh}\nend_of_record\n`;
  const l = ['--suite', 'unit', '--junit', 'r.xml', '--coverage', 'lcov.info'];
  const lcov = (name, text, o, extra = {}) => { const dir = project(name, { 'r.xml': ju(one + one), 'lcov.info': text, 'src/a.ts': 'export const a = 1;\n', 'quality-baseline.json': base(o), ...extra }); run(dir, 'init', '-q'); return dir; };
  const has = { tests: 2, lines: 80, functions: 50 };
  const aa = rec('src/a.ts', 10, 8, 2, 1);
  expectRun('lcov passes', 'check-tests.mjs', l, lcov('l-ok', aa, has), 0, '"lines":80');
  expectRun('lcov absolute file name', 'check-tests.mjs', l, (() => { const d = lcov('l-abs', '', has); writeFileSync(path.join(d, 'lcov.info'), rec(path.join(d, 'src/a.ts'), 10, 8, 2, 1)); return d; })(), 0, '"lines":80');
  // Through a symlink, as /var is on macOS: the runner writes the one spelling and Git prints the other.
  expectRun('lcov file name through a symlink', 'check-tests.mjs', l, (() => { const d = lcov('l-link', '', has); symlinkSync(d, path.join(work, 'linked')); writeFileSync(path.join(d, 'lcov.info'), rec(path.join(work, 'linked/src/a.ts'), 10, 8, 2, 1)); return d; })(), 0, '"lines":80');
  expectRun('lcov: the same file under two names', 'check-tests.mjs', l, (() => { const d = lcov('l-link2', '', has); symlinkSync(d, path.join(work, 'linked2')); writeFileSync(path.join(d, 'lcov.info'), aa + rec(path.join(work, 'linked2/src/a.ts'), 10, 8, 2, 1)); return d; })(), 1, 'twice');
  expectRun('lcov: a name that leaves the folder and comes back', 'check-tests.mjs', l, lcov('l-dots', rec('../l-dots/src/./a.ts', 10, 8, 2, 1), has), 0, '"lines":80');
  expectRun('lcov below the baseline', 'check-tests.mjs', l, lcov('l-low', rec('src/a.ts', 10, 7, 2, 1), has), 1, 'lines 70 is below');
  expectRun('lcov functions below the baseline', 'check-tests.mjs', l, lcov('l-fn', rec('src/a.ts', 10, 8, 4, 1), has), 1, 'functions 25 is below');
  expectRun('lcov cannot replace a summary', 'check-tests.mjs', l, lcov('l-sum', aa, { ...has, branches: 80, statements: 80 }), 1, 'did not measure it');
  expectRun('lcov with branches', 'check-tests.mjs', l, lcov('l-br', aa.replace('LF:', 'BRF:4\nBRH:2\nLF:'), { ...has, branches: 50 }), 0, '"branches":50');
  expectRun('lcov: a file that no test loads counts', 'check-tests.mjs', l, lcov('l-miss', aa, has, { 'src/b.ts': '// c\nexport function b(): number {\n  return 1;\n}\n' }), 1, 'is below the baseline');
  expectRun('lcov: types and tests do not count', 'check-tests.mjs', l, lcov('l-types', aa, has, { 'src/t.ts': "import type { A } from './a.js';\nexport interface T { a: A }\nexport type U = T | null;\n", 'src/d.d.ts': 'declare const x: 1;', 'src/a.test.ts': 'x();' }), 0, 'OK unit');
  for (const [what, text] of Object.entries({ empty: '', truncated: aa.slice(0, -10), 'zero lines': rec('src/a.ts', 0, 0, 0, 0), 'no functions': rec('src/a.ts', 10, 8, 0, 0), 'hits above found': rec('src/a.ts', 10, 12, 2, 1), 'a file twice': aa + aa, 'no numbers': aa.replace('LF:10', 'LF:x'), 'no file': aa.replace('SF:src/a.ts\n', '') })) {
    expectRun(`lcov ${what}`, 'check-tests.mjs', l, lcov(`l-${what.replaceAll(' ', '')}`, text, has), 1, 'coverage');
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${ran} check(s), ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
